import { type Page, expect, test } from '@playwright/test';
import { BOOTSTRAP_SECRET } from '../playwright.config';

/**
 * Full administrator journey against the production build. Uses ONLY the fixture provider
 * ("ارائه‌دهنده آزمایشی"), whose data is labelled as test data, and a mock Telegram API.
 */
test.describe.configure({ mode: 'serial' });

const ADMIN = { name: 'مدیر آزمایشی', email: 'admin@example.test', password: 'correct-horse-battery-staple' };
const FIXTURE = /ارائه‌دهنده آزمایشی/;

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('ایمیل').fill(ADMIN.email);
  await page.getByLabel('رمز عبور').fill(ADMIN.password);
  await page.getByRole('button', { name: 'ورود' }).click();
  await expect(page.getByRole('heading', { name: 'نمای کلی' })).toBeVisible();
}

/** Selects only the fixture provider so no real ticket website is contacted. */
async function onlyFixtureProvider(page: Page) {
  for (const box of await page.getByRole('checkbox').all()) {
    const label = (await box.locator('xpath=..').textContent()) ?? '';
    const checked = (await box.getAttribute('aria-checked')) === 'true';
    const want = FIXTURE.test(label);
    if (checked !== want && (await box.isEnabled())) await box.click();
  }
}

async function createRequest(
  page: Page,
  transport: 'قطار' | 'هواپیما' | 'اتوبوس',
  adults: number,
  title: string,
) {
  await page.goto('/requests/new');
  await page.getByRole('radio', { name: transport }).click();
  if (transport !== 'قطار') {
    await page.getByLabel('مبدأ', { exact: true }).click();
    await page.getByRole('option', { name: 'تهران' }).click();
    await page.getByLabel('مقصد', { exact: true }).click();
    await page.getByRole('option', { name: 'مشهد' }).click();
  }
  await page.getByLabel('بزرگسال').fill(String(adults));
  await onlyFixtureProvider(page);
  await page.getByLabel('عنوان (اختیاری)').fill(title);
  await page.getByRole('button', { name: 'ایجاد درخواست پایش' }).click();
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

test('unauthenticated users are sent to setup, then login', async ({ page }) => {
  await page.goto('/requests');
  await expect(page).toHaveURL(/\/setup$/);
});

test('setup rejects a wrong bootstrap secret and creates the first administrator', async ({ page }) => {
  await page.goto('/setup');
  await page.getByLabel('نام').fill(ADMIN.name);
  await page.getByLabel('ایمیل').fill(ADMIN.email);
  await page.getByLabel('رمز عبور (حداقل ۱۲ کاراکتر)').fill(ADMIN.password);
  await page.getByLabel('کلید راه‌اندازی').fill('wrong-secret');
  await page.getByRole('button', { name: 'ایجاد مدیر سیستم' }).click();
  await expect(page.getByText('کلید راه‌اندازی نادرست است.')).toBeVisible();

  await page.getByLabel('کلید راه‌اندازی').fill(BOOTSTRAP_SECRET);
  await page.getByRole('button', { name: 'ایجاد مدیر سیستم' }).click();
  await expect(page.getByText('مدیر سیستم ایجاد شد')).toBeVisible();

  await page.goto('/setup');
  await expect(page).toHaveURL(/\/login$/); // setup closes once an admin exists
});

test('login rejects a wrong password and accepts the right one', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('ایمیل').fill(ADMIN.email);
  await page.getByLabel('رمز عبور').fill('not-the-password');
  await page.getByRole('button', { name: 'ورود' }).click();
  await expect(page.getByText('ایمیل یا رمز عبور نادرست است.')).toBeVisible();
  await login(page);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});

test.describe('signed in', () => {
  // One sign-in for the whole journey: the login rate limit (5 per 5 min) would otherwise trip.
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await login(page);
  });
  test.afterAll(async () => page.close());

  test('configure Telegram and deliver a test notification', async ({ request }) => {
    await page.goto('/settings');
    await page.getByLabel('شناسه چت (Chat ID)').fill('424242');
    await page.getByRole('button', { name: 'ذخیره', exact: true }).first().click();
    await expect(page.getByText('شناسه چت ذخیره شد')).toBeVisible();
    await page.getByRole('button', { name: 'ارسال پیام آزمایشی' }).click();
    await expect(page.getByText('پیام آزمایشی ارسال شد')).toBeVisible();
    const messages = (await (await request.get('http://127.0.0.1:3199/__messages')).json()) as {
      chatId: string;
      text: string;
    }[];
    expect(messages.at(-1)).toMatchObject({ chatId: '424242' });
    expect(messages.at(-1)!.text).toContain('اتصال ربات تلگرام برقرار است');
    expect(messages.at(-1)!.text).not.toMatch(/[0-9]/); // Persian digits only
  });

  test('pick a Telegram group found by the bot and send to it', async ({ request }) => {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'یافتن گفتگوها' }).click();
    await expect(page.getByText('گروه سفر')).toBeVisible();
    await page.getByRole('button', { name: 'انتخاب' }).click();
    await expect(page.getByText('گفتگو انتخاب شد')).toBeVisible();
    await expect(page.getByLabel('شناسه چت (Chat ID)')).toHaveValue('-1001234567890');
    await page.waitForTimeout(10_500); // test messages are limited to one per 10 s
    await page.getByRole('button', { name: 'ارسال پیام آزمایشی' }).click();
    await expect(page.getByText('پیام آزمایشی ارسال شد')).toBeVisible();
    const messages = (await (await request.get('http://127.0.0.1:3199/__messages')).json()) as {
      chatId: string;
    }[];
    expect(messages.at(-1)!.chatId).toBe('-1001234567890');
    // Switch back so later alerts go to the original test chat.
    await page.getByLabel('شناسه چت (Chat ID)').fill('424242');
    await page.getByRole('button', { name: 'ذخیره', exact: true }).first().click();
    await expect(page.getByText('شناسه چت ذخیره شد')).toBeVisible();
  });

  test('create, check, edit, pause/resume a train request (6 passengers, 4 seats → partial)', async ({
    request,
  }) => {
    await createRequest(page, 'قطار', 6, 'قطار آزمایشی ۶ نفره');

    // Manual check runs the real engine against the fixture provider: 4 free seats for 6 passengers.
    await page.getByRole('button', { name: 'بررسی اکنون' }).click();
    await expect(page.getByText('بررسی انجام شد؛ نتایج به‌روز شد')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('موجودی ناقص').first()).toBeVisible();
    await expect(page.getByText('داده آزمایشی').first()).toBeVisible();

    await page.getByRole('tab', { name: 'تاریخچه بررسی‌ها' }).click();
    await expect(page.getByRole('tabpanel').getByText('موفق').first()).toBeVisible();

    // Edit: 4 passengers → the same 4 seats are now a full match and an alert goes out.
    await page.getByRole('link', { name: 'ویرایش' }).click();
    await page.getByLabel('بزرگسال').fill('4');
    await page.getByRole('button', { name: 'ذخیره تغییرات' }).click();
    await expect(page.getByText('تغییرات ذخیره شد')).toBeVisible();
    await page.getByRole('button', { name: 'بررسی اکنون' }).click();
    await expect(page.getByText('بررسی انجام شد؛ نتایج به‌روز شد')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('موجود', { exact: true }).first()).toBeVisible();

    const messages = (await (await request.get('http://127.0.0.1:3199/__messages')).json()) as {
      text: string;
    }[];
    const alert = messages.find((m) => m.text.includes('ظرفیت پیدا شد'));
    expect(alert?.text).toContain('داده آزمایشی'); // fixture data is never presented as a real ticket
    await page.getByRole('tab', { name: 'اعلان‌ها' }).click();
    await expect(page.getByRole('tabpanel').getByText('ارسال شد')).toBeVisible();

    await page.getByRole('button', { name: 'توقف' }).click();
    await expect(page.getByText('پایش متوقف شد')).toBeVisible();
    await expect(page.getByText('متوقف', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'ادامه' }).click();
    await expect(page.getByText('پایش از سر گرفته شد')).toBeVisible();
  });

  test('create flight and bus requests; list, filter and delete', async () => {
    await createRequest(page, 'هواپیما', 2, 'پرواز آزمایشی');
    await createRequest(page, 'اتوبوس', 3, 'اتوبوس آزمایشی');

    await page.goto('/requests?transportType=BUS');
    await expect(page.getByRole('link', { name: 'اتوبوس آزمایشی' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'پرواز آزمایشی' })).toHaveCount(0);

    await page.goto('/requests');
    const href = await page.getByRole('link', { name: 'پرواز آزمایشی' }).getAttribute('href');
    await page.goto(href!); // fresh load: Next keeps the previous route mounted (hidden) for back navigation
    await page.getByRole('button', { name: 'حذف' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'حذف' }).click();
    await expect(page).toHaveURL(/\/requests$/);
    await expect(page.getByRole('link', { name: 'پرواز آزمایشی' })).toHaveCount(0);
  });

  test('invalid input is rejected by the API with field errors', async () => {
    const res = await page.request.post('/api/v1/monitoring-requests', {
      headers: { origin: 'http://localhost:3100' },
      data: {
        transportType: 'TRAIN',
        origin: 'tehran',
        destination: 'tehran',
        departureDate: '2020-01-01',
        passengers: { adults: 6, children: 4, infants: 0 },
        providerSlugs: ['test-fixture'],
        checkIntervalMinutes: 5,
        notifications: { notifyPartial: false, partialMinSeats: 1, notifyProviderErrors: false },
      },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    const paths = body.error.details.map((d: { path: string[] }) => d.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['destination', 'departureDate', 'passengers.children']));

    const csrf = await page.request.post('/api/v1/monitoring-requests', {
      headers: { origin: 'https://evil.example' },
      data: {},
    });
    expect(csrf.status()).toBe(403);
  });

  test('dashboard pages render', async () => {
    for (const [path, heading] of [
      ['/providers', 'ارائه‌دهندگان'],
      ['/availability', 'تاریخچه موجودی'],
      ['/notifications', 'اعلان‌های تلگرام'],
      ['/health', 'سلامت سیستم'],
      ['/settings', 'تنظیمات'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }
    await page.goto('/providers');
    await expect(page.getByText('مسدود').first()).toBeVisible(); // Raja is shown as blocked, not operational
  });

  test('logout protects the dashboard again', async () => {
    await page.getByRole('button', { name: 'خروج' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test('login is rate-limited after repeated failures', async ({ page }) => {
  await page.goto('/login');
  for (let i = 0; i < 6; i++) {
    await page.getByLabel('ایمیل').fill(ADMIN.email);
    await page.getByLabel('رمز عبور').fill(`wrong-password-${i}`);
    await page.getByRole('button', { name: 'ورود' }).click();
    await expect(page.getByRole('button', { name: 'ورود' })).toBeEnabled();
  }
  await expect(page.getByText('تلاش‌های زیاد؛ چند دقیقه بعد دوباره امتحان کنید.')).toBeVisible();
});
