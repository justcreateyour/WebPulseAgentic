import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../lib/mongodb.ts';

async function main() {
  const targetDomain = String(process.argv[2] || '').trim().toLowerCase();
  if (!targetDomain) {
    console.error('Usage: npx tsx scripts/backup-and-delete-domain.ts <domain>');
    process.exit(1);
  }

  const db = await getDb();
  if (!db) {
    console.error('Database connection unavailable (MONGODB_URI not configured).');
    process.exit(1);
  }

  const filter = { $or: [{ _id: targetDomain }, { domain: targetDomain }] };
  const collections = ['ghost_profiles_v2', 'ghost_profiles'];
  const exported: Record<string, any[]> = {};
  let totalFound = 0;

  for (const name of collections) {
    const docs = await db.collection<any>(name).find(filter, { maxTimeMS: 10000 }).toArray();
    exported[name] = docs;
    totalFound += docs.length;
  }

  const backupDir = path.resolve(process.cwd(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `${targetDomain}-${ts}.json`);

  fs.writeFileSync(
    backupFile,
    JSON.stringify({ exportedAt: new Date().toISOString(), domain: targetDomain, totalFound, collections: exported }, null, 2),
    'utf8'
  );
  console.log(`[backup] Saved ${totalFound} record(s) across ${collections.join(', ')} for ${targetDomain} to ${backupFile}`);

  for (const name of collections) {
    const delRes = await db.collection<any>(name).deleteMany(filter, { maxTimeMS: 10000 });
    console.log(`[delete] ${name}: deleted ${delRes.deletedCount} record(s) for ${targetDomain} only.`);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('[backup-and-delete-domain] Failed:', err);
  process.exit(1);
});
