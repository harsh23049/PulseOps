-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "rotated_at" TIMESTAMPTZ(3);

-- Backfill rotated_at for sessions rotated under the prior implementation,
-- where both revoked_at and last_used_at were set together.
-- Ordinary logout/logout-all set revoked_at with last_used_at = NULL and remain unrotated.
UPDATE "user_sessions"
SET "rotated_at" = "last_used_at"
WHERE "revoked_at" IS NOT NULL
  AND "last_used_at" IS NOT NULL;
