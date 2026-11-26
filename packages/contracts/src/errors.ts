export const PROVIDER_ERROR_CODES = [
  'TIMEOUT',
  'NETWORK',
  'HTTP_5XX',
  'RATE_LIMITED',
  'BLOCKED', // CAPTCHA, 403, WAF challenge: never retried aggressively
  'INVALID_RESPONSE',
  'UNSUPPORTED_ROUTE',
  'UNSUPPORTED_TRANSPORT',
  'CIRCUIT_OPEN',
  'ABORTED',
  'UNKNOWN',
] as const;
export type ProviderErrorCode = (typeof PROVIDER_ERROR_CODES)[number];

const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set(['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'RATE_LIMITED']);
/** Errors that are about the request, not about the provider's health. */
const REQUEST_SCOPED: ReadonlySet<ProviderErrorCode> = new Set([
  'UNSUPPORTED_ROUTE',
  'UNSUPPORTED_TRANSPORT',
]);
/** Provider could not be reached / did not answer, as opposed to answering wrongly. */
const UNAVAILABLE: ReadonlySet<ProviderErrorCode> = new Set([
  'TIMEOUT',
  'NETWORK',
  'HTTP_5XX',
  'RATE_LIMITED',
  'CIRCUIT_OPEN',
]);

export class ProviderError extends Error {
  override readonly name = 'ProviderError';
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
    readonly details: { httpStatus?: number; retryAfterMs?: number } = {},
  ) {
    super(message);
  }
  get retryable(): boolean {
    return RETRYABLE.has(this.code);
  }
  get requestScoped(): boolean {
    return REQUEST_SCOPED.has(this.code);
  }
  get unavailable(): boolean {
    return UNAVAILABLE.has(this.code);
  }
}

export function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return new ProviderError(err.name === 'TimeoutError' ? 'TIMEOUT' : 'ABORTED', err.message);
  }
  if (err instanceof TypeError) return new ProviderError('NETWORK', err.message); // fetch network failure
  return new ProviderError('UNKNOWN', err instanceof Error ? err.message : String(err));
}

export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  constructor(
    message: string,
    readonly issues: unknown = undefined,
  ) {
    super(message);
  }
}

export class NotFoundError extends Error {
  override readonly name = 'NotFoundError';
}
