// Copy into the isolated SDK installation. Fixed local destination and synthetic data only.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PulseOps } = require('pulseops-node');
const origin = 'https://localhost:8443';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function poll(check) {
  for (let i = 0; i < 35; i++) {
    const value = await check();
    if (value) return value;
    await sleep(1000);
  }
  throw Error('Timed out waiting for ' + check.name);
}
async function main() {
  let token = '';
  async function api(path, data, method = data ? 'POST' : 'GET', expected) {
    const form = data instanceof FormData;
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        origin,
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(!form ? { 'content-type': 'application/json' } : {}),
      },
      body: form ? data : JSON.stringify(data),
    });
    const json = await res.json();
    if (expected) {
      assert.equal(res.status, expected);
      return;
    }
    if (!res.ok) throw Error(method + ' ' + path + ' ' + res.status + ' ' + json.error?.code);
    if (path === '/auth/login')
      assert.match(res.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/i);
    return json.data;
  }
  const credentials = { email: randomUUID() + '@demo.test', password: randomUUID() };
  await api('/auth/register', { ...credentials, name: 'Release fixture' });
  token = (await api('/auth/login', credentials)).accessToken;
  const profile = await api('/auth/account');
  assert.equal(profile.mail, false);
  assert.equal(profile.google, false);
  await api('/auth/account/forgot', { email: credentials.email }, 'POST', 503);
  const name = 'Smoke ' + randomUUID();
  const ws = '/workspaces/' + (await api('/workspaces', { name })).workspace.id;
  const other = '/workspaces/' + (await api('/workspaces', { name: name + ' other' })).workspace.id;
  const p = (await api(ws + '/projects', { name: 'Demo service' })).project;
  const base = ws + '/projects/' + p.id + '/environments/' + p.environments[0].id;
  await api(base + '/health-checks', {}, 'POST', 503);
  const key = await api(base + '/api-keys', { name: 'Release probe', expiresInDays: 1 });
  const client = new PulseOps({
    apiKey: key.rawKey,
    endpoint: origin,
    batchSize: 5,
    requestTimeoutMs: 5000,
  });
  const app = require('express')();
  app.use(client.middleware());
  app.get('/fail', (_, res) => res.sendStatus(500));
  app.get('/ok', (_, res) => res.sendStatus(200));
  const server = app.listen(0, '127.0.0.1');
  try {
    const rule = await api(base + '/alerts', {
      name: 'Smoke alert',
      metric: 'ERROR_COUNT',
      operator: 'GTE',
      threshold: 2,
      windowSeconds: 5,
      frequencySeconds: 5,
      minSamples: 2,
    });
    const drive = async (path, active) =>
      poll(async function traffic() {
        await Promise.all(
          Array.from({ length: 5 }, async () => {
            const r = await fetch('http://127.0.0.1:' + server.address().port + path);
            await r.text();
          }),
        );
        await client.flush();
        return (await api(base + '/alerts/' + rule.id)).active === active;
      });
    await drive('/fail', true);
    const incident = async () => (await api(ws + '/incidents')).items[0];
    const i = await incident();
    assert.ok(i.id);
    assert.ok((await api(ws + '/overview')).errors >= 2);
    assert.ok((await api('/notifications')).notifications.length);
    const url = ws + '/incidents/' + i.id;
    assert.equal((await api(url + '/investigations/settings')).enabled, false);
    await api(url + '/acknowledge', { version: i.version });
    await drive('/ok', false);
    await api(url + '/resolve', {
      version: (await incident()).version,
      resolutionNotes: 'Healthy again',
    });
    assert.equal((await incident()).status, 'RESOLVED');
    await api(base + '/alerts/' + rule.id, undefined, 'DELETE');
    console.log('SDK, persistence, alert, incident, notifications and recovery passed');
  } finally {
    server.close();
    await client.close();
    await api(base + '/api-keys/' + key.apiKey.id + '/revoke', {});
  }
  const kb = ws + '/knowledge';
  const form = new FormData();
  form.set('title', 'Synthetic pool runbook');
  form.set('category', 'RUNBOOK');
  form.set(
    'file',
    new Blob(['Database connection pool exhaustion. Check open connections and query latency.'], {
      type: 'text/plain',
    }),
    'runbook.txt',
  );
  const doc = await api(kb, form);
  const path = kb + '/' + doc.id;
  await api(other + '/knowledge/' + doc.id, undefined, 'GET', 404);
  const indexed = async (n) =>
    poll(async function indexing() {
      return (await api(path)).active === n;
    });
  await indexed(1);
  const search = { query: 'Database connection pool exhaustion' };
  assert.ok((await api(kb + '/search', search)).results.length);
  assert.equal((await api(other + '/knowledge/search', search)).results.length, 0);
  await api(path + '/reindex', {});
  await indexed(2);
  if (process.env.KEEP_FIXTURE !== 'yes') await api(path, undefined, 'DELETE');
  console.log('Private storage, MiniLM, scoped retrieval and reindex passed');
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
