// Outside tsconfig.rootDir. The test process never sends traffic to the public internet.
import { startBackend } from '../src/server';
import { CheckScheduler } from '../src/jobs/checks.scheduler';
import { probe, requestStatus } from '../src/modules/health-checks/probe';
import { prisma } from '../src/infrastructure/database/prisma';
import { assertConnectedToTestDatabase } from './dbGuard';

if (process.env.NODE_ENV !== 'test') throw Error('Test-only server');
void assertConnectedToTestDatabase(prisma).then(() => {
  startBackend(
    new CheckScheduler((check) =>
      probe(
        check,
        async () => ['127.0.0.1'],
        (target, ...args) => {
          if (target.url.href !== 'http://93.184.216.34/pulseops-e2e')
            throw Error('Unknown fixture');
          return requestStatus({ ...target, address: '127.0.0.1', port: 4012 }, ...args);
        },
      ),
    ),
  );
});
