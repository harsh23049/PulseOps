import { prisma as db } from '../../../infrastructure/database/prisma';
import { Prisma } from '@prisma/client';
import { env } from '../../../config/env';
import { AppError } from '../../../utils/AppError';
import { notificationsService } from '../../notifications/notifications.service';
import { authService } from '../auth.service';
import { googleOAuthProvider } from './googleOAuth.provider';
import { oauthRepository } from './oauth.repository';
import { consumeOAuthTransaction, createOAuthTransaction } from './oauth.state';
import type { OAuthLinkResult, OAuthLoginResult, VerifiedGoogleIdentity } from './oauth.types';
import type { OAuthCallbackQuery } from './oauth.validation';

async function resolveGoogleLoginUser(identity: VerifiedGoogleIdentity) {
  // Case 1: Existing OAuth identity -> authenticate associated PulseOps user.
  const existingOAuth = await oauthRepository.findOAuthAccount(
    identity.provider,
    identity.providerAccountId,
  );
  if (existingOAuth) {
    return existingOAuth.user;
  }

  // Case 2 vs Case 3: Check if a PulseOps account already exists with this email.
  const existingEmailUser = await oauthRepository.findUserByEmail(identity.email);
  if (existingEmailUser) {
    throw new AppError(
      'An account with this email already exists. Sign in with your email and password, then link Google from your account settings.',
      409,
      'OAUTH_ACCOUNT_LINK_REQUIRED',
    );
  }

  // Case 2: New verified Google identity with unused email -> create User + OAuthAccount atomically.
  try {
    return await oauthRepository.createUserWithOAuthAccount({
      name: identity.name,
      email: identity.email,
      emailVerified: identity.emailVerified,
      provider: identity.provider,
      providerAccountId: identity.providerAccountId,
    });
  } catch (err) {
    // Case 4: Concurrent callback unique-constraint conflict -> re-read safely without auto-linking.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const racedOAuth = await oauthRepository.findOAuthAccount(
        identity.provider,
        identity.providerAccountId,
      );
      if (racedOAuth) {
        return racedOAuth.user;
      }

      const racedEmailUser = await oauthRepository.findUserByEmail(identity.email);
      if (racedEmailUser) {
        throw new AppError(
          'An account with this email already exists. Sign in with your email and password, then link Google from your account settings.',
          409,
          'OAUTH_ACCOUNT_LINK_REQUIRED',
        );
      }
    }
    throw err;
  }
}

async function recent(userId: string, session?: string) {
  if (!session) throw new AppError('Verify email and sign in again to link Google', 403, 'REAUTH');
  const first = await db.userSession.findFirst({
    where: { userId, sessionFamilyId: session, user: { emailVerified: true } },
    orderBy: { createdAt: 'asc' },
  });
  if (
    !first ||
    +first.createdAt < Date.now() - 600000 ||
    !(await db.userSession.findFirst({
      where: { userId, sessionFamilyId: session, revokedAt: null, expiresAt: { gt: new Date() } },
    }))
  )
    throw new AppError('Verify email and sign in again to link Google', 403, 'REAUTH');
}
export const oauthService = {
  async initiateGoogleLogin() {
    googleOAuthProvider.ensureConfigured();

    const { state, codeChallenge, cookieToken } = await createOAuthTransaction({ flow: 'login' });
    const authorizationUrl = googleOAuthProvider.getAuthorizationUrl({
      state,
      codeChallenge,
      redirectUri: env.GOOGLE_CALLBACK_URL,
    });

    return { authorizationUrl, stateCookieToken: cookieToken };
  },

  async handleGoogleLoginCallback(
    query: OAuthCallbackQuery,
    rawStateCookie: string | undefined,
  ): Promise<OAuthLoginResult> {
    if (query.error) {
      if (query.error === 'access_denied') {
        throw new AppError('Google sign-in was cancelled', 400, 'OAUTH_CANCELLED');
      }
      throw new AppError('Google authentication failed', 401, 'OAUTH_PROVIDER_ERROR');
    }

    const transaction = await consumeOAuthTransaction({
      rawCookieToken: rawStateCookie,
      receivedState: query.state,
      expectedFlow: 'login',
    });

    if (!query.code) {
      throw new AppError('Google authorization code is missing', 400, 'OAUTH_CODE_MISSING');
    }

    const identity = await googleOAuthProvider.exchangeAndVerifyCode({
      code: query.code,
      codeVerifier: transaction.codeVerifier,
      redirectUri: env.GOOGLE_CALLBACK_URL,
    });

    const user = await resolveGoogleLoginUser(identity);
    await notificationsService.associatePendingInvitationsForUser(user);
    return authService.createSessionForUser(user);
  },

  async initiateGoogleLink(userId: string, session?: string) {
    await recent(userId, session);
    googleOAuthProvider.ensureConfigured();

    const { state, codeChallenge, cookieToken } = await createOAuthTransaction({
      flow: 'link',
      session,
      userId,
    });
    const authorizationUrl = googleOAuthProvider.getAuthorizationUrl({
      state,
      codeChallenge,
      redirectUri: env.GOOGLE_LINK_CALLBACK_URL,
    });

    return { authorizationUrl, stateCookieToken: cookieToken };
  },

  async handleGoogleLinkCallback(
    query: OAuthCallbackQuery,
    rawStateCookie: string | undefined,
  ): Promise<OAuthLinkResult> {
    if (query.error) {
      if (query.error === 'access_denied') {
        throw new AppError('Google account linking was cancelled', 400, 'OAUTH_CANCELLED');
      }
      throw new AppError('Google account linking failed', 401, 'OAUTH_PROVIDER_ERROR');
    }

    const transaction = await consumeOAuthTransaction({
      rawCookieToken: rawStateCookie,
      receivedState: query.state,
      expectedFlow: 'link',
    });

    if (!transaction.userId) {
      throw new AppError('Authenticated user context is missing', 401, 'OAUTH_STATE_INVALID');
    }

    const authenticatedUser = await oauthRepository.findUserById(transaction.userId);
    if (!authenticatedUser) {
      throw new AppError('Authenticated user not found', 404, 'USER_NOT_FOUND');
    }

    if (!query.code) {
      throw new AppError('Google authorization code is missing', 400, 'OAUTH_CODE_MISSING');
    }

    const identity = await googleOAuthProvider.exchangeAndVerifyCode({
      code: query.code,
      codeVerifier: transaction.codeVerifier,
      redirectUri: env.GOOGLE_LINK_CALLBACK_URL,
    });

    await recent(transaction.userId, transaction.session);
    if (!identity.emailVerified)
      throw new AppError('Verified Google identity required', 403, 'EMAIL_NOT_VERIFIED');
    const existingOAuth = await oauthRepository.findOAuthAccount(
      identity.provider,
      identity.providerAccountId,
    );

    if (existingOAuth) {
      if (existingOAuth.userId !== authenticatedUser.id) {
        throw new AppError(
          'This Google account is already linked to another PulseOps user',
          409,
          'OAUTH_IDENTITY_LINKED_TO_OTHER_USER',
        );
      }

      return {
        linked: true,
        alreadyLinked: true,
        provider: 'google',
      };
    }

    try {
      await oauthRepository.createOAuthAccount({
        userId: authenticatedUser.id,
        provider: identity.provider,
        providerAccountId: identity.providerAccountId,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const racedOAuth = await oauthRepository.findOAuthAccount(
          identity.provider,
          identity.providerAccountId,
        );
        if (racedOAuth && racedOAuth.userId === authenticatedUser.id) {
          return { linked: true, alreadyLinked: true, provider: 'google' };
        }
        throw new AppError(
          'This Google account is already linked to another PulseOps user',
          409,
          'OAUTH_IDENTITY_LINKED_TO_OTHER_USER',
        );
      }
      throw err;
    }

    return {
      linked: true,
      alreadyLinked: false,
      provider: 'google',
    };
  },
};
