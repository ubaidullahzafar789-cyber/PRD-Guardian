import type { IncomingMessage, ServerResponse } from 'node:http';
import { getHealthStatus } from '../server/analyzer.ts';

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

export default function handler(req: IncomingMessage, res: VercelResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  sendJson(res, 200, getHealthStatus());
}
