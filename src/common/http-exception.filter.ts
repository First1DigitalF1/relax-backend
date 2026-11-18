import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';
import { AppException } from './app.exception.js';
import { ErrorCode, type ErrorBody } from './error-codes.js';

const STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCode.NOT_FOUND,
  [HttpStatus.CONFLICT]: ErrorCode.CONFLICT,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RATE_LIMITED,
};

/** Normalises every error to `{ error: { code, details? } }`. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const [status, body] = this.toBody(exception);
    if (status >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(status).json(body);
  }

  private toBody(exception: unknown): [number, ErrorBody] {
    if (exception instanceof AppException) {
      return [exception.getStatus(), { error: { code: exception.code, details: exception.details } }];
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2025') return [404, { error: { code: ErrorCode.NOT_FOUND } }];
      if (exception.code === 'P2002') {
        return [409, { error: { code: ErrorCode.CONFLICT, details: { target: exception.meta?.target } } }];
      }
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      // ValidationPipe puts the list of failed constraints in `message`.
      const details =
        status === HttpStatus.BAD_REQUEST && typeof response === 'object' && response !== null && 'message' in response
          ? { fields: (response as { message: unknown }).message }
          : undefined;
      return [status, { error: { code: STATUS_TO_CODE[status] ?? ErrorCode.INTERNAL_ERROR, details } }];
    }
    return [500, { error: { code: ErrorCode.INTERNAL_ERROR } }];
  }
}
