-- CreateEnum
CREATE TYPE "KnowledgeCategory" AS ENUM ('RUNBOOK', 'ARCHITECTURE', 'INCIDENT_REPORT', 'TROUBLESHOOTING', 'API_DOCUMENTATION', 'GENERAL');

-- CreateEnum
CREATE TYPE "KnowledgeState" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED', 'DELETING', 'ARCHIVED');

-- CreateTable
CREATE TABLE "KnowledgeDocument" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "projectId" UUID,
    "environmentId" UUID,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" "KnowledgeCategory" NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "storageKey" UUID NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "active" INTEGER,
    "state" "KnowledgeState" NOT NULL DEFAULT 'QUEUED',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeDocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "state" "KnowledgeState" NOT NULL DEFAULT 'QUEUED',
    "model" TEXT,
    "chunker" TEXT,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "KnowledgeDocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeChunk" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "page" INTEGER,
    "heading" TEXT,
    "content" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentProcessingJob" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "cleanup" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lease" UUID,
    "due" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "DocumentProcessingJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocument_storageKey_key" ON "KnowledgeDocument"("storageKey");

-- CreateIndex
CREATE INDEX "KnowledgeDocument_workspaceId_archivedAt_createdAt_id_idx" ON "KnowledgeDocument"("workspaceId", "archivedAt", "createdAt", "id");

-- CreateIndex
CREATE INDEX "KnowledgeDocument_workspaceId_checksum_idx" ON "KnowledgeDocument"("workspaceId", "checksum");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocumentVersion_documentId_number_key" ON "KnowledgeDocumentVersion"("documentId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeChunk_versionId_sequence_key" ON "KnowledgeChunk"("versionId", "sequence");

-- CreateIndex
CREATE INDEX "DocumentProcessingJob_finishedAt_due_id_idx" ON "DocumentProcessingJob"("finishedAt", "due", "id");

-- CreateIndex
CREATE INDEX "DocumentProcessingJob_versionId_idx" ON "DocumentProcessingJob"("versionId");

-- CreateIndex
CREATE UNIQUE INDEX "projects_workspace_id_id_key" ON "projects"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_environments_project_id_id_key" ON "project_environments"("project_id", "id");

-- AddForeignKey
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "projects"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_projectId_environmentId_fkey" FOREIGN KEY ("projectId", "environmentId") REFERENCES "project_environments"("project_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "KnowledgeDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeDocumentVersion" ADD CONSTRAINT "KnowledgeDocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "KnowledgeDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeChunk" ADD CONSTRAINT "KnowledgeChunk_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "KnowledgeDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentProcessingJob" ADD CONSTRAINT "DocumentProcessingJob_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "KnowledgeDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "KnowledgeDocument" ADD CONSTRAINT "environment_requires_project" CHECK ("environmentId" IS NULL OR "projectId" IS NOT NULL);
