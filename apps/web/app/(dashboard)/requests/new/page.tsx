import { CITIES, addDays, tehranDate } from '@tm/contracts';
import { getAppSettings } from '@tm/monitoring';
import { PageHeader } from '@/components/display';
import { providerChoices } from '@/features/requests/provider-choices';
import { RequestForm } from '@/features/requests/request-form';
import { db } from '@/lib/db';

export const metadata = { title: 'درخواست جدید' };

export default async function NewRequestPage() {
  const [providers, settings] = await Promise.all([providerChoices(), getAppSettings(db())]);
  return (
    <>
      <PageHeader
        title="درخواست پایش جدید"
        description="سیستم مسیر را در ارائه‌دهندگان انتخابی بررسی و در صورت یافتن ظرفیت، از طریق تلگرام اطلاع می‌دهد."
      />
      <RequestForm
        mode="create"
        cities={[...CITIES]}
        providers={providers}
        defaults={{
          title: '',
          transportType: 'TRAIN',
          origin: 'tehran',
          destination: 'mashhad',
          departureDate: addDays(tehranDate(new Date()), 7),
          roundTrip: false,
          returnDate: '',
          adults: 1,
          children: 0,
          infants: 0,
          providerSlugs: providers
            .filter((p) => p.usable && p.transportTypes.includes('TRAIN'))
            .map((p) => p.slug),
          checkIntervalMinutes: settings.defaultCheckIntervalMinutes,
          priceMinToman: '',
          priceMaxToman: '',
          departureTimeFrom: '',
          departureTimeTo: '',
          trainCompartment: 'ANY',
          trainWagon: 'ANY',
          notifyPartial: settings.defaultNotifyPartial,
          partialMinSeats: 1,
          notifyProviderErrors: false,
        }}
      />
    </>
  );
}
