// Local-dev PostgreSQL using the `embedded-postgres` dev dependency.
// Reads host/port/user/password/database from DATABASE_URL in .env, so DATABASE_URL
// stays the single switch: point it at any other PostgreSQL and skip this script.
//   npm run db:start   -> initialises .pgdata on first run, starts PG in the foreground (Ctrl+C stops it)
//   npm run db:stop    -> stops a PG started by db:start (e.g. from another terminal)
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, '.pgdata');

function readDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.join(root, '.env');
  if (!existsSync(envFile)) throw new Error('Missing .env (copy .env.example to .env)');
  const line = readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('DATABASE_URL not set in .env');
  return line.slice('DATABASE_URL='.length).replace(/^"|"$/g, '');
}

const url = new URL(readDatabaseUrl());
const cfg = {
  port: Number(url.port || 5432),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database: url.pathname.replace(/^\//, ''),
};

const command = process.argv[2];

if (command === 'stop') {
  const require = createRequire(import.meta.url);
  const binDir = path.join(path.dirname(require.resolve('@embedded-postgres/windows-x64/package.json')), 'native', 'bin');
  const pgCtl = path.join(binDir, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
  execFileSync(pgCtl, ['stop', '-D', dataDir, '-m', 'fast'], { stdio: 'inherit' });
  process.exit(0);
}

if (command !== 'start') {
  console.error('Usage: node scripts/db.mjs <start|stop>');
  process.exit(1);
}

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: cfg.port,
  user: cfg.user,
  password: cfg.password,
  persistent: true,
  // UTF-8 everywhere so Arabic text is stored intact.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

if (!existsSync(path.join(dataDir, 'PG_VERSION'))) {
  console.log(`[db] initialising new cluster in ${dataDir}`);
  await pg.initialise();
}
await pg.start();

const client = pg.getPgClient();
await client.connect();
const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [cfg.database]);
if (exists.rowCount === 0) {
  await pg.createDatabase(cfg.database);
  console.log(`[db] created database "${cfg.database}"`);
}
await client.end();

console.log(`[db] PostgreSQL running on localhost:${cfg.port} (db "${cfg.database}"). Ctrl+C to stop.`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log('[db] stopping...');
  await pg.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
