import type { TransportType } from './domain';

export interface City {
  id: string;
  nameFa: string;
  nameEn: string;
  /** Transport types this city is served by at all. Provider adapters decide what they can actually search. */
  modes: readonly TransportType[];
}

const ALL: readonly TransportType[] = ['TRAIN', 'FLIGHT', 'BUS'];
const AIR_BUS: readonly TransportType[] = ['FLIGHT', 'BUS'];
const TRAIN_BUS: readonly TransportType[] = ['TRAIN', 'BUS'];

export const CITIES: readonly City[] = [
  { id: 'tehran', nameFa: 'تهران', nameEn: 'Tehran', modes: ALL },
  { id: 'mashhad', nameFa: 'مشهد', nameEn: 'Mashhad', modes: ALL },
  { id: 'isfahan', nameFa: 'اصفهان', nameEn: 'Isfahan', modes: ALL },
  { id: 'shiraz', nameFa: 'شیراز', nameEn: 'Shiraz', modes: ALL },
  { id: 'tabriz', nameFa: 'تبریز', nameEn: 'Tabriz', modes: ALL },
  { id: 'ahvaz', nameFa: 'اهواز', nameEn: 'Ahvaz', modes: ALL },
  { id: 'yazd', nameFa: 'یزد', nameEn: 'Yazd', modes: ALL },
  { id: 'kerman', nameFa: 'کرمان', nameEn: 'Kerman', modes: ALL },
  { id: 'bandar-abbas', nameFa: 'بندرعباس', nameEn: 'Bandar Abbas', modes: ALL },
  { id: 'zahedan', nameFa: 'زاهدان', nameEn: 'Zahedan', modes: ALL },
  { id: 'gorgan', nameFa: 'گرگان', nameEn: 'Gorgan', modes: ALL },
  { id: 'sari', nameFa: 'ساری', nameEn: 'Sari', modes: ALL },
  { id: 'rasht', nameFa: 'رشت', nameEn: 'Rasht', modes: ALL },
  { id: 'zanjan', nameFa: 'زنجان', nameEn: 'Zanjan', modes: ALL },
  { id: 'arak', nameFa: 'اراک', nameEn: 'Arak', modes: ALL },
  { id: 'hamedan', nameFa: 'همدان', nameEn: 'Hamedan', modes: ALL },
  { id: 'kermanshah', nameFa: 'کرمانشاه', nameEn: 'Kermanshah', modes: ALL },
  { id: 'urmia', nameFa: 'ارومیه', nameEn: 'Urmia', modes: ALL },
  { id: 'semnan', nameFa: 'سمنان', nameEn: 'Semnan', modes: ALL },
  { id: 'qom', nameFa: 'قم', nameEn: 'Qom', modes: TRAIN_BUS },
  { id: 'kashan', nameFa: 'کاشان', nameEn: 'Kashan', modes: TRAIN_BUS },
  { id: 'qazvin', nameFa: 'قزوین', nameEn: 'Qazvin', modes: TRAIN_BUS },
  { id: 'bushehr', nameFa: 'بوشهر', nameEn: 'Bushehr', modes: AIR_BUS },
  { id: 'ardabil', nameFa: 'اردبیل', nameEn: 'Ardabil', modes: ALL },
  { id: 'kish', nameFa: 'کیش', nameEn: 'Kish', modes: ['FLIGHT'] },
];

const BY_ID = new Map(CITIES.map((c) => [c.id, c]));

export function getCity(id: string): City | undefined {
  return BY_ID.get(id);
}

export function citiesFor(transport: TransportType): City[] {
  return CITIES.filter((c) => c.modes.includes(transport));
}

export function cityName(id: string): string {
  return BY_ID.get(id)?.nameFa ?? id;
}
