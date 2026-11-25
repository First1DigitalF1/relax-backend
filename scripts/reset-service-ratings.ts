/**
 * W2-F2 one-off: reset the mock-seeded Service.rating / reviewsCount to 0 so no unverified rating is shown.
 * MANUAL TOOL: needs explicit approval before it is run against any database. Never run automatically.
 *
 *   npx tsx scripts/reset-service-ratings.ts                    # dry run: prints what would change, writes nothing
 *   npx tsx scripts/reset-service-ratings.ts --apply            # backup JSON first, then reset in one transaction
 *   npx tsx scripts/reset-service-ratings.ts --apply --backup-dir ../db-backups
 *
 * Uses DATABASE_URL from .env (never printed). Refuses to run once any review is PUBLISHED: from then on the values
 * are a real cache owned by the reviews module and must be recomputed, not zeroed.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const backupDir = path.resolve(argValue('--backup-dir') ?? path.join('..', 'db-backups'));
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const published = await prisma.review.count({ where: { status: 'PUBLISHED' } });
    if (published > 0) {
      throw new Error(`Refusing: ${published} published review(s) exist; the rating cache is real data now.`);
    }
    const services = await prisma.service.findMany({ select: { id: true, slug: true, rating: true, reviewsCount: true }, orderBy: { slug: 'asc' } });
    const toReset = services.filter((s) => !s.rating.isZero() || s.reviewsCount !== 0);
    console.log(`${services.length} services, ${toReset.length} with a non-zero rating or count.`);
    for (const s of toReset) console.log(`  ${s.slug}: rating ${s.rating.toString()}, reviewsCount ${s.reviewsCount} -> 0, 0`);
    if (!apply) {
      console.log('Dry run: nothing written. Re-run with --apply (after approval) to back up and reset.');
      return;
    }
    if (toReset.length === 0) {
      console.log('Nothing to reset.');
      return;
    }
    mkdirSync(backupDir, { recursive: true });
    const file = path.join(backupDir, `service-ratings-before-reset-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    const backup = toReset.map((s) => ({ id: s.id, slug: s.slug, rating: s.rating.toString(), reviewsCount: s.reviewsCount }));
    writeFileSync(file, JSON.stringify(backup, null, 2), { flag: 'wx' });
    console.log(`Backup written: ${file}`);
    const result = await prisma.$transaction(async (tx) => {
      const again = await tx.review.count({ where: { status: 'PUBLISHED' } });
      if (again > 0) throw new Error('Refusing: a review was published meanwhile; nothing changed.');
      return tx.service.updateMany({ where: { id: { in: toReset.map((s) => s.id) } }, data: { rating: 0, reviewsCount: 0 } });
    });
    console.log(`Reset ${result.count} service(s) to rating 0, reviewsCount 0.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'reset failed');
  process.exit(1);
});
