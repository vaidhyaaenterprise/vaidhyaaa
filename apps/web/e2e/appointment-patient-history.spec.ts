import { expect, test } from '@playwright/test';

const CLINIC_ID = '00000000-0000-4000-8000-000000000301';
const ADMIN_ID = '00000000-0000-4000-8000-000000000101';
const DOCTOR_ID = '00000000-0000-4000-8000-000000000401';
const SERVICE_ID = '00000000-0000-4000-8000-000000000601';
const APPOINTMENT_ID = '00000000-0000-4000-8000-000000000501';
const SHARED_PHONE = '9876543210';

test('View patient history opens the appointment patient automatically when a family shares a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-11-24T12:00:00.000Z'));
  const historyRequests: URL[] = [];
  const unexpectedRequests: string[] = [];
  const writes: string[] = [];

  await page.addInitScript(
    ({ clinicId, adminId }) => {
      localStorage.setItem(
        'vaidya_shared_auth_session_v1',
        JSON.stringify({
          version: 1,
          token: 'appointment-history-test-token',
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
    if (request.method() !== 'GET') writes.push(`${request.method()} ${path}`);
    let data: unknown;

    if (path === '/v1/me') {
      data = {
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
    } else if (path === `/v1/clinics/${CLINIC_ID}/profile`) {
      data = {
        clinic: {
          name: 'Patient History Test Clinic',
          clinic_unique_number: 1003,
          primary_phone: '9876543211',
          address_line1: '42 Clinic Road',
          address_line2: 'Central Park',
          city: 'Chennai',
          state: 'Tamil Nadu',
          postal_code: '600097',
          country: 'India',
          timezone: 'Asia/Kolkata',
        },
      };
    } else if (path === `/v1/clinics/${CLINIC_ID}/appointments`) {
      data = {
        appointments: [
          {
            id: APPOINTMENT_ID,
            patient_name: 'Selected Patient',
            patient_phone: SHARED_PHONE,
            doctor_id: DOCTOR_ID,
            doctor_name: 'History Doctor',
            clinic_service_id: SERVICE_ID,
            service_name: 'General Consultation',
            appointment_start: '2026-11-25 11:00:00',
            appointment_end: '2026-11-25 11:30:00',
            reason_for_visit: 'Appointment follow-up',
            visit_type: 'follow_up',
            routing_source: 'manual',
            source: 'manual',
            status: 'confirmed',
            created_at: '2026-11-24T10:00:00.000Z',
            has_history: true,
          },
        ],
      };
    } else if (path === `/v1/clinics/${CLINIC_ID}/appointments/action-requests`) {
      data = { action_requests: [] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/appointments/activity`) {
      data = { activities: [] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/settings`) {
      data = { settings: { clinic_id: CLINIC_ID, allow_doctor_service_edit: false } };
    } else if (path === `/v1/clinics/${CLINIC_ID}/setup-guide`) {
      data = { setup_guide: { completed_once: true, booking_rules_confirmed: true } };
    } else if (path === `/v1/clinics/${CLINIC_ID}/doctors`) {
      data = { doctors: [{ id: DOCTOR_ID, name: 'History Doctor', active: true }] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/services`) {
      data = { services: [{ id: SERVICE_ID, service_name: 'General Consultation', active: true }] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/doctor-services`) {
      data = { doctor_services: [{ doctor_id: DOCTOR_ID, clinic_service_id: SERVICE_ID, active: true }] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/hours`) {
      data = { hours: [] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/doctor-schedules`) {
      data = { schedules: [] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/booking-rules`) {
      data = { booking_rules: [] };
    } else if (path === `/v1/clinics/${CLINIC_ID}/patients/history`) {
      historyRequests.push(url);
      const appointment = {
        kind: 'appointment',
        id: APPOINTMENT_ID,
        at: '2026-11-25T05:30:00.000Z',
        doctor_id: DOCTOR_ID,
        doctor_name: 'History Doctor',
        clinic_service_id: SERVICE_ID,
        clinic_service_name: 'General Consultation',
        reason_for_visit: 'Appointment follow-up',
        status: 'confirmed',
      };
      const patient = {
        id: '00000000-0000-4000-8000-000000000701',
        name: 'Selected Patient',
        phone: SHARED_PHONE,
        age: 42,
        gender: null,
        date_of_birth: null,
        history: [
          appointment,
          {
            ...appointment,
            kind: 'visit',
            id: '00000000-0000-4000-8000-000000000801',
            appointment_request_id: '00000000-0000-4000-8000-000000000502',
            at: '2026-11-10T05:30:00.000Z',
            reason_for_visit: 'Previous completed consultation',
            status: 'visited',
            examination_notes: 'Previous examination details',
            diagnosis: 'Previous diagnosis',
            advice: 'Return for follow-up',
          },
        ],
      };
      data = {
        patients: [
          {
            ...patient,
            id: '00000000-0000-4000-8000-000000000702',
            name: 'Another Family Member',
            history: [
              {
                ...appointment,
                id: '00000000-0000-4000-8000-000000000503',
                reason_for_visit: 'Other family member consultation',
              },
            ],
          },
          patient,
        ],
      };
    } else {
      unexpectedRequests.push(`${request.method()} ${path}`);
      await route.fulfill({ status: 500, json: { error: { message: 'Unmocked API request' } } });
      return;
    }

    await route.fulfill({
      status: 200,
      json: { data, meta: { request_id: 'appointment-history-e2e', debug: null } },
    });
  });

  await page.goto('/appointments');
  await page.getByRole('button', { name: /View patient history/ }).click();

  await expect.poll(() => new URL(page.url()).pathname).toBe('/patient-history');
  const destination = new URL(page.url());
  expect(destination.searchParams.get('phone')).toBe(SHARED_PHONE);
  expect(destination.searchParams.get('appointment_id')).toBe(APPOINTMENT_ID);
  expect(destination.searchParams.get('clinic_id')).toBe(CLINIC_ID);

  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Selected Patient', exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText('Appointment follow-up', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Previous completed consultation', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Another Family Member' })).toHaveCount(0);
  await expect(page.getByLabel('Phone', { exact: true })).toHaveValue(SHARED_PHONE);
  await expect.poll(() => historyRequests.length).toBeGreaterThan(0);
  for (const request of historyRequests) {
    expect(request.pathname).toBe(`/api/backend/v1/clinics/${CLINIC_ID}/patients/history`);
    expect(request.searchParams.get('phone')).toBe(SHARED_PHONE);
    expect(request.searchParams.has('date')).toBe(false);
  }
  expect(writes).toEqual([]);
  expect(unexpectedRequests).toEqual([]);
});
