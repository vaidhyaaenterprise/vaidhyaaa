import { seedPortalCookie } from './portal-session.fixture';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const ADMIN_ID = '00000000-0000-0000-0000-000000000102';
const DOCTOR_IDS = [
  '00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000202',
  '00000000-0000-0000-0000-000000000203',
  '00000000-0000-0000-0000-000000000204',
] as const;
const SERVICE_IDS = [
  '00000000-0000-0000-0000-000000000301',
  '00000000-0000-0000-0000-000000000302',
  '00000000-0000-0000-0000-000000000303',
  '00000000-0000-0000-0000-000000000304',
] as const;

const doctors = [
  {
    id: DOCTOR_IDS[0],
    name: 'Dr. Meenakshi Subramanian',
    qualification: 'MD, Internal Medicine',
    user_id: null,
    active: true,
  },
  {
    id: DOCTOR_IDS[1],
    name: 'Dr. Nishanth',
    qualification: 'MS',
    user_id: null,
    active: true,
  },
  {
    id: DOCTOR_IDS[2],
    name: 'Dr. Prem Kumar',
    qualification: 'MS, Cardiology',
    user_id: null,
    active: true,
  },
  {
    id: DOCTOR_IDS[3],
    name: 'Dr. Karthikeyan',
    qualification: 'MBBS',
    user_id: null,
    active: true,
  },
];

const services = [
  ['general_consultation', 'General Consultation'],
  ['paediatric_consultation', 'Paediatric Consultation'],
  ['cardiology_consultation', 'Cardiology Consultation'],
  ['ophthalmology_consultation', 'Ophthalmology Consultation'],
].map(([serviceKey, serviceName], index) => ({
  id: SERVICE_IDS[index]!,
  service_key: serviceKey,
  service_name: serviceName,
  active: true,
}));

const doctorServices = DOCTOR_IDS.map((doctorId, index) => ({
  id: `00000000-0000-0000-0000-00000000040${index + 1}`,
  doctor_id: doctorId,
  clinic_service_id: SERVICE_IDS[index]!,
  consultation_fee_amount: `${500 + index * 250}.00`,
  active: true,
}));

function success(data: unknown) {
  return {
    data,
    meta: { request_id: 'clinic-responsive-e2e', debug: null },
  };
}

async function mockClinicSetupApi(
  page: Page,
  stage: 'new' | 'ready' = 'new',
  setupResponseGate?: Promise<void>,
) {
  await seedPortalCookie(page, 'fixture-session');

  await page.route('**/api/backend/**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') throw new Error('Onboarding verification must not save data.');
    const apiPath = new URL(request.url()).pathname.replace('/api/backend', '');
    if (apiPath.endsWith('/booking-rules') && setupResponseGate) await setupResponseGate;
    let data: unknown;

    if (apiPath === '/v1/me') {
      data = {
        session_id: 'fixture-session',
        user: {
          id: ADMIN_ID,
          name: 'Responsive Clinic Admin',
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
    } else if (apiPath.endsWith('/settings')) {
      data = {
        settings: {
          clinic_id: CLINIC_ID,
          agent_enabled: true,
          answering_mode: 'ai_first',
          fallback_phone: null,
          overflow_after_rings: 5,
          booking_mode: 'request',
          max_concurrent_calls: 2,
          recording_retention_days: 30,
          transcript_retention_days: 30,
          notify_staff_on_pending_appointment: true,
          pending_appointment_notification_channel: 'in_app',
          allow_doctor_service_edit: true,
          allow_patient_auto_cancel: false,
        },
      };
    } else if (apiPath.endsWith('/usage/today')) {
      const now = new Date();
      data = {
        usage:
          stage === 'ready'
            ? {
                date: now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
                reset_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
                plan_name: 'Hospital plan',
                included_voice_minutes: 30,
                used_voice_seconds: 59.06494331359863,
              }
            : null,
      };
    } else if (apiPath.endsWith('/subscription')) {
      data = {
        subscription: {
          plan_key: 'basic',
          subscription_plan: 'basic',
          plan_name: 'Basic',
          status: 'active',
          included_voice_minutes: 30,
          max_concurrent_calls: 2,
          recording_retention_days: 30,
          transcript_retention_days: 30,
        },
      };
    } else if (apiPath.endsWith('/usage/current-month')) {
      data = { usage: { used_voice_minutes: 30 } };
    } else if (apiPath.endsWith('/languages')) {
      data = { default_language_code: 'ta_tanglish', languages: [] };
    } else if (apiPath.endsWith('/notification-preferences/appointments')) {
      const events = [
        'pending_appointment',
        'confirmed_appointment',
        'cancelled_appointment',
        'missed_appointment_actions',
        'visited_appointment',
        'reschedule_cancel_requests',
      ];
      data = {
        appointment_notifications: Object.fromEntries(
          events.map((event) => [event, { clinic_admin: false, doctor: false }]),
        ),
      };
    } else if (apiPath.endsWith('/notification-preferences')) {
      data = { whatsapp_phone: '9876543210', whatsapp_phone_verified: true };
    } else if (apiPath.endsWith('/doctor-services')) {
      data = { doctor_services: stage === 'ready' ? doctorServices : [] };
    } else if (apiPath.endsWith('/setup-guide')) {
      data = { setup_guide: { completed_once: stage === 'ready', booking_rules_confirmed: stage === 'ready' } };
    } else if (apiPath.endsWith('/doctor-schedules')) {
      data = {
        schedules:
          stage === 'ready'
            ? [
                {
                  id: '00000000-0000-0000-0000-000000000501',
                  doctor_id: DOCTOR_IDS[0],
                  day_of_week: 1,
                  start_time: '09:00',
                  end_time: '17:00',
                  active: true,
                },
              ]
            : [],
      };
    } else if (apiPath.endsWith('/booking-rules')) {
      data = {
        booking_rules:
          stage === 'ready'
            ? doctorServices.map((mapping, index) => ({
                id: `00000000-0000-0000-0000-00000000080${index + 1}`,
                doctor_id: mapping.doctor_id,
                clinic_service_id: mapping.clinic_service_id,
                slot_duration_minutes: 15,
                capacity_per_slot: 3,
                booking_horizon_days: 45,
                active: true,
              }))
            : [],
      };
    } else if (apiPath.endsWith('/doctors')) {
      data = { doctors: stage === 'ready' ? doctors : [] };
    } else if (apiPath.endsWith('/services')) {
      data = { services: stage === 'ready' ? services : [] };
    } else if (apiPath.endsWith('/hours')) {
      data = {
        hours:
          stage === 'ready'
            ? [
                {
                  id: '00000000-0000-0000-0000-000000000601',
                  day_of_week: 1,
                  start_time: '09:00',
                  end_time: '18:00',
                  active: true,
                },
              ]
            : [],
      };
    } else if (apiPath.endsWith('/holidays')) {
      data = { holidays: [] };
    } else if (apiPath.endsWith('/users')) {
      data = {
        clinic_login_number: '1003',
        users: [
          {
            id: '00000000-0000-0000-0000-000000000701',
            clinic_id: CLINIC_ID,
            user_id: ADMIN_ID,
            role: 'clinic_admin',
            doctor_id: null,
            active: true,
            user: {
              id: ADMIN_ID,
              name: 'Responsive Clinic Admin',
              email: 'admin@example.test',
              phone: '+919876543210',
              username: 'responsive.admin.1003',
              active: true,
            },
          },
        ],
      };
    } else if (apiPath.endsWith('/appointments/action-requests')) {
      data = { action_requests: [] };
    } else if (apiPath.endsWith('/appointments/activity')) {
      data = { activities: [] };
    } else if (apiPath.endsWith('/appointments/dashboard')) {
      data = {
        appointments: [],
        has_appointments: false,
        clinic_date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
      };
    } else if (apiPath.endsWith('/appointments')) {
      data = { appointments: [] };
    } else if (apiPath.endsWith('/callback-requests')) {
      data = { callback_requests: [] };
    } else if (apiPath.endsWith('/call-inbox')) {
      data = { items: [], next_cursor: null };
    } else if (apiPath === '/v1/knowledge/entries') {
      data = { entries: [] };
    } else if (apiPath === '/v1/knowledge/embedding-status') {
      data = { embedding_status: null };
    } else if (apiPath === '/v1/knowledge/manual-template') {
      data = {
        template: {
          source: 'manual-template',
          sections: [],
          summary: {
            total: 0,
            completed: 0,
            approved: 0,
            pending: 0,
            not_applicable: 0,
          },
        },
      };
    } else {
      throw new Error(`Unhandled onboarding request: ${request.method()} ${apiPath}`);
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

async function expectNoPageOverflow(page: Page) {
  const measurements = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      mainClientWidth: main?.clientWidth ?? 0,
      mainScrollWidth: main?.scrollWidth ?? 0,
    };
  });

  expect(measurements.documentWidth).toBeLessThanOrEqual(measurements.viewport + 1);
  expect(measurements.bodyWidth).toBeLessThanOrEqual(measurements.viewport + 1);
  expect(measurements.mainScrollWidth).toBeLessThanOrEqual(measurements.mainClientWidth + 1);
}

async function capture(page: Page, info: TestInfo, name: string) {
  await settleResponsiveLayout(page);
  await expectNoPageOverflow(page);
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
}

for (const width of [1440, 390]) {
  test(`fresh clinic guidance across all pages at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockClinicSetupApi(page);
    const pages = [
      ['/', 'Welcome to your clinic'],
      ['/appointments', 'Get your clinic ready for appointments'],
      ['/call-inbox', 'Get your clinic ready for calls'],
      ['/knowledge-base', 'Set up your clinic, then add its answers'],
      ['/clinic-setup', 'Set up your clinic'],
    ];
    for (const [path, heading] of pages) {
      await page.goto(path!);
      await expect(page.getByRole('heading', { name: heading!, exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Clinic getting started' })).toBeVisible();
      await expect(
        page.getByRole('progressbar', { name: 'Clinic setup progress' }),
      ).toHaveAttribute('aria-valuenow', '0');
      await capture(page, info, `${width}-${path === '/' ? 'home' : path!.slice(1)}`);
    }
  });

  test(`configured clinic welcome actions at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockClinicSetupApi(page, 'ready');
    await page.goto('/appointments');
    await expect(
      page.getByRole('heading', { name: 'Your appointments will appear here' }),
    ).toBeVisible();
    await capture(page, info, `${width}-appointments-ready`);
    await page.getByRole('button', { name: 'New appointment', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goto('/call-inbox');
    await expect(
      page.getByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Review voice assistant settings' }),
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Add clinic answers' })).toHaveCount(0);
    await capture(page, info, `${width}-calls-ready`);
    await page.goto('/knowledge-base');
    await expect(
      page.getByRole('heading', { name: 'Give your voice assistant clinic answers' }),
    ).toBeVisible();
    await capture(page, info, `${width}-knowledge-ready`);
    await page.getByRole('button', { name: 'Add your first answers' }).click();
    await expect(page.getByRole('heading', { name: 'Manual Knowledge Template' })).toBeVisible();
    await expectNoPageOverflow(page);
  });

  test(`voice agent errors keep the Home controls in place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockClinicSetupApi(page, 'ready');
    await page.route(`**/api/backend/v1/clinics/${CLINIC_ID}/settings`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      expect(route.request().postDataJSON()).toEqual({ agent_enabled: false });
      await route.fulfill({
        status: 502,
        json: {
          error: {
            code: 'PROVIDER_FAILURE',
            message: 'Voice agent update failed.',
            request_id: 'agent-error-e2e',
            details: { provider: 'sarvam_deployment', reason: 'not_found', outcomeUncertain: false },
          },
        },
      });
    });

    await page.goto('/');
    const status = page.getByLabel('AI Voice Agent status');
    const toggle = page.getByRole('switch', { name: 'AI Voice Agent' });
    const usage = page.getByText('0.98 of 30 min used today', { exact: true });
    const booking = page.getByRole('button', { name: 'Add manual booking' });
    const dashboard = page.getByRole('heading', {
      name: 'Vaidhyaa dashboard for Responsive Clinic Admin',
    });
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    await expect(usage).toBeVisible();
    await expect(dashboard).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const positions = () =>
      Promise.all([usage, status, toggle, booking, dashboard].map((item) => item.boundingBox()));
    const before = await positions();

    await toggle.click();
    const error = page.getByRole('alert').filter({ hasText: 'The linked voice agent deployment' });
    await expect(error).toHaveText(
      'The linked voice agent deployment could not be found. Please contact support.',
    );
    await expect(error).toBeInViewport();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    await settleResponsiveLayout(page);
    expect(await positions()).toEqual(before);
    await expectNoPageOverflow(page);

    await booking.click({ trial: true });
    await page.getByRole('button', { name: 'Dismiss voice agent error' }).click();
    await expect(error).toHaveCount(0);
    await expect(toggle).toBeFocused();
    expect(await positions()).toEqual(before);

    await booking.click();
    await expect(page.getByRole('dialog', { name: 'New manual appointment' })).toBeVisible();
  });

  test(`Home locks the voice agent when the daily plan limit is reached at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockClinicSetupApi(page, 'ready');
    await page.clock.install({ time: new Date('2026-12-30T18:29:00.000Z') });
    let exhausted = true;
    await page.route(`**/api/backend/v1/clinics/${CLINIC_ID}/usage/today`, (route) =>
      route.fulfill({
        json: success({
          usage: {
            date: exhausted ? '2026-12-30' : '2026-12-31',
            reset_at: exhausted ? '2026-12-30T18:30:00.000Z' : '2026-12-31T18:30:00.000Z',
            plan_name: 'Basic',
            included_voice_minutes: 30,
            used_voice_seconds: exhausted ? 1800 : 0,
            agent_limit_reached: exhausted,
          },
        }),
      }),
    );
    await page.route(`**/api/backend/v1/clinics/${CLINIC_ID}/settings`, (route) => {
      if (exhausted) return route.fallback();
      const enabling = route.request().method() === 'PATCH';
      if (enabling) expect(route.request().postDataJSON()).toEqual({ agent_enabled: true });
      return route.fulfill({
        json: success({
          settings: {
            clinic_id: CLINIC_ID,
            agent_enabled: enabling,
            agent_limit_reached: false,
            agent_number_required: false,
          },
        }),
      });
    });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Upgrade plan' })).toHaveAttribute(
      'href',
      '/settings#agent-settings',
    );
    const toggle = page.getByRole('switch', { name: 'AI Voice Agent' });
    await expect(toggle).toBeDisabled();
    await expect(toggle).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Add manual booking' })).toBeEnabled();
    await expectNoPageOverflow(page);

    exhausted = false;
    await page.clock.fastForward(61_000);
    await expect(page.getByText('30 min left')).toBeVisible();
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
  });
}

test('Home renders saved voice usage and the dashboard together on reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await mockClinicSetupApi(page, 'ready');
  const clinicApi = `**/api/backend/v1/clinics/${CLINIC_ID}`;
  const requested: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.includes(`/clinics/${CLINIC_ID}/`)) requested.push(url.pathname);
  });
  await page.route(`${clinicApi}/settings?include_agent_usage=true`, (route) =>
    route.fulfill({
      json: success({
        settings: {
          clinic_id: CLINIC_ID,
          agent_enabled: true,
          agent_number_required: false,
          setup_completed_once: true,
          booking_rules_confirmed: true,
          agent_usage: {
            date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
            reset_at: new Date(Date.now() + 60 * 60_000).toISOString(),
            plan_name: 'Pro',
            included_voice_minutes: 60,
            used_voice_seconds: 12 * 60,
            call_count: 4,
            synced_at: new Date().toISOString(),
            agent_limit_reached: false,
          },
        },
      }),
    }),
  );
  let releaseAppointments!: () => void;
  const appointmentsGate = new Promise<void>((resolve) => { releaseAppointments = resolve; });
  await page.route(`${clinicApi}/appointments/dashboard`, async (route) => {
    await appointmentsGate;
    await route.fallback();
  });

  await page.goto('/');
  try {
    await expect(page.getByText('Loading dashboard', { exact: true })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'AI Voice Agent' })).toHaveCount(0);
    await expect(page.getByText('48 min left')).toHaveCount(0);
  } finally {
    releaseAppointments();
  }
  const assertDashboard = async () => {
    await expect(page.getByText('48 min left')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'AI Voice Agent' })).toBeChecked();
    await expect(page.getByRole('region', { name: "Today's summary" }).getByText('4', {
      exact: true,
    })).toBeVisible();
  };
  await assertDashboard();
  requested.length = 0;
  await page.reload();
  await assertDashboard();
  expect(requested.filter((path) => path.endsWith('/settings'))).toHaveLength(1);
  expect(requested.some((path) => path.endsWith('/usage/today') || path.endsWith('/setup-guide'))).toBe(false);
  await expectNoPageOverflow(page);
});

test('Home upgrade opens Agent settings and sends the requested plan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await mockClinicSetupApi(page, 'ready');
  const clinicApi = `**/api/backend/v1/clinics/${CLINIC_ID}`;
  await page.route(`${clinicApi}/usage/today`, (route) =>
    route.fulfill({
      json: success({
        usage: {
          date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
          reset_at: new Date(Date.now() + 60_000).toISOString(),
          plan_name: 'Basic',
          included_voice_minutes: 30,
          used_voice_seconds: 1801,
          agent_limit_reached: true,
        },
      }),
    }),
  );
  const attempts: Array<{ request_id: string; requested_plan: string }> = [];
  await page.route(`${clinicApi}/subscription/upgrade-request`, async (route) => {
    expect(route.request().method()).toBe('POST');
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 1) {
      await route.fulfill({
        status: 503,
        json: { error: { code: 'TEMPORARILY_UNAVAILABLE', message: 'Please try again.' } },
      });
      return;
    }
    await route.fulfill({ status: 202, json: success({ submitted: true }) });
  });

  await page.goto('/');
  await page.getByRole('link', { name: 'Upgrade plan' }).click();
  await expect(page).toHaveURL(/\/settings#agent-settings$/);
  const agentSettings = page.locator('#agent-settings');
  await expect(agentSettings.getByRole('heading', { name: 'Agent settings' })).toBeInViewport();
  await expect(agentSettings.getByText('Basic', { exact: true })).toBeVisible();
  await agentSettings.getByRole('button', { name: 'Upgrade plan' }).click();
  await expect(
    agentSettings.getByText('AI Voice Agent quota upgrade request — Basic'),
  ).toBeVisible();
  await expect(agentSettings.getByText('vaidhyaaenterprise@gmail.com')).toBeVisible();
  const send = agentSettings.getByRole('button', { name: 'Send request' });
  const requestedPlan = agentSettings.getByRole('textbox', { name: 'Requested plan' });
  await expect(send).toBeDisabled();
  expect(attempts).toHaveLength(0);
  await requestedPlan.fill('Custom with 90 minutes per day');
  await expectNoPageOverflow(page);
  await send.click();
  await expect(agentSettings.getByRole('alert')).toBeVisible();
  await expect(requestedPlan).toHaveValue('Custom with 90 minutes per day');
  await send.click();
  await expect(agentSettings.getByRole('status')).toHaveText('Upgrade request submitted.');
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual({
    request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    requested_plan: 'Custom with 90 minutes per day',
  });
  expect(attempts[1]).toEqual(attempts[0]);
});

test('getting-started link opens the real doctor editor without saving data', async ({ page }) => {
  await mockClinicSetupApi(page);
  await page.goto('/appointments');
  await page.getByRole('link', { name: /Continue: Add a doctor/ }).click();
  await expect(page).toHaveURL(/\/clinic-setup\?section=doctors$/);
  const editor = page.locator('#clinic-setup-doctors');
  const doctorName = editor.getByRole('textbox', { name: 'Doctor name', exact: true });
  await expect(doctorName).toBeVisible();
  await expect(doctorName).toBeFocused();
  await expect(editor.getByTestId('doctor-editor-row')).toHaveCount(1);
  await expect(
    editor.getByText('Enter the name without the Dr. prefix. It is added automatically.'),
  ).toBeVisible();
  await expectNoPageOverflow(page);
});

test('guided setup steps select the existing clinic-hours editor', async ({ page }) => {
  await mockClinicSetupApi(page);
  await page.goto('/clinic-setup?section=hours');
  const editor = page.locator('#clinic-setup-hours');
  await expect(
    editor.getByRole('heading', { name: 'Set clinic working hours', exact: true }),
  ).toBeVisible();
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Doctor name', exact: true })).toHaveCount(0);
});

test('incomplete setup hides manual appointment creation until a doctor is added', async ({
  page,
}) => {
  await mockClinicSetupApi(page);
  await page.goto('/appointments');
  await expect(
    page.getByRole('heading', { name: 'Get your clinic ready for appointments' }),
  ).toBeVisible();
  await expect(page.getByText('You can also add an appointment manually.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New appointment', exact: true })).toHaveCount(0);
});

test('Home welcome retains the manual booking action', async ({ page }) => {
  await mockClinicSetupApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to your clinic' })).toBeVisible();
  await page.getByRole('button', { name: 'Add manual booking', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

for (const stage of ['new', 'ready'] as const) {
  for (const pageState of [
    {
      path: '/call-inbox',
      loading: 'Loading calls',
      welcome: 'Your next call will appear here',
      setup: 'Get your clinic ready for calls',
    },
    {
      path: '/knowledge-base',
      loading: 'Loading knowledge base',
      welcome: 'Give your voice assistant clinic answers',
      setup: 'Set up your clinic, then add its answers',
    },
  ]) {
    test(`${pageState.path} waits for ${stage} clinic setup without flashing the other layout`, async ({
      page,
    }) => {
      let releaseSetup!: () => void;
      const setupGate = new Promise<void>((resolve) => {
        releaseSetup = resolve;
      });
      await mockClinicSetupApi(page, stage, setupGate);
      await page.addInitScript((welcome) => {
        const state = { pending: true, flashed: false };
        Object.assign(window, { onboardingPaintCheck: state });
        new MutationObserver(() => {
          if (
            state.pending &&
            Array.from(document.querySelectorAll('h2, h3')).some(
              (heading) => heading.textContent === welcome,
            )
          ) {
            state.flashed = true;
          }
        }).observe(document, { subtree: true, childList: true, characterData: true });
      }, pageState.welcome);
      const setupRequest = page.waitForRequest(/\/booking-rules(?:\?|$)/);
      try {
        await page.goto(pageState.path);
        await setupRequest;
        await settleResponsiveLayout(page);
        await expect(
          page.getByRole('heading', { name: pageState.loading, exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', { name: pageState.welcome, exact: true }),
        ).toHaveCount(0);
        await expect(page.getByRole('region', { name: 'Clinic getting started' })).toHaveCount(0);
        expect(
          await page.evaluate(
            () =>
              (window as typeof window & { onboardingPaintCheck: { flashed: boolean } })
                .onboardingPaintCheck.flashed,
          ),
        ).toBe(false);
        await page.evaluate(() => {
          (
            window as typeof window & { onboardingPaintCheck: { pending: boolean } }
          ).onboardingPaintCheck.pending = false;
        });
      } finally {
        releaseSetup();
      }
      await expect(
        page.getByRole('heading', {
          name: stage === 'new' ? pageState.setup : pageState.welcome,
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () =>
            (window as typeof window & { onboardingPaintCheck: { flashed: boolean } })
              .onboardingPaintCheck.flashed,
        ),
      ).toBe(false);
      await expect(page.getByRole('heading', { name: pageState.loading, exact: true })).toHaveCount(
        0,
      );
    });
  }
}
