/**
 * Safely set an admin's password (argon2 hash). The password is never printed or logged.
 *
 *   npm run admin:set-password                          # prompts (hidden input, asked twice)
 *   npm run admin:set-password -- --email ops@relax.sa  # another admin account
 *   $env:NEW_ADMIN_PASSWORD='...'; npm run admin:set-password   # non-interactive (CI); clear the variable afterwards
 *
 * Email defaults to ADMIN_EMAIL, then SEED_ADMIN_EMAIL from .env. Only users with role ADMIN can be changed.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';

const MIN_LENGTH = 10;

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Reads a line from the terminal without echoing it. */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error('No interactive terminal: set NEW_ADMIN_PASSWORD instead.'));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          // Ctrl+C
          stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const email = (argValue('--email') ?? process.env.ADMIN_EMAIL ?? process.env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
  if (!email) throw new Error('No admin email: pass --email or set ADMIN_EMAIL / SEED_ADMIN_EMAIL.');

  let password = process.env.NEW_ADMIN_PASSWORD;
  if (!password) {
    password = await promptHidden(`New password for ${email}: `);
    const confirm = await promptHidden('Repeat new password: ');
    if (password !== confirm) throw new Error('Passwords do not match.');
  }
  if (password.length < MIN_LENGTH) throw new Error(`Password must be at least ${MIN_LENGTH} characters.`);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.role !== 'ADMIN') throw new Error(`No ADMIN user with email ${email}.`);
    // Same update revokes every existing session of the account (tokenVersion + 1).
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await argon2.hash(password), tokenVersion: { increment: 1 } },
    });
    console.log(`Password updated for ${email}. Existing tokens of this account are revoked.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
