import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-codes.js';

/** Throw this from services: carries an error code, never a translated message. */
export class AppException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    status: HttpStatus,
    public readonly details?: unknown,
  ) {
    super({ error: { code, details } }, status);
  }
}
