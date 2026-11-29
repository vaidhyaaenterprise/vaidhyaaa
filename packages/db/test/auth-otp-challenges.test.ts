import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { AuthRepository } from '../src/repositories/auth.repository';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));
const repo = new AuthRepository(connection.db);
const id = '10000000-0000-4000-8000-000000000001';
const purpose = `login:${id}`;

describe('OTP replay and brute force database guards', () => {
  it('atomically claims only an unused unexpired purpose-bound hash below the attempt limit', () => {
    const query = repo.consumeOtpChallenge(id, purpose, 'hashed-code').toSQL();
    expect(query.sql).toContain('"consumed_at" is null');
    expect(query.sql).toContain('"expires_at" >');
    expect(query.sql).toContain('"attempt_count" <');
    expect(query.sql).toContain('"purpose" =');
    expect(query.sql).toContain('"otp_hash" =');
    expect(query.sql).toContain('returning');
    expect(query.params).toEqual(expect.arrayContaining([id, purpose, 'hashed-code', 5]));
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });

  it('increments attempts inside the database and consumes the fifth failed attempt', () => {
    const query = repo.rejectOtpChallengeAttempt(id, purpose).toSQL();
    expect(query.sql).toContain('"attempt_count" + 1');
    expect(query.sql).toContain('>= 5 THEN now()');
    expect(query.sql).toContain('"consumed_at" is null');
    expect(query.sql).toContain('"purpose" =');
    expect(query.params).toContain(purpose);
    expect(query.params).toContain(5);
  });

  it('scopes definite-send rejection cleanup to that unused challenge and purpose', () => {
    const query = repo.invalidateOtpChallenge(id, purpose).toSQL();
    expect(query.sql).toContain('delete from "otp_challenges"');
    expect(query.sql).toContain('"id" =');
    expect(query.sql).toContain('"purpose" =');
    expect(query.sql).toContain('"consumed_at" is null');
    expect(query.params).toEqual([id, purpose]);
  });
});
