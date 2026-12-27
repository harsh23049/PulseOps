import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

function uniqueUser() {
  const id = crypto.randomUUID().slice(0, 8);
  return {
    name: `E2E User ${id}`,
    email: `e2e-${id}@e2e-test.pulseops.local`,
    password: 'StrongPassword123!',
  };
}

test.describe('Frontend Auth Integration', () => {
  test('redirects unauthenticated users from /dashboard to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to PulseOps' })).toBeVisible();
  });

  test('registers, accesses /dashboard, keeps tokens out of web storage, and survives reload', async ({
    page,
  }) => {
    const user = uniqueUser();

    await page.goto('/register');
    await page.getByLabel('Full Name').fill(user.name);
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(user.password);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${user.name}` })).toBeVisible();
    await expect(page.getByText(user.email)).toBeVisible();

    // Verify no access or refresh tokens are stored in localStorage or sessionStorage
    const storageCounts = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }));
    expect(storageCounts).toEqual({ local: 0, session: 0 });

    // Reload page and verify HttpOnly refresh cookie restores session via /refresh + /me
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${user.name}` })).toBeVisible();
  });

  test('recovers transparently from expired access token via Axios refresh interceptor', async ({
    page,
  }) => {
    const user = uniqueUser();

    await page.goto('/register');
    await page.getByLabel('Full Name').fill(user.name);
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(user.password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Simulate an expired access token on the next GET /auth/me call
    let interceptedOnce = false;
    await page.route('**/api/v1/auth/me', async (route) => {
      if (!interceptedOnce) {
        interceptedOnce = true;
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
          }),
        });
        return;
      }
      await route.continue();
    });

    const refreshPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/refresh') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Verify session' }).click();

    const refreshRes = await refreshPromise;
    expect(refreshRes.status()).toBe(200);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Active', { exact: true })).toBeVisible();
  });

  test('coordinates concurrent tab refreshes so only one /refresh request executes, and propagates logout', async ({
    context,
  }) => {
    const user = uniqueUser();
    const tab1 = await context.newPage();

    await tab1.goto('/register');
    await tab1.getByLabel('Full Name').fill(user.name);
    await tab1.getByLabel('Email').fill(user.email);
    await tab1.getByLabel('Password').fill(user.password);
    await tab1.getByRole('button', { name: 'Create account' }).click();
    await expect(tab1).toHaveURL(/\/dashboard$/);

    const tab2 = await context.newPage();
    await tab2.goto('/dashboard');
    await expect(tab2).toHaveURL(/\/dashboard$/);
    await expect(tab2.getByRole('heading', { name: `Welcome, ${user.name}` })).toBeVisible();

    let refreshRequestCount = 0;
    await context.route('**/api/v1/auth/refresh', async (route) => {
      refreshRequestCount += 1;
      await new Promise((r) => setTimeout(r, 80));
      await route.continue();
    });

    for (const delayed of [false, true]) {
      refreshRequestCount = 0;
      // Both requests must be in flight before either 401. Also exercise a
      // delayed 401 delivered after the other tab finishes refreshing.
      let releaseBoth!: () => void;
      const bothStarted = new Promise<void>((resolve) => {
        releaseBoth = resolve;
      });
      let tab1Intercepted = false;
      let tab2Intercepted = false;
      await tab1.route('**/api/v1/auth/me', async (route) => {
        if (!tab1Intercepted) {
          tab1Intercepted = true;
          if (tab2Intercepted) releaseBoth();
          await bothStarted;
          await route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({
              success: false,
              error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
            }),
          });
          return;
        }
        await route.continue();
      });
      await tab2.route('**/api/v1/auth/me', async (route) => {
        if (!tab2Intercepted) {
          tab2Intercepted = true;
          if (tab1Intercepted) releaseBoth();
          await bothStarted;
          if (delayed) await refreshResponsePromise;
          await route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({
              success: false,
              error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
            }),
          });
          return;
        }
        await route.continue();
      });

      const refreshResponsePromise = Promise.race([
        tab1.waitForResponse(
          (res) => res.url().includes('/api/v1/auth/refresh') && res.request().method() === 'POST',
        ),
        tab2.waitForResponse(
          (res) => res.url().includes('/api/v1/auth/refresh') && res.request().method() === 'POST',
        ),
      ]);
      const tab1MePromise = tab1.waitForResponse(
        (res) => res.url().includes('/api/v1/auth/me') && res.status() === 200,
      );
      const tab2MePromise = tab2.waitForResponse(
        (res) => res.url().includes('/api/v1/auth/me') && res.status() === 200,
      );

      await Promise.all([
        tab1.getByRole('button', { name: 'Verify session' }).click(),
        tab2.getByRole('button', { name: 'Verify session' }).click(),
      ]);

      await refreshResponsePromise;
      await tab1MePromise;
      await tab2MePromise;

      await expect(tab1).toHaveURL(/\/dashboard$/);
      await expect(tab2).toHaveURL(/\/dashboard$/);
      await expect(tab1.getByText('Active', { exact: true })).toBeVisible();
      await expect(tab2.getByText('Active', { exact: true })).toBeVisible();
      expect(refreshRequestCount).toBe(1);
      await tab1.unroute('**/api/v1/auth/me');
      await tab2.unroute('**/api/v1/auth/me');
    }

    // Logout in tab1 must propagate via BroadcastChannel and redirect tab2 to /login
    await tab1.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(tab1).toHaveURL(/\/login$/);
    await expect(tab2).toHaveURL(/\/login$/);
  });

  test('logs in existing user and redirects to /login when refresh fails', async ({ page }) => {
    const user = uniqueUser();

    // Register first, then log out
    await page.goto('/register');
    await page.getByLabel('Full Name').fill(user.name);
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(user.password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Log back in via LoginPage
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(user.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Force 401 on /auth/me and 401 on /auth/refresh to simulate failed refresh
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
        }),
      }),
    );
    await page.route('**/api/v1/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: { code: 'SESSION_REVOKED', message: 'Session has been revoked' },
        }),
      }),
    );

    await page.getByRole('button', { name: 'Verify session' }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('does not log out user across tabs on transient 503 during /refresh', async ({
    context,
  }) => {
    const user = uniqueUser();
    const tab1 = await context.newPage();

    await tab1.goto('/register');
    await tab1.getByLabel('Full Name').fill(user.name);
    await tab1.getByLabel('Email').fill(user.email);
    await tab1.getByLabel('Password').fill(user.password);
    await tab1.getByRole('button', { name: 'Create account' }).click();
    await expect(tab1).toHaveURL(/\/dashboard$/);

    const tab2 = await context.newPage();
    await tab2.goto('/dashboard');
    await expect(tab2).toHaveURL(/\/dashboard$/);

    // Simulate expired access token + temporary 503 on /refresh in tab1
    await tab1.route(
      '**/api/v1/auth/me',
      (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
          }),
        }),
      { times: 1 },
    );
    await tab1.route(
      '**/api/v1/auth/refresh',
      (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary outage' },
          }),
        }),
      { times: 1 },
    );

    await tab1.getByRole('button', { name: 'Verify session' }).click();

    // Neither tab should be logged out or redirected to /login
    await expect(tab1).toHaveURL(/\/dashboard$/);
    await expect(tab2).toHaveURL(/\/dashboard$/);

    // Subsequent session verification succeeds once /refresh is healthy again
    await tab1.getByRole('button', { name: 'Verify session' }).click();
    await expect(tab1.getByText('Active', { exact: true })).toBeVisible();
  });

  test('navigates to backend Google OAuth initiation endpoint when clicking Continue with Google', async ({
    page,
  }) => {
    await page.goto('/login');

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/google') && res.status() === 302,
    );
    await page.getByRole('button', { name: 'Continue with Google' }).click();

    const initResponse = await responsePromise;
    const location = initResponse.headers()['location'];
    expect(location).toBeTruthy();

    const googleUrl = new URL(location!);
    expect(googleUrl.origin).toBe('https://accounts.google.com');
    expect(googleUrl.searchParams.get('response_type')).toBe('code');
    expect(googleUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(googleUrl.searchParams.get('scope')).toContain('openid');
    expect(googleUrl.searchParams.get('state')).toBeTruthy();
  });

  test('restores session via /auth/callback, survives reload, keeps storage empty, and logs out', async ({
    page,
  }) => {
    const googleUser = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Mocked Google User',
      email: 'google-e2e@example.com',
      emailVerified: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    let loggedOut = false;
    await page.route('**/api/v1/auth/refresh', async (route) => {
      if (loggedOut) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'SESSION_REVOKED', message: 'Session has been revoked' },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { user: googleUser, accessToken: 'mocked.pulseops.jwt' },
        }),
      });
    });

    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { user: googleUser } }),
      });
    });

    await page.route('**/api/v1/auth/logout', async (route) => {
      loggedOut = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { message: 'Logged out successfully' } }),
      });
    });

    // Simulate backend callback redirect to /auth/callback
    await page.goto('/auth/callback');
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${googleUser.name}` })).toBeVisible();

    const storageCounts = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }));
    expect(storageCounts).toEqual({ local: 0, session: 0 });

    // Reload restores session via /auth/refresh + /auth/me
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: `Welcome, ${googleUser.name}` })).toBeVisible();

    // Logout clears state and redirects to /login
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('displays safe user-friendly messages for OAuth error redirects', async ({ page }) => {
    await page.goto('/login?oauth_error=OAUTH_CANCELLED');
    await expect(page.getByRole('alert')).toHaveText('Google sign-in was cancelled.');

    await page.goto('/login?oauth_error=OAUTH_ACCOUNT_LINK_REQUIRED');
    await expect(page.getByRole('alert')).toContainText(
      'Sign in with your password first, then link Google from account settings.',
    );

    await page.goto('/login?oauth_error=UNKNOWN_INTERNAL_ERROR');
    await expect(page.getByRole('alert')).toHaveText(
      'Unable to complete Google sign-in. Please try again.',
    );
  });
});
