import { getPortalCookie, seedPortalCookie } from './portal-session.fixture';
import { expect, test, type Page } from '@playwright/test';

const CLINIC_ID = '00000000-0000-4000-8000-000000000301';
const ADMIN_ID = '00000000-0000-4000-8000-000000000101';
const DOCTOR_ID = '00000000-0000-4000-8000-000000000401';
const ARCHIVED_DOCTOR_ID = '00000000-0000-4000-8000-000000000402';

type Entry = {
  id: string;
  action: string;
  summary: string;
  source: 'automatic' | 'manual';
  occurredAt: string;
  actorRole: 'clinic_admin' | 'doctor';
  actorName: string;
  doctorId: string | null;
};

async function mockActivityApi(page: Page) {
  const listRequests: URL[] = [];
  const unexpected: string[] = [];
  const entries: Entry[] = Array.from({ length: 35 }, (_, index) => ({
    id: `clinic-activity-${index}`,
    action: 'appointment.updated',
    summary: `Clinic activity ${index + 1}`,
    source: 'automatic',
    occurredAt: `2026-11-22T09:${String(59 - index).padStart(2, '0')}:00.000Z`,
    actorRole: index % 2 ? 'doctor' : 'clinic_admin',
    actorName: index % 2 ? 'Dr. Asha' : 'Clinic Manager',
    doctorId: index % 2 ? DOCTOR_ID : null,
  }));
  await seedPortalCookie(page, 'fixture-session');

  await page.route('**/api/backend/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/backend', '');
    const method = request.method();
    let data: unknown;
    if (!(await getPortalCookie(request))) {
      await route.fulfill({
        status: 401,
        json: {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Sign in required.',
            request_id: 'clinic-activity-auth',
          },
        },
      });
      return;
    }
    if (path === '/v1/me') {
      data = {
        session_id: 'fixture-session',
        user: {
          id: ADMIN_ID,
          name: 'Clinic Manager',
          email: 'admin@example.test',
          phone: null,
          platform_role: null,
          active: true,
        },
        clinics: [{ clinic_id: CLINIC_ID, role: 'clinic_admin', doctor_id: null, active: true }],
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
    } else if (path.endsWith('/activity-log') && method === 'GET') {
      listRequests.push(url);
      const doctorId = url.searchParams.get('doctor_id');
      const adminOnly = url.searchParams.get('actor_role') === 'clinic_admin';
      const cursor = url.searchParams.get('cursor');
      const filtered = Boolean(
        doctorId || adminOnly || url.searchParams.get('from') || url.searchParams.get('to'),
      );
      const filteredEntry: Entry = {
        id: 'filtered',
        action: 'schedule.updated',
        summary: doctorId
          ? 'Doctor-specific activity for the selected day.'
          : 'Clinic admin activity for the selected day.',
        source: 'automatic',
        occurredAt: '2026-11-21T08:00:00.000Z',
        actorRole: doctorId ? 'doctor' : 'clinic_admin',
        actorName:
          doctorId === ARCHIVED_DOCTOR_ID
            ? 'Dr. Archived'
            : doctorId
              ? 'Dr. Asha'
              : 'Clinic Manager',
        doctorId,
      };
      data = {
        entries: filtered ? [filteredEntry] : cursor ? entries.slice(30) : entries.slice(0, 30),
        doctors: [
          { id: DOCTOR_ID, name: 'Dr. Asha' },
          { id: ARCHIVED_DOCTOR_ID, name: 'Dr. Archived' },
        ],
        nextCursor: filtered || cursor ? null : 'clinic-next-page',
        timezone: 'Asia/Kolkata',
        earliestDate: '2026-08-22',
        todayDate: '2026-11-22',
      };
    } else {
      unexpected.push(`${method} ${path}`);
      data = {};
    }
    await route.fulfill({
      status: 200,
      json: { data, meta: { request_id: 'clinic-activity-e2e', debug: null } },
    });
  });
  return { listRequests, unexpected };
}

test('clinic admin Activity Log combines actors and immediately filters doctors and dates without add controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const api = await mockActivityApi(page);
  await page.goto('/activity-log');
  await expect(page.getByRole('heading', { name: 'Activity Log', exact: true })).toBeVisible();
  await expect(page.getByText('30 entries shown · 30 per page')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  const activityLink = nav.getByRole('link', { name: 'Activity Log', exact: true });
  await expect(activityLink).toHaveAttribute('href', '/activity-log');
  await expect(activityLink).toHaveAttribute('aria-current', 'page');
  const log = page.getByRole('region', { name: 'Recorded activity' });
  await expect(log.getByRole('article')).toHaveCount(30);
  await expect(log.getByText('Dr. Asha', { exact: false }).first()).toBeVisible();
  await expect(log.getByText('Clinic Manager', { exact: false }).first()).toBeVisible();
  await expect(log.getByRole('button', { name: /edit|delete|remove/i })).toHaveCount(0);
  await expect(page.locator('input[type="date"]').first()).toHaveAttribute('min', '2026-08-22');
  await expect(page.locator('input[type="date"]').last()).toHaveAttribute('max', '2026-11-22');
  await page.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect(log.getByRole('article')).toHaveCount(35);
  expect(api.listRequests.at(-1)?.searchParams.get('cursor')).toBe('clinic-next-page');

  await page.getByLabel('Activity by').selectOption(ARCHIVED_DOCTOR_ID);
  await expect(log.getByText('Doctor-specific activity for the selected day.')).toBeVisible();
  await page.getByLabel('From', { exact: true }).fill('2026-11-21');
  await page.getByLabel('To', { exact: true }).fill('2026-11-21');
  await page.getByRole('combobox', { name: 'Sort by', exact: true }).selectOption('asc');
  await expect(log.getByText('Doctor-specific activity for the selected day.')).toBeVisible();
  await expect(log.getByRole('article')).toHaveCount(1);
  await expect
    .poll(() => Object.fromEntries(api.listRequests.at(-1)!.searchParams))
    .toEqual({
      doctor_id: ARCHIVED_DOCTOR_ID,
      from: '2026-11-21',
      to: '2026-11-21',
      order: 'asc',
    });
  await page.getByLabel('Activity by').selectOption('clinic_admin');
  await expect(log.getByText('Clinic admin activity for the selected day.')).toBeVisible();
  await expect
    .poll(() => Object.fromEntries(api.listRequests.at(-1)!.searchParams))
    .toEqual({
      actor_role: 'clinic_admin',
      from: '2026-11-21',
      to: '2026-11-21',
      order: 'asc',
    });

  await expect(page.getByRole('button', { name: /add activity|save activity/i })).toHaveCount(0);
  await expect(page.getByLabel('Activity details')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(log.getByRole('article')).toHaveCount(30);
  await expect
    .poll(() => Object.fromEntries(api.listRequests.at(-1)!.searchParams))
    .toEqual({ order: 'desc' });
  await page.screenshot({
    path: test.info().outputPath('clinic-activity-desktop.png'),
    fullPage: false,
  });
  expect(api.unexpected).toEqual([]);
});

test('clinic admin activity filters and read-only entries remain usable on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockActivityApi(page);
  await page.goto('/activity-log');
  await expect(page.getByText('30 entries shown · 30 per page')).toBeVisible();
  await expect(page.getByLabel('Activity by')).toBeVisible();
  await expect(page.getByRole('button', { name: /add activity|save activity/i })).toHaveCount(0);
  await expect(page.getByLabel('Activity details')).toHaveCount(0);
  await expect(page.getByLabel('From', { exact: true })).toBeVisible();
  await expect(page.getByLabel('To', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Sort by', exact: true })).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: test.info().outputPath('clinic-activity-mobile.png'),
    fullPage: false,
  });
  expect(api.unexpected).toEqual([]);
});

test('invalid dates remain visible and prevent requests until corrected', async ({ page }) => {
  const api = await mockActivityApi(page);
  await page.goto('/activity-log');
  await expect(page.getByText('30 entries shown · 30 per page')).toBeVisible();

  const from = page.getByLabel('From', { exact: true });
  const to = page.getByLabel('To', { exact: true });
  const dateError = page.getByRole('alert').filter({ hasText: 'Showing the last valid results.' });
  await from.fill('2026-11-22');
  await expect(page.getByText('1 entry shown · 30 per page')).toBeVisible();
  const validRequestCount = api.listRequests.length;

  await to.fill('2026-11-21');
  await expect(dateError).toContainText('From date must be on or before To date.');
  await expect(from).toHaveValue('22/11/2026');
  await expect(to).toHaveValue('21/11/2026');
  await page.getByLabel('Sort by').selectOption('asc');

  await from.fill('2026-11-23');
  await expect(dateError).toContainText('cannot be in the future');
  await expect(from).toHaveValue('23/11/2026');
  await expect(to).toHaveValue('21/11/2026');
  expect(api.listRequests).toHaveLength(validRequestCount);

  await from.fill('2026-11-21');
  await expect(dateError).toHaveCount(0);
  await expect
    .poll(() => Object.fromEntries(api.listRequests.at(-1)!.searchParams))
    .toEqual({
      from: '2026-11-21',
      to: '2026-11-21',
      order: 'asc',
    });
  expect(api.listRequests).toHaveLength(validRequestCount + 1);
});
