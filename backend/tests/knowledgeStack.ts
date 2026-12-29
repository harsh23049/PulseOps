import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AddressInfo } from 'node:net';

export async function knowledgeStack() {
  const { prisma } = await import('../src/infrastructure/database/prisma');
  const { assertConnectedToTestDatabase } = await import('./dbGuard');
  await assertConnectedToTestDatabase(prisma);
  const folder = await mkdtemp(join(tmpdir(), 'pulseops-kb-'));
  const prefix = 'browser_' + randomUUID().replaceAll('-', '');
  const base = 'http://127.0.0.1:6333';
  let offline = false;
  let failures = 0;
  const proxy = http.createServer((req, res) => {
    if (offline) {
      failures++;
      res.writeHead(503).end();
      return;
    }
    const forward = http.request(
      base + req.url,
      { method: req.method, headers: req.headers },
      (reply) => {
        res.writeHead(reply.statusCode!, reply.headers);
        reply.pipe(res);
      },
    );
    forward.on('error', () => res.writeHead(503).end());
    req.pipe(forward);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  process.env.AI_INVESTIGATION_ENABLED = 'true';
  process.env.KNOWLEDGE_STORAGE = folder;
  process.env.KNOWLEDGE_URL = 'http://127.0.0.1:8016';
  process.env.KNOWLEDGE_SECRET = randomUUID();
  const child = spawn(
    '.venv/bin/python',
    ['-m', 'uvicorn', 'tests.browser:app', '--port', '8016', '--no-access-log'],
    {
      cwd: '../ai-service',
      stdio: 'inherit',
      env: {
        ...process.env,
        GEMINI_API_KEY: '',
        COLLECTION_PREFIX: prefix,
        QDRANT_URL: 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port,
      },
    },
  );
  const done = once(child, 'exit');
  const collections = async () => {
    const body = (await (await fetch(base + '/collections')).json()) as {
      result: { collections: { name: string }[] };
    };
    return body.result.collections.filter((c) => c.name.startsWith(prefix + '_minilm_'));
  };
  async function close() {
    child.kill('SIGTERM');
    await done;
    proxy.close();
    for (const c of await collections())
      await fetch(base + '/collections/' + encodeURIComponent(c.name), { method: 'DELETE' });
    await prisma.$disconnect();
    await rm(folder, { recursive: true, force: true });
  }
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) break;
    if (
      await fetch(process.env.KNOWLEDGE_URL + '/ready')
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      return {
        close,
        async control(path: string) {
          if (path === '/vectors-off') {
            offline = true;
            failures = 0;
          }
          if (path === '/vectors-on') offline = false;
          const [collection] = await collections();
          const count = (await (
            await fetch(base + '/collections/' + collection.name + '/points/count', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{"exact":true}',
            })
          ).json()) as { result: { count: number } };
          const pending = await prisma.documentProcessingJob.count({ where: { finishedAt: null } });
          return { failures, points: count.result.count, pending };
        },
      };
    }
    await sleep(200);
  }
  await close();
  throw Error('Knowledge processor unavailable');
}
