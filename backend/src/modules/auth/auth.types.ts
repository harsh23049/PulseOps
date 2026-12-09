export interface SafeUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthenticatedUser {
  id: string;
}

export interface AccessTokenPayload {
  sub: string;
  type: 'access';
  sid?: string;
  iat?: number;
  exp?: number;
}

export interface AuthResult {
  user: SafeUser;
  accessToken: string;
  refreshToken: string;
}
