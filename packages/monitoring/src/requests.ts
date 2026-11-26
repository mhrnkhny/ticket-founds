import {
  type CreateMonitoringRequest,
  NotFoundError,
  TRANSPORT_LABELS,
  ValidationError,
  cityName,
  createMonitoringRequestSchema,
  endOfTehranDay,
  formatFaDate,
} from '@tm/contracts';
import type { Db, MonitoringProvider, MonitoringRequest, Provider, TripLeg } from '@tm/database';
import { type ProviderRegistry, supportsRoute } from '@tm/providers';

type Issue = { path: string[]; message: string };

function fail(issues: Issue[]): never {
  throw new ValidationError(issues[0]?.message ?? 'invalid input', issues);
}

/** Parses input with the shared Zod schema and turns its issues into a ValidationError. */
function parse(input: unknown): CreateMonitoringRequest {
  const r = createMonitoringRequestSchema.safeParse(input);
  if (!r.success) fail(r.error.issues.map((i) => ({ path: i.path.map(String), message: i.message })));
  return r.data;
}

/** Provider rules the schema cannot know: enabled, adapter present, transport/route/filter supported. */
async function resolveProviders(
  db: Db,
  registry: ProviderRegistry,
  r: CreateMonitoringRequest,
): Promise<Provider[]> {
  const rows = await db.provider.findMany({ where: { slug: { in: r.providerSlugs } } });
  const issues: Issue[] = [];
  for (const slug of r.providerSlugs) {
    const row = rows.find((p) => p.slug === slug);
    const adapter = registry.get(slug);
    const name = row?.name ?? slug;
    if (!row || !adapter) issues.push({ path: ['providerSlugs'], message: `ارائه‌دهنده ناشناخته: ${slug}` });
    else if (!row.enabled) issues.push({ path: ['providerSlugs'], message: `${name} غیرفعال است` });
    else if (!adapter.capabilities.transportTypes.includes(r.transportType))
      issues.push({ path: ['providerSlugs'], message: `${name} این نوع سفر را پشتیبانی نمی‌کند` });
    else if (!supportsRoute(adapter, r.transportType, r.origin, r.destination))
      issues.push({ path: ['providerSlugs'], message: `${name} این مسیر را پشتیبانی نمی‌کند` });
    else if (
      r.filters.trainCompartment &&
      r.filters.trainCompartment !== 'ANY' &&
      !adapter.capabilities.reportsTrainCompartment
    )
      issues.push({
        path: ['filters', 'trainCompartment'],
        message: `${name} نوع کوپه (جنسیت) را گزارش نمی‌کند؛ این فیلتر برای آن قابل اعمال نیست`,
      });
    else if (r.filters.trainWagon && r.filters.trainWagon !== 'ANY' && !adapter.capabilities.reportsWagonType)
      issues.push({
        path: ['filters', 'trainWagon'],
        message: `${name} نوع واگن (کوپه‌ای/سالنی) را گزارش نمی‌کند`,
      });
  }
  if (issues.length) fail(issues);
  return rows;
}

function defaultTitle(
  r: Pick<CreateMonitoringRequest, 'transportType' | 'origin' | 'destination' | 'departureDate'>,
) {
  return `${TRANSPORT_LABELS[r.transportType]} ${cityName(r.origin)} ← ${cityName(r.destination)} · ${formatFaDate(r.departureDate)}`;
}

/** True when the title was generated (current or pre-2026-11-26 format), i.e. the user did not write one. */
export function isAutoTitle(r: {
  title: string;
  transportType: CreateMonitoringRequest['transportType'];
  origin: string;
  destination: string;
  departureDate: Date;
}): boolean {
  const date = r.departureDate.toISOString().slice(0, 10);
  const legacy = `${TRANSPORT_LABELS[r.transportType]} ${cityName(r.origin)} ← ${cityName(r.destination)} ${date}`;
  return r.title === legacy || r.title === defaultTitle({ ...r, departureDate: date });
}

const legsOf = (r: { returnDate?: string | null | undefined }): TripLeg[] =>
  r.returnDate ? ['OUTBOUND', 'RETURN'] : ['OUTBOUND'];

function columns(r: CreateMonitoringRequest) {
  return {
    title: r.title || defaultTitle(r),
    transportType: r.transportType,
    origin: r.origin,
    destination: r.destination,
    departureDate: new Date(`${r.departureDate}T00:00:00Z`),
    returnDate: r.returnDate ? new Date(`${r.returnDate}T00:00:00Z`) : null,
    adults: r.passengers.adults,
    children: r.passengers.children,
    infants: r.passengers.infants,
    filters: r.filters,
    checkIntervalMinutes: r.checkIntervalMinutes,
    notifyPartial: r.notifications.notifyPartial,
    partialMinSeats: r.notifications.partialMinSeats,
    notifyProviderErrors: r.notifications.notifyProviderErrors,
    // Nothing to monitor once the last leg's travel day is over (Tehran time).
    expiresAt: endOfTehranDay(r.returnDate ?? r.departureDate),
  };
}

export async function createMonitoringRequest(
  db: Db,
  registry: ProviderRegistry,
  userId: string,
  input: unknown,
  now = new Date(),
): Promise<MonitoringRequest> {
  const r = parse(input);
  const providers = await resolveProviders(db, registry, r);
  return db.$transaction(async (tx) => {
    const created = await tx.monitoringRequest.create({ data: { userId, ...columns(r) } });
    await tx.monitoringProvider.createMany({
      data: providers.flatMap((p) =>
        legsOf(r).map((leg) => ({ requestId: created.id, providerId: p.id, leg, nextCheckAt: now })),
      ),
    });
    return created;
  });
}

/** The editable definition of a stored request, in API/form shape. */
export function toInput(r: MonitoringRequest & { targets: (MonitoringProvider & { provider: Provider })[] }) {
  return {
    title: r.title,
    transportType: r.transportType,
    origin: r.origin,
    destination: r.destination,
    departureDate: r.departureDate.toISOString().slice(0, 10),
    returnDate: r.returnDate ? r.returnDate.toISOString().slice(0, 10) : null,
    passengers: { adults: r.adults, children: r.children, infants: r.infants },
    providerSlugs: [...new Set(r.targets.map((t) => t.provider.slug))],
    checkIntervalMinutes: r.checkIntervalMinutes,
    filters: (r.filters ?? {}) as Record<string, unknown>,
    notifications: {
      notifyPartial: r.notifyPartial,
      partialMinSeats: r.partialMinSeats,
      notifyProviderErrors: r.notifyProviderErrors,
    },
  };
}

async function load(db: Db, userId: string, id: string) {
  const r = await db.monitoringRequest.findFirst({
    where: { id, userId },
    include: { targets: { include: { provider: true } } },
  });
  if (!r) throw new NotFoundError('monitoring request not found');
  return r;
}

const SEARCH_FIELDS = [
  'transportType',
  'origin',
  'destination',
  'departureDate',
  'passengers',
  'filters',
] as const;

/** PATCH: merges the patch over the stored definition and validates the result as a whole. */
export async function updateMonitoringRequest(
  db: Db,
  registry: ProviderRegistry,
  userId: string,
  id: string,
  patch: unknown,
  now = new Date(),
): Promise<MonitoringRequest> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch))
    fail([{ path: [], message: 'invalid body' }]);
  const existing = await load(db, userId, id);
  const before = toInput(existing);
  const merged = { ...before, ...(patch as Record<string, unknown>) };
  const r = parse(merged);
  const providers = await resolveProviders(db, registry, r);

  // If what we search for changed, the stored availability state no longer describes this request.
  const searchChanged = SEARCH_FIELDS.some(
    (f) => JSON.stringify(before[f]) !== JSON.stringify((r as Record<string, unknown>)[f]),
  );
  const wanted = new Set(providers.flatMap((p) => legsOf(r).map((leg) => `${p.id}|${leg}`)));
  const have = new Set(existing.targets.map((t) => `${t.providerId}|${t.leg}`));

  return db.$transaction(async (tx) => {
    const updated = await tx.monitoringRequest.update({
      where: { id },
      data: {
        ...columns(r),
        ...(existing.status === 'EXPIRED' && endOfTehranDay(r.returnDate ?? r.departureDate) > now
          ? { status: 'ACTIVE' as const }
          : {}),
        ...(searchChanged ? { latestStatus: null, latestObservedAt: null } : {}),
      },
    });
    await tx.monitoringProvider.deleteMany({
      where: {
        requestId: id,
        NOT: {
          OR: [...wanted].map((k) => ({ providerId: k.split('|')[0], leg: k.split('|')[1] as TripLeg })),
        },
      },
    });
    const missing = [...wanted].filter((k) => !have.has(k));
    if (missing.length) {
      await tx.monitoringProvider.createMany({
        data: missing.map((k) => ({
          requestId: id,
          providerId: k.split('|')[0]!,
          leg: k.split('|')[1] as TripLeg,
          nextCheckAt: now,
        })),
      });
    }
    if (searchChanged) {
      await tx.monitoringProvider.updateMany({
        where: { requestId: id },
        data: {
          nextCheckAt: now,
          lastStatus: null,
          lastReason: null,
          lastFingerprint: null,
          lastObservedAt: null,
          lastCheckedAt: null,
          availableSince: null,
          consecutiveFailures: 0,
          nextRetryAt: null,
        },
      });
    }
    return updated;
  });
}

export async function setRequestPaused(
  db: Db,
  userId: string,
  id: string,
  paused: boolean,
  now = new Date(),
) {
  const r = await load(db, userId, id);
  if (r.status === 'EXPIRED') throw new ValidationError('درخواست منقضی شده است؛ ابتدا تاریخ را ویرایش کنید');
  return db.$transaction(async (tx) => {
    if (!paused)
      await tx.monitoringProvider.updateMany({ where: { requestId: id }, data: { nextCheckAt: now } });
    return tx.monitoringRequest.update({ where: { id }, data: { status: paused ? 'PAUSED' : 'ACTIVE' } });
  });
}

export async function deleteMonitoringRequest(db: Db, userId: string, id: string) {
  const r = await db.monitoringRequest.deleteMany({ where: { id, userId } });
  if (!r.count) throw new NotFoundError('monitoring request not found');
}
