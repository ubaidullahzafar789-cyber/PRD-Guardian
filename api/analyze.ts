import type { IncomingMessage, ServerResponse } from 'node:http';
import { AnalyzerHttpError, analyzePrdDocument } from '../server/analyzer.ts';
import type { AnalyzeRequestBody, ApiErrorPayload } from '../shared/types.ts';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (data: unknown) => void;
}

function sendJson(res: VercelResponse, statusCode: number, data: unknown): void {
  if (typeof res.status === 'function') {
    const responseObj = res.status(statusCode);
    if (typeof responseObj?.json === 'function') {
      responseObj.json(data);
      return;
    }
  }
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readRawBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    return req.body;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 4_500_000;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new AnalyzerHttpError(413, 'INVALID_INPUT', 'Document payload exceeds 4.5 MB serverless limit.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, {
      error: 'Method not allowed. Use POST.',
      errorCode: 'INVALID_INPUT',
    } satisfies ApiErrorPayload);
    return;
  }

  const acceptHeader = Array.isArray(req.headers?.accept)
    ? req.headers.accept.join(',')
    : req.headers?.accept || '';
  const wantsStream = acceptHeader.includes('application/x-ndjson');

  if (wantsStream) {
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });

    const writeEvent = (obj: unknown) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(obj)}\n`);
      }
    };

    const heartbeat = setInterval(() => {
      writeEvent({ type: 'ping' });
    }, 3000);

    try {
      const body = (await readRawBody(req)) as AnalyzeRequestBody;
      const result = await analyzePrdDocument(body, (message) => {
        writeEvent({ type: 'progress', message });
      });
      writeEvent({ type: 'result', data: result });
    } catch (err) {
      if (err instanceof SyntaxError) {
        writeEvent({
          type: 'error',
          status: 400,
          error: 'Malformed JSON request body.',
          errorCode: 'INVALID_INPUT',
        });
      } else if (err instanceof AnalyzerHttpError) {
        writeEvent({
          type: 'error',
          status: err.status,
          error: err.message,
          errorCode: err.errorCode,
          details: err.details,
        });
      } else {
        const message = err instanceof Error ? err.message : 'Unexpected server error';
        writeEvent({
          type: 'error',
          status: 500,
          error: 'An unexpected error occurred while analyzing the PRD.',
          errorCode: 'INTERNAL_ERROR',
          details: message,
        });
      }
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
    return;
  }

  try {
    const body = (await readRawBody(req)) as AnalyzeRequestBody;
    const result = await analyzePrdDocument(body);
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof SyntaxError) {
      sendJson(res, 400, {
        error: 'Malformed JSON request body.',
        errorCode: 'INVALID_INPUT',
      } satisfies ApiErrorPayload);
      return;
    }

    if (err instanceof AnalyzerHttpError) {
      sendJson(res, err.status, {
        error: err.message,
        errorCode: err.errorCode,
        details: err.details,
      } satisfies ApiErrorPayload);
      return;
    }

    const message = err instanceof Error ? err.message : 'Unexpected server error';
    sendJson(res, 500, {
      error: 'An unexpected error occurred while analyzing the PRD.',
      errorCode: 'INTERNAL_ERROR',
      details: message,
    } satisfies ApiErrorPayload);
  }
}
