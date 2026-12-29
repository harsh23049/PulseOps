import { io } from 'socket.io-client';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

export async function verifyAlerts(page: Page, token: string) {
  const backend = 'http://127.0.0.1:4011';
  const headers = { Authorization: 'Bearer ' + token };
  const project = new URL(page.url()).pathname;
  const environment = page.getByLabel('Monitoring environment');
  const prod = await environment.inputValue();
  const root = backend + '/api/v1' + project + '/environments/' + prod;
  const alerts = page.getByRole('region', { name: 'Alert rules' });
  const click = (name: string) => alerts.getByRole('button', { name, exact: true }).click();
  const rawKey = (await page.getByRole('status').locator('code').innerText()).trim();
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('../../demo-customer-app/dist/index.js', import.meta.url))],
    {
      env: {
        ...process.env,
        PORT: '0',
        PULSEOPS_API_KEY: rawKey,
        PULSEOPS_ENDPOINT: backend,
        PULSEOPS_ENVIRONMENT: 'PRODUCTION',
      },
    },
  );
  let ruleUrl = '';
  const received = new Set<string>();
  const remote = io('http://127.0.0.1:4013', { auth: { token }, transports: ['websocket'] });
  remote.on('notification:created', ({ notification }) =>
    received.add(notification.metadata.incidentId),
  );
  try {
    const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) });
    const port = String(line).match(/localhost:(\d+)/)?.[1];
    if (!port) throw Error('Demo startup failed');
    await click('New rule');
    await alerts.getByLabel('Rule name').fill('Demo failures');
    await alerts.getByLabel('Metric').selectOption('ERROR_COUNT');
    await alerts.getByLabel('Threshold').fill('5');
    await alerts.getByLabel('Window (seconds)').fill('5');
    await alerts.getByLabel('Frequency (seconds)').fill('5');
    await alerts.getByLabel('Minimum samples').fill('5');
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/alerts') && r.request().method() === 'POST',
    );
    await click('Save rule');
    const result = await created;
    expect(result.status()).toBe(201);
    ruleUrl = root + '/alerts/' + (await result.json()).data.id;
    await click('Edit rule');
    await alerts.getByLabel('Rule name').fill('Checkout failures');
    await click('Save rule');
    await expect(alerts.getByText('Checkout failures')).toBeVisible();
    await click('Disable');
    await expect(alerts.getByText('DISABLED')).toBeVisible();
    await click('Enable');
    await expect(alerts.getByText('Disable', { exact: true })).toBeVisible();
    await environment.selectOption({ label: 'DEVELOPMENT' });
    await expect(alerts.getByText('No rules for this environment.')).toBeVisible();
    await environment.selectOption(prod);
    await expect(alerts.getByText('Checkout failures')).toBeVisible();
    const other = await page.request.post(backend + '/api/v1/workspaces', {
      headers,
      data: { name: 'Separate alert workspace' },
    });
    const otherId = (await other.json()).data.workspace.id;
    const denied = await page.request.get(
      ruleUrl.replace(project.split('/')[2], otherId) + '/events',
      { headers },
    );
    expect(denied.status()).toBe(404);

    // One SDK batch per poll until a new evaluation includes this phase's traffic.
    let previous = '';
    async function drive(failing: boolean, count: number) {
      const path = failing ? '/api/error' : '/api/users';
      await expect
        .poll(
          async () => {
            const responses = await Promise.all(
              Array.from({ length: 10 }, () => fetch('http://127.0.0.1:' + port + path)),
            );
            for (const res of responses) {
              expect(res.status).toBe(failing ? 500 : 200);
              await res.text();
            }
            const history = await page.request.get(ruleUrl + '/evaluations?limit=1', { headers });
            const latest = (await history.json()).data.items[0];
            if (
              !latest ||
              latest.id === previous ||
              latest.samples < 5 ||
              latest.state !== (failing ? 'FIRING' : 'NORMAL')
            )
              return false;
            previous = latest.id;
            return true;
          },
          { timeout: 18000, intervals: [900] },
        )
        .toBe(true);
      const events = await page.request.get(ruleUrl + '/events', { headers });
      const data = (await events.json()).data;
      expect(data.total).toBe(count);
      console.info(
        'Demo alert',
        failing ? 'FIRING' : 'NORMAL',
        data.items.map((e: { type: string }) => e.type).reverse(),
      );
    }
    const workspace = project.split('/projects/')[0];
    const path = workspace + '/incidents';
    const incidents = backend + '/api/v1' + path;
    const list = async () => (await (await page.request.get(incidents, { headers })).json()).data;
    const inbox = async () =>
      (
        await (await page.request.get(backend + '/api/v1/notifications', { headers })).json()
      ).data.notifications
        .map((n: { metadata: { eventType: string } }) => n.metadata.eventType)
        .sort();
    const ui = await page.context().newPage();
    await ui.goto(path);
    const empty = ui.getByText('No incidents match these filters.');
    await expect(empty).toBeVisible();
    await drive(false, 0);
    expect((await list()).total).toBe(0);
    const refresh = ui.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v1' + path && r.ok(),
      {
        timeout: 21000,
      },
    );
    await drive(true, 1);
    await refresh;
    const link = ui.getByRole('link', { name: /Checkout failures/ });
    await expect(link).toBeVisible();
    expect(await inbox()).toEqual(['BREACH']);
    await drive(true, 1);
    const first = await list();
    expect(first.total).toBe(1);
    const id = first.items[0].id;
    await expect.poll(() => received.has(id)).toBe(true);
    for (const suffix of ['', '/timeline', '/comments']) {
      const denied = await page.request.get(
        incidents.replace(project.split('/')[2], otherId) + '/' + id + suffix,
        { headers },
      );
      expect(denied.status()).toBe(404);
    }
    await ui.getByLabel('Statuses').selectOption('RESOLVED');
    await expect(empty).toBeVisible();
    await ui.getByLabel('Statuses').selectOption('OPEN');
    await link.click();
    const timeline = ui.getByRole('region', { name: 'Timeline' });
    await expect(timeline).toContainText('BREACH');
    await ui.getByLabel('Assign to').selectOption({ index: 1 });
    await expect(timeline).toContainText('ASSIGNED');
    await ui.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(timeline).toContainText('ACKNOWLEDGED');
    await ui.getByLabel('Investigation note').fill('<b>Checking checkout</b>');
    await ui.getByRole('button', { name: 'Add comment' }).click();
    await expect(ui.getByRole('region', { name: 'Comments' })).toContainText(
      '<b>Checking checkout</b>',
    );
    await drive(false, 2);
    await expect(timeline).toContainText('RECOVERY');
    await expect(ui.getByText(/^Recovered /)).toBeVisible();
    await ui.getByLabel('Resolution notes').fill('Verified healthy requests');
    await ui.getByRole('button', { name: 'Resolve incident' }).click();
    await expect(timeline).toContainText('RESOLVED');
    await expect(ui.getByText('Verified healthy requests')).toBeVisible();
    await drive(true, 3);
    const second = await list();
    expect(second.total).toBe(2);
    expect(second.items[0].id).not.toBe(id);
    expect(second.items[0].status).toBe('OPEN');
    expect(await inbox()).toEqual(['ASSIGNED', 'BREACH', 'RECOVERY', 'RESOLVED']);
    const evidence = await page.request.get(incidents + '/' + second.items[0].id + '/events', {
      headers,
    });
    expect((await evidence.json()).data.items[0].alertEvent.notificationSuppressed).toBe(true);
    // Render the same real incident with the management permissions removed.
    await ui.route('**/api/v1' + workspace, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.data.workspace.permissions = [
        'incident:read',
        'incident:comment',
        'incident:acknowledge',
      ];
      await route.fulfill({ response, json });
    });
    await ui.goto(path + '/' + second.items[0].id);
    await expect(ui.getByRole('button', { name: 'Acknowledge', exact: true })).toBeVisible();
    await expect(ui.getByLabel('Assign to')).toHaveCount(0);
    await expect(ui.getByRole('button', { name: 'Resolve incident' })).toHaveCount(0);
    await expect(ui.getByText('Only owners and admins can request investigations.')).toBeVisible();
    await expect(ui.getByRole('button', { name: 'Run AI Investigation' })).toHaveCount(0);
    await ui.route('**/investigations/settings', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.data.enabled = false;
      await route.fulfill({ response, json });
    });
    await ui.reload();
    await expect(ui.getByText(/AI configuration required/)).toBeVisible();
    await ui.close();
    await click('Refresh alerts');
    await expect(alerts.getByText('FIRING', { exact: true })).toBeVisible();
    await click('History');
    const events = alerts.getByRole('region', { name: 'events' });
    await expect(events.getByText('BREACH', { exact: true })).toHaveCount(2);
    await expect(events.getByRole('link', { name: 'View incident' })).toHaveCount(3);
    await expect(events.getByText('RECOVERY', { exact: true })).toHaveCount(1);
    await expect(alerts.getByRole('region', { name: 'evaluations' })).toContainText('HEALTHY');
    page.once('dialog', (dialog) => void dialog.accept());
    await click('Archive rule');
    await expect(alerts.getByText('No rules for this environment.')).toBeVisible();
    ruleUrl = '';
  } catch (err) {
    // Keep failed runs from leaving credentials or scheduling work behind.
    if (ruleUrl) await page.request.delete(ruleUrl, { headers });
    const list = await page.request.get(root + '/api-keys', { headers });
    for (const key of (await list.json()).data.apiKeys)
      if (!key.revokedAt)
        await page.request.post(root + '/api-keys/' + key.id + '/revoke', { headers });
    throw err;
  } finally {
    remote.disconnect();
    child.kill('SIGTERM');
  }
}
