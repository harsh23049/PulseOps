import type { NextFunction, Request, Response } from 'express';
import { apiKeysRepository } from '../modules/api-keys/api-keys.repository';
import { apiKeysService } from '../modules/api-keys/api-keys.service';
import { AppError } from '../utils/AppError';

export async function authenticateApiKey(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new AppError('Missing project API key', 401, 'MISSING_API_KEY'));
      return;
    }

    const rawKey = authHeader.slice('Bearer '.length).trim();
    if (!rawKey) {
      next(new AppError('Missing project API key', 401, 'MISSING_API_KEY'));
      return;
    }

    const context = await apiKeysService.verifyProjectApiKey(rawKey);
    req.apiKeyContext = context;

    // Best-effort non-blocking lastUsedAt update; never delay or fail telemetry ingestion.
    void apiKeysRepository.touchLastUsedAt(context.apiKeyId, new Date()).catch(() => undefined);

    next();
  } catch (err) {
    next(err);
  }
}
