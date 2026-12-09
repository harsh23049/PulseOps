import type { VerifiedProjectApiKeyContext } from '../api-keys/api-keys.types';
import { telemetryRepository } from './telemetry.repository';
import type { IngestTelemetryResult, TelemetryEventInput } from './telemetry.types';

export const telemetryService = {
  async ingestBatch(
    context: VerifiedProjectApiKeyContext,
    events: TelemetryEventInput[],
  ): Promise<IngestTelemetryResult> {
    // Derive workspace, project, and environment exclusively from the verified API key.
    const rows = events.map((event) => ({
      eventId: event.eventId,
      workspaceId: context.workspaceId,
      projectId: context.projectId,
      environmentId: context.environmentId,
      method: event.method,
      route: event.route,
      statusCode: event.statusCode,
      durationMs: event.durationMs,
      timestamp: new Date(event.timestamp),
      service: event.service ?? null,
      errorName: event.error?.name ?? null,
      errorCode: event.error?.code ?? null,
      errorMessage: event.error?.message ?? null,
      schemaVersion: event.schemaVersion,
    }));

    const inserted = await telemetryRepository.createEventsBatch(rows);

    return {
      accepted: events.length,
      inserted,
      deduplicated: events.length - inserted,
    };
  },
};
