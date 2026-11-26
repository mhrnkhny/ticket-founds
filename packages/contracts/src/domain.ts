/**
 * Core domain vocabulary shared by the web app, the worker and every provider adapter.
 * String values intentionally match the Prisma enums one-to-one.
 */

export const TRANSPORT_TYPES = ['TRAIN', 'FLIGHT', 'BUS'] as const;
export type TransportType = (typeof TRANSPORT_TYPES)[number];

export const AVAILABILITY_STATUSES = [
  'AVAILABLE',
  'PARTIAL',
  'SOLD_OUT',
  'NOT_OPENED',
  'UNKNOWN',
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_ERROR',
] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const REQUEST_STATUSES = ['ACTIVE', 'PAUSED', 'EXPIRED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const INTEGRATION_TYPES = ['OFFICIAL_API', 'PUBLIC_API', 'WEBSITE_API', 'BROWSER', 'NONE'] as const;
export type IntegrationType = (typeof INTEGRATION_TYPES)[number];

/** Operational status is earned by verification, never assumed because an adapter class exists. */
export const PROVIDER_OPERATIONAL_STATUSES = [
  'OPERATIONAL',
  'DEGRADED',
  'UNTESTED',
  'UNSUPPORTED',
  'BLOCKED',
] as const;
export type ProviderOperationalStatus = (typeof PROVIDER_OPERATIONAL_STATUSES)[number];

export interface PassengerConfiguration {
  adults: number;
  children: number;
  infants: number;
}

/** Infants travel on an adult's lap on Iranian trains, buses and domestic flights, so they need no seat. */
export function requiredSeats(p: PassengerConfiguration): number {
  return p.adults + p.children;
}

export type TrainCompartment = 'ANY' | 'FAMILY' | 'MEN' | 'WOMEN';
/** Wagon layout: closed compartments (کوپه‌ای) or open seating (سالنی / اتوبوسی). */
export type TrainWagon = 'ANY' | 'COMPARTMENT' | 'SALON';

export interface SearchFilters {
  /** Inclusive, in IRR. */
  priceMin?: number | undefined;
  priceMax?: number | undefined;
  /** "HH:mm" local (Asia/Tehran) time window for departure. */
  departureTimeFrom?: string | undefined;
  departureTimeTo?: string | undefined;
  /** Train only, honoured only when the provider reports compartment gender. */
  trainCompartment?: TrainCompartment | undefined;
  /** Train only, honoured only when the provider reports the wagon layout. */
  trainWagon?: TrainWagon | undefined;
}

export interface NormalizedSearchRequest {
  transportType: TransportType;
  /** Internal city id from the city catalog, e.g. "tehran". */
  origin: string;
  destination: string;
  /** Local (Asia/Tehran) calendar date, "YYYY-MM-DD" Gregorian. */
  departureDate: string;
  passengers: PassengerConfiguration;
  filters: SearchFilters;
}

export interface Money {
  amount: number;
  currency: 'IRR';
}

export interface TicketOption {
  /** Stable identity of this option across checks (e.g. train number + departure + wagon type). */
  key: string;
  departureTime: string | null; // ISO 8601 with offset
  arrivalTime: string | null;
  carrier: string | null;
  serviceNumber: string | null;
  description: string | null;
  /** null = the provider did not say how many seats remain. */
  availableSeats: number | null;
  /** true when the provider caps the shown number (e.g. "9+"), so the real count is >= availableSeats. */
  seatsIsLowerBound: boolean;
  /** true only when the provider explicitly marks the option as sold out / full. */
  soldOut: boolean;
  price: Money | null;
  compartment: Exclude<TrainCompartment, 'ANY'> | 'MIXED' | null;
  /** Train wagon layout: true = compartments (کوپه), false = open seating, null = not reported / not a train. */
  isCompartment: boolean | null;
  bookingUrl: string | null;
}

export type SearchOutcome = 'RESULTS' | 'NO_RESULTS' | 'NOT_OPENED';

export interface ProviderSearchResult {
  outcome: SearchOutcome;
  options: TicketOption[];
  /** Link the user can open to see the same search on the provider's site. */
  searchUrl: string | null;
  observedAt: string; // ISO 8601 UTC
  /** 'LIVE' for real provider data, 'FIXTURE' for test providers. Never mix the two in notifications. */
  source: 'LIVE' | 'FIXTURE';
}

export interface ProviderCapabilities {
  transportTypes: TransportType[];
  reportsSeatCount: boolean;
  reportsPrice: boolean;
  reportsTrainCompartment: boolean;
  reportsWagonType: boolean;
  reportsSalesNotOpened: boolean;
  /** Minimum ms between two requests to this provider. */
  minRequestIntervalMs: number;
  timeoutMs: number;
  supportedCities: Partial<Record<TransportType, readonly string[]>>;
}

export interface ProviderHealthResult {
  ok: boolean;
  latencyMs: number;
  message: string | null;
  checkedAt: string;
}

export interface ProviderContext {
  signal: AbortSignal;
  fetch: typeof fetch;
  log: (msg: string, data?: Record<string, unknown>) => void;
}

export interface TicketProvider {
  slug: string;
  name: string;
  website: string;
  integrationType: IntegrationType;
  /** Verified status at the time the adapter was written; the DB tracks the live health. */
  verification: { status: ProviderOperationalStatus; verifiedAt: string | null; notes: string };
  capabilities: ProviderCapabilities;
  healthCheck(ctx: ProviderContext): Promise<ProviderHealthResult>;
  search(request: NormalizedSearchRequest, ctx: ProviderContext): Promise<ProviderSearchResult>;
}
