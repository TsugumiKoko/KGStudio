import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { Plugin } from 'vite';

const UPSTREAM_ORIGIN = 'https://tokenlink.woa.com/openapi';
const PREFIXES = ['/kgstudio/api/tokenlink', '/api/tokenlink'];
const FORWARDED_HEADERS = ['authorization', 'content-type', 'accept'];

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

function upstreamPath(url: string): string | null {
  const queryAt = url.indexOf('?');
  const path = queryAt >= 0 ? url.slice(0, queryAt) : url;
  const query = queryAt >= 0 ? url.slice(queryAt) : '';
  for (const prefix of PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      const suffix = path.slice(prefix.length) || '/';
      return `${UPSTREAM_ORIGIN}${suffix}${query}`;
    }
  }
  return null;
}

async function handle(req: IncomingMessage, res: ServerResponse, upstream: string): Promise<void> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_HEADERS) {
    const value = req.headers[name];
    if (typeof value === 'string' && value.trim()) headers[name] = value;
  }

  const method = req.method || 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const upstreamResponse = await fetch(upstream, {
    method,
    headers,
    body: hasBody ? await readBody(req) : undefined,
  });

  res.statusCode = upstreamResponse.status;
  const contentType = upstreamResponse.headers.get('content-type');
  if (contentType) res.setHeader('Content-Type', contentType);
  if (!upstreamResponse.body) {
    res.end();
    return;
  }
  Readable.fromWeb(upstreamResponse.body as import('node:stream/web').ReadableStream<Uint8Array>).pipe(res);
}

/** Forwards same-origin TokenLink calls so the browser never crosses origins. */
export function tokenLinkProxyPlugin(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const upstream = upstreamPath(req.url ?? '');
    if (!upstream) {
      next();
      return;
    }
    void handle(req, res, upstream).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      const message = error instanceof Error ? error.message : 'TokenLink proxy failed';
      sendJson(res, 502, { error: { message } });
    });
  };

  return {
    name: 'kgstudio-tokenlink-proxy',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
