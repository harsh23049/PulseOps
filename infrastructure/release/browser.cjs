const { chromium } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
async function verify() {
  const origin = 'https://localhost:8443';
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    // Local, ephemeral CA only. The separate SDK probe verifies the certificate chain.
    const page = await browser.newPage({ baseURL: origin, ignoreHTTPSErrors: true });
    let connected = false;
    page.on('websocket', (ws) =>
      ws.on('framereceived', () => {
        connected = true;
      }),
    );
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Container test');
    await page.getByLabel('Email').fill(randomUUID() + '@example.test');
    await page.getByLabel('Password').fill(randomUUID());
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(origin + '/dashboard');
    const cookie = (await page.context().cookies()).find((c) => c.httpOnly);
    assert.ok(cookie?.secure && cookie.sameSite === 'Lax');
    const rejected = await page.request.post(origin + '/api/v1/auth/refresh', {
      headers: { Origin: 'https://other.invalid' },
    });
    assert.equal(rejected.status(), 403);
    assert.equal(rejected.headers()['access-control-allow-origin'], origin);
    await page.reload();
    await page.getByRole('heading', { name: 'Welcome, Container test' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await page.waitForTimeout(1200);
    assert.ok(connected);
    console.log(
      'Production SPA, Secure HttpOnly cookie, cross-origin denial, reload and WebSocket passed',
    );
  } finally {
    await browser.close();
  }
}
verify().catch((e) => {
  console.error(e.name, e.message.split('\n')[0]);
  process.exitCode = 1;
});
