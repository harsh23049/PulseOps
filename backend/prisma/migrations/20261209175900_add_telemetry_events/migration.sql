-- CreateTable
CREATE TABLE "telemetry_events" (
    "id" UUID NOT NULL,
    "event_id" VARCHAR(64) NOT NULL,
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "environment_id" UUID NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "route" VARCHAR(256) NOT NULL,
    "status_code" INTEGER NOT NULL,
    "duration_ms" DOUBLE PRECISION NOT NULL,
    "timestamp" TIMESTAMPTZ(3) NOT NULL,
    "service" VARCHAR(100),
    "error_name" VARCHAR(120),
    "error_code" VARCHAR(64),
    "error_message" VARCHAR(300),
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "telemetry_events_environment_id_timestamp_idx" ON "telemetry_events"("environment_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "telemetry_events_project_id_environment_id_timestamp_idx" ON "telemetry_events"("project_id", "environment_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "telemetry_events_environment_id_route_timestamp_idx" ON "telemetry_events"("environment_id", "route", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "telemetry_events_environment_id_status_code_timestamp_idx" ON "telemetry_events"("environment_id", "status_code", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "telemetry_events_workspace_id_timestamp_idx" ON "telemetry_events"("workspace_id", "timestamp" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "telemetry_events_environment_id_event_id_key" ON "telemetry_events"("environment_id", "event_id");

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "project_environments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
