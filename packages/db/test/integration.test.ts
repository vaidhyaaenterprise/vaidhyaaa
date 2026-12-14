import postgres from 'postgres';
import { randomUUID } from 'node:crypto';
import { sql as query } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertResetAllowed,
  closeDatabaseConnection,
  createDatabaseConnection,
  createRepositories,
  DatabaseService,
  getAppliedMigrations,
  resetDatabase,
  runMigrations,
  runSeed,
} from '../src';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5433/vaidya_test';

const SEED_CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const SEED_CLINIC_ADMIN_ID = '00000000-0000-0000-0000-000000000102';
const SEED_DOCTOR_ID = '00000000-0000-0000-0000-000000000201';
const SEED_SERVICE_ID = '00000000-0000-0000-0000-000000000301';

type PostgresErrorLike = Error & { code?: string };

async function expectPostgresError(
  fn: () => Promise<unknown>,
  code?: string,
): Promise<PostgresErrorLike> {
  try {
    await fn();
    throw new Error('Expected PostgreSQL error');
  } catch (error) {
    if (error instanceof Error && error.message === 'Expected PostgreSQL error') {
      throw error;
    }

    const pgError = error as PostgresErrorLike;
    if (code) {
      expect(pgError.code).toBe(code);
    }
    return pgError;
  }
}

describe('@vaidya/db integration', () => {
  let sql!: postgres.Sql;
  let connection!: ReturnType<typeof createDatabaseConnection>;
  let dbService!: DatabaseService;

  beforeAll(async () => {
    sql = postgres(TEST_DATABASE_URL, { max: 1 });
    await resetDatabase(TEST_DATABASE_URL);
    connection = createDatabaseConnection(TEST_DATABASE_URL);
    dbService = new DatabaseService(connection.db);
  });

  afterAll(async () => {
    await closeDatabaseConnection(connection);
    await sql.end({ timeout: 5 });
  });

  it('1. applies initial migration to an empty database', async () => {
    const applied = await runMigrations(TEST_DATABASE_URL);
    expect(applied).toContain('001_initial_schema_production.sql');
    expect(applied).toContain('002_c04_schema_alignment.sql');
    expect(applied).toContain('024_doctor_analytics_indexes.sql');
    expect(applied).toContain('025_doctor_activity_logs.sql');
    expect(applied).toContain('026_portal_activity_logs.sql');
    expect(applied).toContain('027_saved_changes_activity_policy.sql');

    const status = await getAppliedMigrations(TEST_DATABASE_URL);
    expect(status.some((row) => row.name === '001_initial_schema_production.sql')).toBe(true);
    expect(status.some((row) => row.name === '002_c04_schema_alignment.sql')).toBe(true);

    const tables = await sql<{ table_name: string }[]>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name IN ('clinics', 'appointment_slots', 'slot_holds', 'appointment_requests')
    `;
    expect(tables).toHaveLength(4);

    const analyticsIndexes = await sql<{ indexname: string }[]>`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = 'idx_patient_visits_doctor_time'
    `;
    expect(analyticsIndexes).toHaveLength(1);
  });

  it('2. applies seed after migration', async () => {
    await expect(runSeed(TEST_DATABASE_URL)).resolves.toBeUndefined();
  });

  it('3. seed creates clinic, admin, doctors, services, mappings, rules, templates, and knowledge', async () => {
    const repos = createRepositories(connection.db);

    const [clinic] = await repos.clinics.findClinicById(SEED_CLINIC_ID);
    expect(clinic?.name).toBe('Sri Murugan Clinic');

    const admins = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM clinic_users
      WHERE clinic_id = ${SEED_CLINIC_ID}::uuid AND role = 'clinic_admin'
    `;
    expect(Number(admins[0]?.count)).toBe(1);

    const doctors = await repos.clinical.listDoctors(SEED_CLINIC_ID);
    expect(doctors.length).toBe(3);

    const services = await repos.clinical.listServices(SEED_CLINIC_ID);
    expect(services.length).toBe(3);

    const mappings = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM doctor_services WHERE clinic_id = ${SEED_CLINIC_ID}::uuid
    `;
    expect(Number(mappings[0]?.count)).toBe(3);

    const rules = await repos.clinical.listBookingRules(SEED_CLINIC_ID);
    expect(rules.length).toBe(3);

    const templates = await repos.clinical.listTemplates();
    expect(templates.length).toBeGreaterThan(0);

    const knowledge = await repos.clinical.listKnowledge(SEED_CLINIC_ID);
    expect(knowledge.length).toBeGreaterThanOrEqual(3);
  });

  it('4. composite clinic-scoped FK rejects doctor from another clinic', async () => {
    const otherClinicId = '00000000-0000-0000-0000-000000000099';
    const otherDoctorId = '00000000-0000-0000-0000-000000000299';

    await sql`
      INSERT INTO clinics (id, name, primary_phone, address_line1, city, state, country,
        timezone, default_language_code, unique_number)
      VALUES (${otherClinicId}::uuid, 'Other Clinic', '+914400000099', 'Test', 'Chennai', 'TN',
        'India', 'Asia/Kolkata', 'english', nextval('clinic_unique_number_seq'))
    `;

    await sql`
      INSERT INTO doctors (id, clinic_id, name, qualification, active)
      VALUES (${otherDoctorId}::uuid, ${otherClinicId}::uuid, 'Dr Other', 'MBBS', true)
    `;

    await expectPostgresError(
      () =>
        sql`
          INSERT INTO doctor_services (clinic_id, doctor_id, clinic_service_id, active)
          VALUES (${SEED_CLINIC_ID}::uuid, ${otherDoctorId}::uuid, ${SEED_SERVICE_ID}::uuid, true)
        `,
      '23503',
    );
  });

  it('5. appointment_slots.capacity_total > 0 constraint works', async () => {
    await expectPostgresError(
      () =>
        sql`
          INSERT INTO appointment_slots (
            clinic_id, doctor_id, clinic_service_id, start_time, end_time, capacity_total, status
          )
          VALUES (
            ${SEED_CLINIC_ID}::uuid,
            ${SEED_DOCTOR_ID}::uuid,
            ${SEED_SERVICE_ID}::uuid,
            now() + interval '1 day',
            now() + interval '1 day 15 minutes',
            0,
            'open'
          )
        `,
      '23514',
    );
  });

  it('6. appointment_slots.end_time > start_time constraint works', async () => {
    await expectPostgresError(
      () =>
        sql`
          INSERT INTO appointment_slots (
            clinic_id, doctor_id, clinic_service_id, start_time, end_time, capacity_total, status
          )
          VALUES (
            ${SEED_CLINIC_ID}::uuid,
            ${SEED_DOCTOR_ID}::uuid,
            ${SEED_SERVICE_ID}::uuid,
            now() + interval '1 day',
            now() + interval '1 day' - interval '15 minutes',
            1,
            'open'
          )
        `,
      '23514',
    );
  });

  it('7. slot_holds.status rejects invalid value', async () => {
    const [slot] = await sql<{ id: string }[]>`
      INSERT INTO appointment_slots (
        clinic_id, doctor_id, clinic_service_id, start_time, end_time, capacity_total, status
      )
      VALUES (
        ${SEED_CLINIC_ID}::uuid,
        ${SEED_DOCTOR_ID}::uuid,
        ${SEED_SERVICE_ID}::uuid,
        now() + interval '2 days',
        now() + interval '2 days 15 minutes',
        1,
        'open'
      )
      RETURNING id
    `;

    await expectPostgresError(
      () =>
        sql`
          INSERT INTO slot_holds (clinic_id, slot_id, status, hold_expires_at)
          VALUES (${SEED_CLINIC_ID}::uuid, ${slot!.id}::uuid, 'invalid_status', now() + interval '10 minutes')
        `,
      '23514',
    );
  });

  it('8. appointment_requests.reason_for_visit is required', async () => {
    await expectPostgresError(
      () =>
        sql`
          INSERT INTO appointment_requests (
            clinic_id,
            patient_name,
            doctor_id,
            clinic_service_id,
            appointment_start,
            appointment_end,
            status
          )
          VALUES (
            ${SEED_CLINIC_ID}::uuid,
            'Test Patient',
            ${SEED_DOCTOR_ID}::uuid,
            ${SEED_SERVICE_ID}::uuid,
            now() + interval '3 days',
            now() + interval '3 days 15 minutes',
            'pending_confirmation'
          )
        `,
      '23502',
    );
  });

  it('9. patient uniqueness uses normalized phone, name, and age together', async () => {
    await sql`
      INSERT INTO patients (clinic_id, name, normalized_name, phone, normalized_phone, age_years)
      VALUES (
        ${SEED_CLINIC_ID}::uuid,
        'Ravi Kumar',
        'ravi kumar',
        '+919876543210',
        '+919876543210',
        35
      )
    `;

    await expectPostgresError(
      () =>
        sql`
          INSERT INTO patients (clinic_id, name, normalized_name, phone, normalized_phone, age_years)
          VALUES (
            ${SEED_CLINIC_ID}::uuid,
            'Ravi Kumar',
            'ravi kumar',
            '+919876543210',
            '+919876543210',
            35
          )
        `,
      '23505',
    );

    await sql`
      INSERT INTO patients (clinic_id, name, normalized_name, phone, normalized_phone, age_years)
      VALUES (${SEED_CLINIC_ID}::uuid, 'Ravi Kumar', 'ravi kumar', '+919876543210', '+919876543210', 12)
    `;
  });

  it('10. no table stores MP3 binary data', async () => {
    const binaryColumns = await dbService.assertNoBinaryAudioColumns();
    expect(binaryColumns).toEqual([]);
  });

  it('routes admin appointment messages and digests to the current verified account phone', async () => {
    const rollback = new Error('rollback verified admin phone fixtures');
    await expect(connection.db.transaction(async (tx) => {
      const storedContact = '9840099991';
      const verifiedPhone = '+919840012345';
      await tx.execute(query`
        UPDATE clinic_users SET notification_phone = ${storedContact}
        WHERE clinic_id = ${SEED_CLINIC_ID} AND user_id = ${SEED_CLINIC_ADMIN_ID}
      `);
      const repository = createRepositories(tx as unknown as typeof connection.db).whatsappNotifications;
      const adminPhones = () => repository.listActiveClinicAdmins(SEED_CLINIC_ID);
      const staffPhones = () => repository.listAppointmentStaffRecipients(SEED_CLINIC_ID, null);
      const digestAdmins = async () => (await repository.listDailyDigestCandidates('2026-12-12'))
        .find((clinic) => clinic.clinicId === SEED_CLINIC_ID)?.admins;

      const expectNoAdminRecipient = async () => {
        await expect(adminPhones()).resolves.toEqual([]);
        await expect(staffPhones()).resolves.toEqual([]);
        await expect(digestAdmins()).resolves.toEqual([]);
      };
      await expectNoAdminRecipient();

      await tx.execute(query`UPDATE users SET phone_verified_at = now() WHERE id = ${SEED_CLINIC_ADMIN_ID}`);
      await expect(adminPhones()).resolves.toMatchObject([{ userId: SEED_CLINIC_ADMIN_ID, phone: verifiedPhone }]);
      await expect(staffPhones()).resolves.toEqual([{ userId: SEED_CLINIC_ADMIN_ID, role: 'clinic_admin', phone: verifiedPhone }]);
      await expect(digestAdmins()).resolves.toMatchObject([{ userId: SEED_CLINIC_ADMIN_ID, phone: verifiedPhone }]);

      await tx.execute(query`UPDATE users SET phone = '+919840099992' WHERE id = ${SEED_CLINIC_ADMIN_ID}`);
      await expectNoAdminRecipient();
      const [membership] = await tx.execute(query`
        SELECT notification_phone FROM clinic_users
        WHERE clinic_id = ${SEED_CLINIC_ID} AND user_id = ${SEED_CLINIC_ADMIN_ID}
      `);
      expect(membership?.notification_phone).toBe(storedContact);
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('11. call retention deletes expired logs/transcripts while preserving linked operational records', async () => {
    const rollback = new Error('rollback call-retention test fixtures');
    await expect(connection.db.transaction(async (tx) => {
      const expiredId = randomUUID();
      const boundaryId = randomUUID();
      const appointmentId = randomUUID();
      const patientId = randomUUID();
      const callbackId = randomUUID();
      const emergencyId = randomUUID();
      const actionId = randomUUID();
      const cutoff = new Date('2026-09-09T12:00:00Z');
      await tx.execute(query`INSERT INTO patients (id, clinic_id, name)
        VALUES (${patientId}, ${SEED_CLINIC_ID}, 'Retention test patient')`);
      await tx.execute(query`INSERT INTO appointment_requests
        (id, clinic_id, patient_id, patient_name, doctor_id, clinic_service_id,
         reason_for_visit, appointment_start, appointment_end, status)
        VALUES (${appointmentId}, ${SEED_CLINIC_ID}, ${patientId}, 'Retention test patient',
          ${SEED_DOCTOR_ID}, ${SEED_SERVICE_ID}, 'Review', '2026-11-01 09:00', '2026-11-01 09:15', 'confirmed')`);
      await tx.execute(query`INSERT INTO calls (id, clinic_id, patient_id, started_at, created_appointment_request_id)
        VALUES (${expiredId}, ${SEED_CLINIC_ID}, ${patientId}, '2026-09-01T12:00:00Z', ${appointmentId}),
          (${boundaryId}, ${SEED_CLINIC_ID}, ${patientId}, ${cutoff.toISOString()}, NULL)`);
      await tx.execute(query`INSERT INTO call_transcripts (clinic_id, call_id, speaker, transcript_text)
        VALUES (${SEED_CLINIC_ID}, ${expiredId}, 'patient', 'Expired transcript')`);
      await tx.execute(query`INSERT INTO callback_requests (id, clinic_id, source_call_id)
        VALUES (${callbackId}, ${SEED_CLINIC_ID}, ${expiredId})`);
      await tx.execute(query`INSERT INTO emergency_incidents (id, clinic_id, source_call_id)
        VALUES (${emergencyId}, ${SEED_CLINIC_ID}, ${expiredId})`);
      await tx.execute(query`INSERT INTO appointment_action_requests
        (id, clinic_id, appointment_id, request_type, requested_by, source_call_id)
        VALUES (${actionId}, ${SEED_CLINIC_ID}, ${appointmentId}, 'cancel', 'patient_call', ${expiredId})`);
      const repository = createRepositories(tx as unknown as typeof connection.db).callInbox;
      expect(await repository.deleteExpiredCall(SEED_CLINIC_ID, expiredId, cutoff)).toBe(true);
      expect(await repository.deleteExpiredCall(SEED_CLINIC_ID, boundaryId, cutoff)).toBe(false);
      expect(await tx.execute(query`SELECT id FROM calls WHERE id = ${expiredId}`)).toHaveLength(0);
      expect(await tx.execute(query`SELECT id FROM call_transcripts WHERE call_id = ${expiredId}`)).toHaveLength(0);
      expect(await tx.execute(query`SELECT id FROM patients WHERE id = ${patientId}`)).toHaveLength(1);
      expect(await tx.execute(query`SELECT id FROM appointment_requests WHERE id = ${appointmentId} AND status = 'confirmed'`)).toHaveLength(1);
      for (const [table, id] of [
        ['callback_requests', callbackId], ['emergency_incidents', emergencyId],
        ['appointment_action_requests', actionId],
      ] as const) {
        const rows = await tx.execute(query`SELECT id FROM ${query.identifier(table)}
          WHERE id = ${id} AND clinic_id = ${SEED_CLINIC_ID} AND source_call_id IS NULL`);
        expect(rows).toHaveLength(1);
      }
      // No test fixture or deletion is committed to the shared test database.
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('enforces each voice artifact expiry while preserving the booking source session', async () => {
    const rollback = new Error('rollback voice artifact fixtures');
    await expect(connection.db.transaction(async (tx) => {
      const session = randomUUID();
      const otherSession = randomUUID();
      const call = randomUUID();
      const liveCall = randomUUID();
      const booking = randomUUID();
      const now = new Date();
      await tx.execute(query`INSERT INTO conversation_sessions (id, clinic_id, channel, patient_phone, collected_json)
        VALUES (${session}, ${SEED_CLINIC_ID}, 'voice_call', '+919000000012', '{"reason":"private"}'),
          (${otherSession}, ${SEED_CLINIC_ID}, 'voice_call', '+919000000013', '{"reason":"keep"}')`);
      await tx.execute(query`INSERT INTO calls (id, clinic_id, session_id, summary, transcript_expires_at, recording_url, recording_expires_at)
        VALUES (${call}, ${SEED_CLINIC_ID}, ${session}, 'Completed call', now() - interval '1 second', 'https://media.example.test/recording', now() - interval '1 second'),
          (${liveCall}, ${SEED_CLINIC_ID}, ${otherSession}, 'Keep call', now() + interval '1 day', NULL, NULL)`);
      await tx.execute(query`INSERT INTO call_transcripts (clinic_id, call_id, speaker, transcript_text)
        VALUES (${SEED_CLINIC_ID}, ${call}, 'patient', 'Expired text'),
          (${SEED_CLINIC_ID}, ${liveCall}, 'patient', 'Retained text')`);
      await tx.execute(query`INSERT INTO conversation_messages (clinic_id, session_id, sender, message_text, debug_json)
        VALUES (${SEED_CLINIC_ID}, ${session}, 'patient', 'Expired copy', '{"detail":"private"}'),
          (${SEED_CLINIC_ID}, ${otherSession}, 'patient', 'Retained copy', NULL)`);
      await tx.execute(query`INSERT INTO message_idempotency_keys (clinic_id, session_id, idempotency_key, response_json)
        VALUES (${SEED_CLINIC_ID}, ${session}, ${session}, '{"message":"Expired copy"}')`);
      await tx.execute(query`INSERT INTO nlu_review_items
        (clinic_id, session_id, message_id, message_text_redacted, current_flow, current_state, failure_type, capture_reason, predicted_entities_json)
        VALUES (${SEED_CLINIC_ID}, ${session}, ${randomUUID()}, 'Expired preview', 'booking', 'IDLE', 'classifier', 'unknown_intent', '{"reason":"private"}')`);
      await tx.execute(query`INSERT INTO audit_logs (clinic_id, actor_type, event_type, source, entity_id, event_data_json)
        VALUES (${SEED_CLINIC_ID}, 'agent', 'agent_tool_call', 'receptionist_agent', ${session}, ${JSON.stringify({ session_id: session, tool_name: 'test', args: { private: true } })}::jsonb)`);
      await tx.execute(query`INSERT INTO appointment_requests
        (id, clinic_id, doctor_id, clinic_service_id, patient_name, reason_for_visit, appointment_start, appointment_end, status, source_session_id)
        VALUES (${booking}, ${SEED_CLINIC_ID}, ${SEED_DOCTOR_ID}, ${SEED_SERVICE_ID}, 'Retention patient', 'Review', '2026-11-01 09:00', '2026-11-01 09:15', 'confirmed', ${session})`);

      const { callInbox, platformOps } = createRepositories(tx as unknown as typeof connection.db);
      expect(await callInbox.isVoiceSessionTranscriptExpired(SEED_CLINIC_ID, session, now, 30)).toBe(true);
      expect(await callInbox.isVoiceSessionTranscriptExpired(SEED_CLINIC_ID, otherSession, now, 30)).toBe(false);
      const expiredTranscripts = await platformOps.listExpiredTranscripts(SEED_CLINIC_ID, 30, 100, now);
      expect(expiredTranscripts).toHaveLength(1);
      await platformOps.redactTranscript(SEED_CLINIC_ID, expiredTranscripts[0]!.id);
      expect(await platformOps.listExpiredTranscripts(SEED_CLINIC_ID, 30, 100, now)).toHaveLength(0);
      const recordings = await platformOps.listExpiredRecordings(SEED_CLINIC_ID, 100, now);
      expect(recordings.map((row) => row.id)).toEqual([call]);
      await platformOps.markRecordingDeleted(recordings[0]!);
      expect(await platformOps.listExpiredRecordings(SEED_CLINIC_ID, 100, now)).toHaveLength(0);
      expect(await callInbox.redactExpiredVoiceSessions(now, 30, 100, SEED_CLINIC_ID)).toBe(1);
      expect(await callInbox.redactExpiredVoiceSessions(now, 30, 100, SEED_CLINIC_ID)).toBe(0);
      expect(await tx.execute(query`SELECT message_text FROM conversation_messages WHERE session_id = ${session}`)).toHaveLength(0);
      expect(await tx.execute(query`SELECT message_text FROM conversation_messages WHERE session_id = ${otherSession}`)).toHaveLength(1);
      expect(await tx.execute(query`SELECT response_json FROM message_idempotency_keys WHERE session_id = ${session}`)).toHaveLength(0);
      const [retained] = await tx.execute(query`SELECT status, patient_phone, collected_json FROM conversation_sessions WHERE id = ${session}`);
      expect(retained).toMatchObject({ status: 'expired', patient_phone: null, collected_json: {} });
      const [review] = await tx.execute(query`SELECT review_status, message_text_redacted, predicted_entities_json FROM nlu_review_items WHERE session_id = ${session}`);
      expect(review).toMatchObject({ review_status: 'dismissed', message_text_redacted: '[redacted]', predicted_entities_json: {} });
      const [audit] = await tx.execute(query`SELECT event_data_json FROM audit_logs WHERE entity_id = ${session}`);
      expect(audit?.event_data_json).toEqual({ session_id: session, tool_name: 'test' });
      expect(await tx.execute(query`SELECT summary FROM calls WHERE id = ${call} AND recording_url IS NULL`)).toHaveLength(1);
      expect(await tx.execute(query`SELECT source_session_id FROM appointment_requests WHERE id = ${booking} AND source_session_id = ${session}`)).toHaveLength(1);
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('12. doctor analytics executes against PostgreSQL with bounded months and normalized top conditions', async () => {
    const rollback = new Error('rollback doctor-analytics test fixtures');
    await expect(
      connection.db.transaction(async (tx) => {
        const clinicId = randomUUID();
        const doctorId = randomUUID();
        const serviceId = randomUUID();
        const patientOneId = randomUUID();
        const patientTwoId = randomUUID();

        await tx.execute(query`
          INSERT INTO clinics (
            id, name, primary_phone, address_line1, city, state, country,
            timezone, default_language_code, unique_number, created_at
          ) VALUES (
            ${clinicId}, 'Analytics integration clinic', '+914400009999', 'Test road',
            'Chennai', 'Tamil Nadu', 'India', 'Pacific/Kiritimati', 'english', nextval('clinic_unique_number_seq'),
            now() - interval '5 months'
          )
        `);
        await tx.execute(query`
          INSERT INTO doctors (id, clinic_id, name, qualification, active, created_at)
          VALUES (
            ${doctorId}, ${clinicId}, 'Dr Analytics', 'MD', true,
            now() - interval '5 months'
          )
        `);
        await tx.execute(query`
          INSERT INTO clinic_services (id, clinic_id, service_name, service_key, active)
          VALUES (${serviceId}, ${clinicId}, 'General Consultation', 'general_consultation', true)
        `);
        await tx.execute(query`
          INSERT INTO patients (id, clinic_id, name, age_years)
          VALUES
            (${patientOneId}, ${clinicId}, 'Patient One', 42),
            (${patientTwoId}, ${clinicId}, 'Patient Two', 65)
        `);

        await tx.execute(query`
          WITH month AS (
            SELECT date_trunc('month', now() AT TIME ZONE 'Pacific/Kiritimati') AS start
          )
          INSERT INTO appointment_requests (
            clinic_id, patient_id, patient_name, doctor_id, clinic_service_id,
            reason_for_visit, appointment_start, appointment_end, status, is_followup
          )
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Confirmed new', start + interval '1 day 9 hours',
            start + interval '1 day 9 hours 30 minutes', 'confirmed', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            ' confirmed   NEW ', start + interval '2 days 9 hours',
            start + interval '2 days 9 hours 30 minutes', 'confirmed', true FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientTwoId}::uuid, 'Patient Two', ${doctorId}::uuid, ${serviceId}::uuid,
            'Completed visit', start + interval '3 days 9 hours',
            start + interval '3 days 9 hours 30 minutes', 'visited', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Cancelled', start + interval '4 days 9 hours',
            start + interval '4 days 9 hours 30 minutes', 'cancelled', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Oldest included month', start - interval '5 months' + interval '1 day 9 hours',
            start - interval '5 months' + interval '1 day 9 hours 30 minutes',
            'visited', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Outside summary', start - interval '6 months' + interval '1 day 9 hours',
            start - interval '6 months' + interval '1 day 9 hours 30 minutes',
            'visited', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Previous month boundary', start - interval '1 second', start + interval '29 minutes',
            'confirmed', false FROM month
          UNION ALL
          SELECT ${clinicId}::uuid, ${patientOneId}::uuid, 'Patient One', ${doctorId}::uuid, ${serviceId}::uuid,
            'Next month boundary', start + interval '1 month',
            start + interval '1 month 30 minutes', 'confirmed', false FROM month
        `);

        await tx.execute(query`
          INSERT INTO patient_visits (
            clinic_id, patient_id, doctor_id, clinic_service_id,
            reason_for_visit, diagnosis, visited_at
          ) VALUES
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Old Condition', now() - interval '2 years'),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', ' old   condition ', now() - interval '18 months'),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'OLD CONDITION', now() - interval '1 year'),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Back Pain', now()),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', ' back   PAIN ', now()),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Diabetes', now()),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Fever', now()),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Knee Pain', now()),
            (${clinicId}, ${patientOneId}, ${doctorId}, ${serviceId}, 'Review', 'Migraine', now())
        `);

        const repository = createRepositories(
          tx as unknown as typeof connection.db,
        ).appointmentLifecycle;
        const analytics = await repository.getDoctorAnalytics(clinicId, doctorId);

        expect(analytics.stats).toMatchObject({
          confirmedThisMonth: 3,
          newConfirmedThisMonth: 2,
          followUpConfirmedThisMonth: 1,
          visitedThisMonth: 1,
          averageConfirmedPerDay: 1,
        });
        expect(analytics.monthlySummary).toHaveLength(6);
        expect(analytics.monthlySummary[0]).toMatchObject({ total: 1, newPatients: 1 });
        expect(analytics.monthlySummary.at(-1)).toMatchObject({
          total: 3,
          newPatients: 2,
          followUps: 1,
          averagePerDay: 1,
        });
        expect(analytics.trends.confirmed.monthly.at(-1)).toMatchObject({
          total: 3,
          newPatients: 2,
          followUps: 1,
        });
        expect(analytics.trends.visited.monthly.at(-1)).toMatchObject({
          total: 1,
          newPatients: 1,
          followUps: 0,
        });
        expect(analytics.monthlySummary.at(-1)?.total).toBe(analytics.stats.confirmedThisMonth);
        expect(analytics.monthlySummary.at(-1)?.newPatients).toBe(
          analytics.stats.newConfirmedThisMonth,
        );
        expect(analytics.monthlySummary.at(-1)?.followUps).toBe(
          analytics.stats.followUpConfirmedThisMonth,
        );
        expect(analytics.topConditions).toHaveLength(3);
        expect(analytics.topConditions[0]).toMatchObject({ count: 2 });
        expect(analytics.topConditions[0]?.condition.toLowerCase()).toBe('confirmed new');
        expect(analytics.topConditions.map((item) => item.condition.toLowerCase())).not.toContain(
          'completed visit',
        );
        expect(analytics.topConditions.map((item) => item.condition.toLowerCase())).not.toContain(
          'cancelled',
        );
        expect(analytics.ageGroups.find((group) => group.label === '31–45')?.count).toBe(1);
        expect(analytics.ageGroups.find((group) => group.label === '61–75')?.count).toBe(1);

        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });

  it('13. doctor and admin daily analytics retain visited and no-show outcomes in confirmed totals', async () => {
    const rollback = new Error('rollback doctor daily-analytics test fixtures');
    await expect(
      connection.db.transaction(async (tx) => {
        const clinicId = randomUUID();
        const doctorId = randomUUID();
        const serviceId = randomUUID();

        await tx.execute(query`
          INSERT INTO clinics (
            id, name, primary_phone, address_line1, city, state, country,
            timezone, default_language_code, unique_number
          ) VALUES (
            ${clinicId}, 'Daily analytics clinic', '+914400008888', 'Test road',
            'Chennai', 'Tamil Nadu', 'India', 'Pacific/Kiritimati', 'english', nextval('clinic_unique_number_seq')
          )
        `);
        await tx.execute(query`
          INSERT INTO doctors (id, clinic_id, name, qualification, active)
          VALUES (${doctorId}, ${clinicId}, 'Dr Daily Analytics', 'MD', true)
        `);
        await tx.execute(query`
          INSERT INTO clinic_services (id, clinic_id, service_name, service_key, active)
          VALUES (${serviceId}, ${clinicId}, 'Daily Consultation', 'daily_consultation', true)
        `);
        await tx.execute(query`
          WITH bounds AS (
            SELECT (now() AT TIME ZONE 'Pacific/Kiritimati')::date AS today
          )
          INSERT INTO appointment_requests (
            clinic_id, patient_name, doctor_id, clinic_service_id,
            reason_for_visit, appointment_start, appointment_end, status, is_followup
          )
          SELECT ${clinicId}::uuid, 'Confirmed Patient', ${doctorId}::uuid, ${serviceId}::uuid,
            'Confirmed appointment', today + interval '9 hours',
            today + interval '9 hours 30 minutes', 'confirmed', false FROM bounds
          UNION ALL
          SELECT ${clinicId}, 'Visited Patient', ${doctorId}, ${serviceId},
            'Completed visit', today + interval '10 hours',
            today + interval '10 hours 30 minutes', 'visited', true FROM bounds
          UNION ALL
          SELECT ${clinicId}, 'No-show Patient', ${doctorId}, ${serviceId},
            'Missed confirmed appointment', today + interval '11 hours',
            today + interval '11 hours 30 minutes', 'no_show', false FROM bounds
          UNION ALL
          SELECT ${clinicId}, 'Pending Patient', ${doctorId}, ${serviceId},
            'Pending appointment', today + interval '12 hours',
            today + interval '12 hours 30 minutes',
            'pending_confirmation', false FROM bounds
          UNION ALL
          SELECT ${clinicId}, 'Cancelled Patient', ${doctorId}, ${serviceId},
            'Cancelled appointment', today + interval '13 hours',
            today + interval '13 hours 30 minutes', 'cancelled', true FROM bounds
        `);

        const repository = createRepositories(
          tx as unknown as typeof connection.db,
        ).appointmentLifecycle;
        const analytics = await repository.getDoctorAnalytics(clinicId, doctorId);

        expect(analytics.monthlySummary).toHaveLength(1);
        expect(analytics.trends.confirmed.daily).toHaveLength(7);
        expect(analytics.trends.confirmed.daily.at(-1)).toMatchObject({
          total: 3,
          newPatients: 2,
          followUps: 1,
        });
        expect(analytics.trends.confirmed.daily.reduce((sum, point) => sum + point.total, 0)).toBe(
          3,
        );
        expect(analytics.trends.visited.daily).toHaveLength(7);
        expect(analytics.trends.visited.daily.at(-1)).toMatchObject({
          total: 1,
          newPatients: 0,
          followUps: 1,
        });
        expect(analytics.trends.visited.daily.reduce((sum, point) => sum + point.total, 0)).toBe(1);

        const [dateRow] = await tx.execute<{ scheduled_date: string }>(query`
          SELECT (now() AT TIME ZONE 'Pacific/Kiritimati')::date::text AS scheduled_date
        `);
        expect(dateRow?.scheduled_date).toBeTruthy();
        const clinicAnalytics = await repository.getClinicAnalytics({
          clinicId,
          fromDate: dateRow!.scheduled_date,
          toDate: dateRow!.scheduled_date,
          monthlyFromDate: dateRow!.scheduled_date,
          monthlyToDate: dateRow!.scheduled_date,
        });
        expect(clinicAnalytics.stats).toMatchObject({
          confirmedThisMonth: 3,
          newConfirmedThisMonth: 2,
          followUpConfirmedThisMonth: 1,
          visitedThisMonth: 1,
          averageConfirmedPerDay: 3,
        });
        expect(clinicAnalytics.monthlySummary).toHaveLength(1);
        expect(clinicAnalytics.trends.confirmed.daily).toEqual([
          expect.objectContaining({ total: 3, newPatients: 2, followUps: 1 }),
        ]);
        expect(clinicAnalytics.trends.visited.daily).toEqual([
          expect.objectContaining({ total: 1, newPatients: 0, followUps: 1 }),
        ]);

        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });
});

describe('db reset guard', () => {
  it('blocks reset in production and staging', () => {
    expect(() => assertResetAllowed('production', 'test')).toThrow(/only allowed/);
    expect(() => assertResetAllowed('staging', 'test')).toThrow(/only allowed/);
    expect(() => assertResetAllowed('local', 'test')).not.toThrow();
    expect(() => assertResetAllowed('qa', 'test')).toThrow(/only allowed/);
    expect(() => assertResetAllowed('local', 'development')).toThrow(/only allowed/);
  });
});
