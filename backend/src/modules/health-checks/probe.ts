import { checkServerIdentity } from 'node:tls';
import { Resolver } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import type { CheckFailure, HealthCheck } from '@prisma/client';

const restricted = new BlockList();
for (const subnet of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.31.196.0/24',
  '192.52.193.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '192.175.48.0/24',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '168.63.129.16/32',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '2620:4f:8000::/48',
  '3fff::/20',
]) {
  const [address, bits] = subnet.split('/');
  restricted.addSubnet(address, Number(bits), isIP(address) === 4 ? 'ipv4' : 'ipv6');
}
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
function allowed(address: string) {
  if (address.includes('%')) return false;
  if (isIP(address) === 4) return !restricted.check(address, 'ipv4');
  return (
    isIP(address) === 6 && global6.check(address, 'ipv6') && !restricted.check(address, 'ipv6')
  );
}
class Rejected extends Error {}
class TooLarge extends Error {}
async function resolveHost(host: string, signal: AbortSignal) {
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const answers = await Promise.allSettled([
      resolver.resolve4(host + '.'),
      resolver.resolve6(host + '.'),
    ]);
    // A forbidden answer wins even if the other address family timed out.
    if (
      answers.some(
        (answer) => answer.status === 'fulfilled' && answer.value.some((ip) => !allowed(ip)),
      )
    )
      throw new Rejected();
    return answers.flatMap((a) => {
      if (a.status === 'fulfilled') return a.value;
      if (a.reason.code === 'ENODATA' || a.reason.code === 'ENOTFOUND') return [];
      throw a.reason;
    });
  } finally {
    cancel();
    signal.removeEventListener('abort', cancel);
  }
}

export async function destination(raw: string, signal: AbortSignal, lookup = resolveHost) {
  // Compare the original authority before WHATWG normalizes unusual IPv4 forms.
  const authority = /^https?:\/\/([^/]+)/i.exec(raw)?.[1];
  if (
    !authority ||
    raw.length > 2048 ||
    /[^!-~]|[?#\\]/.test(raw) ||
    /[%@]/.test(authority) ||
    !URL.canParse(raw)
  )
    throw new Rejected();
  const url = new URL(raw);
  const port = url.protocol === 'https:' ? 443 : 80;
  const original = authority.toLowerCase();
  if (url.port || !(original === url.hostname || original === url.hostname + ':' + port))
    throw new Rejected();
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (
    !isIP(host) &&
    (!host.includes('.') ||
      host.length > 253 ||
      host
        .split('.')
        .some((label) => !/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(label)) ||
      /(^|\.)(localhost|local|internal|home|lan|onion|invalid|test|arpa|metadata\.google|metadata\.azure\.com)$/.test(
        host,
      ))
  )
    throw new Rejected();
  const addresses = isIP(host) ? [host] : await lookup(host, signal);
  if (!addresses.length) throw Error();
  if (addresses.length > 64 || !addresses.every(allowed)) throw new Rejected();
  signal.throwIfAborted();
  return { url, host, port, address: addresses[0] };
}
type Target = Awaited<ReturnType<typeof destination>>;
type Config = Pick<HealthCheck, 'url' | 'method' | 'expectedStatus' | 'timeoutMs'>;
export type Observation = {
  status: number | null;
  latencyMs: number | null;
  failure: CheckFailure | null;
};
export function requestStatus(
  { url, address, host, port }: Target,
  method: string,
  signal: AbortSignal,
  observed?: (status: number) => void,
) {
  return new Promise<number>((resolve, reject) => {
    const secure = url.protocol === 'https:';
    // Literal address, single-use agent and no redirect or proxy handling.
    const options: https.RequestOptions = {
      hostname: address,
      port,
      method,
      path: url.pathname,
      headers: { Host: url.hostname, Connection: 'close' },
      agent: secure ? new https.Agent({ keepAlive: false }) : new http.Agent({ keepAlive: false }),
      signal,
      maxHeaderSize: 16384,
      rejectUnauthorized: true,
      checkServerIdentity: (_address, certificate) => checkServerIdentity(host, certificate),
      servername: secure && !isIP(host) ? host : undefined,
    };
    const req = (secure ? https : http).request(options, (res) => {
      if (res.statusCode) observed?.(res.statusCode);
      let bytes = 0;
      res.on('error', reject);
      res.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 65536) {
          reject(new TooLarge());
          res.destroy();
          req.destroy();
        }
      });
      res.once('end', () => {
        if (res.statusCode) resolve(res.statusCode);
        else reject(Error());
        req.destroy();
      });
    });
    let interim = 0;
    req.on('information', () => {
      if (++interim > 4) req.destroy(new TooLarge());
    });
    req.on('error', reject);
    req.once('upgrade', (_response, socket) => {
      socket.destroy();
      reject(Error());
    });
    req.end();
  });
}
export async function probe(
  config: Config,
  lookup = resolveHost,
  send = requestStatus,
): Promise<Observation> {
  const start = performance.now();
  const signal = AbortSignal.timeout(config.timeoutMs);
  let resolved = false;
  let observed: number | null = null;
  try {
    const target = await destination(config.url, signal, lookup);
    resolved = true;
    const status = await send(target, config.method, signal, (status) => {
      observed = status;
    });
    signal.throwIfAborted();
    return {
      status,
      latencyMs: performance.now() - start,
      failure: status === config.expectedStatus ? null : 'STATUS',
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    const failure =
      error instanceof Rejected
        ? 'POLICY'
        : signal.aborted
          ? 'TIMEOUT'
          : !resolved
            ? 'DNS'
            : error instanceof TooLarge || code === 'HPE_HEADER_OVERFLOW'
              ? 'RESPONSE_LIMIT'
              : /TLS|SSL|CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ISSUER/.test(code)
                ? 'TLS'
                : 'CONNECTION';
    return {
      status: observed,
      latencyMs: failure === 'POLICY' ? null : performance.now() - start,
      failure,
    };
  }
}
