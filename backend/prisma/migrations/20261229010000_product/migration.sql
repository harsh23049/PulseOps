-- CreateEnum
CREATE TYPE "MailPurpose" AS ENUM ('VERIFY', 'RESET', 'INVITE', 'NOTICE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "incidentMail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "investigationMail" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "InvestigationSettings" ADD COLUMN     "dailyTokens" INTEGER NOT NULL DEFAULT 500000;

-- AlterTable
ALTER TABLE "InvestigationExecution" ADD COLUMN     "dispatchedAt" TIMESTAMP(3),
ADD COLUMN     "inputTokens" INTEGER,
ADD COLUMN     "outputTokens" INTEGER,
ADD COLUMN     "reserved" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "totalTokens" INTEGER;

-- CreateTable
CREATE TABLE "MailDelivery" (
    "id" UUID NOT NULL,
    "purpose" "MailPurpose" NOT NULL,
    "userId" UUID,
    "invitationId" UUID,
    "noticeId" UUID,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "due" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),

    CONSTRAINT "MailDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailDelivery_noticeId_key" ON "MailDelivery"("noticeId");

-- CreateIndex
CREATE UNIQUE INDEX "MailDelivery_tokenHash_key" ON "MailDelivery"("tokenHash");

-- CreateIndex
CREATE INDEX "MailDelivery_sentAt_failedAt_due_idx" ON "MailDelivery"("sentAt", "failedAt", "due");

-- CreateIndex
CREATE INDEX "MailDelivery_userId_purpose_idx" ON "MailDelivery"("userId", "purpose");

-- CreateIndex
CREATE INDEX "InvestigationExecution_dispatchedAt_idx" ON "InvestigationExecution"("dispatchedAt");

-- AddForeignKey
ALTER TABLE "MailDelivery" ADD CONSTRAINT "MailDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

