import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { Plugin } from 'vite';

const INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const API_REVISION = '2026-05-20';
const PROXY_PATHS = new Set([
  '/kgstudio/api/gemini/interactions',
  '/api/gemini/interactions',
]);

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function apiKeyFrom(req: IncomingMessage): string {
  const header = req.headers['x-goog-api-key'];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  return (fromHeader || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: { message: 'Method not allowed' } });
    return;
  }

  const apiKey = apiKeyFrom(req);
  if (!apiKey) {
    sendJson(res, 400, {
      error: {
        message: '缺少 Gemini API Key。请在 https://aistudio.google.com/apikey 创建，并填到设置 → 音乐创作助手 → Gemini。',
      },
    });
    return;
  }

  const body = await readBody(req);
  const upstream = await fetch(INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'Api-Revision': API_REVISION,
    },
    body,
  });

  res.statusCode = upstream.status;
  const contentType = upstream.headers.get('content-type');
  if (contentType) res.setHeader('Content-Type', contentType);
  if (!upstream.body) {
    res.end();
    return;
  }
  Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream<Uint8Array>).pipe(res);
}

/**
 * Forwards browser Interactions API calls to Gemini.
 * The page stays same-origin, so Google's CORS policy does not apply.
 */
export function geminiProxyPlugin(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const path = (req.url ?? '').split('?')[0];
    if (!PROXY_PATHS.has(path)) {
      next();
      return;
    }
    void handle(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      const message = error instanceof Error ? error.message : 'Gemini proxy failed';
      sendJson(res, 502, { error: { message } });
    });
  };

  return {
    name: 'kgstudio-gemini-proxy',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
