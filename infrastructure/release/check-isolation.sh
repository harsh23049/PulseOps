#!/bin/sh
# Negative control only. No application secrets, cloud requests or service networks.
set -eu
docker run --pull never --rm -i --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --entrypoint node "pulse9-server:${TAG:?}" - <<'JS'
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { destination } = require('./dist/modules/health-checks/probe');
async function main() {
  assert.notEqual(process.getuid(), 0);
  assert.deepEqual(Object.keys(require('node:os').networkInterfaces()), ['lo']);
  // All addresses are synthetic. A missing route must fail immediately.
  for (const [host, port] of [
    ['10.0.0.2', 5432], ['172.16.0.2', 6379], ['192.168.1.2', 6333],
    ['10.0.0.3', 9000], ['10.0.0.4', 8000], ['10.0.0.5', 4000],
    ['fd00::1', 443], ['192.0.2.1', 443],
  ]) {
    const socket = net.connect({host, port});
    await assert.rejects(once(socket, 'connect', {signal: AbortSignal.timeout(1000)}),
      err => ['ENETUNREACH', 'EHOSTUNREACH'].includes(err.code));
    socket.destroy();
  }
  const server = net.createServer(socket => socket.end()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = net.connect(server.address().port, '127.0.0.1');
  await once(local, 'connect');
  local.destroy();
  server.close();
  for (const host of ['127.0.0.1', '[::1]', '169.254.169.254', 'metadata.google.internal']) {
    let resolved = false;
    await assert.rejects(destination('http://' + host, AbortSignal.timeout(500),
      async () => { resolved = true; return []; }));
    assert.equal(resolved, false);
  }
  console.log('No external route. Loopback reachable inside namespace. Policy rejected local and metadata targets. Keep scheduler disabled.');
}
main().catch(error => { console.error(error); process.exit(1); });
JS
