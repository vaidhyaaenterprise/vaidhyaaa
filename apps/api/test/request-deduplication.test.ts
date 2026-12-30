import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DatabaseService } from '@vaidya/db';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { getTestDatabaseUrl, prepareTestDatabase } from './db-setup';
import { createTestApp, waitForRequestWindow } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';

describe('HTTP request deduplication', () => {
  let app: NestFastifyApplication;
  let secondInstance: NestFastifyApplication;
  const sql = postgres(getTestDatabaseUrl(), { max: 1 });
  const integration = () => ({ 'x-api-key': process.env.INTEGRATION_API_TOKEN! });
  const admin = devAuthHeaders({
    userId: SEED.CLINIC_ADMIN_ID,
    clinicId: SEED.CLINIC_ID,
    role: 'clinic_admin',
  });

  beforeAll(async () => {
    await prepareTestDatabase();
    app = await createTestApp();
    secondInstance = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
    await secondInstance?.close();
    await sql.end();
  });

  it('blocks the second agent call across API instances even with reordered JSON and a new request ID', async () => {
    const summary = 'Duplicate call summary test';
    const send = (instance: NestFastifyApplication, payload: object, requestId: string) =>
      instance.inject({
        method: 'POST',
        url: '/v1/api/tools/record-call',
        headers: { ...integration(), 'x-request-id': requestId },
        payload,
      });

    const responses = await Promise.all([
      send(app, { clinic_id: SEED.CLINIC_ID, summary }, 'req_first_call'),
      send(secondInstance, { summary, clinic_id: SEED.CLINIC_ID }, 'req_second_call'),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 429]);
    const rejected = responses.find((response) => response.statusCode === 429)!;
    expect(rejected.headers['retry-after']).toBe('1');
    expect(rejected.json()).toMatchObject({
      error: { code: 'RATE_LIMITED', details: { reason: 'duplicate_request' } },
    });
    const calls = await sql`SELECT id FROM calls WHERE summary = ${summary}`;
    expect(calls).toHaveLength(1);
  });

  it('admits only one copy of a manual appointment submission', async () => {
    const start = Date.now() + 2 * 24 * 60 * 60 * 1_000;
    const patientName = 'Duplicate booking test';
    const book = (instance: NestFastifyApplication) =>
      instance.inject({
        method: 'POST',
        url: `/v1/clinics/${SEED.CLINIC_ID}/appointments`,
        headers: admin,
        payload: {
          patient_name: patientName,
          patient_phone: '9000000441',
          patient_age: 42,
          doctor_id: SEED.DOCTOR_MURUGAN_ID,
          clinic_service_id: SEED.GENERAL_SERVICE_ID,
          reason_for_visit: 'Follow-up',
          override_reason: 'Staff-selected time',
          appointment_start: new Date(start).toISOString(),
          appointment_end: new Date(start + 15 * 60_000).toISOString(),
          status: 'confirmed',
        },
      });

    const responses = await Promise.all([book(app), book(secondInstance)]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 429]);
    const appointments = await sql`
      SELECT id FROM appointment_requests WHERE patient_name = ${patientName}
    `;
    expect(appointments).toHaveLength(1);
  });

  it('allows different tool inputs and permits a fresh request after the window', async () => {
    const lookup = (topic: string) =>
      app.inject({
        method: 'GET',
        url: '/v1/api/tools/clinic-info',
        headers: { ...integration(), 'clinic-id': SEED.CLINIC_ID, topic },
      });

    expect((await lookup('location')).statusCode).toBe(200);
    expect((await lookup('location')).statusCode).toBe(429);
    expect((await lookup('timing')).statusCode).toBe(200);
    await waitForRequestWindow();
    expect((await lookup('location')).statusCode).toBe(200);
  });

  it('keeps matching portal reads by different users independent', async () => {
    const platformAdmin = devAuthHeaders({ userId: SEED.PLATFORM_ADMIN_ID, role: 'platform_admin' });
    const readMe = (headers: Record<string, string>) =>
      app.inject({ method: 'GET', url: '/v1/me', headers });

    expect((await readMe(admin)).statusCode).toBe(200);
    expect((await readMe(platformAdmin)).statusCode).toBe(200);
    expect((await readMe(admin)).statusCode).toBe(429);
  });

  describe('slot input validation', () => {
    const sarvamSlots = (query: Record<string, string>) =>
      app.inject({
        method: 'GET',
        url: '/v1/api/tools/check-slots',
        query: { clinic_id: SEED.CLINIC_ID, date: 'tomorrow', ...query },
        headers: integration(),
      });

    it.each([
      ['date', '2026-02-30', 'invalid_date'],
      ['date', '29/02/1900', 'invalid_date'],
      ['doctor_id', 'bad-doctor-id', 'invalid_doctor_id'],
      ['clinic_service_id', 'bad-service-id', 'invalid_clinic_service_id'],
    ])('rejects %s=%s before claiming a request window', async (field, value, error) => {
      const claim = vi.spyOn(app.get(DatabaseService), 'claimApiRequest');
      try {
        const response = await sarvamSlots({ [field]: value });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ success: false, error, message: expect.any(String) });
        expect(claim).not.toHaveBeenCalled();
      } finally {
        claim.mockRestore();
      }
    });

    it('validates overview dates supplied in Sarvam headers', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/api/tools/check-slots',
        headers: {
          ...integration(),
          'clinic-id': SEED.CLINIC_ID,
          mode: 'overview',
          'from-date': '2026-02-30',
        },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ success: false, error: 'invalid_date_range' });
    });

    it('requires integration authentication before validating slots', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/v1/api/tools/check-slots',
        query: { clinic_id: SEED.CLINIC_ID, date: '2026-02-30' },
      });
      expect(response.statusCode).toBe(401);
    });

    it.each(['create-appointment', 'create-appointment-fast'])(
      'rejects an invalid slot date on %s before claiming a request window',
      async (endpoint) => {
        const claim = vi.spyOn(app.get(DatabaseService), 'claimApiRequest');
        try {
          const response = await app.inject({
            method: 'POST',
            url: `/v1/api/tools/${endpoint}`,
            headers: integration(),
            payload: { clinic_id: SEED.CLINIC_ID, date: '2026-02-30' },
          });
          expect(response.statusCode).toBe(201);
          expect(response.json()).toMatchObject({ error: 'invalid_date' });
          expect(claim).not.toHaveBeenCalled();
        } finally {
          claim.mockRestore();
        }
      },
    );

    const unknownId = '00000000-0000-4000-8000-000000000099';
    it.each([
      ['doctor_id', unknownId, 'doctor_not_found', 404],
      ['clinic_service_id', unknownId, 'service_not_found', 404],
      ['clinic_service_id', SEED.ORTHO_SERVICE_ID, 'doctor_service_mismatch', 400],
    ])('reports %s=%s as %s in both slot APIs', async (field, value, reason, status) => {
      const selection = {
        doctor_id: SEED.DOCTOR_MURUGAN_ID,
        clinic_service_id: SEED.GENERAL_SERVICE_ID,
        [field]: value,
      };
      const sarvam = await sarvamSlots(selection);
      expect(sarvam.statusCode).toBe(200);
      expect(sarvam.json()).toMatchObject({ success: false, error: reason });

      const portal = await app.inject({
        method: 'GET',
        url: `/v1/clinics/${SEED.CLINIC_ID}/appointments/available-slots`,
        headers: admin,
        query: { ...selection, date: '2028-02-29' },
      });
      expect(portal.statusCode).toBe(status);
      expect(portal.json()).toMatchObject({ error: { details: { field, reason } } });
    });

    it('returns a date validation error for an impossible portal slot date', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/v1/clinics/${SEED.CLINIC_ID}/appointments/available-slots`,
        headers: admin,
        query: {
          doctor_id: SEED.DOCTOR_MURUGAN_ID,
          clinic_service_id: SEED.GENERAL_SERVICE_ID,
          date: '2026-02-30',
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR', details: { field: 'date', reason: 'invalid_date' } },
      });
    });
  });
});
