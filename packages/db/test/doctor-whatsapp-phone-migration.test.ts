import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import postgres from 'postgres';
import { describe, expect, it } from 'vitest';

const migration032 = readFileSync(
  resolve(__dirname, '../migrations/032_backfill_existing_doctor_whatsapp_phone.sql'),
  'utf8',
);
const migration033 = readFileSync(
  resolve(__dirname, '../migrations/033_doctor_notification_phone.sql'),
  'utf8',
);
const configuredUrl = process.env.TEST_DATABASE_URL;
const localUrl =
  configuredUrl && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(configuredUrl).hostname)
    ? configuredUrl
    : undefined;

type MembershipRow = {
  id: string;
  notification_phone: string | null;
  updated_at: string;
};

type UserRow = {
  id: string;
  phone: string | null;
  updated_at: string;
};

describe('doctor WhatsApp notification phone migrations', () => {
  it.each([migration032, migration033])(
    'keeps authentication phones untouched and uses a constrained membership field',
    (migration) => {
      expect(migration).toMatch(
        /ALTER TABLE clinic_users\s+ADD COLUMN IF NOT EXISTS notification_phone text/i,
      );
      expect(migration).toContain("ELSE '8778758463'");
      expect(migration).toMatch(/membership\.role = 'doctor'/i);
      expect(migration).toMatch(/membership\.active = true/i);
      expect(migration).toMatch(/membership\.deleted_at IS NULL/i);
      expect(migration).toMatch(/doctor_user\.active = true/i);
      expect(migration).toMatch(/UPDATE clinic_users AS membership/i);
      expect(migration).toMatch(/clinic_users_notification_phone_format_check/i);
      expect(migration).toMatch(/notification_phone ~ '\^\[0-9\]\{10\}\$'/i);
      expect(migration).not.toMatch(/DROP\s+(INDEX|CONSTRAINT)/i);
      expect(migration).not.toMatch(/UPDATE\s+(public\.)?users/i);
    },
  );
});

describe.skipIf(!localUrl)('doctor notification phone migrations in local PostgreSQL', () => {
  it('supports a shared fallback, preserves login phones, and is repeatable', async () => {
    const client = postgres(localUrl!, { max: 1, prepare: false, connect_timeout: 3 });
    const schema = `doctor_notification_phone_${randomUUID().replaceAll('-', '')}`;
    const fallbackOwnerId = randomUUID();
    const eligibleNullId = randomUUID();
    const eligibleBlankId = randomUUID();
    const existingTenId = randomUUID();
    const existingInternationalId = randomUUID();
    const inactiveUserId = randomUUID();
    const inactiveMembershipUserId = randomUUID();
    const deletedMembershipUserId = randomUUID();
    const fallbackOwnerMembershipId = randomUUID();
    const eligibleNullMembershipId = randomUUID();
    const eligibleBlankMembershipId = randomUUID();
    const existingTenMembershipId = randomUUID();
    const existingInternationalMembershipId = randomUUID();
    const inactiveUserMembershipId = randomUUID();
    const inactiveMembershipId = randomUUID();
    const deletedMembershipId = randomUUID();
    const originalUpdatedAt = '2026-01-01T00:00:00.000Z';

    try {
      await client.unsafe(`
        CREATE SCHEMA ${schema};
        SET search_path TO ${schema};
        CREATE TABLE users (
          id uuid PRIMARY KEY,
          phone text UNIQUE,
          active boolean NOT NULL,
          updated_at timestamptz NOT NULL
        );
        CREATE TABLE clinic_users (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id),
          role text NOT NULL,
          active boolean NOT NULL,
          deleted_at timestamptz,
          updated_at timestamptz NOT NULL
        );
      `);
      await client.unsafe(
        `INSERT INTO users (id, phone, active, updated_at) VALUES
          ($1, '8778758463', true, $9),
          ($2, NULL, true, $9),
          ($3, '   ', true, $9),
          ($4, '9988776655', true, $9),
          ($5, '+91 98765 43211', true, $9),
          ($6, NULL, false, $9),
          ($7, NULL, true, $9),
          ($8, NULL, true, $9)`,
        [
          fallbackOwnerId,
          eligibleNullId,
          eligibleBlankId,
          existingTenId,
          existingInternationalId,
          inactiveUserId,
          inactiveMembershipUserId,
          deletedMembershipUserId,
          originalUpdatedAt,
        ],
      );
      await client.unsafe(
        `INSERT INTO clinic_users (id, user_id, role, active, deleted_at, updated_at) VALUES
          ($1, $9, 'clinic_admin', true, NULL, $17),
          ($2, $10, 'doctor', true, NULL, $17),
          ($3, $11, 'doctor', true, NULL, $17),
          ($4, $12, 'doctor', true, NULL, $17),
          ($5, $13, 'doctor', true, NULL, $17),
          ($6, $14, 'doctor', true, NULL, $17),
          ($7, $15, 'doctor', false, NULL, $17),
          ($8, $16, 'doctor', true, now(), $17)`,
        [
          fallbackOwnerMembershipId,
          eligibleNullMembershipId,
          eligibleBlankMembershipId,
          existingTenMembershipId,
          existingInternationalMembershipId,
          inactiveUserMembershipId,
          inactiveMembershipId,
          deletedMembershipId,
          fallbackOwnerId,
          eligibleNullId,
          eligibleBlankId,
          existingTenId,
          existingInternationalId,
          inactiveUserId,
          inactiveMembershipUserId,
          deletedMembershipUserId,
          originalUpdatedAt,
        ],
      );

      const usersBefore = await client<UserRow[]>`
        SELECT id, phone, updated_at::text
        FROM users
        ORDER BY id
      `;
      await client.unsafe(migration032);
      await client.unsafe(migration033);
      const usersAfter = await client<UserRow[]>`
        SELECT id, phone, updated_at::text
        FROM users
        ORDER BY id
      `;
      const first = await client<MembershipRow[]>`
        SELECT id, notification_phone, updated_at::text
        FROM clinic_users
        ORDER BY id
      `;

      expect(usersAfter).toEqual(usersBefore);
      const byId = new Map(first.map((row) => [row.id, row]));
      expect(byId.get(fallbackOwnerMembershipId)?.notification_phone).toBeNull();
      expect(byId.get(eligibleNullMembershipId)?.notification_phone).toBe('8778758463');
      expect(byId.get(eligibleBlankMembershipId)?.notification_phone).toBe('8778758463');
      expect(byId.get(existingTenMembershipId)?.notification_phone).toBe('9988776655');
      expect(byId.get(existingInternationalMembershipId)?.notification_phone).toBe('9876543211');
      expect(byId.get(inactiveUserMembershipId)?.notification_phone).toBeNull();
      expect(byId.get(inactiveMembershipId)?.notification_phone).toBeNull();
      expect(byId.get(deletedMembershipId)?.notification_phone).toBeNull();

      await client.unsafe(
        `UPDATE clinic_users SET notification_phone = '9123456780' WHERE id = $1`,
        [eligibleNullMembershipId],
      );
      const beforeRepeat = await client<MembershipRow[]>`
        SELECT id, notification_phone, updated_at::text
        FROM clinic_users
        ORDER BY id
      `;
      await client.unsafe(migration033);
      const afterRepeat = await client<MembershipRow[]>`
        SELECT id, notification_phone, updated_at::text
        FROM clinic_users
        ORDER BY id
      `;
      expect(afterRepeat).toEqual(beforeRepeat);
      await expect(
        client.unsafe(`UPDATE clinic_users SET notification_phone = 'invalid' WHERE id = $1`, [
          eligibleNullMembershipId,
        ]),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await client.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await client.end({ timeout: 5 });
    }
  });
});
