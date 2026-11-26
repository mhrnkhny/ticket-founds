import { createHash } from 'node:crypto';
import {
  type AvailabilityStatus,
  type PassengerConfiguration,
  type ProviderError,
  type ProviderSearchResult,
  type SearchFilters,
  type TicketOption,
  requiredSeats,
  tehranTime,
} from '@tm/contracts';

export type OptionMatch = 'FULL' | 'PARTIAL' | 'UNKNOWN_QUANTITY' | 'SOLD_OUT';

export interface MatchedOption extends TicketOption {
  match: OptionMatch;
}

export type EvaluationReason =
  | 'SEATS_SUFFICIENT'
  | 'SEATS_INSUFFICIENT'
  | 'SEAT_COUNT_UNKNOWN'
  | 'ALL_SOLD_OUT'
  | 'SALES_NOT_OPENED'
  | 'EMPTY_RESULT'
  | 'NO_MATCHING_OPTIONS'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_ERROR';

export interface AvailabilityEvaluation {
  status: AvailabilityStatus;
  reason: EvaluationReason;
  requiredSeats: number;
  /** Options that pass the filters, best first. */
  options: MatchedOption[];
  /** Highest confirmed seat count among options that pass the filters. */
  bestSeats: number | null;
  /** Lowest known price (IRR) among FULL/PARTIAL options. */
  lowestPrice: number | null;
  totalOptions: number;
}

/** Classifies one option for the requested number of seats. Unknown never becomes sold out. */
export function matchOption(option: TicketOption, seats: number): OptionMatch {
  if (option.soldOut || option.availableSeats === 0) return 'SOLD_OUT';
  if (option.availableSeats === null) return 'UNKNOWN_QUANTITY';
  if (option.availableSeats >= seats) return 'FULL';
  // A capped count ("9+") below the request size tells us nothing about whether the group fits.
  if (option.seatsIsLowerBound) return 'UNKNOWN_QUANTITY';
  return 'PARTIAL';
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Filters only exclude an option on facts the provider actually reported. */
export function passesFilters(option: TicketOption, f: SearchFilters): boolean {
  if (option.price) {
    if (f.priceMin !== undefined && option.price.amount < f.priceMin) return false;
    if (f.priceMax !== undefined && option.price.amount > f.priceMax) return false;
  }
  if (option.departureTime && (f.departureTimeFrom || f.departureTimeTo)) {
    const t = minutes(tehranTime(new Date(option.departureTime)));
    if (f.departureTimeFrom && t < minutes(f.departureTimeFrom)) return false;
    if (f.departureTimeTo && t > minutes(f.departureTimeTo)) return false;
  }
  if (
    f.trainCompartment &&
    f.trainCompartment !== 'ANY' &&
    option.compartment &&
    option.compartment !== 'MIXED'
  ) {
    if (option.compartment !== f.trainCompartment) return false;
  }
  // "Only compartments" must not match an option whose layout is unknown.
  if (f.trainWagon === 'COMPARTMENT' && option.isCompartment !== true) return false;
  if (f.trainWagon === 'SALON' && option.isCompartment !== false) return false;
  return true;
}

const MATCH_RANK: Record<OptionMatch, number> = { FULL: 0, PARTIAL: 1, UNKNOWN_QUANTITY: 2, SOLD_OUT: 3 };

export function evaluateAvailability(
  result: ProviderSearchResult,
  passengers: PassengerConfiguration,
  filters: SearchFilters,
): AvailabilityEvaluation {
  const seats = requiredSeats(passengers);
  const matched: MatchedOption[] = result.options
    .filter((o) => passesFilters(o, filters))
    .map((o) => ({ ...o, match: matchOption(o, seats) }))
    .sort(
      (a, b) =>
        MATCH_RANK[a.match] - MATCH_RANK[b.match] ||
        (b.availableSeats ?? -1) - (a.availableSeats ?? -1) ||
        (a.departureTime ?? '').localeCompare(b.departureTime ?? ''),
    );

  const known = matched.filter((o) => o.availableSeats !== null && o.match !== 'SOLD_OUT');
  const bestSeats = known.length ? Math.max(...known.map((o) => o.availableSeats ?? 0)) : null;
  const priced = matched.filter((o) => (o.match === 'FULL' || o.match === 'PARTIAL') && o.price);
  const lowestPrice = priced.length ? Math.min(...priced.map((o) => o.price!.amount)) : null;
  const base = {
    requiredSeats: seats,
    options: matched,
    bestSeats,
    lowestPrice,
    totalOptions: result.options.length,
  };

  const has = (m: OptionMatch) => matched.some((o) => o.match === m);
  if (has('FULL')) return { ...base, status: 'AVAILABLE', reason: 'SEATS_SUFFICIENT' };
  if (has('PARTIAL')) return { ...base, status: 'PARTIAL', reason: 'SEATS_INSUFFICIENT' };
  if (has('UNKNOWN_QUANTITY')) return { ...base, status: 'UNKNOWN', reason: 'SEAT_COUNT_UNKNOWN' };
  if (result.outcome === 'NOT_OPENED') return { ...base, status: 'NOT_OPENED', reason: 'SALES_NOT_OPENED' };
  // Only an explicit sold-out marker on every relevant option is "sold out".
  if (matched.length > 0) return { ...base, status: 'SOLD_OUT', reason: 'ALL_SOLD_OUT' };
  if (result.options.length > 0) return { ...base, status: 'UNKNOWN', reason: 'NO_MATCHING_OPTIONS' };
  return { ...base, status: 'UNKNOWN', reason: 'EMPTY_RESULT' };
}

export function evaluateError(
  error: ProviderError,
  passengers: PassengerConfiguration,
): AvailabilityEvaluation {
  const unavailable = error.unavailable;
  return {
    status: unavailable ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_ERROR',
    reason: unavailable ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_ERROR',
    requiredSeats: requiredSeats(passengers),
    options: [],
    bestSeats: null,
    lowestPrice: null,
    totalOptions: 0,
  };
}

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);

/** Identity of the observed state. A new snapshot row is written only when this changes. */
export function stateFingerprint(e: AvailabilityEvaluation): string {
  return sha({
    s: e.status,
    r: e.reason,
    o: e.options.slice(0, 50).map((o) => [o.key, o.match, o.availableSeats, o.price?.amount ?? null]),
  });
}

export interface NotifyPolicy {
  notifyPartial: boolean;
  partialMinSeats: number;
}

/** Options worth alerting about under the request's policy. Empty = nothing to notify. */
export function notifiableOptions(e: AvailabilityEvaluation, policy: NotifyPolicy): MatchedOption[] {
  return e.options.filter(
    (o) =>
      o.match === 'FULL' ||
      (policy.notifyPartial && o.match === 'PARTIAL' && (o.availableSeats ?? 0) >= policy.partialMinSeats),
  );
}

/**
 * Identity of what the user was told. Seat counts are bucketed so small fluctuations above the
 * requested size ("87 → 85 seats") do not re-alert, while crossing a threshold does.
 */
export function notificationFingerprint(e: AvailabilityEvaluation, policy: NotifyPolicy): string | null {
  const opts = notifiableOptions(e, policy);
  if (!opts.length) return null;
  return sha(
    opts
      .map((o) => [o.key, o.match === 'FULL' ? 'FULL' : `P${o.availableSeats}`])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}

export function isPositive(status: AvailabilityStatus | null | undefined): boolean {
  return status === 'AVAILABLE' || status === 'PARTIAL';
}

/** An observation older than this must not be shown as current. */
export function staleAfterMs(checkIntervalMinutes: number): number {
  // Floor of 45 min: the hosted worker runs every 15 min and GitHub can start runs late.
  return Math.max(3 * checkIntervalMinutes, 45) * 60_000;
}

export function isStale(observedAt: Date | null, checkIntervalMinutes: number, now = new Date()): boolean {
  return !observedAt || now.getTime() - observedAt.getTime() > staleAfterMs(checkIntervalMinutes);
}
