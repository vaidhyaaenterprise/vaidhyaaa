import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DatabaseService, sql } from '@vaidya/db';

import { AuthService } from '../src/modules/auth/auth.service';
import { prepareTestDatabase } from './db-setup';
import { createTestApp } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';

describe('portal security controls on the migrated database', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    await prepareTestDatabase();
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('applies row security to patient data and enforces appointment time bounds', async () => {
    const { database } = app.get(DatabaseService);
    const relations = await database.execute<{ relname: string; relrowsecurity: boolean }>(sql`
      SELECT relname, relrowsecurity FROM pg_class WHERE oid IN (
        'public.patients'::regclass, 'public.patient_visits'::regclass,
        'public.appointment_requests'::regclass, 'public.call_transcripts'::regclass
      )
    `);
    expect(relations).toHaveLength(4);
    expect(relations.every((row) => row.relrowsecurity)).toBe(true);
    const constraints = await database.execute<{ conname: string }>(sql`
      SELECT conname FROM pg_constraint WHERE conname IN (
        'appointment_slots_time_order_check', 'appointment_requests_time_order_check'
      )
    `);
    expect(constraints).toHaveLength(2);
  });

  it.each([
    { role: 'clinic_admin', userId: SEED.CLINIC_ADMIN_ID, doctorId: null, path: 'activity-log' },
    { role: 'doctor', userId: SEED.DOCTOR_PRIYA_USER_ID, doctorId: SEED.DOCTOR_PRIYA_ID, path: 'doctor-activity' },
  ] as const)('records one $role sign-out when revoking the active session', async ({ role, userId, doctorId, path }) => {
    const auth = app.get(AuthService);
    const { database } = app.get(DatabaseService);
    const scope = { clinicId: SEED.CLINIC_ID, clinicRole: role };
    const first = await auth.createAccessToken(userId, scope);
    const second = await auth.createAccessToken(userId, scope);
    const headers = {
      ...devAuthHeaders({ userId, clinicId: SEED.CLINIC_ID, role }),
      authorization: `Bearer ${first}`,
    };
    const signOutRows = () => database.execute<{ actor_role: string; doctor_id: string | null }>(sql`
      SELECT actor_role, doctor_id FROM portal_activity_logs
      WHERE clinic_id = ${SEED.CLINIC_ID} AND actor_user_id = ${userId}
        AND action = 'portal_signed_out' AND source = 'automatic'
    `);
    const legacy = await app.inject({
      method: 'POST',
      url: `/v1/clinics/${SEED.CLINIC_ID}/${path}/events`,
      headers,
      payload: { event: 'portal_signed_out' },
    });
    expect(legacy.statusCode).toBe(201);
    expect(legacy.json()).toMatchObject({ data: { ignored: true } });
    await expect(signOutRows()).resolves.toHaveLength(0);
    await expect(auth.authenticateBearerToken(first)).resolves.toMatchObject({ userId });

    const logout = () => app.inject({ method: 'POST', url: '/v1/auth/logout', headers });
    const results = await Promise.all([logout(), logout()]);
    expect(results.some((result) => result.statusCode === 201)).toBe(true);
    expect(results.every((result) => [201, 401].includes(result.statusCode))).toBe(true);
    await expect(signOutRows()).resolves.toEqual([{ actor_role: role, doctor_id: doctorId }]);
    await expect(auth.authenticateBearerToken(first)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(auth.authenticateBearerToken(second)).resolves.toMatchObject({ userId });
  });

  it('shows a doctor their own timeline entries and keeps the full clinic timeline for the admin', async () => {
    const { database } = app.get(DatabaseService);
    const [patient] = await database.execute<{ id: string }>(sql`
      INSERT INTO patients (clinic_id, name, phone)
      VALUES (${SEED.CLINIC_ID}, 'Review History Patient', '+919990000061') RETURNING id
    `);
    for (const doctorId of [SEED.DOCTOR_PRIYA_ID, SEED.DOCTOR_MURUGAN_ID]) {
      await database.execute(sql`
        INSERT INTO appointment_requests (
          clinic_id, patient_id, patient_name, patient_phone, doctor_id, clinic_service_id,
          reason_for_visit, appointment_start, appointment_end, status
        ) VALUES (
          ${SEED.CLINIC_ID}, ${patient!.id}, 'Review History Patient', '+919990000061', ${doctorId},
          ${SEED.GENERAL_SERVICE_ID}, 'Routine appointment',
          localtimestamp + interval '1 day', localtimestamp + interval '1 day 30 minutes', 'confirmed'
        )
      `);
    }
    const url = `/v1/clinics/${SEED.CLINIC_ID}/patients/history?phone=9990000061`;
    const doctor = await app.inject({
      method: 'GET',
      url,
      headers: devAuthHeaders({
        userId: SEED.DOCTOR_PRIYA_USER_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'doctor',
      }),
    });
    expect(doctor.statusCode).toBe(200);
    const doctorHistory = doctor.json().data.patients[0];
    expect(doctorHistory.history).toHaveLength(1);
    expect(doctorHistory.history[0].doctor_id).toBe(SEED.DOCTOR_PRIYA_ID);

    const admin = await app.inject({
      method: 'GET',
      url,
      headers: devAuthHeaders({
        userId: SEED.CLINIC_ADMIN_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'clinic_admin',
      }),
    });
    expect(admin.statusCode).toBe(200);
    expect(admin.json().data.patients[0].history).toHaveLength(2);
  });

  it('keeps an appointment confirmed when a verified call submits a cancellation for clinic approval', async () => {
    const { database } = app.get(DatabaseService);
    const [appointment] = await database.execute<{ id: string }>(sql`
      INSERT INTO appointment_requests (
        clinic_id, patient_name, patient_phone, doctor_id, clinic_service_id,
        reason_for_visit, appointment_start, appointment_end, status
      ) VALUES (
        ${SEED.CLINIC_ID}, 'Review Cancellation Patient', '+919990000062', ${SEED.DOCTOR_PRIYA_ID},
        ${SEED.GENERAL_SERVICE_ID}, 'Routine appointment',
        localtimestamp + interval '1 day', localtimestamp + interval '1 day 30 minutes', 'confirmed'
      ) RETURNING id
    `);
    await database.execute(sql`
      UPDATE clinic_settings SET allow_patient_auto_cancel = false WHERE clinic_id = ${SEED.CLINIC_ID}
    `);
    const headers = { 'x-api-key': process.env.INTEGRATION_API_TOKEN! };
    const clinic = await app.inject({
      method: 'GET',
      url: '/v1/api/tools/clinic-by-phone?clinic_phone=%2B914400000001&caller_phone=%2B919990000062',
      headers,
    });
    expect(clinic.json()).toMatchObject({ found: true, callerPhoneVerified: true });
    const result = await app.inject({
      method: 'POST',
      url: '/v1/api/tools/cancel-appointment',
      headers,
      payload: {
        clinic_id: SEED.CLINIC_ID,
        appointment_id: appointment!.id,
        session_id: clinic.json().sessionId,
        phone: '9990000062',
      },
    });
    expect(result.json()).toMatchObject({ cancelled: false, submitted: true, error: '' });
    const [stored] = await database.execute<{ status: string; request_status: string }>(sql`
      SELECT a.status, r.status AS request_status
      FROM appointment_requests a JOIN appointment_action_requests r
        ON r.clinic_id = a.clinic_id AND r.appointment_id = a.id
      WHERE a.id = ${appointment!.id} AND r.request_type = 'cancel'
    `);
    expect(stored).toMatchObject({ status: 'confirmed', request_status: 'pending' });
  });
});
