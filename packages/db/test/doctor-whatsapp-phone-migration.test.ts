import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(__dirname, '../migrations/032_backfill_existing_doctor_whatsapp_phone.sql'),
  'utf8',
);
const configuredUrl = process.env.TEST_DATABASE_URL;
const localUrl =
  configuredUrl && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(configuredUrl).hostname)
    ? configuredUrl
    : undefined;

type UserRow = {
  id: string;
  phone: string | null;
  updated_at: string;
};

describe('existing doctor WhatsApp phone backfill', () => {
  it('fills only missing active doctor-user phones and preserves saved numbers', () => {
    expect(migration).toContain("phone = '8778758463'");
    expect(migration).toMatch(/nullif\(btrim\(doctor_user\.phone\), ''\) IS NULL/i);
    expect(migration).toMatch(/doctor_user\.active = true/i);
    expect(migration).toMatch(/membership\.role = 'doctor'/i);
    expect(migration).toMatch(/membership\.active = true/i);
    expect(migration).toMatch(/membership\.deleted_at IS NULL/i);
    expect(migration).not.toMatch(/membership\.role = 'clinic_admin'/i);
    expect(migration).not.toMatch(/UPDATE\s+(doctors|clinic_users)/i);
  });
});

describe.skipIf(!localUrl)('existing doctor WhatsApp phone backfill in local PostgreSQL', () => {
  it('backfills only eligible accounts, preserves real phones, and is repeatable', async () => {
    const client = postgres(localUrl!, { max: 1, prepare: false, connect_timeout: 3 });
    const schema = `doctor_phone_${randomUUID().replaceAll('-', '')}`;
    const eligibleNullId = randomUUID();
    const eligibleBlankId = randomUUID();
    const existingPhoneId = randomUUID();
    const inactiveUserId = randomUUID();
    const adminId = randomUUID();
    const inactiveMembershipId = randomUUID();
    const deletedMembershipId = randomUUID();
    const originalUpdatedAt = '2026-01-01T00:00:00.000Z';

    try {
      await client.unsafe(`
        CREATE SCHEMA ${schema};
        SET search_path TO ${schema};
        CREATE TABLE users (
          id uuid PRIMARY KEY,
          phone text,
          active boolean NOT NULL,
          updated_at timestamptz NOT NULL
        );
        CREATE TABLE clinic_users (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id),
          role text NOT NULL,
          active boolean NOT NULL,
          deleted_at timestamptz
        );
      `);
      await client.unsafe(
        `INSERT INTO users (id, phone, active, updated_at) VALUES
          ($1, NULL, true, $8),
          ($2, '   ', true, $8),
          ($3, '9988776655', true, $8),
          ($4, NULL, false, $8),
          ($5, NULL, true, $8),
          ($6, NULL, true, $8),
          ($7, NULL, true, $8)`,
        [
          eligibleNullId,
          eligibleBlankId,
          existingPhoneId,
          inactiveUserId,
          adminId,
          inactiveMembershipId,
          deletedMembershipId,
          originalUpdatedAt,
        ],
      );
      await client.unsafe(
        `INSERT INTO clinic_users (id, user_id, role, active, deleted_at) VALUES
          ($1, $8, 'doctor', true, NULL),
          ($2, $9, 'doctor', true, NULL),
          ($3, $10, 'doctor', true, NULL),
          ($4, $11, 'doctor', true, NULL),
          ($5, $12, 'clinic_admin', true, NULL),
          ($6, $13, 'doctor', false, NULL),
          ($7, $14, 'doctor', true, now())`,
        [
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          eligibleNullId,
          eligibleBlankId,
          existingPhoneId,
          inactiveUserId,
          adminId,
          inactiveMembershipId,
          deletedMembershipId,
        ],
      );

      await client.unsafe(migration);
      const first = await client<UserRow[]>`
        SELECT id, phone, updated_at::text
        FROM users
        ORDER BY id
      `;
      await client.unsafe(migration);
      const second = await client<UserRow[]>`
        SELECT id, phone, updated_at::text
        FROM users
        ORDER BY id
      `;

      expect(second).toEqual(first);
      const byId = new Map(first.map((row) => [row.id, row]));
      expect(byId.get(eligibleNullId)?.phone).toBe('8778758463');
      expect(byId.get(eligibleBlankId)?.phone).toBe('8778758463');
      expect(byId.get(existingPhoneId)?.phone).toBe('9988776655');
      expect(byId.get(inactiveUserId)?.phone).toBeNull();
      expect(byId.get(adminId)?.phone).toBeNull();
      expect(byId.get(inactiveMembershipId)?.phone).toBeNull();
      expect(byId.get(deletedMembershipId)?.phone).toBeNull();
      expect(byId.get(eligibleNullId)?.updated_at).not.toContain('2026-01-01');
      expect(byId.get(existingPhoneId)?.updated_at).toContain('2026-01-01');
    } finally {
      await client.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await client.end({ timeout: 5 });
    }
  });
});
