import type { SafeUser } from '../auth.types';

export type OAuthFlowType = 'login' | 'link';

export interface VerifiedGoogleIdentity {
  provider: 'google';
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  flow: OAuthFlowType;
  userId?: string;
  session?: string;
}

export interface OAuthLoginResult {
  user: SafeUser;
  accessToken: string;
  refreshToken: string;
}

export interface OAuthLinkResult {
  linked: true;
  alreadyLinked: boolean;
  provider: 'google';
}
