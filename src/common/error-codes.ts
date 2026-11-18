/**
 * Stable machine-readable error codes. The API never returns translated sentences;
 * the frontend maps these codes to Arabic/English messages.
 */
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_ACCOUNT_DISABLED: 'AUTH_ACCOUNT_DISABLED',
  CITY_NOT_FOUND: 'CITY_NOT_FOUND',
  BRANCH_NOT_FOUND: 'BRANCH_NOT_FOUND',
  SERVICE_NOT_FOUND: 'SERVICE_NOT_FOUND',
  SERVICE_SLUG_TAKEN: 'SERVICE_SLUG_TAKEN',
  CATEGORY_NOT_FOUND: 'CATEGORY_NOT_FOUND',
  HIGHLIGHT_NOT_FOUND: 'HIGHLIGHT_NOT_FOUND',
  HIGHLIGHT_ORDER_MISMATCH: 'HIGHLIGHT_ORDER_MISMATCH',
  ADDON_NOT_FOUND: 'ADDON_NOT_FOUND',
  ADDON_ORDER_MISMATCH: 'ADDON_ORDER_MISMATCH',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ErrorBody {
  error: {
    code: ErrorCode;
    /** Optional structured details, e.g. field-level validation errors. Never user-facing prose. */
    details?: unknown;
  };
}
