import { expect, test, type Page } from '@playwright/test';

const CLINIC_ID = '00000000-0000-4000-8000-000000000501';
const ADMIN_ID = '00000000-0000-4000-8000-000000000101';
const DOCTOR_ID = '00000000-0000-4000-8000-000000000201';
const SECOND_DOCTOR_ID = '00000000-0000-4000-8000-000000000202';

type AnalyticsRequest = {
  pathname: string;
  searchParams: Record<string, string>;
};

function success(data: unknown) {
  return {
    data,
    meta: { request_id: 'admin-analytics-responsive-e2e', debug: null },
  };
}

function point(periodStart: string, label: string, total: number) {
  const followUps = Math.min(2, total);
  return {
    period_start: periodStart,
    label,
    total,
    new_patients: total - followUps,
    follow_ups: followUps,
  };
}

function analytics(total: number, reason: string, periodStart: string, label: string) {
  const confirmed = point(periodStart, label, total);
  const visited = point(periodStart, label, Math.max(1, total - 2));

  return {
    stats: {
      confirmed_this_month: total,
      new_confirmed_this_month: confirmed.new_patients,
      follow_up_confirmed_this_month: confirmed.follow_ups,
      visited_this_month: visited.total,
      average_confirmed_per_day: Math.max(1, Math.ceil(total / 3)),
    },
    trends: {
      confirmed: { daily: [confirmed], weekly: [confirmed], monthly: [confirmed] },
      visited: { daily: [visited], weekly: [visited], monthly: [visited] },
    },
    top_conditions: [{ condition: reason, count: total }],
    age_groups: [{ label: '31–45', count: total }],
    monthly_summary: [{ ...confirmed, average_per_day: Math.max(1, Math.ceil(total / 3)) }],
  };
}

const doctors = [
  { id: DOCTOR_ID, name: 'Dr. Asha', active: true },
  { id: SECOND_DOCTOR_ID, name: 'Dr. Bala', active: true },
];

async function mockAdminAnalyticsApi(page: Page) {
  const analyticsRequests: AnalyticsRequest[] = [];
  const unexpected: string[] = [];

  await page.addInitScript(
    ({ clinicId, adminId }) => {
      window.localStorage.setItem(
        'vaidya_shared_auth_session_v1',
        JSON.stringify({
          version: 1,
          token: 'admin-analytics-test-token',
          profile: { userId: adminId, clinicId, role: 'clinic_admin' },
        }),
      );
    },
    { clinicId: CLINIC_ID, adminId: ADMIN_ID },
  );

  await page.route('**/api/backend/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/backend', '');
    let data: unknown;

    if (!request.headers().authorization) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Sign in required.',
            request_id: 'admin-analytics-auth',
          },
        }),
      });
      return;
    }

    if (path === '/v1/me') {
      data = {
        user: {
          id: ADMIN_ID,
          name: 'Clinic Analytics Admin',
          email: 'admin@example.test',
          phone: '+919876543210',
          platform_role: null,
          active: true,
        },
        clinics: [
          {
            clinic_id: CLINIC_ID,
            role: 'clinic_admin',
            doctor_id: null,
            active: true,
          },
        ],
      };
    } else if (path.endsWith('/profile')) {
      data = {
        clinic: {
          name: 'Analytics Test Clinic',
          clinic_unique_number: 1003,
          primary_phone: '9876543210',
          address_line1: '42 Clinic Road',
          address_line2: null,
          city: 'Chennai',
          state: 'Tamil Nadu',
          postal_code: '600097',
          country: 'India',
          timezone: 'Asia/Kolkata',
        },
      };
    } else if (path.endsWith('/appointments/admin-analytics') && request.method() === 'GET') {
      const searchParams = Object.fromEntries(url.searchParams);
      analyticsRequests.push({ pathname: path, searchParams });
      const doctorId = url.searchParams.get('doctor_id');
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');

      if (doctorId === DOCTOR_ID && from === '2026-10-01' && to === '2026-10-15') {
        data = {
          analytics: analytics(7, 'Custom range consultation', '2026-10-08', '8 Oct'),
          doctors,
          filters: {
            doctor_id: DOCTOR_ID,
            from,
            to,
            defaulted_to_current_month: false,
          },
        };
      } else if (doctorId === DOCTOR_ID && !from && !to) {
        data = {
          analytics: analytics(12, 'Doctor current-month care', '2026-11-18', '18 Nov'),
          doctors,
          filters: {
            doctor_id: DOCTOR_ID,
            from: '2026-11-01',
            to: '2026-11-30',
            defaulted_to_current_month: true,
          },
        };
      } else if (!doctorId && !from && !to) {
        data = {
          analytics: analytics(34, 'Clinic-wide consultation', '2026-11-17', '17 Nov'),
          doctors,
          filters: {
            doctor_id: null,
            from: '2026-11-01',
            to: '2026-11-30',
            defaulted_to_current_month: true,
          },
        };
      } else {
        unexpected.push(`${request.method()} ${path}${url.search}`);
        data = {
          analytics: analytics(0, 'Unexpected analytics scope', '2026-11-01', '1 Nov'),
          doctors,
          filters: {
            doctor_id: doctorId,
            from,
            to,
            defaulted_to_current_month: !from && !to,
          },
        };
      }
    } else {
      unexpected.push(`${request.method()} ${path}${url.search}`);
      data = {};
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(success(data)),
    });
  });

  return { analyticsRequests, unexpected };
}

async function expectStat(page: Page, label: string, value: number) {
  const card = page.getByText(label, { exact: true }).locator('..');
  await expect(card.getByText(String(value), { exact: true })).toBeVisible();
}

async function settleResponsiveLayout(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

test('clinic admin analytics changes from all doctors to a doctor and custom date range', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const api = await mockAdminAnalyticsApi(page);
  await page.goto('/analytics');

  await expect(page.getByRole('heading', { name: 'Clinic Analytics', exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  await expect(navigation.getByRole('link', { name: 'Analytics', exact: true })).toHaveAttribute(
    'href',
    '/analytics',
  );
  await expect(
    page.getByText('Showing All doctors · Current month', { exact: true }),
  ).toBeVisible();
  await expectStat(page, 'Confirmed This Month', 34);
  await expectStat(page, 'Visited This Month', 32);
  await expect(page.getByText('Visit Completion', { exact: false })).toBeVisible();
  await expect(page.getByText('Clinic-wide consultation', { exact: true })).toHaveCount(0);
  await expect.poll(() => api.analyticsRequests[0]?.searchParams).toEqual({});

  await page.getByRole('combobox', { name: 'Doctor', exact: true }).selectOption(DOCTOR_ID);
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();

  await expect(page.getByText('Showing Dr. Asha · Current month', { exact: true })).toBeVisible();
  await expectStat(page, 'Confirmed This Month', 12);
  await expectStat(page, 'Visited This Month', 10);
  await expect(page.getByText('Doctor current-month care', { exact: true })).toHaveCount(0);
  await expect
    .poll(() => api.analyticsRequests.at(-1)?.searchParams)
    .toEqual({
      doctor_id: DOCTOR_ID,
    });

  await page.getByRole('textbox', { name: 'From', exact: true }).fill('2026-10-01');
  await page.getByRole('textbox', { name: 'To', exact: true }).fill('2026-10-15');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();

  await expect(
    page.getByText('Showing Dr. Asha · 2026-10-01 to 2026-10-15', { exact: true }),
  ).toBeVisible();
  await expectStat(page, 'Confirmed in Range', 7);
  await expectStat(page, 'Visited in Range', 5);
  await expect(page.getByText('Custom range consultation', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Clinic-wide consultation', { exact: true })).toHaveCount(0);
  await expect
    .poll(() => api.analyticsRequests.at(-1)?.searchParams)
    .toEqual({
      doctor_id: DOCTOR_ID,
      from: '2026-10-01',
      to: '2026-10-15',
    });
  expect(api.unexpected).toEqual([]);
});

test('clinic admin analytics has no horizontal viewport overflow at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockAdminAnalyticsApi(page);
  await page.goto('/analytics');

  await expect(page.getByRole('heading', { name: 'Clinic Analytics', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Doctor', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'From', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'To', exact: true })).toBeVisible();
  await expect(page.getByTestId('admin-analytics-breakdown')).toBeVisible();
  await settleResponsiveLayout(page);

  const layout = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      mainClientWidth: main?.clientWidth ?? 0,
      mainScrollWidth: main?.scrollWidth ?? 0,
    };
  });

  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.mainScrollWidth).toBeLessThanOrEqual(layout.mainClientWidth + 1);
  expect(api.unexpected).toEqual([]);
});
