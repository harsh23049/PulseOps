import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertConnectedToTestDatabase } from '../../../../tests/dbGuard';
import { createApp } from '../../../app';
import { env } from '../../../config/env';
import { prisma } from '../../../infrastructure/database/prisma';
import { generateAccessToken, hashRefreshToken } from '../auth.crypto';
import { googleOAuthProvider } from './googleOAuth.provider';
import { oauthService } from './oauth.service';
import { OAUTH_STATE_COOKIE_NAME } from './oauth.state';

const app = createApp();
const OAUTH_TEST_DOMAIN = '@oauth-test.pulseops.local';

function uniqueEmail(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}${OAUTH_TEST_DOMAIN}`;
}

function extractCookie(
  setCookieHeader: string[] | string | undefined,
  name: string,
): { value: string; raw: string } {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const raw = headers.find((h) => h.startsWith(`${name}=`));
  if (!raw) {
    throw new Error(`Cookie ${name} not found`);
  }
  const value = raw.slice(`${name}=`.length).split(';')[0] ?? '';
  return { value, raw };
}

describe('Google OAuth 2.0 Integration & Security Tests', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await assertConnectedToTestDatabase(prisma);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma);
    await prisma.user.deleteMany({
      where: { email: { endsWith: OAUTH_TEST_DOMAIN } },
    });
    await prisma.$disconnect();
  });

  it('initiates Google OAuth with valid state, PKCE S256, scopes, and fixed redirect URI', async () => {
    const res = await request(app).get('/api/v1/auth/google');

    expect(res.status).toBe(302);
    const location = res.headers.location as string;
    const authUrl = new URL(location);

    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('client_id')).toBe(env.GOOGLE_CLIENT_ID);
    expect(authUrl.searchParams.get('redirect_uri')).toBe(env.GOOGLE_CALLBACK_URL);
    expect(authUrl.searchParams.get('response_type')).toBe('code');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('code_challenge')).toBeTruthy();

    const scopes = (authUrl.searchParams.get('scope') ?? '').split(' ');
    expect(scopes).toEqual(expect.arrayContaining(['openid', 'email', 'profile']));

    const stateParam = authUrl.searchParams.get('state');
    expect(stateParam).toBeTruthy();

    const stateCookie = extractCookie(res.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);
    expect(stateCookie.raw).toContain('HttpOnly');
    expect(stateCookie.raw).toContain('Path=/api/v1/auth/google');
  });

  it('rejects missing, mismatched, expired, and reused OAuth state', async () => {
    // 1. Missing state
    const missingRes = await request(app).get('/api/v1/auth/google/callback?code=abc');
    expect(missingRes.status).toBe(302);
    expect(missingRes.headers.location).toContain('oauth_error=OAUTH_STATE_MISSING');

    // 2. Mismatched state
    const initRes = await request(app).get('/api/v1/auth/google');
    const stateCookie = extractCookie(initRes.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);
    const mismatchRes = await request(app)
      .get('/api/v1/auth/google/callback?code=abc&state=tampered-state')
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${stateCookie.value}`);
    expect(mismatchRes.status).toBe(302);
    expect(mismatchRes.headers.location).toContain('oauth_error=OAUTH_STATE_MISMATCH');

    // 3. Expired state cookie
    const expiredCookie = jwt.sign(
      {
        state: 'some-state',
        codeVerifier: 'verifier',
        flow: 'login',
        jti: crypto.randomUUID(),
        type: 'oauth_state',
      },
      env.JWT_SECRET,
      { expiresIn: -10, algorithm: 'HS256' },
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/google/callback?code=abc&state=some-state')
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${expiredCookie}`);
    expect(expiredRes.status).toBe(302);
    expect(expiredRes.headers.location).toContain('oauth_error=OAUTH_STATE_EXPIRED');

    // 4. Reused state (same cookie + state replayed twice)
    const init2 = await request(app).get('/api/v1/auth/google');
    const init2State = new URL(init2.headers.location as string).searchParams.get('state')!;
    const init2Cookie = extractCookie(init2.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    vi.spyOn(googleOAuthProvider, 'exchangeAndVerifyCode').mockResolvedValue({
      provider: 'google',
      providerAccountId: `sub-replay-${crypto.randomUUID()}`,
      email: uniqueEmail('replay'),
      emailVerified: true,
      name: 'Replay User',
    });

    const firstUse = await request(app)
      .get(`/api/v1/auth/google/callback?code=valid-code&state=${encodeURIComponent(init2State)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${init2Cookie.value}`);
    expect(firstUse.status).toBe(302);
    expect(firstUse.headers.location).toBe(`${env.FRONTEND_URL}/auth/callback`);

    const secondUse = await request(app)
      .get(`/api/v1/auth/google/callback?code=valid-code&state=${encodeURIComponent(init2State)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${init2Cookie.value}`);
    expect(secondUse.status).toBe(302);
    expect(secondUse.headers.location).toContain('oauth_error=OAUTH_STATE_REUSED');
  });

  it('handles Google user cancellation safely', async () => {
    const res = await request(app).get('/api/v1/auth/google/callback?error=access_denied');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${env.FRONTEND_URL}/login?oauth_error=OAUTH_CANCELLED`);
  });

  it('validates Google ID token signature, audience, expiry, and email_verified', async () => {
    // Missing ID token
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
      tokens: {},
      res: null,
    } as never);
    await expect(
      googleOAuthProvider.exchangeAndVerifyCode({
        code: 'c',
        codeVerifier: 'v',
        redirectUri: env.GOOGLE_CALLBACK_URL,
      }),
    ).rejects.toMatchObject({ code: 'OAUTH_ID_TOKEN_MISSING' });

    // Invalid signature / expired token (verifyIdToken rejects)
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
      tokens: { id_token: 'bad.jwt.token' },
      res: null,
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockRejectedValueOnce(
      new Error('Token used too late or invalid signature') as never,
    );
    await expect(
      googleOAuthProvider.exchangeAndVerifyCode({
        code: 'c',
        codeVerifier: 'v',
        redirectUri: env.GOOGLE_CALLBACK_URL,
      }),
    ).rejects.toMatchObject({ code: 'OAUTH_ID_TOKEN_INVALID' });

    // Wrong audience
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
      tokens: { id_token: 'wrong.aud.token' },
      res: null,
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: 'another-client-id.apps.googleusercontent.com',
        sub: '12345',
        email: 'user@example.com',
        email_verified: true,
      }),
    } as never);
    await expect(
      googleOAuthProvider.exchangeAndVerifyCode({
        code: 'c',
        codeVerifier: 'v',
        redirectUri: env.GOOGLE_CALLBACK_URL,
      }),
    ).rejects.toMatchObject({ code: 'OAUTH_ID_TOKEN_INVALID' });

    // Unverified email
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
      tokens: { id_token: 'unverified.email.token' },
      res: null,
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: '12345',
        email: 'user@example.com',
        email_verified: false,
      }),
    } as never);
    await expect(
      googleOAuthProvider.exchangeAndVerifyCode({
        code: 'c',
        codeVerifier: 'v',
        redirectUri: env.GOOGLE_CALLBACK_URL,
      }),
    ).rejects.toMatchObject({ code: 'OAUTH_EMAIL_NOT_VERIFIED' });
  });

  it('creates new user + OAuthAccount, sets HttpOnly refresh cookie, and logs in existing OAuth user', async () => {
    const email = uniqueEmail('new-google');
    const googleSub = `google-sub-${crypto.randomUUID()}`;

    vi.spyOn(googleOAuthProvider, 'exchangeAndVerifyCode').mockResolvedValue({
      provider: 'google',
      providerAccountId: googleSub,
      email,
      emailVerified: true,
      name: 'Google New User',
    });

    // First login: creates User + OAuthAccount + UserSession
    const init1 = await request(app).get('/api/v1/auth/google');
    const state1 = new URL(init1.headers.location as string).searchParams.get('state')!;
    const cookie1 = extractCookie(init1.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    const cb1 = await request(app)
      .get(`/api/v1/auth/google/callback?code=code1&state=${encodeURIComponent(state1)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${cookie1.value}`);

    expect(cb1.status).toBe(302);
    expect(cb1.headers.location).toBe(`${env.FRONTEND_URL}/auth/callback`);

    const refreshCookie = extractCookie(cb1.headers['set-cookie'], env.REFRESH_COOKIE_NAME);
    expect(refreshCookie.raw).toContain('HttpOnly');
    expect(refreshCookie.raw).toContain('Path=/api/v1/auth');

    const dbUser = await prisma.user.findUnique({
      where: { email },
      include: { oauthAccounts: true, sessions: true },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.passwordHash).toBeNull();
    expect(dbUser?.emailVerified).toBe(true);
    expect(dbUser?.oauthAccounts).toHaveLength(1);
    expect(dbUser?.oauthAccounts[0]?.providerAccountId).toBe(googleSub);
    expect(dbUser?.sessions).toHaveLength(1);
    expect(dbUser?.sessions[0]?.refreshTokenHash).toBe(hashRefreshToken(refreshCookie.value));

    // Second login with same Google sub: authenticates existing user without creating duplicate
    const init2 = await request(app).get('/api/v1/auth/google');
    const state2 = new URL(init2.headers.location as string).searchParams.get('state')!;
    const cookie2 = extractCookie(init2.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    const cb2 = await request(app)
      .get(`/api/v1/auth/google/callback?code=code2&state=${encodeURIComponent(state2)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${cookie2.value}`);
    expect(cb2.status).toBe(302);

    const updatedUser = await prisma.user.findUnique({
      where: { email },
      include: { oauthAccounts: true, sessions: true },
    });
    expect(updatedUser?.oauthAccounts).toHaveLength(1);
    expect(updatedUser?.sessions).toHaveLength(2);
  });

  it('does not auto-link Google identity to an existing email/password account', async () => {
    const email = uniqueEmail('existing-pw');
    const existingUser = await prisma.user.create({
      data: {
        name: 'Password Owner',
        email,
        passwordHash: 'hashed-password-placeholder',
        emailVerified: true,
      },
    });

    vi.spyOn(googleOAuthProvider, 'exchangeAndVerifyCode').mockResolvedValue({
      provider: 'google',
      providerAccountId: `sub-unlinked-${crypto.randomUUID()}`,
      email,
      emailVerified: true,
      name: 'Attacker Or Unlinked',
    });

    const init = await request(app).get('/api/v1/auth/google');
    const state = new URL(init.headers.location as string).searchParams.get('state')!;
    const cookie = extractCookie(init.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    const cb = await request(app)
      .get(`/api/v1/auth/google/callback?code=code1&state=${encodeURIComponent(state)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${cookie.value}`);

    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe(
      `${env.FRONTEND_URL}/login?oauth_error=OAUTH_ACCOUNT_LINK_REQUIRED`,
    );

    const oauthCount = await prisma.oAuthAccount.count({ where: { userId: existingUser.id } });
    const sessionCount = await prisma.userSession.count({ where: { userId: existingUser.id } });
    expect(oauthCount).toBe(0);
    expect(sessionCount).toBe(0);
  });

  it('handles concurrent Google OAuth account creation races without duplicates', async () => {
    const email = uniqueEmail('race');
    const googleSub = `sub-race-${crypto.randomUUID()}`;

    vi.spyOn(googleOAuthProvider, 'exchangeAndVerifyCode').mockResolvedValue({
      provider: 'google',
      providerAccountId: googleSub,
      email,
      emailVerified: true,
      name: 'Race User',
    });

    const { authorizationUrl: urlA, stateCookieToken: cookieA } =
      await oauthService.initiateGoogleLogin();
    const { authorizationUrl: urlB, stateCookieToken: cookieB } =
      await oauthService.initiateGoogleLogin();

    const stateA = new URL(urlA).searchParams.get('state')!;
    const stateB = new URL(urlB).searchParams.get('state')!;

    const [resA, resB] = await Promise.all([
      oauthService.handleGoogleLoginCallback({ code: 'c1', state: stateA }, cookieA),
      oauthService.handleGoogleLoginCallback({ code: 'c2', state: stateB }, cookieB),
    ]);

    expect(resA.user.id).toBe(resB.user.id);
    const users = await prisma.user.findMany({ where: { email } });
    const oauthAccounts = await prisma.oAuthAccount.findMany({
      where: { provider: 'google', providerAccountId: googleSub },
    });
    expect(users).toHaveLength(1);
    expect(oauthAccounts).toHaveLength(1);
  });

  it('requires authentication for explicit Google linking and rejects linking identity owned by another user', async () => {
    const unauthRes = await request(app).get('/api/v1/auth/google/link');
    expect(unauthRes.status).toBe(401);

    const user1 = await prisma.user.create({
      data: {
        name: 'User One',
        emailVerified: true,
        email: uniqueEmail('link1'),
        passwordHash: 'pw1',
      },
    });
    const user2 = await prisma.user.create({
      data: {
        name: 'User Two',
        emailVerified: true,
        email: uniqueEmail('link2'),
        passwordHash: 'pw2',
      },
    });

    const googleSub = `sub-link-${crypto.randomUUID()}`;
    vi.spyOn(googleOAuthProvider, 'exchangeAndVerifyCode').mockResolvedValue({
      provider: 'google',
      providerAccountId: googleSub,
      email: uniqueEmail('google-alias'),
      emailVerified: true,
      name: 'Google Alias',
    });

    const { oauthService } = await import('./oauth.service');
    await expect(oauthService.initiateGoogleLink(user1.id)).rejects.toMatchObject({
      code: 'REAUTH',
    });
    await prisma.userSession.createMany({
      data: [user1, user2].map((u) => ({
        userId: u.id,
        sessionFamilyId: u.id,
        refreshTokenHash: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 60000),
      })),
    });
    // User 1 links Google account explicitly
    const linkInit1 = await request(app)
      .get('/api/v1/auth/google/link')
      .set('Authorization', `Bearer ${generateAccessToken(user1.id, user1.id)}`)
      .set('Accept', 'application/json');

    expect(linkInit1.status).toBe(200);
    const linkState1 = new URL(linkInit1.body.data.authorizationUrl as string).searchParams.get(
      'state',
    )!;
    const linkCookie1 = extractCookie(linkInit1.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    const linkCb1 = await request(app)
      .get(`/api/v1/auth/google/link/callback?code=c1&state=${encodeURIComponent(linkState1)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${linkCookie1.value}`);

    expect(linkCb1.status).toBe(200);
    expect(linkCb1.body.data).toEqual({
      linked: true,
      alreadyLinked: false,
      provider: 'google',
    });

    // User 1's email must not be overwritten
    const refreshedUser1 = await prisma.user.findUnique({ where: { id: user1.id } });
    expect(refreshedUser1?.email).toBe(user1.email);

    // User 2 attempting to link the same Google sub must be rejected with 409
    const linkInit2 = await request(app)
      .get('/api/v1/auth/google/link')
      .set('Authorization', `Bearer ${generateAccessToken(user2.id, user2.id)}`)
      .set('Accept', 'application/json');
    const linkState2 = new URL(linkInit2.body.data.authorizationUrl as string).searchParams.get(
      'state',
    )!;
    const linkCookie2 = extractCookie(linkInit2.headers['set-cookie'], OAUTH_STATE_COOKIE_NAME);

    const linkCb2 = await request(app)
      .get(`/api/v1/auth/google/link/callback?code=c2&state=${encodeURIComponent(linkState2)}`)
      .set('Cookie', `${OAUTH_STATE_COOKIE_NAME}=${linkCookie2.value}`);

    expect(linkCb2.status).toBe(409);
    expect(linkCb2.body.error.code).toBe('OAUTH_IDENTITY_LINKED_TO_OTHER_USER');
  });
});
