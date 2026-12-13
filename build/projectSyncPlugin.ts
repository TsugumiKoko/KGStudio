import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, readdir, rename, mkdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Dev-only mirror of OPFS project saves into the repository.
 *
 * The browser cannot write to the repo, and OPFS is invisible to git, so every
 * `KGProjectStorage.save()` also POSTs the serialized `project.json` here and the
 * dev server drops it into `projects/<ProjectName>/` next to `meta.json`.
 *
 * Layout matches the OPFS folder exactly, so an archived project can be imported
 * back through Toolbar → Import (`.json` accepts a raw `project.json`).
 *
 * Never active in `vite build`: only `configureServer` is implemented.
 */

const ENDPOINT = '/__kgstudio__/project-sync';
const LIBRARY_ENDPOINT = '/__kgstudio__/projects';
const MAX_BODY = 32 * 1024 * 1024;
const VALID_NAME = /^[\w .\-()]{1,120}$/u;

function localRequest(req: IncomingMessage): boolean {
  const remote = req.socket.remoteAddress;
  if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += Buffer.byteLength(chunk);
    if (length > MAX_BODY) throw new Error('Project JSON exceeds 32 MiB.');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function projectSyncPlugin(options: { root: string; outDir?: string }): Plugin {
  const target = resolve(options.root, options.outDir ?? 'projects');
  return {
    name: 'kgstudio-project-sync',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const path = req.url?.split('?')[0] ?? '';
        if (path !== ENDPOINT && path !== LIBRARY_ENDPOINT && !path.startsWith(`${LIBRARY_ENDPOINT}/`)) {
          next();
          return;
        }
        const reject = (code: number, message: string) => {
          res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: message }));
        };
        const sendJson = (payload: unknown) => {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(payload));
        };
        if (!localRequest(req)) return reject(403, 'Loopback origin only.');

        // GET /__kgstudio__/projects — list repo-backed projects for any browser.
        if (path === LIBRARY_ENDPOINT) {
          if (req.method !== 'GET') return reject(405, 'GET only.');
          try {
            const entries = await readdir(target, { withFileTypes: true });
            const projects = [];
            for (const entry of entries) {
              if (!entry.isDirectory() || !VALID_NAME.test(entry.name)) continue;
              const dir = join(target, entry.name);
              try {
                const [projectStat, metaRaw] = await Promise.all([
                  stat(join(dir, 'project.json')),
                  readFile(join(dir, 'meta.json'), 'utf8').catch(() => ''),
                ]);
                const meta = metaRaw ? JSON.parse(metaRaw) as { createdAt?: number } : {};
                projects.push({
                  name: entry.name,
                  createdAt: typeof meta.createdAt === 'number' ? meta.createdAt : projectStat.mtimeMs,
                  updatedAt: projectStat.mtimeMs,
                  source: 'repo' as const,
                });
              } catch {
                // Folder without a project.json — not an archived project.
              }
            }
            sendJson({ projects });
          } catch {
            sendJson({ projects: [] });
          }
          return;
        }

        // GET /__kgstudio__/projects/<name> — raw project.json from the repo.
        if (path.startsWith(`${LIBRARY_ENDPOINT}/`)) {
          if (req.method !== 'GET') return reject(405, 'GET only.');
          const name = decodeURIComponent(path.slice(LIBRARY_ENDPOINT.length + 1));
          if (!VALID_NAME.test(name)) return reject(400, `Invalid project name "${name}".`);
          try {
            const body = await readFile(join(target, name, 'project.json'), 'utf8');
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(body);
          } catch {
            reject(404, `Project "${name}" is not archived in projects/.`);
          }
          return;
        }

        // POST /__kgstudio__/project-sync — mirror a browser save into the repo.
        if (req.method !== 'POST') return reject(405, 'POST only.');
        const rawName = req.headers['x-kgstudio-project'];
        const name = typeof rawName === 'string' ? decodeURIComponent(rawName) : '';
        if (!VALID_NAME.test(name)) return reject(400, `Invalid project name "${name}".`);
        try {
          const body = await readBody(req);
          JSON.parse(body.toString('utf8'));
          const dir = join(target, name);
          if (!dir.startsWith(target)) return reject(400, 'Project name escapes the archive directory.');
          await mkdir(dir, { recursive: true });
          const file = join(dir, 'project.json');
          const temp = `${file}.${process.pid}.tmp`;
          await writeFile(temp, body);
          await rename(temp, file);

          // Keep the archive's meta.json aligned with the OPFS folder layout.
          const metaFile = join(dir, 'meta.json');
          let createdAt = Date.now();
          try {
            const previous = JSON.parse(await readFile(metaFile, 'utf8')) as { createdAt?: unknown };
            if (typeof previous.createdAt === 'number') createdAt = previous.createdAt;
          } catch {
            // First sync for this project.
          }
          await writeFile(metaFile, `${JSON.stringify({ name, createdAt, updatedAt: Date.now() }, null, 2)}\n`);

          res.writeHead(200, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ ok: true, path: file, bytes: body.length }));
          server.config.logger.info(`[project-sync] ${name} → projects/${name}/project.json (${body.length} B)`);
        } catch (error) {
          reject(400, error instanceof Error ? error.message : 'Failed to persist project.');
        }
      });
    },
  };
}
