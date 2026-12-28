import { test, expect } from '@playwright/test';
test('OAuth state and throttle windows are shared between APIs', async ({ request }) => {
  const url = (port: number) => 'http://127.0.0.1:' + port + '/api/v1/auth/google';
  const response = await request.get(url(4011), { maxRedirects: 0 });
  expect(response.status()).toBe(302);
  const state = new URL(response.headers().location).searchParams.get('state');
  const cookie = response.headers()['set-cookie'].split(';')[0];
  const callback = async (port: number) =>
    (
      await request.get(url(port) + '/callback?state=' + state, {
        maxRedirects: 0,
        headers: { cookie },
      })
    ).headers().location;
  expect(await callback(4013)).toContain('OAUTH_CODE_MISSING');
  expect(await callback(4011)).toContain('OAUTH_STATE_REUSED');
  const remaining = Number(response.headers().ratelimit.match(/remaining=(\d+)/)![1]);
  for (let i = 0; i < remaining - 2; i++)
    expect((await request.get(url(i % 2 ? 4011 : 4013), { maxRedirects: 0 })).status()).toBe(302);
  const denied = await request.get(url(4013), { maxRedirects: 0 });
  expect(denied.status()).toBe(429);
  expect(Number(denied.headers()['retry-after'])).toBeGreaterThan(0);
});
