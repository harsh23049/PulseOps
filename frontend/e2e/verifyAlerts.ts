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
    await drive(false, 0);
    await drive(true, 1);
    await drive(true, 1);
    await drive(false, 2);
    await drive(true, 3);
    await click('Refresh alerts');
    await expect(alerts.getByText('FIRING', { exact: true })).toBeVisible();
    await click('History');
    const events = alerts.getByRole('region', { name: 'events' });
    await expect(events.getByText('BREACH', { exact: true })).toHaveCount(2);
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
    child.kill('SIGTERM');
  }
}
