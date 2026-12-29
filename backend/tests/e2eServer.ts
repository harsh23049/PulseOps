import { knowledgeStack } from './knowledgeStack';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { assertSafeTestDatabaseUrl } from './dbGuard';

async function main() {
  if (process.env.NODE_ENV !== 'test' || !process.env.PULSEOPS_CONTROL) throw Error('Test only');
  process.env.QUEUE_NAMESPACE = 'e2e_' + randomUUID();
  const { env } = await import('../src/config/env');
  assertSafeTestDatabaseUrl(env.DATABASE_URL);
  const { cleanupRedis } = await import('./cleanupRedis');
  const upstream = new URL(env.REDIS_URL);
  if (upstream.protocol !== 'redis:' || !['127.0.0.1', 'localhost'].includes(upstream.hostname))
    throw Error('Requires local test Redis');
  const knowledge = await knowledgeStack();
  let paused = false;
  const sockets = new Set<net.Socket>();
  const proxy = net.createServer((socket) => {
    if (paused) return socket.destroy();
    const peer = net.connect(Number(upstream.port || 6379), upstream.hostname);
    sockets.add(socket);
    socket
      .on('error', () => socket.destroy())
      .on('close', () => {
        sockets.delete(socket);
        peer.destroy();
      });
    peer.on('error', () => peer.destroy()).on('close', () => socket.destroy());
    socket.pipe(peer).pipe(socket);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const url = new URL(upstream);
  url.hostname = '127.0.0.1';
  url.port = String((proxy.address() as net.AddressInfo).port);
  function launch(ROLE: string, PORT: string) {
    const child = spawn(process.execPath, ['--import', 'tsx', 'tests/e2eNode.ts'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        ROLE,
        PORT,
        REDIS_URL: url.href,
        RETENTION_ENABLED: 'false',
        GOOGLE_CLIENT_ID: 'fixture.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'fixture-only',
      },
    });
    return { child, done: once(child, 'exit') };
  }
  const nodes = [
    launch('api', '4011'),
    launch('api', '4013'),
    launch('worker', '4014'),
    launch('worker', '4015'),
  ];
  const control = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.headers.authorization !== process.env.PULSEOPS_CONTROL)
      return res.writeHead(403).end();
    if (req.url?.startsWith('/vectors'))
      return res.end(JSON.stringify(await knowledge.control(req.url)));
    if (req.url === '/workers-stop') {
      for (const n of nodes.slice(2)) n.child.kill('SIGTERM');
      await Promise.all(nodes.slice(2).map((n) => n.done));
    } else if (req.url === '/workers-start') {
      nodes[2] = launch('worker', '4014');
      nodes[3] = launch('worker', '4015');
    } else if (req.url === '/crash') {
      if (!nodes[2].child.kill('SIGKILL')) return res.writeHead(409).end();
      await nodes[2].done;
    } else if (req.url === '/restart') {
      if (!nodes[3].child.kill('SIGTERM')) return res.writeHead(409).end();
      const [code] = await nodes[3].done;
      if (code !== 0) return res.writeHead(500).end();
      nodes[3] = launch('worker', '4015');
    } else if (req.url === '/offline') {
      paused = true;
      for (const socket of sockets) socket.destroy();
    } else if (req.url === '/online') paused = false;
    else return res.writeHead(404).end();
    res.end();
  });
  control.listen(4018, '127.0.0.1');
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    control.close();
    for (const { child } of nodes)
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
    await Promise.all(nodes.map((n) => n.done));
    proxy.close();
    await cleanupRedis();
    await knowledge.close();
  }
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}
void main();
