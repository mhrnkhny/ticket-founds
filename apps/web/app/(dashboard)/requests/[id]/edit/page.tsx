import { CITIES, type SearchFilters } from '@tm/contracts';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/display';
import { providerChoices } from '@/features/requests/provider-choices';
import { RequestForm } from '@/features/requests/request-form';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'ویرایش درخواست' };

export default async function EditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const r = await db()
    .monitoringRequest.findFirst({
      where: { id, userId: user.id },
      include: { targets: { include: { provider: true } } },
    })
    .catch(() => null);
  if (!r) notFound();
  const f = (r.filters ?? {}) as SearchFilters;
  const toman = (rial?: number) => (rial === undefined ? '' : String(Math.round(rial / 10)));
  return (
    <>
      <PageHeader title="ویرایش درخواست پایش" description={r.title} />
      <RequestForm
        mode="edit"
        requestId={r.id}
        cities={[...CITIES]}
        providers={await providerChoices()}
        defaults={{
          title: r.title,
          transportType: r.transportType,
          origin: r.origin,
          destination: r.destination,
          departureDate: r.departureDate.toISOString().slice(0, 10),
          roundTrip: !!r.returnDate,
          returnDate: r.returnDate?.toISOString().slice(0, 10) ?? '',
          adults: r.adults,
          children: r.children,
          infants: r.infants,
          providerSlugs: [...new Set(r.targets.map((t) => t.provider.slug))],
          checkIntervalMinutes: r.checkIntervalMinutes,
          priceMinToman: toman(f.priceMin),
          priceMaxToman: toman(f.priceMax),
          departureTimeFrom: f.departureTimeFrom ?? '',
          departureTimeTo: f.departureTimeTo ?? '',
          trainCompartment: f.trainCompartment ?? 'ANY',
          trainWagon: f.trainWagon ?? 'ANY',
          notifyPartial: r.notifyPartial,
          partialMinSeats: r.partialMinSeats,
          notifyProviderErrors: r.notifyProviderErrors,
        }}
      />
    </>
  );
}
