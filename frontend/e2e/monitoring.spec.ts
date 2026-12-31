import express from 'express';
import { once } from 'node:events';
import { PulseOps } from 'pulseops-node';
import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

const BACKEND_E2E_URL = 'http://127.0.0.1:4011';

function uniqueUser(prefix: string) {
  const id = crypto.randomUUID().slice(0, 8);
  return {
    name: `${prefix} ${id}`,
    email: `${prefix}-${id}@e2e-mon.pulseops.local`,
    password: 'StrongPassword123!',
  };
}

test.describe('API Monitoring & Telemetry Dashboard E2E', () => {
  test('displays empty state, ingests real telemetry via API key, renders real metrics, and isolates environments', async ({
    page,
    request,
  }) => {
    const owner = uniqueUser('mon-owner');

    await page.goto('/register');
    await page.getByLabel('Full Name').fill(owner.name);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password').fill(owner.password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByLabel('Workspace Name').fill('Telemetry E2E Workspace');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]+\/projects$/);

    await page.getByLabel('Project Name').fill('Orders Service');
    await page.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('link', { name: 'Manage' }).first().click();
    await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]+\/projects\/[0-9a-f-]+$/);

    // Empty state before any telemetry is ingested
    const monitoringSection = page.getByRole('region', { name: 'API Monitoring' });
    await expect(monitoringSection.getByText('No telemetry received yet')).toBeVisible();
    await expect(monitoringSection.getByText('pulseops-node', { exact: true })).toBeVisible();

    // Retain the resource ID for cleanup without logging or storing the raw key.
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api-keys') && r.status() === 201,
    );
    // Generate PRODUCTION API key
    await page.getByLabel('API key name').fill('e2e-ingest-key');
    await page.getByRole('button', { name: 'Generate API key' }).click();
    const saved = await created;
    const revokeUrl = saved.url() + '/' + (await saved.json()).data.apiKey.id + '/revoke';
    const authorization = await saved.request().headerValue('authorization');
    const secretBanner = page.getByRole('status');
    await expect(secretBanner).toContainText('po_live_');
    const rawKey = (await secretBanner.locator('code').innerText()).trim();

    // Send real telemetry batch to backend ingestion API
    const now = new Date().toISOString();
    const ingestRes = await request.post(`${BACKEND_E2E_URL}/api/v1/telemetry/ingest`, {
      headers: {
        Authorization: `Bearer ${rawKey}`,
        'Content-Type': 'application/json',
      },
      data: {
        events: [
          {
            eventId: crypto.randomUUID(),
            schemaVersion: 1,
            timestamp: now,
            method: 'GET',
            route: '/api/users/:id',
            statusCode: 200,
            durationMs: 24,
            service: 'orders-service',
            environment: 'PRODUCTION',
          },
          {
            eventId: crypto.randomUUID(),
            schemaVersion: 1,
            timestamp: now,
            method: 'GET',
            route: '/api/users/:id',
            statusCode: 200,
            durationMs: 36,
            service: 'orders-service',
            environment: 'PRODUCTION',
          },
          {
            eventId: crypto.randomUUID(),
            schemaVersion: 1,
            timestamp: now,
            method: 'POST',
            route: '/api/orders',
            statusCode: 500,
            durationMs: 120,
            service: 'orders-service',
            environment: 'PRODUCTION',
            error: {
              name: 'DatabaseTimeoutError',
              code: 'ETIMEDOUT',
              message: 'Connection timed out',
            },
          },
        ],
      },
    });
    expect(ingestRes.status()).toBe(202);

    await page.getByRole('button', { name: 'Check now', exact: true }).first().click();
    await expect(page.getByText('Telemetry received for this environment.')).toBeVisible();
    // Refresh monitoring section and verify real aggregated metrics
    await monitoringSection.getByRole('button', { name: 'Refresh' }).click();
    await expect(monitoringSection.getByText('Total Requests')).toBeVisible();
    await expect(monitoringSection.getByText('33.33%')).toBeVisible();
    await expect(monitoringSection.getByText('/api/users/:id')).toBeVisible();
    await expect(monitoringSection.getByText('/api/orders').first()).toBeVisible();
    await expect(monitoringSection.getByText(/DatabaseTimeoutError/)).toBeVisible();

    // Switch to DEVELOPMENT -> must remain isolated (empty state)
    const envSelect = monitoringSection.getByLabel('Monitoring environment');
    const devOptionValue = await envSelect
      .locator('option', { hasText: 'DEVELOPMENT' })
      .getAttribute('value');
    expect(devOptionValue).toBeTruthy();
    const draft = page.getByLabel('Project name', { exact: true });
    await draft.fill('Unpublished draft');
    await envSelect.selectOption(devOptionValue!);
    await expect(secretBanner).toHaveCount(0);
    await expect(draft).toHaveValue('Unpublished draft');
    await expect(monitoringSection.getByText('No telemetry received yet')).toBeVisible();

    // Switch back to PRODUCTION and test time-range filter
    const prodOptionValue = await envSelect
      .locator('option', { hasText: 'PRODUCTION' })
      .getAttribute('value');
    await envSelect.selectOption(prodOptionValue!);
    await expect(secretBanner).toHaveCount(0);
    await monitoringSection.getByRole('button', { name: 'Last 1h' }).click();
    await expect(monitoringSection.getByText('33.33%')).toBeVisible();
    await test.step('polls real SDK metrics only while visible', async () => {
      const sdk = new PulseOps({ apiKey: rawKey, endpoint: BACKEND_E2E_URL });
      const app = express();
      app.use(sdk.middleware());
      app.get('/polling/:id', (_req, res) => res.sendStatus(200));
      const server = app.listen(0, '127.0.0.1');
      try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing port');
        const response = await fetch(
          `http://127.0.0.1:${address.port}/polling/private?token=private`,
        );
        await response.text();
        await sdk.flush();
        expect(sdk.getStats().sent).toBe(1);
        await expect(monitoringSection.getByText('/polling/:id')).toBeVisible();
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', {
            value: 'hidden',
            configurable: true,
          });
          document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
        });
        let calls = 0;
        page.on('request', (r) => {
          if (r.url().includes('/monitoring/')) calls++;
        });
        await page.waitForTimeout(2400);
        expect(calls).toBe(0);
      } finally {
        server.close();
        await sdk.close();
        expect(
          (await request.post(revokeUrl, { headers: { authorization: authorization! } })).ok(),
        ).toBe(true);
      }
    });
  });

  test('renders error state with Retry button when monitoring API fails', async ({ page }) => {
    const owner = uniqueUser('mon-err');

    await page.goto('/register');
    await page.getByLabel('Full Name').fill(owner.name);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByLabel('Password').fill(owner.password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByLabel('Workspace Name').fill('Retry E2E Workspace');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await page.getByLabel('Project Name').fill('Retry Project');
    await page.getByRole('button', { name: 'Create project' }).click();

    let shouldFail = true;
    await page.route('**/monitoring/overview**', async (route) => {
      if (shouldFail) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Simulated metrics outage' },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByRole('link', { name: 'Manage' }).first().click();
    const monitoringSection = page.getByRole('region', { name: 'API Monitoring' });
    await expect(monitoringSection.getByText('Simulated metrics outage')).toBeVisible();

    shouldFail = false;
    await monitoringSection.getByRole('button', { name: 'Retry' }).click();
    await expect(monitoringSection.getByText('No telemetry received yet')).toBeVisible();
  });
});
