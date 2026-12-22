import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
});
