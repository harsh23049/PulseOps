// Run via stdin inside a disposable local API container. No customer data.
const { PrismaClient } = require('@prisma/client');
const { storage } = require('./dist/modules/knowledge-base/storage');
const kb = require('./dist/modules/knowledge-base/knowledge.service');
const assert = require('node:assert/strict');
if (
  process.env.S3_ENDPOINT !== 'http://objects:9000' ||
  process.env.S3_BUCKET !== 'pulse-local' ||
  process.env.FRONTEND_URL !== 'https://localhost:8443'
)
  throw Error('Local fixture only');
const db = new PrismaClient();
async function verify() {
  const doc = await db.knowledgeDocument.findFirstOrThrow({
    where: { title: 'Synthetic pool runbook', archivedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  const { id, workspaceId, userId, storageKey } = doc;
  const action = process.env.ACTION;
  if (action === 'copy') {
    const data = await storage.get(storageKey);
    assert.equal(kb.hash(data), doc.checksum);
    process.stdout.write(data);
    return;
  }
  if (action === 'stage') {
    const data = require('node:fs').readFileSync('/tmp/synthetic.txt');
    assert.equal(kb.hash(data), doc.checksum);
    await storage.put(storageKey, data);
    return;
  }
  if (action === 'offline') {
    await assert.rejects(storage.get(storageKey), { statusCode: 503 });
    return;
  }
  if (action === 'remove') {
    await kb.change(workspaceId, id, 'archive');
    for (let i = 0; i < 30; i++) {
      const current = await db.knowledgeDocument.findUniqueOrThrow({ where: { id } });
      if (current.state === 'ARCHIVED') {
        await require('./dist/modules/knowledge-base/storage').remote.ready();
        await assert.rejects(storage.get(storageKey));
        console.log('Archive and object removal passed');
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw Error('Cleanup timeout');
  }
  assert.ok(await db.workspaceMember.findFirst({ where: { workspaceId, userId, role: 'OWNER' } }));
  const incident = await db.incident.findFirstOrThrow({
    where: { rule: { environment: { project: { workspaceId } } }, status: 'RESOLVED' },
  });
  assert.ok(await db.incidentEvent.count({ where: { incidentId: incident.id } }));
  const audit = {
    users: await db.user.count(),
    events: await db.telemetryEvent.count(),
    incidents: await db.incident.count(),
    timeline: await db.incidentEvent.count(),
    investigations: await db.incidentInvestigation.count(),
    documents: await db.knowledgeDocument.count(),
    migrations: (
      await db.$queryRaw`SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL`
    )[0].n,
  };
  assert.equal(audit.migrations, 13);
  console.log(JSON.stringify(audit));
  if (action === 'reindex') {
    const updated = await kb.change(workspaceId, id, 'reindex');
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if ((await kb.detail(workspaceId, id)).active === updated.generation) {
        const result = await kb.retrieve(workspaceId, userId, {
          query: 'Database connection pool exhaustion',
        });
        assert.ok(result.results.length);
        console.log('Restored document reindexed and retrieved');
        return;
      }
    }
    throw Error('Reconstruction timeout');
  }
}
verify()
  .catch((e) => {
    console.error(e.name, e.code);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
