import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { AppException } from './app.exception.js';
import { ErrorCode } from './error-codes.js';

/** Trims strings before validation, so "   " fails @MinLength(1). */
export const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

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
