import { createHash, randomInt } from 'node:crypto';

/** 31 unambiguous characters (no 0/O, 1/I/L): 16 of them = about 79 bits of randomness. */
export const GIFT_CARD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const GIFT_CARD_CODE_LENGTH = 16;

/** A new random code from a CSPRNG, e.g. "K7Q2-M9XA-...". Shown once; only its hash is stored. */
export function generateGiftCardCode(): string {
  let raw = '';
  for (let i = 0; i < GIFT_CARD_CODE_LENGTH; i++) raw += GIFT_CARD_ALPHABET[randomInt(GIFT_CARD_ALPHABET.length)];
  return formatGiftCardCode(raw);
}

/** Groups of 4 separated by "-" for readability. */
export const formatGiftCardCode = (raw: string) => raw.match(/.{1,4}/g)!.join('-');

/**
 * Customer input -> canonical code: spaces and dashes removed, uppercased. Returns null if it cannot be a gift card
 * code (callers answer with the same generic error as for unknown, expired or used codes).
 */
export function normalizeGiftCardCode(input: string): string | null {
  const raw = input.replace(/[\s-]/g, '').toUpperCase();
  if (raw.length !== GIFT_CARD_CODE_LENGTH) return null;
  for (const ch of raw) if (!GIFT_CARD_ALPHABET.includes(ch)) return null;
  return raw;
}

/** SHA-256 of the canonical code. The code is random with 80 bits of entropy, so no salt/KDF is needed. */
export const hashGiftCardCode = (canonical: string) => createHash('sha256').update(canonical, 'utf8').digest('hex');

/** Same calendar day 12 months later (29 Feb -> 28 Feb), as YYYY-MM-DD. */
export function addTwelveMonths(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}
