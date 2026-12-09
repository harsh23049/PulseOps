import type { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

export const telemetryRepository = {
  async createEventsBatch(rows: Prisma.TelemetryEventCreateManyInput[]): Promise<number> {
    if (rows.length === 0) {
      return 0;
    }

    const result = await prisma.telemetryEvent.createMany({
      data: rows,
      skipDuplicates: true,
    });

    return result.count;
  },
};
