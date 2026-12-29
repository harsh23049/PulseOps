-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('QUEUED', 'COLLECTING_EVIDENCE', 'ANALYZING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "investigationId" UUID;

-- CreateTable
CREATE TABLE "InvestigationSettings" (
    "workspaceId" UUID NOT NULL,
    "severities" "IncidentSeverity"[] DEFAULT ARRAY[]::"IncidentSeverity"[],
    "dailyLimit" INTEGER NOT NULL DEFAULT 10,
    "intervalMinutes" INTEGER NOT NULL DEFAULT 60,
    "review" BOOLEAN NOT NULL DEFAULT false,
    "enabledSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationSettings_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "IncidentInvestigation" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "environmentId" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "requesterId" UUID,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL DEFAULT 'v1',
    "result" JSONB,
    "tokens" INTEGER,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimatedUsd" DECIMAL(65,30),
    "durationMs" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "due" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncidentInvestigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestigationEvidence" (
    "investigationId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationEvidence_pkey" PRIMARY KEY ("investigationId","label")
);

-- CreateTable
CREATE TABLE "InvestigationExecution" (
    "investigationId" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "error" TEXT,
    "tools" JSONB,

    CONSTRAINT "InvestigationExecution_pkey" PRIMARY KEY ("investigationId","attempt")
);

-- CreateTable
CREATE TABLE "InvestigationFeedback" (
    "id" UUID NOT NULL,
    "investigationId" UUID NOT NULL,
    "authorId" UUID,
    "action" TEXT NOT NULL,
    "hypothesis" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IncidentInvestigation_workspaceId_createdAt_idx" ON "IncidentInvestigation"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "IncidentInvestigation_incidentId_createdAt_idx" ON "IncidentInvestigation"("incidentId", "createdAt");

-- CreateIndex
CREATE INDEX "IncidentInvestigation_status_due_idx" ON "IncidentInvestigation"("status", "due");

-- CreateIndex
CREATE INDEX "InvestigationFeedback_investigationId_createdAt_idx" ON "InvestigationFeedback"("investigationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_investigationId_user_id_key" ON "notifications"("investigationId", "user_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "IncidentInvestigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationSettings" ADD CONSTRAINT "InvestigationSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncidentInvestigation" ADD CONSTRAINT "IncidentInvestigation_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "projects"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncidentInvestigation" ADD CONSTRAINT "IncidentInvestigation_projectId_environmentId_fkey" FOREIGN KEY ("projectId", "environmentId") REFERENCES "project_environments"("project_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncidentInvestigation" ADD CONSTRAINT "IncidentInvestigation_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncidentInvestigation" ADD CONSTRAINT "IncidentInvestigation_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationEvidence" ADD CONSTRAINT "InvestigationEvidence_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "IncidentInvestigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationExecution" ADD CONSTRAINT "InvestigationExecution_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "IncidentInvestigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationFeedback" ADD CONSTRAINT "InvestigationFeedback_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "IncidentInvestigation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationFeedback" ADD CONSTRAINT "InvestigationFeedback_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "one_active_investigation" ON "IncidentInvestigation" ("incidentId") WHERE status IN ('QUEUED','COLLECTING_EVIDENCE','ANALYZING');
