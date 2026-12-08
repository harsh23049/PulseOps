import type { EnvironmentType } from '@prisma/client';

export interface ApiKeyMetadataDto {
  id: string;
  environmentId: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeyMetadataDto;
  rawKey: string;
}

export interface VerifiedProjectApiKeyContext {
  apiKeyId: string;
  environmentId: string;
  environmentType: EnvironmentType;
  projectId: string;
  workspaceId: string;
}
