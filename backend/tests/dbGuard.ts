import type { PrismaClient } from '@prisma/client';

export const EXPECTED_TEST_DB_NAME = 'pulseops_test';

export function extractDatabaseName(databaseUrl: string | undefined): string {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not defined in test environment');
  }

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }

  return parsed.pathname.replace(/^\//, '');
}

export function assertSafeTestDatabaseUrl(databaseUrl: string | undefined): void {
  const dbName = extractDatabaseName(databaseUrl);

  if (dbName !== EXPECTED_TEST_DB_NAME) {
    throw new Error(
      `Refusing to run tests against database "${dbName}". Expected "${EXPECTED_TEST_DB_NAME}".`,
    );
  }
}

export async function assertConnectedToTestDatabase(prisma: PrismaClient): Promise<string> {
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL);

  const rows = await prisma.$queryRaw<Array<{ current_database: string }>>`
    SELECT current_database()
  `;
  const activeDb = rows[0]?.current_database;

  if (activeDb !== EXPECTED_TEST_DB_NAME) {
    throw new Error(
      `Refusing destructive test operation on connected database "${activeDb}". Expected "${EXPECTED_TEST_DB_NAME}".`,
    );
  }

  return activeDb;
}
