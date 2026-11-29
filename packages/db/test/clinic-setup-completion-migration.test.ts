import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';

const configuredUrl = process.env.TEST_DATABASE_URL;
const localUrl =
  configuredUrl && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(configuredUrl).hostname)
    ? configuredUrl
    : undefined;

type ChecklistRow = {
  clinic_id: string;
  clinic_hours_done: boolean;
  doctors_done: boolean;
  services_done: boolean;
  doctor_service_mapping_done: boolean;
  doctor_schedules_done: boolean;
  booking_rules_done: boolean;
};

describe.skipIf(!localUrl)('030 clinic setup completion backfill in local PostgreSQL', () => {
  it('latches historical setup rows, preserves existing flags, and is repeatable', async () => {
    const client = postgres(localUrl!, { max: 1, prepare: false, connect_timeout: 3 });
    const schema = `setup_completion_${randomUUID().replaceAll('-', '')}`;
    const completeClinicId = randomUUID();
    const partialClinicId = randomUUID();
    const emptyClinicId = randomUUID();
    try {
      await client.unsafe(`
        CREATE SCHEMA ${schema};
        SET search_path TO ${schema};
        CREATE TABLE clinics (id uuid PRIMARY KEY);
        CREATE TABLE clinic_onboarding_checklist (
          clinic_id uuid PRIMARY KEY REFERENCES clinics(id),
          clinic_hours_done boolean NOT NULL DEFAULT false,
          doctors_done boolean NOT NULL DEFAULT false,
          services_done boolean NOT NULL DEFAULT false,
          doctor_service_mapping_done boolean NOT NULL DEFAULT false,
          doctor_schedules_done boolean NOT NULL DEFAULT false,
          booking_rules_done boolean NOT NULL DEFAULT false,
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE clinic_hours (clinic_id uuid NOT NULL);
        CREATE TABLE doctors (clinic_id uuid NOT NULL);
        CREATE TABLE clinic_services (clinic_id uuid NOT NULL);
        CREATE TABLE doctor_services (clinic_id uuid NOT NULL);
        CREATE TABLE doctor_schedules (clinic_id uuid NOT NULL);
        CREATE TABLE doctor_service_booking_rules (clinic_id uuid NOT NULL);
      `);
      await client.unsafe(`INSERT INTO clinics (id) VALUES ($1), ($2), ($3)`, [
        completeClinicId,
        partialClinicId,
        emptyClinicId,
      ]);
      for (const table of [
        'clinic_hours',
        'doctors',
        'clinic_services',
        'doctor_services',
        'doctor_schedules',
        'doctor_service_booking_rules',
      ]) {
        await client.unsafe(`INSERT INTO ${table} (clinic_id) VALUES ($1)`, [completeClinicId]);
      }
      await client.unsafe(`INSERT INTO clinic_hours (clinic_id) VALUES ($1)`, [partialClinicId]);
      await client.unsafe(
        `INSERT INTO clinic_onboarding_checklist (clinic_id, doctors_done)
         VALUES ($1, true)`,
        [partialClinicId],
      );

      const migration = readFileSync(
        join(__dirname, '../migrations/030_backfill_clinic_setup_completion.sql'),
        'utf8',
      );
      await client.unsafe(migration);
      const first = await client<ChecklistRow[]>`
        SELECT clinic_id, clinic_hours_done, doctors_done, services_done,
          doctor_service_mapping_done, doctor_schedules_done, booking_rules_done
        FROM clinic_onboarding_checklist
        ORDER BY clinic_id
      `;
      await client.unsafe(migration);
      const second = await client<ChecklistRow[]>`
        SELECT clinic_id, clinic_hours_done, doctors_done, services_done,
          doctor_service_mapping_done, doctor_schedules_done, booking_rules_done
        FROM clinic_onboarding_checklist
        ORDER BY clinic_id
      `;

      expect(second).toEqual(first);
      expect(first).toHaveLength(3);
      expect(first.find((row) => row.clinic_id === completeClinicId)).toMatchObject({
        clinic_hours_done: true,
        doctors_done: true,
        services_done: true,
        doctor_service_mapping_done: true,
        doctor_schedules_done: true,
        booking_rules_done: true,
      });
      expect(first.find((row) => row.clinic_id === partialClinicId)).toMatchObject({
        clinic_hours_done: true,
        doctors_done: true,
        services_done: false,
        doctor_service_mapping_done: false,
        doctor_schedules_done: false,
        booking_rules_done: false,
      });
      expect(first.find((row) => row.clinic_id === emptyClinicId)).toMatchObject({
        clinic_hours_done: false,
        doctors_done: false,
        services_done: false,
        doctor_service_mapping_done: false,
        doctor_schedules_done: false,
        booking_rules_done: false,
      });
    } finally {
      await client.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await client.end({ timeout: 5 });
    }
  });
});
