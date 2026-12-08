import crypto from 'node:crypto';
import { AppError } from '../../utils/AppError';
import { apiKeysRepository } from './api-keys.repository';
import type {
  ApiKeyMetadataDto,
  CreateApiKeyResult,
  VerifiedProjectApiKeyContext,
} from './api-keys.types';

const API_KEY_PREFIX = 'po_live_';

function generateRawApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const randomSecret = crypto.randomBytes(32).toString('base64url');
  const rawKey = `${API_KEY_PREFIX}${randomSecret}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  return { rawKey, keyPrefix, keyHash };
}

async function requireActiveEnvironment(params: {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}) {
  const envRecord = await apiKeysRepository.findEnvironmentInProjectWorkspace(params);
  if (!envRecord) {
    throw new AppError('Environment not found', 404, 'ENVIRONMENT_NOT_FOUND');
  }
  if (envRecord.project.workspace.archivedAt !== null) {
    throw new AppError('Workspace has been archived', 403, 'WORKSPACE_ARCHIVED');
  }
  if (envRecord.project.archivedAt !== null) {
    throw new AppError('Project has been archived', 403, 'PROJECT_ARCHIVED');
  }
  return envRecord;
}

export const apiKeysService = {
  async listKeys(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
  }): Promise<ApiKeyMetadataDto[]> {
    await requireActiveEnvironment(params);
    return apiKeysRepository.listKeysForEnvironment(params.environmentId);
  },

  async createKey(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    name: string;
    expiresInDays?: number;
  }): Promise<CreateApiKeyResult> {
    await requireActiveEnvironment(params);

    const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
    const expiresAt = params.expiresInDays
      ? new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const apiKey = await apiKeysRepository.createKey({
      environmentId: params.environmentId,
      name: params.name.trim(),
      keyPrefix,
      keyHash,
      expiresAt,
    });

    return { apiKey, rawKey };
  },

  async revokeKey(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    keyId: string;
  }): Promise<ApiKeyMetadataDto> {
    await requireActiveEnvironment(params);

    const existing = await apiKeysRepository.findKeyInEnvironment(
      params.environmentId,
      params.keyId,
    );
    if (!existing) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    if (existing.revokedAt !== null) {
      return existing;
    }

    return apiKeysRepository.revokeKey(existing.id, new Date());
  },

  async rotateKey(params: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    keyId: string;
    name?: string;
    expiresInDays?: number;
  }): Promise<CreateApiKeyResult> {
    await requireActiveEnvironment(params);

    const existing = await apiKeysRepository.findKeyInEnvironment(
      params.environmentId,
      params.keyId,
    );
    if (!existing) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
    const now = new Date();
    const expiresAt = params.expiresInDays
      ? new Date(now.getTime() + params.expiresInDays * 24 * 60 * 60 * 1000)
      : existing.expiresAt;

    const apiKey = await apiKeysRepository.rotateKeyTransactional({
      oldKeyId: existing.id,
      environmentId: params.environmentId,
      newName: params.name?.trim() || `${existing.name} (rotated)`.slice(0, 100),
      newKeyPrefix: keyPrefix,
      newKeyHash: keyHash,
      newExpiresAt: expiresAt,
      now,
    });

    return { apiKey, rawKey };
  },

  async verifyProjectApiKey(rawKey: string): Promise<VerifiedProjectApiKeyContext> {
    if (!rawKey.startsWith(API_KEY_PREFIX)) {
      throw new AppError('Invalid project API key format', 401, 'INVALID_API_KEY');
    }

    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const record = await apiKeysRepository.findByKeyHashWithContext(keyHash);

    if (!record) {
      throw new AppError('Invalid project API key', 401, 'INVALID_API_KEY');
    }

    if (record.revokedAt !== null) {
      throw new AppError('Project API key has been revoked', 401, 'API_KEY_REVOKED');
    }

    if (record.expiresAt !== null && record.expiresAt <= new Date()) {
      throw new AppError('Project API key has expired', 401, 'API_KEY_EXPIRED');
    }

    if (record.environment.project.workspace.archivedAt !== null) {
      throw new AppError('Workspace has been archived', 403, 'WORKSPACE_ARCHIVED');
    }

    if (record.environment.project.archivedAt !== null) {
      throw new AppError('Project has been archived', 403, 'PROJECT_ARCHIVED');
    }

    return {
      apiKeyId: record.id,
      environmentId: record.environmentId,
      environmentType: record.environment.type,
      projectId: record.environment.projectId,
      workspaceId: record.environment.project.workspaceId,
    };
  },
};
