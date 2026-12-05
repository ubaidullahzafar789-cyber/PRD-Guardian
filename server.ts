import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnalyzerHttpError, analyzePrdDocument } from './server/analyzer.ts';
import type { AnalyzeRequestBody, ApiErrorPayload } from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function createServer() {
  const app = express();

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
    });
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const wantsStream = (req.headers.accept || '').includes('application/x-ndjson');

    if (wantsStream) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const writeEvent = (obj: unknown) => {
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(obj)}\n`);
        }
      };

      const heartbeat = setInterval(() => {
        writeEvent({ type: 'ping' });
      }, 3000);

      try {
        const body = req.body as AnalyzeRequestBody;
        const result = await analyzePrdDocument(body, (message) => {
          writeEvent({ type: 'progress', message });
        });
        writeEvent({ type: 'result', data: result });
      } catch (err) {
        if (err instanceof AnalyzerHttpError) {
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
      const body = req.body as AnalyzeRequestBody;
      const result = await analyzePrdDocument(body);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof AnalyzerHttpError) {
        const payload: ApiErrorPayload = {
          error: err.message,
          errorCode: err.errorCode,
          details: err.details,
        };
        res.status(err.status).json(payload);
        return;
      }

      const message = err instanceof Error ? err.message : 'Unexpected server error';
      const payload: ApiErrorPayload = {
        error: 'An unexpected error occurred while analyzing the PRD.',
        errorCode: 'INTERNAL_ERROR',
        details: message,
      };
      res.status(500).json(payload);
    }
  });

  app.all('/api/analyze', (_req: Request, res: Response) => {
    res.status(405).json({
      error: 'Method not allowed. Use POST.',
      errorCode: 'INVALID_INPUT',
    } satisfies ApiErrorPayload);
  });

  // Handle malformed JSON bodies cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'Invalid JSON payload in request body.',
        errorCode: 'INVALID_INPUT',
      } satisfies ApiErrorPayload);
      return;
    }
    next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({
            error: 'API route not found.',
            errorCode: 'INVALID_INPUT',
          } satisfies ApiErrorPayload);
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRD Guardian server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
