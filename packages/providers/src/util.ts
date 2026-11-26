import { type NormalizedSearchRequest, ProviderError, type TransportType, toJalali } from '@tm/contracts';

export function jalaliDash(date: string): string {
  const j = toJalali(date);
  return `${j.year}-${String(j.month).padStart(2, '0')}-${String(j.day).padStart(2, '0')}`;
}

export function jalaliSlash(date: string): string {
  return jalaliDash(date).replaceAll('-', '/');
}

/** Resolves both route ends through a provider code map or throws UNSUPPORTED_ROUTE. */
export function routeCodes<T>(
  map: Record<string, T>,
  req: NormalizedSearchRequest,
  provider: string,
): [T, T] {
  const from = map[req.origin];
  const to = map[req.destination];
  if (from === undefined || to === undefined) {
    throw new ProviderError(
      'UNSUPPORTED_ROUTE',
      `${provider} has no code for ${from === undefined ? req.origin : req.destination}`,
    );
  }
  return [from, to];
}

export function assertTransport(
  req: NormalizedSearchRequest,
  supported: readonly TransportType[],
  provider: string,
) {
  if (!supported.includes(req.transportType)) {
    throw new ProviderError('UNSUPPORTED_TRANSPORT', `${provider} does not support ${req.transportType}`);
  }
}

export function positiveOrNull(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}
