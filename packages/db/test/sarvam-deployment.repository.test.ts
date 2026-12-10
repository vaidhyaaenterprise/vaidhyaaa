import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../src/client';
import { createRepositories } from '../src/repositories';
import {
  SarvamDeploymentRepository,
  type SarvamDeploymentClaim,
  type SarvamDeploymentRow,
} from '../src/repositories/sarvam-deployment.repository';
import { clinicAgentDeployments } from '../src/schema';

const CLINIC = '00000000-0000-0000-0000-000000000001';
const TOKEN = '00000000-0000-0000-0000-000000000002';
const OTHER_TOKEN = '00000000-0000-0000-0000-000000000003';
const NOW = new Date('2026-12-01T08:00:00Z');
const EXPIRES = new Date('2026-12-01T08:02:00Z');
const dialect = new PgDialect();
function row(overrides: Partial<SarvamDeploymentRow> = {}): SarvamDeploymentRow {
  return {
    clinicId: CLINIC,
    deploymentId: null,
    orgId: 'org-1',
    workspaceId: 'workspace-1',
    state: 'creating',
    operationToken: TOKEN,
    operationExpiresAt: EXPIRES,
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}
function harness(rows: SarvamDeploymentRow[] = []) {
  const execute = vi.fn().mockResolvedValue(rows);
  const db = { execute } as unknown as Database;
  const repository = new SarvamDeploymentRepository(db);
  const query = () => dialect.sqlToQuery(execute.mock.calls.at(-1)?.[0] as SQL);
  return { repository, execute, db, query };
}
function claim(operation: SarvamDeploymentClaim['operation'] = 'create'): SarvamDeploymentClaim {
  return {
    clinicId: CLINIC,
    orgId: 'org-1',
    workspaceId: 'workspace-1',
    operation,
    token: TOKEN,
    expiresAt: EXPIRES,
  };
}

describe('Sarvam deployment creation claims', () => {
  it('atomically arbitrates first create requests with one primary-key upsert and no preflight read', async () => {
    const h = harness([row()]);
    expect(await h.repository.claim(claim())).toMatchObject({
      clinicId: CLINIC,
      operationToken: TOKEN,
      state: 'creating',
    });
    expect(h.execute).toHaveBeenCalledOnce();
    const query = h.query();
    expect(query.sql).toContain('INSERT INTO clinic_agent_deployments');
    expect(query.sql).toContain('ON CONFLICT (clinic_id) DO UPDATE');
    expect(query.sql).toContain("deployment.state = 'not_created'");
    expect(query.sql).toContain('deployment.deployment_id IS NULL');
    expect(query.sql).toContain('org_id = EXCLUDED.org_id');
    expect(query.sql).toContain('workspace_id = EXCLUDED.workspace_id');
    expect(query.sql).not.toContain('WHERE deployment.org_id =');
    expect(query.params).toContain(EXPIRES.toISOString());
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });

  it('returns a lost create claim without retrying a second insert or replacing an unknown remote identity', async () => {
    const h = harness();
    h.execute.mockResolvedValueOnce([row()]).mockResolvedValueOnce([]);
    expect(await h.repository.claim(claim())).not.toBeNull();
    expect(await h.repository.claim({ ...claim(), token: OTHER_TOKEN })).toBeNull();
    expect(h.execute).toHaveBeenCalledTimes(2);
    const query = h.query();
    // Even an expired creating/uncertain row without an ID must not qualify.
    expect(query.sql).not.toContain("deployment.state = 'creating'");
    expect(query.sql).not.toContain("deployment.state = 'uncertain'");
    expect(query.sql).toContain('deployment.operation_expires_at <= now()');
  });

  it('uses a scoped row read and decodes timestamp strings without inventing a deployment ID', async () => {
    const h = harness([
      {
        ...row(),
        operationExpiresAt: EXPIRES.toISOString(),
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      } as unknown as SarvamDeploymentRow,
    ]);
    const result = await h.repository.find(CLINIC);
    expect(result).toMatchObject({
      deploymentId: null,
      operationExpiresAt: EXPIRES,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(h.query().sql).toContain('WHERE clinic_id =');
    expect(h.query().params).toEqual([CLINIC]);
    h.execute.mockResolvedValueOnce([]);
    expect(await h.repository.find(CLINIC)).toBeNull();
  });
});

describe('known deployment operation leases', () => {
  it.each(['pause', 'resume'] as const)(
    'claims %s only for a known identity, the same configuration and an available lease',
    async (operation) => {
      const h = harness([
        row({
          deploymentId: 'deployment-1',
          state: operation === 'pause' ? 'pausing' : 'resuming',
        }),
      ]);
      expect(await h.repository.claim(claim(operation))).not.toBeNull();
      const query = h.query();
      expect(query.sql).toContain('UPDATE clinic_agent_deployments');
      expect(query.sql).not.toContain('INSERT INTO');
      expect(query.sql).toContain('deployment_id IS NOT NULL');
      expect(query.sql).toContain('operation_token IS NULL OR operation_expires_at <= now()');
      expect(query.sql).toContain('org_id =');
      expect(query.sql).toContain('workspace_id =');
      expect(query.params).toContain(operation === 'pause' ? 'pausing' : 'resuming');
      expect(query.params).toEqual(
        expect.arrayContaining([CLINIC, TOKEN, 'org-1', 'workspace-1', EXPIRES.toISOString()]),
      );
      expect(query.params.some((value) => value instanceof Date)).toBe(false);
      // No state restriction traps a known ID after an uncertain prior request.
      expect(query.sql).not.toContain("AND state = 'active'");
      expect(query.sql).not.toContain("AND state = 'paused'");
    },
  );

  it('records a created identity with CAS before status changes and never overwrites a different identity', async () => {
    const h = harness([row({ deploymentId: 'deployment-1' })]);
    expect(
      await h.repository.recordCreated({
        clinicId: CLINIC,
        token: TOKEN,
        deploymentId: 'deployment-1',
      }),
    ).toMatchObject({ state: 'creating', operationToken: TOKEN, deploymentId: 'deployment-1' });
    const query = h.query();
    expect(query.sql).toContain("state = 'creating'");
    expect(query.sql).toContain('operation_token =');
    expect(query.sql).toContain('deployment_id IS NULL OR deployment_id =');
    expect(query.sql.split('WHERE')[0]).not.toContain('operation_token = NULL');
    h.execute.mockResolvedValueOnce([]);
    expect(
      await h.repository.recordCreated({
        clinicId: CLINIC,
        token: OTHER_TOKEN,
        deploymentId: 'different-deployment',
      }),
    ).toBeNull();
    expect(h.execute).toHaveBeenCalledTimes(2);
  });

  it('finalizes using the supplied transaction and clears only its own operation lease', async () => {
    const h = harness();
    const transaction = harness([
      row({
        deploymentId: 'deployment-1',
        state: 'active',
        operationToken: null,
        operationExpiresAt: null,
      }),
    ]);
    const result = await h.repository.complete(
      { clinicId: CLINIC, token: TOKEN, state: 'active' },
      transaction.db,
    );
    expect(result?.state).toBe('active');
    expect(h.execute).not.toHaveBeenCalled();
    expect(transaction.execute).toHaveBeenCalledOnce();
    const query = transaction.query();
    expect(query.sql).toContain('operation_token = NULL');
    expect(query.sql).toContain('operation_expires_at = NULL');
    expect(query.sql).toContain('last_error_code = NULL');
    expect(query.sql).toContain('deployment_id IS NOT NULL');
    expect(query.params).toEqual(['active', CLINIC, TOKEN]);
    expect(query.sql.split('WHERE')[0]).not.toContain('deployment_id =');
  });

  it('does not fall back to another write after finalization loses ownership', async () => {
    const h = harness();
    expect(
      await h.repository.complete({ clinicId: CLINIC, token: OTHER_TOKEN, state: 'paused' }),
    ).toBeNull();
    expect(h.execute).toHaveBeenCalledOnce();
    expect(h.query().params).toContain(OTHER_TOKEN);
  });
});

describe('failed and uncertain operations', () => {
  it.each(['not_created', 'active', 'paused'] as const)(
    'restores definite failure state %s without discarding a persisted ID',
    async (previousState) => {
      const h = harness([
        row({
          state: previousState,
          deploymentId: 'deployment-1',
          operationToken: null,
          operationExpiresAt: null,
          lastErrorCode: 'request_rejected',
        }),
      ]);
      expect(
        await h.repository.fail({
          clinicId: CLINIC,
          token: TOKEN,
          uncertain: false,
          reason: 'request_rejected',
          previousState,
        }),
      ).toMatchObject({ state: previousState, deploymentId: 'deployment-1' });
      const query = h.query();
      expect(query.params).toEqual([previousState, 'request_rejected', CLINIC, TOKEN]);
      expect(query.sql.split('WHERE')[0]).not.toContain('deployment_id =');
      expect(query.sql).toContain('operation_expires_at = NULL');
    },
  );

  it('retains an unknown creation outcome as uncertain instead of resetting to a retryable create state', async () => {
    const h = harness([
      row({ state: 'uncertain', operationToken: null, operationExpiresAt: null }),
    ]);
    const result = await h.repository.fail({
      clinicId: CLINIC,
      token: TOKEN,
      uncertain: true,
      reason: 'timeout',
      previousState: 'not_created',
    });
    expect(result?.deploymentId).toBeNull();
    expect(result?.state).toBe('uncertain');
    expect(h.query().params).toEqual(['uncertain', 'timeout', CLINIC, TOKEN]);
    expect(h.query().sql).toContain('operation_token = NULL');
  });

  it('rejects stale failure completion and keeps arbitrary raw provider errors out of storage', async () => {
    const h = harness();
    expect(
      await h.repository.fail({
        clinicId: CLINIC,
        token: OTHER_TOKEN,
        uncertain: true,
        reason: 'HTTP 500: apikey=private body',
        previousState: 'active',
      }),
    ).toBeNull();
    expect(h.query().params).toContain('operation_failed');
    expect(h.query().params.join(' ')).not.toContain('private');
    expect(h.query().params).toContain(OTHER_TOKEN);
  });
});

describe('backend-only deployment schema', () => {
  it('exposes the repository and keeps one deployment identity per clinic with backend-only RLS', () => {
    expect(createRepositories({} as Database).sarvamDeployments).toBeInstanceOf(
      SarvamDeploymentRepository,
    );
    const table = getTableConfig(clinicAgentDeployments);
    expect(table.columns.find((column) => column.name === 'clinic_id')?.primary).toBe(true);
    expect(table.foreignKeys).toHaveLength(1);
    expect(
      table.uniqueConstraints
        .find((constraint) => constraint.name === 'clinic_agent_deployments_remote_identity_key')
        ?.columns.map((column) => column.name),
    ).toEqual(['org_id', 'workspace_id', 'deployment_id']);
    expect(table.enableRLS).toBe(true);
    const migration = readFileSync(
      resolve(__dirname, '../migrations/034_sarvam_agent_deployments.sql'),
      'utf8',
    );
    expect(migration).toContain('clinic_id uuid PRIMARY KEY REFERENCES clinics(id)');
    expect(migration).toContain('ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain(
      'ON clinic_agent_deployments (org_id, workspace_id, deployment_id)',
    );
    expect(migration).toContain('(operation_token IS NULL) = (operation_expires_at IS NULL)');
    expect(migration).not.toMatch(/CREATE POLICY|INSERT INTO|DELETE FROM|TRUNCATE/i);
    expect(table.columns.map((column) => column.name)).not.toEqual(
      expect.arrayContaining(['api_key', 'provider_response_json']),
    );
  });
});
