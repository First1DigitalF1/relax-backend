import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorCode } from './error-codes.js';

class ErrorPayloadDto {
  @ApiProperty({ enum: Object.values(ErrorCode), example: ErrorCode.UNAUTHENTICATED }) code!: string;
  @ApiPropertyOptional({ description: 'Structured details (e.g. validation fields). Never user-facing text.' })
  details?: unknown;
}

/** Every error response: `{ error: { code, details? } }`. */
export class ErrorResponseDto {
  @ApiProperty({ type: ErrorPayloadDto }) error!: ErrorPayloadDto;
}

/** Docs for a route that requires a JWT and the given role(s): 401 UNAUTHENTICATED, 403 FORBIDDEN. */
export const ApiAuthErrors = () =>
  applyDecorators(
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ type: ErrorResponseDto, description: 'UNAUTHENTICATED: missing, invalid or expired token' }),
    ApiForbiddenResponse({ type: ErrorResponseDto, description: 'FORBIDDEN: authenticated but role not allowed' }),
  );

export const ApiValidationError = () =>
  ApiBadRequestResponse({ type: ErrorResponseDto, description: 'VALIDATION_FAILED (details.fields lists the failures)' });

export const ApiNotFoundError = (code: string) =>
  ApiNotFoundResponse({ type: ErrorResponseDto, description: code });

export const ApiRateLimitError = () =>
  ApiTooManyRequestsResponse({ type: ErrorResponseDto, description: 'RATE_LIMITED' });
