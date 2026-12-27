-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IncidentSource" AS ENUM ('ALERT_RULE');

-- CreateEnum
CREATE TYPE "IncidentEventType" AS ENUM ('CREATED', 'BREACH', 'REBREACH', 'RECOVERY', 'ACKNOWLEDGED', 'ASSIGNED', 'SEVERITY_CHANGED', 'COMMENTED', 'RESOLVED', 'RULE_DISABLED', 'RULE_ARCHIVED', 'RULE_CHANGED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'INCIDENT';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "incidentEventId" UUID,
ADD COLUMN     "recipientMemberId" UUID;

-- CreateTable
CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "triggerId" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "source" "IncidentSource" NOT NULL DEFAULT 'ALERT_RULE',
    "severity" "IncidentSeverity" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "assigneeId" UUID,
    "detectedAt" TIMESTAMPTZ(3) NOT NULL,
    "conditionActive" BOOLEAN NOT NULL DEFAULT true,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedById" UUID,
    "recoveredAt" TIMESTAMPTZ(3),
    "resolvedAt" TIMESTAMPTZ(3),
    "resolvedById" UUID,
    "resolutionNotes" VARCHAR(2000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_events" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "incidentId" UUID NOT NULL,
    "type" "IncidentEventType" NOT NULL,
    "actorId" UUID,
    "actorName" VARCHAR(120),
    "alertEventId" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_comments" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "authorId" UUID,
    "authorName" VARCHAR(120) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "incidents_triggerId_key" ON "incidents"("triggerId");

-- CreateIndex
CREATE INDEX "incidents_ruleId_detectedAt_idx" ON "incidents"("ruleId", "detectedAt");

-- CreateIndex
CREATE INDEX "incidents_status_severity_detectedAt_idx" ON "incidents"("status", "severity", "detectedAt");

-- CreateIndex
CREATE INDEX "incidents_assigneeId_detectedAt_idx" ON "incidents"("assigneeId", "detectedAt");

-- CreateIndex
CREATE INDEX "incidents_detectedAt_id_idx" ON "incidents"("detectedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "incident_events_sequence_key" ON "incident_events"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "incident_events_alertEventId_key" ON "incident_events"("alertEventId");

-- CreateIndex
CREATE INDEX "incident_events_incidentId_sequence_idx" ON "incident_events"("incidentId", "sequence");

-- CreateIndex
CREATE INDEX "incident_comments_incidentId_createdAt_id_idx" ON "incident_comments"("incidentId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "notifications_recipientMemberId_idx" ON "notifications"("recipientMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_incidentEventId_user_id_key" ON "notifications"("incidentEventId", "user_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_incidentEventId_fkey" FOREIGN KEY ("incidentEventId") REFERENCES "incident_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipientMemberId_fkey" FOREIGN KEY ("recipientMemberId") REFERENCES "workspace_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "alert_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_triggerId_fkey" FOREIGN KEY ("triggerId") REFERENCES "alert_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "workspace_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_alertEventId_fkey" FOREIGN KEY ("alertEventId") REFERENCES "alert_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_comments" ADD CONSTRAINT "incident_comments_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_comments" ADD CONSTRAINT "incident_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Preserve resolved history while serializing active episodes per source.
CREATE UNIQUE INDEX "incidents_active_rule" ON "incidents" ("ruleId") WHERE "status" <> 'RESOLVED';
ALTER TABLE "incidents" ADD CONSTRAINT "incident_resolution_check" CHECK (("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL));
