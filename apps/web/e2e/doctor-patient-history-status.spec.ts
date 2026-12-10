import { expect, test, type Page } from '@playwright/test';

const CLINIC_ID = '00000000-0000-4000-8000-000000000301';
const DOCTOR_ID = '00000000-0000-4000-8000-000000000401';
const OTHER_DOCTOR_ID = '00000000-0000-4000-8000-000000000402';
const DOCTOR_USER_ID = '00000000-0000-4000-8000-000000000101';
const APPOINTMENT_ID = '00000000-0000-4000-8000-000000000501';
const SECOND_APPOINTMENT_ID = '00000000-0000-4000-8000-000000000502';
const OTHER_APPOINTMENT_ID = '00000000-0000-4000-8000-000000000503';
const SERVICE_ID = '00000000-0000-4000-8000-000000000601';

function success(data: unknown) {
  return { data, meta: { request_id: 'doctor-history-status-e2e', debug: null } };
}

async function mockDoctorHistoryApi(page: Page) {
  let firstStatus = 'confirmed';
  const activityRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/(?:doctor-activity|activity-log)\/events(?:\?|$)/.test(request.url()))
      activityRequests.push(request.url());
  });
  const statusWrites: Array<{ path: string; body: Record<string, unknown> }> = [];

  await page.addInitScript(
    ({ clinicId, doctorId, userId }) => {
      window.localStorage.setItem(
        'vaidya_shared_auth_session_v1',
        JSON.stringify({
          version: 1,
          token: 'doctor-history-test-token',
          profile: { userId, clinicId, doctorId, role: 'doctor' },
        }),
      );
    },
    { clinicId: CLINIC_ID, doctorId: DOCTOR_ID, userId: DOCTOR_USER_ID },
  );

  await page.route('**/api/backend/**', async (route) => {
    const request = route.request();
    const apiPath = new URL(request.url()).pathname.replace('/api/backend', '');
    const method = request.method();
    let data: unknown;

    if (apiPath === '/v1/me') {
      data = {
        user: {
          id: DOCTOR_USER_ID,
          name: 'Dr. History Test',
          email: 'history-doctor@example.test',
          phone: null,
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
          name: 'History Test Clinic',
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
    } else if (apiPath.endsWith('/doctors')) {
      data = {
        doctors: [
          {
            id: DOCTOR_ID,
            name: 'Dr. History Test',
            qualification: 'MBBS, MD',
            active: true,
            user_id: DOCTOR_USER_ID,
          },
        ],
      };
    } else if (apiPath.endsWith('/doctor-services')) {
      data = {
        doctor_services: [{ doctor_id: DOCTOR_ID, clinic_service_id: SERVICE_ID, active: true }],
      };
    } else if (apiPath.endsWith('/services')) {
      data = {
        services: [{ id: SERVICE_ID, service_name: 'General Consultation', active: true }],
      };
    } else if (apiPath.endsWith('/patients/history') && method === 'GET') {
      data = {
        patients: [
          {
            id: '00000000-0000-4000-8000-000000000701',
            name: 'Rajan',
            phone: '9876543210',
            gender: null,
            age: 60,
            date_of_birth: null,
            history: [
              {
                kind: 'appointment',
                id: APPOINTMENT_ID,
                at: '2026-11-12T09:00:00.000Z',
                doctor_id: DOCTOR_ID,
                doctor_name: 'Dr. History Test',
                clinic_service_id: SERVICE_ID,
                clinic_service_name: 'General Consultation',
                reason_for_visit: 'First reason',
                status: firstStatus,
              },
              {
                kind: 'appointment',
                id: SECOND_APPOINTMENT_ID,
                at: '2026-11-11T09:00:00.000Z',
                doctor_id: DOCTOR_ID,
                doctor_name: 'Dr. History Test',
                clinic_service_id: SERVICE_ID,
                clinic_service_name: 'General Consultation',
                reason_for_visit: 'Second reason',
                status: 'confirmed',
              },
              {
                kind: 'appointment',
                id: OTHER_APPOINTMENT_ID,
                at: '2026-11-10T09:00:00.000Z',
                doctor_id: OTHER_DOCTOR_ID,
                doctor_name: 'Dr. Other',
                clinic_service_id: SERVICE_ID,
                clinic_service_name: 'General Consultation',
                reason_for_visit: 'Other doctor reason',
                status: 'confirmed',
              },
            ],
          },
        ],
      };
    } else if (apiPath.endsWith(`/appointments/${APPOINTMENT_ID}/status`) && method === 'PATCH') {
      const body = request.postDataJSON() as Record<string, unknown>;
      statusWrites.push({ path: apiPath, body });
      firstStatus = String(body.status);
      data = { appointment: { id: APPOINTMENT_ID, status: firstStatus } };
    } else {
      throw new Error(`Unhandled doctor history request: ${method} ${apiPath}`);
    }

    await route.fulfill({ status: 200, json: success(data) });
  });

  return { statusWrites, activityRequests };
}

async function searchAndOpenHistory(page: Page) {
  await page.getByLabel('Phone').fill('9876543210');
  await page.getByRole('button', { name: 'Search History' }).click();
  await page.getByRole('button', { name: /View details/ }).click();
  return page.getByRole('dialog');
}

test('doctor edits an owned patient-history status and sees the persisted result after reload', async ({
  page,
}) => {
  const { statusWrites: writes, activityRequests } = await mockDoctorHistoryApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/doctor/patient-history');
  const dialog = await searchAndOpenHistory(page);
  expect(activityRequests).toEqual([]);
  const firstRow = dialog.getByRole('row').filter({ hasText: 'First reason' });
  const secondRow = dialog.getByRole('row').filter({ hasText: 'Second reason' });
  const otherRow = dialog.getByRole('row').filter({ hasText: 'Other doctor reason' });

  await expect(firstRow.getByRole('button', { name: /Edit appointment status/ })).toBeVisible();
  await expect(secondRow.getByRole('button', { name: /Edit appointment status/ })).toBeVisible();
  await expect(otherRow.getByRole('button', { name: /Edit appointment status/ })).toHaveCount(0);

  await firstRow.getByRole('button', { name: /Edit appointment status/ }).click();
  const status = firstRow.getByRole('combobox');
  await expect(status.locator('option')).toHaveText([
    'Confirmed',
    'Cancelled',
    'No show',
    'Visited',
  ]);
  await status.selectOption('no_show');
  await firstRow.getByRole('button', { name: 'Save appointment status' }).click();

  await expect(firstRow.getByText('No show', { exact: true })).toBeVisible();
  await expect(secondRow.getByText('Confirmed', { exact: true })).toBeVisible();
  expect(writes).toEqual([
    {
      path: `/v1/clinics/${CLINIC_ID}/appointments/${APPOINTMENT_ID}/status`,
      body: { status: 'no_show' },
    },
  ]);

  await page.reload();
  const reloadedDialog = await searchAndOpenHistory(page);
  expect(activityRequests).toEqual([]);
  await expect(
    reloadedDialog
      .getByRole('row')
      .filter({ hasText: 'First reason' })
      .getByText('No show', { exact: true }),
  ).toBeVisible();
});

test('doctor status pencil remains reachable in the patient-history dialog on mobile', async ({
  page,
}) => {
  const { activityRequests } = await mockDoctorHistoryApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/doctor/patient-history');
  const dialog = await searchAndOpenHistory(page);
  expect(activityRequests).toEqual([]);
  const firstRow = dialog.getByRole('row').filter({ hasText: 'First reason' });
  const pencil = firstRow.getByRole('button', { name: /Edit appointment status/ });
  await expect(pencil).toBeVisible();

  const [dialogBox, pencilBox] = await Promise.all([dialog.boundingBox(), pencil.boundingBox()]);
  expect(dialogBox).not.toBeNull();
  expect(pencilBox).not.toBeNull();
  expect(pencilBox!.x + pencilBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width + 1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);

  await pencil.click();
  await firstRow.getByRole('combobox').selectOption('cancelled');
  await firstRow.getByRole('button', { name: 'Save appointment status' }).click();
  await expect(firstRow.getByText('Cancelled', { exact: true })).toBeVisible();
  expect(activityRequests).toEqual([]);
});
