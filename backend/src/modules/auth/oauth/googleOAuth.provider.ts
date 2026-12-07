import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { env } from '../../../config/env';
import { AppError } from '../../../utils/AppError';
import type { VerifiedGoogleIdentity } from './oauth.types';

const GOOGLE_ALLOWED_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const GOOGLE_SCOPES = ['openid', 'email', 'profile'];

function createOAuthClient(redirectUri: string): OAuth2Client {
  if (!env.IS_GOOGLE_OAUTH_CONFIGURED || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new AppError('Google OAuth is not configured', 503, 'OAUTH_NOT_CONFIGURED');
  }

  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri,
  });
}

export const googleOAuthProvider = {
  ensureConfigured(): void {
    if (!env.IS_GOOGLE_OAUTH_CONFIGURED || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      throw new AppError('Google OAuth is not configured', 503, 'OAUTH_NOT_CONFIGURED');
    }
  },

  getAuthorizationUrl(params: {
    state: string;
    codeChallenge: string;
    redirectUri: string;
  }): string {
    const client = createOAuthClient(params.redirectUri);

    return client.generateAuthUrl({
      access_type: 'online',
      scope: GOOGLE_SCOPES,
      response_type: 'code',
      state: params.state,
      code_challenge: params.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      redirect_uri: params.redirectUri,
      prompt: 'select_account',
    });
  },

  async exchangeAndVerifyCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<VerifiedGoogleIdentity> {
    const client = createOAuthClient(params.redirectUri);

    let idToken: string | null | undefined;
    try {
      const tokenResponse = await client.getToken({
        code: params.code,
        codeVerifier: params.codeVerifier,
        redirect_uri: params.redirectUri,
      });
      idToken = tokenResponse.tokens.id_token;
    } catch {
      throw new AppError(
        'Failed to exchange Google authorization code',
        401,
        'OAUTH_TOKEN_EXCHANGE_FAILED',
      );
    }

    if (!idToken) {
      throw new AppError('Google ID token was not returned', 401, 'OAUTH_ID_TOKEN_MISSING');
    }

    let payload;
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      throw new AppError('Google ID token verification failed', 401, 'OAUTH_ID_TOKEN_INVALID');
    }

    if (!payload) {
      throw new AppError('Google ID token payload is empty', 401, 'OAUTH_ID_TOKEN_INVALID');
    }

    if (!payload.iss || !GOOGLE_ALLOWED_ISSUERS.has(payload.iss)) {
      throw new AppError('Invalid Google ID token issuer', 401, 'OAUTH_ID_TOKEN_INVALID');
    }

    if (payload.aud !== env.GOOGLE_CLIENT_ID) {
      throw new AppError('Invalid Google ID token audience', 401, 'OAUTH_ID_TOKEN_INVALID');
    }

    if (!payload.sub) {
      throw new AppError('Google subject identifier is missing', 401, 'OAUTH_ID_TOKEN_INVALID');
    }

    if (!payload.email) {
      throw new AppError('Google email is missing', 401, 'OAUTH_EMAIL_MISSING');
    }

    if (payload.email_verified !== true) {
      throw new AppError('Google email address is not verified', 403, 'OAUTH_EMAIL_NOT_VERIFIED');
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    const displayName = payload.name?.trim() || normalizedEmail.split('@')[0] || 'PulseOps User';

    return {
      provider: 'google',
      providerAccountId: payload.sub,
      email: normalizedEmail,
      emailVerified: true,
      name: displayName.slice(0, 120),
    };
  },
};
