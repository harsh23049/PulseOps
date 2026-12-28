-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "dispatchPending" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "alert_evaluations_scheduledAt_id_idx" ON "alert_evaluations"("scheduledAt", "id");

-- CreateIndex
CREATE INDEX "health_check_results_executedAt_id_idx" ON "health_check_results"("executedAt", "id");

-- CreateIndex
CREATE INDEX "notifications_dispatchPending_created_at_id_idx" ON "notifications"("dispatchPending", "created_at", "id");

-- CreateIndex
CREATE INDEX "telemetry_events_timestamp_id_idx" ON "telemetry_events"("timestamp", "id");
