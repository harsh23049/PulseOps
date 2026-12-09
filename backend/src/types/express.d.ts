import type { WorkspaceRole } from '@prisma/client';
import type { VerifiedProjectApiKeyContext } from '../modules/api-keys/api-keys.types';
import type { AuthenticatedUser } from '../modules/auth/auth.types';

export interface WorkspaceContext {
  workspaceId: string;
  role: WorkspaceRole;
  memberId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      workspaceContext?: WorkspaceContext;
      apiKeyContext?: VerifiedProjectApiKeyContext;
    }
  }
}

export {};
