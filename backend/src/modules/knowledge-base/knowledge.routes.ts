import { env } from '../../config/env';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateSession } from '../../middleware/authenticate';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import { createAuthRateLimiter } from '../../middleware/rateLimiters';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/AppError';
import * as service from './knowledge.service';
const router = Router({ mergeParams: true });
const manage = [
  authorizeWorkspace('knowledge:manage'),
  ((_req, _res, next) =>
    env.KNOWLEDGE_SECRET
      ? next()
      : next(
          new AppError('Knowledge service is not configured', 503, 'KNOWLEDGE_DISABLED'),
        )) satisfies RequestHandler,
  createAuthRateLimiter({
    message: 'Workspace processing quota reached',
    byWorkspace: true,
    limit: 60,
    windowMs: 60000,
  }),
  createAuthRateLimiter({ message: 'Too many knowledge changes', limit: 20, windowMs: 60000 }),
];
const search = createAuthRateLimiter({ message: 'Too many searches', limit: 40, windowMs: 60000 });
const parse = multer({
  preservePath: true,
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 2097152, fields: 4, fieldSize: 1024, parts: 6 },
}).single('file');
let inFlight = 0;
const capacity: RequestHandler = (_req, res, next) => {
  if (inFlight >= 8) return next(new AppError('Upload capacity reached', 503, 'UPLOAD_BUSY'));
  inFlight++;
  res.once('close', () => inFlight--);
  next();
};
const upload: RequestHandler = (req, res, next) =>
  parse(req, res, (e) =>
    e
      ? next(
          new AppError(
            'Invalid upload or file exceeds 2 MiB',
            e.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
            'UPLOAD_INVALID',
          ),
        )
      : next(),
  );
const id = z.string().uuid();
router.use(...authenticateSession, authorizeWorkspace('workspace:read'));
router.get(
  '/',
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.list(req.workspaceContext!.workspaceId, service.listQuery.parse(req.query)),
    ),
  ),
);
router.post(
  '/',
  ...manage,
  capacity,
  upload,
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.create(req.workspaceContext!.workspaceId, req.user!.id, req.body, req.file),
      202,
    ),
  ),
);
router.post(
  '/search',
  search,
  createAuthRateLimiter({
    message: 'Workspace search quota reached',
    byWorkspace: true,
    limit: 120,
    windowMs: 60000,
  }),
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.retrieve(
        req.workspaceContext!.workspaceId,
        req.user!.id,
        service.searchQuery.parse(req.body),
      ),
    ),
  ),
);
router.get(
  '/:id',
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.detail(req.workspaceContext!.workspaceId, id.parse(req.params.id)),
    ),
  ),
);
router.get(
  '/:id/chunks',
  asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.previews(
        req.workspaceContext!.workspaceId,
        id.parse(req.params.id),
        z.coerce.number().int().min(1).max(26).default(1).parse(req.query.page),
      ),
    ),
  ),
);
for (const action of ['retry', 'reindex', 'archive', 'edit'] as const) {
  const handler = asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await service.change(
        req.workspaceContext!.workspaceId,
        id.parse(req.params.id),
        action,
        req.body,
      ),
    ),
  );
  if (action === 'edit') router.patch('/:id', ...manage, handler);
  else if (action === 'archive') router.delete('/:id', ...manage, handler);
  else router.post('/:id/' + action, ...manage, handler);
}
export { router as knowledgeRouter };
