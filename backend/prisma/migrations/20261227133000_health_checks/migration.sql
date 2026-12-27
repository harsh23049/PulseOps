-- CreateEnum
CREATE TYPE "CheckState" AS ENUM ('UNKNOWN', 'UP', 'DEGRADED', 'DOWN', 'BLOCKED', 'DISABLED');

-- CreateEnum
CREATE TYPE "CheckFailure" AS ENUM ('STATUS', 'DNS', 'CONNECTION', 'TLS', 'TIMEOUT', 'POLICY', 'RESPONSE_LIMIT');

-- CreateEnum
CREATE TYPE "CheckMethod" AS ENUM ('GET', 'HEAD');

-- AlterEnum
ALTER TYPE "IncidentSource" ADD VALUE 'HEALTH_CHECK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "IncidentEventType" ADD VALUE 'CHECK_CHANGED';
ALTER TYPE "IncidentEventType" ADD VALUE 'CHECK_DISABLED';
ALTER TYPE "IncidentEventType" ADD VALUE 'CHECK_ARCHIVED';

-- AlterTable
ALTER TABLE "incidents" ADD COLUMN     "healthCheckId" UUID,
ADD COLUMN     "healthTriggerId" UUID,
ALTER COLUMN "ruleId" DROP NOT NULL,
ALTER COLUMN "triggerId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "incident_events" ADD COLUMN     "resultId" UUID;

-- CreateTable
CREATE TABLE "health_checks" (
    "id" UUID NOT NULL,
    "environmentId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "url" VARCHAR(2048) NOT NULL,
    "method" "CheckMethod" NOT NULL,
    "expectedStatus" INTEGER NOT NULL,
    "timeoutMs" INTEGER NOT NULL,
    "intervalSeconds" INTEGER NOT NULL,
    "failureCount" INTEGER NOT NULL,
    "recoveryCount" INTEGER NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "cooldownSeconds" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "state" "CheckState" NOT NULL DEFAULT 'UNKNOWN',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "successes" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lastCheckedAt" TIMESTAMPTZ(3),
    "nextCheckAt" TIMESTAMPTZ(3),
    "notifyAfter" TIMESTAMPTZ(3),
    "leaseId" UUID,
    "leaseUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "health_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_check_results" (
    "id" UUID NOT NULL,
    "checkId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "executedAt" TIMESTAMPTZ(3) NOT NULL,
    "latencyMs" DOUBLE PRECISION,
    "status" INTEGER,
    "success" BOOLEAN NOT NULL,
    "failure" "CheckFailure",
    "state" "CheckState" NOT NULL,
    "transition" "AlertEventType",
    "notificationSuppressed" BOOLEAN NOT NULL,
    "intervalSeconds" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "expectedStatus" INTEGER NOT NULL,

    CONSTRAINT "health_check_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "health_checks_environmentId_archivedAt_idx" ON "health_checks"("environmentId", "archivedAt");

-- CreateIndex
CREATE INDEX "health_checks_nextCheckAt_id_idx" ON "health_checks"("nextCheckAt", "id");

-- CreateIndex
CREATE INDEX "health_checks_leaseUntil_idx" ON "health_checks"("leaseUntil");

-- CreateIndex
CREATE INDEX "health_check_results_checkId_executedAt_idx" ON "health_check_results"("checkId", "executedAt");

-- CreateIndex
CREATE UNIQUE INDEX "health_check_results_checkId_version_scheduledAt_key" ON "health_check_results"("checkId", "version", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "health_check_results_id_checkId_key" ON "health_check_results"("id", "checkId");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_healthTriggerId_key" ON "incidents"("healthTriggerId");

-- CreateIndex
CREATE INDEX "incidents_healthCheckId_detectedAt_idx" ON "incidents"("healthCheckId", "detectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "incident_events_resultId_key" ON "incident_events"("resultId");

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_healthCheckId_fkey" FOREIGN KEY ("healthCheckId") REFERENCES "health_checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_healthTriggerId_fkey" FOREIGN KEY ("healthTriggerId") REFERENCES "health_check_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "health_check_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_checks" ADD CONSTRAINT "health_checks_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "project_environments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_check_results" ADD CONSTRAINT "health_check_results_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "health_checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Existing rows retain their original alert links. Never accept mixed evidence.
ALTER TABLE incidents ADD CONSTRAINT incident_source_check CHECK (
 (source::text='ALERT_RULE' AND "ruleId" IS NOT NULL AND "triggerId" IS NOT NULL AND "healthCheckId" IS NULL AND "healthTriggerId" IS NULL)
 OR (source::text='HEALTH_CHECK' AND "ruleId" IS NULL AND "triggerId" IS NULL AND "healthCheckId" IS NOT NULL AND "healthTriggerId" IS NOT NULL)
);
ALTER TABLE incident_events ADD CONSTRAINT single_evidence CHECK ("resultId" IS NULL OR "alertEventId" IS NULL);
CREATE UNIQUE INDEX incidents_active_check ON incidents ("healthCheckId") WHERE status <> 'RESOLVED';
CREATE UNIQUE INDEX "alert_events_id_ruleId_key" ON alert_events (id,"ruleId");
ALTER TABLE incidents ADD CONSTRAINT incident_alert_pair FOREIGN KEY ("triggerId","ruleId") REFERENCES alert_events(id,"ruleId") ON DELETE CASCADE;
ALTER TABLE incidents ADD CONSTRAINT incident_check_pair FOREIGN KEY ("healthTriggerId","healthCheckId") REFERENCES health_check_results(id,"checkId");
