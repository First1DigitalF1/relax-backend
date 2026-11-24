import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { AppException } from './app.exception.js';
import { ErrorCode } from './error-codes.js';

/** Trims strings before validation, so "   " fails @MinLength(1). */
export const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/**
 * Invisible Unicode format characters (category Cf: bidi embeddings/marks such as U+202A, U+202C, U+200F, zero-width
 * characters, BOM). They are easily copied along with an address from right-to-left text and made a stored email
 * undeliverable (Resend rejects non-ASCII recipients).
 */
const FORMAT_CHARACTERS = /\p{Cf}/gu;

/** Email input normalization: strip invisible format characters, trim, lowercase. Non-strings pass through. */
export function normalizeEmailValue(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(FORMAT_CHARACTERS, '').trim().toLowerCase() : value;
}

/** Applies normalizeEmailValue before validation. Use on every email input. */
export const NormalizeEmail = () => Transform(({ value }) => normalizeEmailValue(value));

/** Stored addresses must be printable ASCII (what the mail provider accepts). Use with @Matches on new addresses. */
export const ASCII_EMAIL = /^[\x21-\x7E]+$/;

export interface FieldError {
  /** Dotted path, e.g. "phone" or "neighborhoods.0.nameAr". */
  field: string;
  /** class-validator constraint names used as codes, e.g. ["isNotEmpty", "matches", "maxDecimalPlaces"]. */
  errors: string[];
}

function flatten(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own: FieldError[] = e.constraints ? [{ field, errors: Object.keys(e.constraints) }] : [];
    return [...own, ...flatten(e.children ?? [], field)];
  });
}

/**
 * PATCH semantics for optional nullable text: `undefined` = leave unchanged; `null`, "" or whitespace = clear (store NULL).
 * Note: @IsOptional() lets `null` through validation, so services must handle it.
 */
export function optionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value.trim() || null;
}

/**
 * PartialType update DTOs accept `null` for every field (via @IsOptional). For non-nullable columns that would
 * become a 500 from the database; reject it as 400 VALIDATION_FAILED instead, in the usual details format.
 */
export function rejectNullFields(dto: object, fields: string[]): void {
  const record = dto as Record<string, unknown>;
  const nulls = fields.filter((f) => record[f] === null);
  if (nulls.length > 0) {
    throw new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, {
      fields: nulls.map((field) => ({ field, errors: ['isNotEmpty'] })),
    });
  }
}

/**
 * Global pipe. Failures become 400 `{ error: { code: "VALIDATION_FAILED", details: { fields: FieldError[] } } }`
 * with no English sentences, so the UI can map field + constraint to its own language.
 */
export const appValidationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  exceptionFactory: (errors) =>
    new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, { fields: flatten(errors) }),
});
