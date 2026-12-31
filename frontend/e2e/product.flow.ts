import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
const password = 'Sample-Password89!';
async function message(page: Page, email: string, path: string) {
  let url = '';
  await expect
    .poll(
      async () => {
        const r = await page.request.post(
          'http://127.0.0.1:4018/inbox/' + encodeURIComponent(email),
          { headers: { authorization: process.env.PULSEOPS_CONTROL! } },
        );
        url = await r.text();
        return url.startsWith('http://localhost:5175/' + path + '#');
      },
      { timeout: 20000 },
    )
    .toBe(true);
  await page.goto(url);
}
async function signup(page: Page) {
  const email = randomUUID() + '@browser.test';
  await page.goto('/register');
  await page.getByLabel('Full Name').fill('Release tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  const response = page.waitForResponse((r) => r.url().endsWith('/auth/register'));
  await page.getByRole('button', { name: 'Create account' }).click();
  const authorization = 'Bearer ' + (await (await response).json()).data.accessToken;
  await expect(page).toHaveURL(/dashboard$/);
  await message(page, email, 'verify');
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page.getByText(/· Verified/)).toBeVisible();
  return { email, headers: { authorization } };
}
async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = result.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
    .map((v) => [v.id, v.nodes[0].target]);
  console.info(
    'Accessibility',
    result.violations.map((v) => v.id),
  );
  expect(serious).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
test('landing keyboard and mobile navigation, persisted roles, SMTP verification and session recovery', async ({
  page,
  browser,
}) => {
  test.setTimeout(95000);
  await page.goto('/');
  console.info(
    'Landing load ms',
    await page.evaluate(() =>
      Math.round(
        (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).loadEventEnd,
      ),
    ),
  );
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Workflow' })).toBeFocused();
  await audit(page);
  const owner = await signup(page);
  await page.getByLabel('Incident email').check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Saved changes.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Incident email')).toBeChecked();
  await page.goto('/dashboard');
  await page.getByLabel('Workspace Name').fill('Phase eight demo');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/projects$/);
  const ws = new URL(page.url()).pathname.split('/')[2];
  const base = '/workspaces/' + ws;
  const api = 'http://localhost:4011/api/v1' + base;
  const member = await browser.newPage({ baseURL: 'http://localhost:5175' });
  try {
    const guest = await signup(member);
    await page.getByRole('link', { name: 'Members', exact: true }).click();
    await page.locator('#invite-email').fill(guest.email);
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByRole('button', { name: 'Resend' })).toBeVisible();
    await member.getByRole('button', { name: 'Notifications' }).click();
    await expect
      .poll(async () =>
        (
          await page.request.post(
            'http://127.0.0.1:4018/invite/' + encodeURIComponent(guest.email),
            { headers: { authorization: process.env.PULSEOPS_CONTROL! } },
          )
        ).status(),
      )
      .toBe(200);
    await member.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(member).toHaveURL(/projects$/);
    await expect(member.getByText('Read-Only Access')).toBeVisible();
    expect(
      (
        await member.request.post(api + '/projects', {
          headers: guest.headers,
          data: { name: 'Not allowed' },
        })
      ).status(),
    ).toBe(403);
    await page.reload();
    await page.getByLabel('Role for ' + guest.email).selectOption('ADMIN');
    await expect
      .poll(
        async () =>
          (await (await member.request.get(api, { headers: guest.headers })).json()).data.workspace
            .currentUserRole,
      )
      .toBe('ADMIN');
    await member.reload();
    await member.getByLabel('Project Name').fill('Team service');
    await member.getByRole('button', { name: 'Create project' }).click();
    await member.getByRole('link', { name: 'Manage' }).first().click();
    await expect(member.getByText('Connect your API', { exact: true })).toBeVisible();
    await member.getByText('SDK setup and troubleshooting').click();
    await expect(member.getByText(/npm pack --workspace/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Workspace navigation' }).click();
    const response = page.waitForResponse((r) => r.url().includes('/overview?'));
    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    const r = await response;
    expect(r.status()).toBe(200);
    await expect(page.getByText('No telemetry in this window')).toBeVisible();
    console.info('Workspace overview', r.headers()['server-timing']);
    await audit(page);
    await page.selectOption('[aria-label="Workspace switcher"]', '');
    await expect(page).toHaveURL(/dashboard$/);
    await page.selectOption('[aria-label="Workspace switcher"]', ws);
    await expect(page).toHaveURL(/projects$/);
    await page.goto(base + '/members');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect
      .poll(async () =>
        (await member.request.get(api + '/overview', { headers: guest.headers })).status(),
      )
      .toBe(403);
    await member.reload();
    await expect(member.getByLabel('API key name')).toHaveCount(0);
    await page.goto('/forgot');
    await page.getByLabel('Account email').fill(owner.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText(/If eligible/)).toBeVisible();
    await message(page, owner.email, 'reset');
    await page.getByLabel('New password').fill('Next-Password234!');
    await page.getByRole('button', { name: 'Reset password' }).click();
    await expect(page).toHaveURL(/login$/);
    expect((await page.request.get(api, { headers: owner.headers })).status()).toBe(401);
  } finally {
    await member.close();
  }
});
