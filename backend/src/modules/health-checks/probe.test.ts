import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import { destination, probe, requestStatus } from './probe';

const config = {
  url: 'http://monitor.example.org/',
  method: 'GET' as const,
  expectedStatus: 200,
  timeoutMs: 1000,
};
const publicAddress = '93.184.216.34';
const lookup = async () => [publicAddress];
it.each([
  'localhost',
  '127.0.0.1',
  '127.1',
  '0x7f000001',
  '2130706433',
  '0177.0.0.1',
  '%31%32%37.0.0.1',
  '192.168.0.2',
  '10.1.2.3',
  '172.16.0.1',
  '169.254.169.254',
  'metadata.google.internal',
  '100.100.100.200',
  '168.63.129.16',
  '0.0.0.0',
  '224.0.0.1',
  '255.255.255.255',
  '198.18.1.1',
  '203.0.113.1',
  '[::]',
  '[::1]',
  '[fc00::1]',
  '[fe80::1]',
  '[ff02::1]',
  '[::ffff:127.0.0.1]',
  '[64:ff9b::a00:1]',
  '[2002:7f00:1::]',
  '[2001:db8::1]',
  'name:pass@example.org',
  'example.org:8080',
  'example.org:443',
  'example.org/#anchor',
  'example.org/?key=x',
  'example.org\\@other.org',
])('rejects prohibited authority %s before DNS', async (authority) => {
  const dns = vi.fn(lookup);
  await expect(destination('http://' + authority, AbortSignal.timeout(500), dns)).rejects.toThrow();
  expect(dns).not.toHaveBeenCalled();
});
it('rejects unsupported protocols', async () => {
  expect((await probe({ ...config, url: 'file:///tmp/file' }, lookup)).failure).toBe('POLICY');
});
it.each([['10.1.1.1'], [publicAddress, '::ffff:10.1.1.1'], [publicAddress, 'fd00::1']])(
  'blocks every mixed DNS set containing restricted addresses %s',
  async (...addresses) => {
    const send = vi.fn();
    expect((await probe(config, async () => addresses, send)).failure).toBe('POLICY');
    expect(send).not.toHaveBeenCalled();
  },
);
it('validates again and pins the selected address without re-resolving', async () => {
  const dns = vi.fn().mockResolvedValueOnce([publicAddress]).mockResolvedValueOnce(['127.0.0.1']);
  const send = vi.fn(async (target) => {
    expect(target.address).toBe(publicAddress);
    expect(target.host).toBe('monitor.example.org');
    return 200;
  });
  expect((await probe(config, dns, send)).status).toBe(200);
  expect((await probe(config, dns, send)).failure).toBe('POLICY');
  expect(send).toHaveBeenCalledTimes(1);
});
it('accepts global IPv6 and canonical HTTPS', async () => {
  expect(
    (await destination('https://[2606:4700:4700::1111]:443/', AbortSignal.timeout(500))).port,
  ).toBe(443);
});
it('classifies DNS failures without leaking resolver messages', async () => {
  const result = await probe(config, async () => {
    throw Error('private resolver message');
  });
  expect(result).toMatchObject({ failure: 'DNS', status: null });
  expect(JSON.stringify(result)).not.toContain('private resolver');
});
it.each([
  ['ECONNREFUSED', 'CONNECTION'],
  ['CERT_HAS_EXPIRED', 'TLS'],
])('classifies %s', async (code, failure) => {
  expect(
    await probe(config, lookup, async () => {
      throw Object.assign(Error(), { code });
    }),
  ).toMatchObject({ failure, status: null });
});
let requests = 0;
const server = http.createServer((req, res) => {
  requests++;
  if (req.headers.host !== 'monitor.example.org') {
    res.writeHead(400);
    res.end();
    return;
  }
  if (req.url === '/delay') return;
  if (req.url === '/redirect') res.writeHead(302, { Location: 'http://127.0.0.1/' });
  res.end(req.url === '/large' ? Buffer.alloc(70000) : 'ok');
});
let port: number;
beforeAll(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = (server.address() as { port: number }).port;
});
afterAll(async () => {
  server.close();
  await once(server, 'close');
});
const local: typeof requestStatus = (target, ...args) =>
  requestStatus({ ...target, address: '127.0.0.1', port }, ...args);
it('uses direct connections despite proxy settings and preserves Host on HEAD', async () => {
  vi.stubEnv('HTTP_PROXY', 'http://127.0.0.1:1');
  vi.stubEnv('NODE_USE_ENV_PROXY', '1');
  try {
    expect(await probe({ ...config, method: 'HEAD' }, lookup, local)).toMatchObject({
      status: 200,
      failure: null,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
it('reports redirects without following Location', async () => {
  const before = requests;
  expect(await probe({ ...config, url: config.url + 'redirect' }, lookup, local)).toMatchObject({
    status: 302,
    failure: 'STATUS',
  });
  expect(requests - before).toBe(1);
});
it('bounds streamed response bytes', async () => {
  expect(await probe({ ...config, url: config.url + 'large' }, lookup, local)).toMatchObject({
    failure: 'RESPONSE_LIMIT',
    status: 200,
  });
});
it('cancels a stalled request and releases the socket', async () => {
  expect(
    await probe({ ...config, url: config.url + 'delay', timeoutMs: 100 }, lookup, local),
  ).toMatchObject({ failure: 'TIMEOUT', status: null });
  await vi.waitFor(async () =>
    expect(
      await new Promise<number>((resolve) => server.getConnections((_, n) => resolve(n))),
    ).toBe(0),
  );
});
it('rejects oversized answer sets without starting a connection', async () => {
  const send = vi.fn();
  expect((await probe(config, async () => Array(65).fill(publicAddress), send)).failure).toBe(
    'POLICY',
  );
  expect(send).not.toHaveBeenCalled();
});
it('keeps TLS verification and SNI on the requested DNS name while dialing a literal IP', async () => {
  const https = await import('node:https');
  const spy = vi.spyOn(https.default, 'request').mockImplementationOnce(() => {
    throw Object.assign(Error(), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  });
  try {
    expect((await probe({ ...config, url: 'https://monitor.example.org/' }, lookup)).failure).toBe(
      'TLS',
    );
    expect(spy.mock.calls[0][0]).toMatchObject({
      hostname: publicAddress,
      servername: 'monitor.example.org',
      rejectUnauthorized: true,
      headers: { Host: 'monitor.example.org' },
    });
  } finally {
    spy.mockRestore();
  }
});
