-- CreateEnum
CREATE TYPE "AlertMetric" AS ENUM ('ERROR_RATE', 'P95_LATENCY', 'P99_LATENCY', 'AVG_LATENCY', 'ERROR_COUNT', 'REQUEST_COUNT');

-- CreateEnum
CREATE TYPE "AlertOperator" AS ENUM ('GT', 'GTE', 'LT', 'LTE');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlertState" AS ENUM ('NORMAL', 'PENDING', 'FIRING', 'INSUFFICIENT_DATA');

-- CreateEnum
CREATE TYPE "AlertOutcome" AS ENUM ('BREACH', 'HEALTHY', 'INSUFFICIENT_DATA');

-- CreateEnum
CREATE TYPE "AlertEventType" AS ENUM ('BREACH', 'RECOVERY');

-- CreateTable
CREATE TABLE "alert_rules" (
    "id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "metric" "AlertMetric" NOT NULL,
    "operator" "AlertOperator" NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "windowSeconds" INTEGER NOT NULL,
    "frequencySeconds" INTEGER NOT NULL,
    "minSamples" INTEGER NOT NULL,
    "breachCount" INTEGER NOT NULL,
    "recoveryCount" INTEGER NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "cooldownSeconds" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" "AlertState" NOT NULL DEFAULT 'NORMAL',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "breaches" INTEGER NOT NULL DEFAULT 0,
    "recoveries" INTEGER NOT NULL DEFAULT 0,
    "lastValue" DOUBLE PRECISION,
    "lastEvaluatedAt" TIMESTAMPTZ(3),
    "nextEvaluationAt" TIMESTAMPTZ(3),
    "notifyAfter" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "alert_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_evaluations" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "samples" INTEGER NOT NULL,
    "value" DOUBLE PRECISION,
    "metric" "AlertMetric" NOT NULL,
    "operator" "AlertOperator" NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "outcome" "AlertOutcome" NOT NULL,
    "state" "AlertState" NOT NULL,
    "active" BOOLEAN NOT NULL,

    CONSTRAINT "alert_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_events" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "evaluationId" UUID NOT NULL,
    "type" "AlertEventType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "notificationSuppressed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alert_rules_enabled_nextEvaluationAt_id_idx" ON "alert_rules"("enabled", "nextEvaluationAt", "id");

-- CreateIndex
CREATE INDEX "alert_rules_environment_id_archivedAt_createdAt_idx" ON "alert_rules"("environment_id", "archivedAt", "createdAt");

-- CreateIndex
CREATE INDEX "alert_evaluations_ruleId_scheduledAt_idx" ON "alert_evaluations"("ruleId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "alert_evaluations_ruleId_version_scheduledAt_key" ON "alert_evaluations"("ruleId", "version", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "alert_events_evaluationId_key" ON "alert_events"("evaluationId");

-- CreateIndex
CREATE INDEX "alert_events_ruleId_scheduledAt_idx" ON "alert_events"("ruleId", "scheduledAt");

-- AddForeignKey
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "project_environments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_evaluations" ADD CONSTRAINT "alert_evaluations_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "alert_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "alert_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "alert_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
