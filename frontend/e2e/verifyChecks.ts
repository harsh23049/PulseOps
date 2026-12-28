import { expect, type Page } from '@playwright/test';
import { once } from 'node:events';
import http from 'node:http';

export async function verifyChecks(page: Page, token: string) {
  let mode = 'healthy';
  const fixture = http.createServer((req, res) => {
    if (req.url !== '/pulseops-e2e' || req.headers.host !== '93.184.216.34') {
      res.writeHead(400).end();
      return;
    }
    if (mode === 'delay') {
      setTimeout(() => res.end(), 1500);
      return;
    }
    res.writeHead(mode === 'healthy' ? 200 : 503).end('controlled response');
  });
  const headers = { Authorization: 'Bearer ' + token };
  const project = new URL(page.url()).pathname;
  const workspace = project.split('/projects/')[0];
  const api = 'http://localhost:4011/api/v1';
  const root =
    api +
    project +
    '/environments/' +
    (await page.getByLabel('Monitoring environment').inputValue()) +
    '/health-checks';
  const region = page.getByRole('region', { name: 'Health checks' });
  const click = (name: string) => region.getByRole('button', { name, exact: true }).click();
  const get = async (url: string) => {
    const response = await page.request.get(url, { headers });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  };
  let url = '';
  fixture.listen(4012, '127.0.0.1');
  await once(fixture, 'listening');
  try {
    await click('New check');
    await region.getByLabel('Check name').fill('Probe fixture');
    await region.getByLabel('Target URL').fill('http://localhost/');
    await region.getByLabel('Timeout (ms)').fill('750');
    await region.getByLabel('Interval (seconds)').fill('2');
    await region.getByLabel('Failures to confirm').fill('2');
    await click('Save check');
    await expect(region.getByRole('alert')).toContainText('public HTTP');
    await region.getByLabel('Target URL').fill('http://93.184.216.34/pulseops-e2e');
    const saved = page.waitForResponse((r) => r.url() === root && r.status() === 201);
    await click('Save check');
    url = root + '/' + (await (await saved).json()).data.id;
    await click('Edit check');
    await region.getByLabel('Check name').fill('Checkout availability');
    await click('Save check');
    const card = region.getByRole('article').filter({ hasText: 'Checkout availability' });
    await expect(card).toBeVisible();
    const wait = async (state: string) =>
      expect
        .poll(async () => (await get(url)).state, { timeout: 12000, intervals: [250] })
        .toBe(state);
    const related = () => get(url + '/incidents');
    const results = () => get(url + '/results?limit=100');
    await wait('UP');
    const control = async (action: string) => {
      const response = await page.request.post('http://127.0.0.1:4018/' + action, {
        headers: { authorization: process.env.PULSEOPS_CONTROL! },
      });
      expect(response.ok()).toBe(true);
    };
    await control('crash');
    const count = (await results()).total;
    await expect
      .poll(async () => (await results()).total, { timeout: 10000 })
      .toBeGreaterThan(count);
    await control('offline');
    try {
      await expect
        .poll(async () => (await page.request.get(api + '/health/ready')).status())
        .toBe(503);
      expect((await page.request.post(api + '/auth/login', { data: {} })).status()).toBe(503);
      const before = (await results()).total;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      expect((await get(url)).state).toBe('UP');
      expect((await results()).total).toBe(before);
    } finally {
      await control('online');
    }
    await expect
      .poll(async () => (await page.request.get(api + '/health/ready')).status(), {
        timeout: 10000,
      })
      .toBe(200);
    const previous = (await results()).total;
    await expect
      .poll(async () => (await results()).total, { timeout: 15000 })
      .toBeGreaterThan(previous);
    expect((await get(url + '/analytics')).failed).toBe(0);
    await control('restart');
    const atRestart = (await results()).total;
    await expect
      .poll(async () => (await results()).total, { timeout: 10000 })
      .toBeGreaterThan(atRestart);
    console.info('Worker failover, Redis recovery and graceful restart passed');
    await click('Check details');
    await expect(card).toContainText('100.00%', { timeout: 10000 });
    await expect(card.locator('table')).toContainText('Success');
    await expect(card.locator('svg.recharts-surface').first()).toBeVisible();
    mode = 'unhealthy';
    await wait('DEGRADED');
    expect((await related()).total).toBe(0);
    await wait('DOWN');
    const first = await related();
    expect(first.total).toBe(1);
    const id = first.items[0].id;
    const inbox = async () =>
      (await get(api + '/notifications')).notifications.filter(
        (n: { metadata: { incidentId: string } }) => n.metadata.incidentId === id,
      );
    expect(await inbox()).toHaveLength(1);
    await expect
      .poll(async () => (await get(url + '/analytics')).failed, { timeout: 8000 })
      .toBeGreaterThanOrEqual(3);
    expect((await related()).total).toBe(1);
    await card.getByRole('link', { name: /Checkout availability/ }).click();
    await expect(page.getByText(/Expected HTTP 200/)).toContainText('503');
    const timeline = page.getByRole('region', { name: 'Timeline' });
    mode = 'healthy';
    await expect
      .poll(
        async () => {
          const c = await get(url);
          return [c.successes, c.state];
        },
        { timeout: 8000, intervals: [200] },
      )
      .toEqual([1, 'DOWN']);
    await wait('UP');
    await expect(timeline).toContainText('RECOVERY');
    await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(timeline).toContainText('ACKNOWLEDGED');
    await page.getByLabel('Resolution notes').fill('Fixture healthy');
    await page.getByRole('button', { name: 'Resolve incident' }).click();
    await expect(timeline).toContainText('RESOLVED');
    mode = 'unhealthy';
    await wait('DOWN');
    const second = await related();
    expect(second.total).toBe(2);
    const secondId = second.items[0].id;
    expect(secondId).not.toBe(id);
    expect(
      (await get(api + workspace + '/incidents/' + secondId)).healthTrigger.notificationSuppressed,
    ).toBe(true);
    expect(
      (await get(api + '/notifications')).notifications.some(
        (n: { metadata: { incidentId: string } }) => n.metadata.incidentId === secondId,
      ),
    ).toBe(false);
    mode = 'delay';
    await expect
      .poll(async () => (await results()).items[0].failure, { timeout: 8000 })
      .toBe('TIMEOUT');
    const other = (await get(api + '/workspaces')).workspaces.find(
      (w: { id: string }) => w.id !== workspace.split('/')[2],
    );
    for (const path of [url, api + workspace + '/incidents/' + id])
      expect(
        (
          await page.request.get(path.replace(workspace, '/workspaces/' + other.id), { headers })
        ).status(),
      ).toBe(404);
    await page.goto(project);
    await click('Disable check');
    await expect(card.getByText('DISABLED', { exact: true })).toBeVisible();
    const history = await results();
    const stats = await get(url + '/analytics');
    expect(history.total).toBe(stats.completed);
    const rows = history.items as { success: boolean; status: number | null; latencyMs: number }[];
    expect(stats.uptime).toBeCloseTo((100 * rows.filter((r) => r.success).length) / rows.length);
    const times = rows
      .filter((r) => r.status !== null)
      .map((r) => r.latencyMs)
      .sort((a, b) => a - b);
    const pos = (times.length - 1) * 0.95;
    expect(stats.average).toBeCloseTo(times.reduce((a, b) => a + b, 0) / times.length);
    expect(stats.p95).toBeCloseTo(
      times[Math.floor(pos)] + (pos % 1) * (times[Math.ceil(pos)] - times[Math.floor(pos)]),
    );
    console.info(
      'HTTP smoke',
      stats.completed,
      stats.successful,
      stats.failed,
      stats.episodes,
      stats.uptime,
      stats.p95,
    );
    await page.route('**/api/v1' + workspace, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.data.workspace.permissions = ['workspace:read', 'project:read'];
      await route.fulfill({ response, json });
    });
    await page.reload();
    await expect(card).toBeVisible();
    await expect(region.getByRole('button', { name: 'New check' })).toHaveCount(0);
    await expect(region.getByRole('button', { name: 'Edit check' })).toHaveCount(0);
  } finally {
    fixture.close();
    if (url) expect((await page.request.delete(url, { headers })).ok()).toBeTruthy();
  }
}
