import { expect, test, type Page } from '@playwright/test';

const CLINIC_ID = '00000000-0000-4000-8000-000000000301';
const DOCTOR_ID = '00000000-0000-4000-8000-000000000401';
const USER_ID = '00000000-0000-4000-8000-000000000101';

type Entry = {
  id: string;
  action: string;
  summary: string;
  source: 'automatic' | 'manual';
  occurredAt: string;
};

async function mockActivityApi(page: Page) {
  const listRequests: URL[] = [];
  const manualRequests: unknown[] = [];
  const unexpected: string[] = [];
  const entries: Entry[] = Array.from({ length: 35 }, (_, index) => ({
    id: `activity-${index}`,
    action: 'appointment.updated',
    summary: `Appointment activity ${index + 1}`,
    source: 'automatic',
    occurredAt: `2026-11-22T09:${String(59 - index).padStart(2, '0')}:00.000Z`,
  }));
  const filteredEntry: Entry = {
    id: 'filtered-1',
    action: 'schedule.updated',
    summary: 'Updated my Wednesday working hours.',
    source: 'automatic',
    occurredAt: '2026-11-21T08:00:00.000Z',
  };

  await page.addInitScript(
    ({ clinicId, doctorId, userId }) => {
      localStorage.setItem(
        'vaidya_shared_auth_session_v1',
        JSON.stringify({
          version: 1,
          token: 'doctor-activity-test-token',
          profile: { userId, clinicId, doctorId, role: 'doctor' },
        }),
      );
    },
    { clinicId: CLINIC_ID, doctorId: DOCTOR_ID, userId: USER_ID },
  );

  await page.route('**/api/backend/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/backend', '');
    const method = request.method();
    let data: unknown;
    if (!request.headers().authorization) {
      await route.fulfill({
        status: 401,
        json: {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Sign in required.',
            request_id: 'activity-auth',
          },
        },
      });
      return;
    }
    if (path === '/v1/me') {
      data = {
        user: {
          id: USER_ID,
          name: 'Dr. Activity Test',
          email: 'activity@example.test',
          phone: null,
          platform_role: null,
          active: true,
        },
        clinics: [{ clinic_id: CLINIC_ID, role: 'doctor', doctor_id: DOCTOR_ID, active: true }],
      };
    } else if (path.endsWith('/profile')) {
      data = {
        clinic: {
          name: 'Activity Test Clinic',
          clinic_unique_number: 1003,
          primary_phone: '9876543210',
          address_line1: '42 Clinic Road',
          address_line2: 'Central Park',
          city: 'Chennai',
          state: 'Tamil Nadu',
          postal_code: '600097',
          country: 'India',
          timezone: 'Asia/Kolkata',
        },
      };
    } else if (path.endsWith('/doctor-activity/events') && method === 'POST') {
      data = { ...filteredEntry, id: 'page-view', summary: 'Opened Activity Log.' };
    } else if (path.endsWith('/doctor-activity') && method === 'GET') {
      listRequests.push(url);
      const filtered = Boolean(url.searchParams.get('from') || url.searchParams.get('to'));
      const cursor = url.searchParams.get('cursor');
      data = {
        entries: filtered ? [filteredEntry] : cursor ? entries.slice(30) : entries.slice(0, 30),
        nextCursor: filtered || cursor ? null : 'activity-next-page',
        timezone: 'Asia/Kolkata',
        earliestDate: '2026-08-22',
        todayDate: '2026-11-22',
      };
    } else if (path.endsWith('/doctor-activity') && method === 'POST') {
      const body = request.postDataJSON() as { summary: string };
      manualRequests.push(body);
      const entry: Entry = {
        id: 'manual-entry',
        action: 'manual',
        source: 'manual',
        summary: body.summary,
        occurredAt: '2026-11-22T11:00:00.000Z',
      };
      entries.unshift(entry);
      data = entry;
    } else if (path.endsWith('/doctors')) {
      data = {
        doctors: [
          {
            id: DOCTOR_ID,
            name: 'Dr. Activity Test',
            qualification: 'MBBS, MD',
            user_id: USER_ID,
            active: true,
          },
        ],
      };
    } else if (path.endsWith('/doctor-services')) data = { doctor_services: [] };
    else if (path.endsWith('/services')) data = { services: [] };
    else {
      unexpected.push(`${method} ${path}`);
      data = {};
    }
    await route.fulfill({
      status: 200,
      json: { data, meta: { request_id: 'doctor-activity-e2e', debug: null } },
    });
  });
  return { listRequests, manualRequests, unexpected };
}

test('doctor activity navigation, latest 30, pagination, date filters and immutable manual entries', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const api = await mockActivityApi(page);
  await page.goto('/doctor/activity-log');
  await expect(page.getByRole('heading', { name: 'Activity Log', exact: true })).toBeVisible();
  await expect(page.getByText('30 entries shown · 30 per page')).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Doctor navigation', exact: true });
  const links = nav.getByRole('link');
  await expect(links.nth(0)).toContainText('Today');
  await expect(links.nth(1)).toHaveText(/Activity Log/);
  await expect(links.nth(1)).toHaveAttribute('href', '/doctor/activity-log');
  await expect(links.nth(1)).toHaveAttribute('aria-current', 'page');
  const log = page.getByRole('region', { name: 'Recorded activity' });
  await expect(log.getByRole('article')).toHaveCount(30);
  await expect(log.getByRole('button', { name: /edit|delete|remove/i })).toHaveCount(0);
  await expect(page.getByLabel('From', { exact: true })).toHaveAttribute('min', '2026-08-22');
  await expect(page.getByLabel('To', { exact: true })).toHaveAttribute('max', '2026-11-22');

  await page.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect(log.getByRole('article')).toHaveCount(35);
  await expect(page.getByText('Appointment activity 35', { exact: true })).toBeVisible();
  expect(api.listRequests.at(-1)?.searchParams.get('cursor')).toBe('activity-next-page');

  await page.getByLabel('From', { exact: true }).fill('2026-11-21');
  await page.getByLabel('To', { exact: true }).fill('2026-11-21');
  await page.getByRole('combobox', { name: 'Sort by', exact: true }).selectOption('asc');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(
    page.getByText('Updated my Wednesday working hours.', { exact: true }),
  ).toBeVisible();
  await expect(log.getByRole('article')).toHaveCount(1);
  const filteredRequest = api.listRequests.at(-1)!;
  expect(Object.fromEntries(filteredRequest.searchParams)).toEqual({
    from: '2026-11-21',
    to: '2026-11-21',
    order: 'asc',
  });

  await page.getByRole('button', { name: '+ Add activity', exact: true }).click();
  await page.getByLabel('Activity details').fill('  Discussed follow-up arrangements.  ');
  await page.getByRole('button', { name: 'Save activity' }).click();
  await expect(page.getByText('Activity added.', { exact: true })).toBeVisible();
  await expect(log.getByText('Discussed follow-up arrangements.', { exact: true })).toBeVisible();
  await expect(log.getByText('Manual activity', { exact: true })).toBeVisible();
  await expect(log.getByRole('article')).toHaveCount(30);
  expect(api.manualRequests).toEqual([{ summary: 'Discussed follow-up arrangements.' }]);
  expect(Object.fromEntries(api.listRequests.at(-1)!.searchParams)).toEqual({ order: 'desc' });
  await expect(page.getByLabel('Activity details')).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath('doctor-activity-desktop.png'),
    fullPage: false,
  });
  expect(api.unexpected).toEqual([]);
});

test('doctor activity filters and manual form fit a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockActivityApi(page);
  await page.goto('/doctor/activity-log');
  await expect(page.getByText('30 entries shown · 30 per page')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Doctor mobile navigation', exact: true });
  await expect(nav.getByRole('link', { name: 'Activity Log', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('button', { name: '+ Add activity', exact: true }).click();
  await expect(page.getByLabel('Activity details')).toBeFocused();
  await page
    .getByLabel('Activity details')
    .fill('A manual activity with details that should wrap naturally on a small screen.');
  await expect(page.getByRole('button', { name: 'Save activity' })).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: test.info().outputPath('doctor-activity-mobile.png'),
    fullPage: false,
  });
  expect(api.unexpected).toEqual([]);
});
