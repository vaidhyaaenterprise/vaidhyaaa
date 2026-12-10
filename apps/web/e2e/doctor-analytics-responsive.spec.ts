import { expect, test, type Page } from '@playwright/test';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const DOCTOR_USER_ID = '00000000-0000-0000-0000-000000000101';
const DOCTOR_ID = '00000000-0000-0000-0000-000000000201';

function success(data: unknown) {
  return {
    data,
    meta: { request_id: 'doctor-analytics-responsive-e2e', debug: null },
  };
}

async function mockDoctorPortalApi(page: Page) {
  await page.addInitScript(
    ({ clinicId, doctorId, userId }) => {
      window.localStorage.setItem(
        'vaidya_shared_auth_session_v1',
        JSON.stringify({
          version: 1,
          token: 'doctor-analytics-test-token',
          profile: {
            userId,
            clinicId,
            doctorId,
            role: 'doctor',
          },
        }),
      );
    },
    { clinicId: CLINIC_ID, doctorId: DOCTOR_ID, userId: DOCTOR_USER_ID },
  );

  await page.route('**/api/backend/**', async (route) => {
    const apiPath = new URL(route.request().url()).pathname.replace('/api/backend', '');
    let data: unknown;

    if (apiPath === '/v1/me') {
      data = {
        user: {
          id: DOCTOR_USER_ID,
          name: 'Dr. Responsive Test',
          email: 'doctor@example.test',
          phone: '+919876543210',
          platform_role: null,
          active: true,
        },
        clinics: [
          {
            clinic_id: CLINIC_ID,
            role: 'doctor',
            doctor_id: DOCTOR_ID,
            active: true,
          },
        ],
      };
    } else if (apiPath.endsWith('/profile')) {
      data = {
        clinic: {
          name: 'Responsive Care Clinic',
          clinic_unique_number: 1003,
          primary_phone: '9876543210',
          address_line1: 'VPG Avenue 3rd Street',
          address_line2: null,
          city: 'Chennai',
          state: 'Tamil Nadu',
          postal_code: '600097',
          country: 'India',
          timezone: 'Asia/Kolkata',
        },
      };
    } else if (apiPath.endsWith('/appointments/analytics')) {
      data = {
        analytics: {
          stats: {
            confirmed_this_month: 34,
            new_confirmed_this_month: 14,
            follow_up_confirmed_this_month: 20,
            visited_this_month: 11,
            average_confirmed_per_day: 2,
          },
          trends: {
            confirmed: {
              daily: [
                {
                  period_start: '2026-11-17',
                  label: '17 Nov',
                  total: 5,
                  new_patients: 2,
                  follow_ups: 3,
                },
              ],
              weekly: [],
              monthly: [],
            },
            visited: {
              daily: [
                {
                  period_start: '2026-11-17',
                  label: '17 Nov',
                  total: 2,
                  new_patients: 1,
                  follow_ups: 1,
                },
              ],
              weekly: [],
              monthly: [],
            },
          },
          top_conditions: [
            { condition: 'Back pain', count: 8 },
            { condition: 'Knee pain', count: 6 },
          ],
          age_groups: [
            { label: '19–30', count: 6 },
            { label: '31–45', count: 12 },
          ],
          monthly_summary: ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map((label, index) =>
            index === 5
              ? {
                  period_start: '2026-11-01',
                  label: 'Nov 2026',
                  total: 34,
                  new_patients: 14,
                  follow_ups: 20,
                  average_per_day: 2,
                }
              : {
                  period_start: `2026-${String(index + 6).padStart(2, '0')}-01`,
                  label: `${label} 2026`,
                  total: index + 3,
                  new_patients: index + 1,
                  follow_ups: 2,
                  average_per_day: 1,
                },
          ),
        },
      };
    } else if (apiPath.endsWith('/doctor-activity/events')) {
      data = {};
    } else if (apiPath.endsWith('/doctors')) {
      data = {
        doctors: [
          {
            id: DOCTOR_ID,
            name: 'Dr. Responsive Test',
            qualification: 'MBBS, MD',
            active: true,
            user_id: DOCTOR_USER_ID,
          },
        ],
      };
    } else if (apiPath.endsWith('/doctor-services')) {
      data = { doctor_services: [] };
    } else if (apiPath.endsWith('/services')) {
      data = { services: [] };
    } else if (apiPath.includes('/appointments')) {
      data = { appointments: [] };
    } else {
      throw new Error(`Unhandled doctor portal request: ${route.request().method()} ${apiPath}`);
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(success(data)),
    });
  });
}

async function settleResponsiveLayout(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function expectAlignedSummaryCards(page: Page) {
  const grid = page.getByTestId('doctor-analytics-stats');
  await expect(grid).toBeVisible();
  const cards = await grid.evaluate((element) =>
    Array.from(element.children).map((card) => {
      const rect = card.getBoundingClientRect();
      const paragraphs = card.querySelectorAll(':scope > p');
      return {
        top: rect.top,
        height: rect.height,
        headingTop: paragraphs[0]?.getBoundingClientRect().top ?? Number.NaN,
        valueTop: paragraphs[1]?.getBoundingClientRect().top ?? Number.NaN,
        helperTop: paragraphs[2]?.getBoundingClientRect().top ?? Number.NaN,
        clientWidth: card.clientWidth,
        scrollWidth: card.scrollWidth,
        clientHeight: card.clientHeight,
        scrollHeight: card.scrollHeight,
      };
    }),
  );
  expect(cards).toHaveLength(5);
  expect(
    Math.max(...cards.map((card) => card.height)) - Math.min(...cards.map((card) => card.height)),
  ).toBeLessThanOrEqual(1);
  const rows = new Map<number, typeof cards>();
  for (const card of cards) {
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    expect(card.scrollHeight).toBeLessThanOrEqual(card.clientHeight + 1);
    const top = [...rows.keys()].find((value) => Math.abs(value - card.top) <= 1) ?? card.top;
    rows.set(top, [...(rows.get(top) ?? []), card]);
  }
  for (const row of rows.values()) {
    for (const field of ['headingTop', 'valueTop', 'helperTop'] as const) {
      const positions = row.map((card) => card[field]);
      expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1);
    }
  }
}

test('doctor analytics cards remain contained at desktop breakpoints', async ({ page }, info) => {
  await mockDoctorPortalApi(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/doctor/analytics');

  const breakdown = page.getByTestId('doctor-analytics-breakdown');
  await expect(breakdown).toBeVisible();
  const totalCard = page.getByText('Confirmed This Month', { exact: true }).locator('..');
  await expect(totalCard).toContainText('34');
  await expect(page.getByRole('heading', { name: 'Confirmed Appointment Trend' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Visited Appointment Trend' })).toBeVisible();
  await expect(page.getByText('Visit Completion', { exact: false })).toBeVisible();
  await expect(page.getByText('Back pain', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Visit Type', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7);

  const trendChart = page.getByTestId('confirmed-trend-chart');
  await expect(trendChart.locator('[data-axis-value]')).toHaveText(['0', '1', '2', '3', '4', '5']);
  await trendChart.getByTestId('confirmed-trend-chart-period-2026-11-17').hover();
  const trendTooltip = page.getByRole('tooltip');
  await expect(trendTooltip).toContainText('17 Nov');
  await expect(trendTooltip).toContainText('Total5');
  await expect(trendTooltip).toContainText('New2');
  await expect(trendTooltip).toContainText('Follow-up3');

  const visitedChart = page.getByTestId('visited-trend-chart');
  await visitedChart.getByTestId('visited-trend-chart-period-2026-11-17').hover();
  await expect(page.getByRole('tooltip')).toContainText('Total2');

  const novemberRow = page.getByRole('row').filter({ hasText: 'Nov 2026' });
  await expect(novemberRow).toContainText('34');
  await expect(novemberRow).toContainText('14');
  await expect(novemberRow).toContainText('20');

  const ageChart = page.getByTestId('age-distribution-chart');
  await expect(ageChart.getByText('6', { exact: true })).toBeVisible();
  await expect(ageChart.getByText('12', { exact: true })).toBeVisible();
  await ageChart.getByRole('button', { name: 'Age 31–45: 12 patients' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('31–45: 12 patients');

  for (const width of [1024, 1280, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await settleResponsiveLayout(page);
    await expectAlignedSummaryCards(page);
    if (width === 1440) {
      await page.mouse.move(0, 0);
      await page
        .getByTestId('doctor-analytics-stats')
        .screenshot({ path: info.outputPath('doctor-summary-1440.png') });
    }

    const measurements = await page.evaluate(() => {
      const main = document.querySelector('main');
      const grid = document.querySelector<HTMLElement>(
        '[data-testid="doctor-analytics-breakdown"]',
      );
      const cards = grid ? Array.from(grid.children) : [];
      const trendCards = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid$="-trend-card"]'),
      );

      return {
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        mainClientWidth: main?.clientWidth ?? 0,
        mainScrollWidth: main?.scrollWidth ?? 0,
        cardOverflow: cards.map((card) => ({
          clientWidth: card.clientWidth,
          scrollWidth: card.scrollWidth,
        })),
        trendOverflow: trendCards.map((card) => ({
          clientWidth: card.clientWidth,
          scrollWidth: card.scrollWidth,
        })),
      };
    });

    expect(measurements.documentWidth).toBeLessThanOrEqual(measurements.viewportWidth + 1);
    expect(measurements.mainScrollWidth).toBeLessThanOrEqual(measurements.mainClientWidth + 1);
    expect(measurements.cardOverflow).toHaveLength(2);
    for (const card of measurements.cardOverflow) {
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    }
    expect(measurements.trendOverflow).toHaveLength(2);
    for (const card of measurements.trendOverflow) {
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    }
  }
});

test('analytics count labels and tooltips remain usable on a mobile viewport', async ({
  page,
}, info) => {
  await mockDoctorPortalApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/doctor/analytics');
  await settleResponsiveLayout(page);
  await expectAlignedSummaryCards(page);
  await page
    .getByTestId('doctor-analytics-stats')
    .screenshot({ path: info.outputPath('doctor-summary-390.png') });

  const trendChart = page.getByTestId('confirmed-trend-chart');
  await expect(trendChart).toBeVisible();
  await expect(trendChart.locator('[data-axis-value]').first()).toBeVisible();
  await trendChart.getByTestId('confirmed-trend-chart-period-2026-11-17').hover();
  await expect(page.getByRole('tooltip')).toContainText('Total5');

  const visitedChart = page.getByTestId('visited-trend-chart');
  await visitedChart.getByTestId('visited-trend-chart-period-2026-11-17').hover();
  await expect(page.getByRole('tooltip')).toContainText('Total2');

  const ageChart = page.getByTestId('age-distribution-chart');
  await page.mouse.move(0, 0);
  await ageChart.getByRole('button', { name: 'Age 19–30: 6 patients' }).focus();
  await expect(page.getByRole('tooltip')).toContainText('19–30: 6 patients');

  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    trendBounds: document
      .querySelector<HTMLElement>('[data-testid="confirmed-trend-chart"]')
      ?.getBoundingClientRect()
      .toJSON(),
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.trendBounds?.left ?? -1).toBeGreaterThanOrEqual(0);
  expect(layout.trendBounds?.right ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
    layout.viewportWidth + 1,
  );
});
