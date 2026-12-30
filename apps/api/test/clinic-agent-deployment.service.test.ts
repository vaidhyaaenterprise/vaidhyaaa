import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  auditLogs,
  createDatabaseConnection,
  closeDatabaseConnection,
  clinicSettings,
  type Database,
  type DatabaseConnection,
  DatabaseService,
  type SarvamDeploymentClaim,
  type SarvamDeploymentRow,
} from '@vaidya/db';
import { ClinicAgentDeploymentService } from '../src/modules/clinic-setup/clinic-agent-deployment.service';
import type { ClinicSubscriptionService } from '../src/modules/clinic-setup/clinic-subscription.service';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import {
  SarvamDeploymentError,
  type SarvamDeploymentProvider,
} from '../src/common/adapters/sarvam-deployment.provider';

const registry = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: (db: unknown) => registry.resolve(db),
}));
const CLINIC = '00000000-0000-0000-0000-000000000001';
const OTHER_CLINIC = '00000000-0000-0000-0000-000000000002';
const ACTOR = '00000000-0000-0000-0000-000000000003';
const OLD_TOKEN = '00000000-0000-0000-0000-000000000004';
const NEW_TOKEN = '00000000-0000-0000-0000-000000000005';
const NOW = new Date('2026-12-01T08:00:00Z');
// Only compile ORM predicates; no database query or connection is opened.
const queryConnection = createDatabaseConnection(
  'postgresql://postgres:postgres@localhost:5432/test',
);
afterAll(() => closeDatabaseConnection(queryConnection));
function predicateClinic(condition: unknown): string {
  const query = queryConnection.db.select().from(clinicSettings);
  return query.where(condition as Parameters<typeof query.where>[0]).toSQL().params[0] as string;
}
type Settings = typeof clinicSettings.$inferSelect;
type Store = {
  settings: Map<string, Settings>;
  deployments: Map<string, SarvamDeploymentRow>;
  audits: Array<Record<string, unknown>>;
};
function settings(clinicId = CLINIC, enabled = false): Settings {
  return {
    clinicId,
    agentEnabled: enabled,
    agentPhoneNumber: '+918064264948',
    bookingMode: 'pending_confirmation',
    updatedAt: NOW,
  } as Settings;
}
function deployment(overrides: Partial<SarvamDeploymentRow> = {}): SarvamDeploymentRow {
  return {
    clinicId: CLINIC,
    deploymentId: 'deployment-1',
    orgId: 'org-1',
    workspaceId: 'workspace-1',
    state: 'active',
    operationToken: null,
    operationExpiresAt: null,
    lastErrorCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}
function cloneStore(source: Store): Store {
  return {
    settings: new Map([...source.settings].map(([key, value]) => [key, { ...value }])),
    deployments: new Map([...source.deployments].map(([key, value]) => [key, { ...value }])),
    audits: [...source.audits],
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function harness(enabled = false, initialDeployment?: SarvamDeploymentRow) {
  const state = {
    store: {
      settings: new Map([
        [CLINIC, settings(CLINIC, enabled)],
        [OTHER_CLINIC, settings(OTHER_CLINIC, false)],
      ]),
      deployments: new Map(
        initialDeployment ? [[initialDeployment.clinicId, initialDeployment]] : [],
      ),
      audits: [],
    } as Store,
    transactions: 0,
    failAudit: false,
    failRecordCount: 0,
    loseRecordToken: false,
    loseCompleteToken: false,
  };
  const events: string[] = [];
  const scopes = new Map<object, Store>();
  const base = {};
  const calls = {
    find: vi.fn(),
    claim: vi.fn(),
    recordCreated: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
  };
  const repository = (db: object) => {
    const current = () => (db === base ? state.store : scopes.get(db)!);
    return {
      find: async (clinicId: string) => {
        calls.find(clinicId, db !== base);
        const value = current().deployments.get(clinicId);
        return value ? { ...value } : null;
      },
      claim: async (input: SarvamDeploymentClaim) => {
        calls.claim(input, db !== base);
        events.push('claim');
        const store = current();
        const previous = store.deployments.get(input.clinicId);
        if (
          previous?.operationToken &&
          previous.operationExpiresAt &&
          previous.operationExpiresAt > NOW
        )
          return null;
        if (input.operation === 'create') {
          if (previous && (previous.deploymentId || previous.state !== 'not_created')) return null;
        } else if (
          !previous?.deploymentId ||
          previous.orgId !== input.orgId ||
          previous.workspaceId !== input.workspaceId
        )
          return null;
        const value = deployment({
          ...previous,
          clinicId: input.clinicId,
          deploymentId: previous?.deploymentId ?? null,
          orgId: input.orgId,
          workspaceId: input.workspaceId,
          state:
            input.operation === 'create'
              ? 'creating'
              : input.operation === 'pause'
                ? 'pausing'
                : 'resuming',
          operationToken: input.token,
          operationExpiresAt: input.expiresAt,
        });
        store.deployments.set(input.clinicId, value);
        return { ...value };
      },
      recordCreated: async (input: { clinicId: string; token: string; deploymentId: string }) => {
        calls.recordCreated(input, db !== base);
        events.push('record-id');
        expect(state.transactions).toBe(0);
        if (state.failRecordCount > 0) {
          state.failRecordCount -= 1;
          throw new Error('Identity persistence failed');
        }
        const store = current();
        const previous = store.deployments.get(input.clinicId);
        if (previous && state.loseRecordToken) {
          store.deployments.set(input.clinicId, { ...previous, operationToken: NEW_TOKEN });
          return null;
        }
        if (
          !previous ||
          previous.operationToken !== input.token ||
          previous.state !== 'creating' ||
          (previous.deploymentId && previous.deploymentId !== input.deploymentId)
        )
          return null;
        const value = { ...previous, deploymentId: input.deploymentId };
        store.deployments.set(input.clinicId, value);
        return { ...value };
      },
      complete: async (input: { clinicId: string; token: string; state: 'active' | 'paused' }) => {
        calls.complete(input, db !== base);
        events.push('complete');
        expect(db).not.toBe(base);
        const store = current();
        const previous = store.deployments.get(input.clinicId);
        if (previous && state.loseCompleteToken) {
          const replacement = { ...previous, operationToken: NEW_TOKEN };
          state.store.deployments.set(input.clinicId, replacement);
          store.deployments.set(input.clinicId, replacement);
          return null;
        }
        if (!previous || previous.operationToken !== input.token) return null;
        const value = {
          ...previous,
          state: input.state,
          operationToken: null,
          operationExpiresAt: null,
          lastErrorCode: null,
        };
        store.deployments.set(input.clinicId, value);
        return { ...value };
      },
      fail: async (input: {
        clinicId: string;
        token: string;
        uncertain: boolean;
        previousState: 'not_created' | 'active' | 'paused';
        reason: string;
      }) => {
        calls.fail(input, db !== base);
        events.push('fail');
        const store = current();
        const previous = store.deployments.get(input.clinicId);
        if (!previous || previous.operationToken !== input.token) return null;
        const value = {
          ...previous,
          state: input.uncertain ? ('uncertain' as const) : input.previousState,
          operationToken: null,
          operationExpiresAt: null,
          lastErrorCode: input.reason,
        };
        store.deployments.set(input.clinicId, value);
        return { ...value };
      },
    };
  };
  const findClinicSubscription = vi.fn().mockResolvedValue([]);
  registry.resolve.mockImplementation((db: object) => ({
    sarvamDeployments: repository(db),
    platform: { findClinicSubscription },
  }));
  const withTransaction = vi.fn(async (work: (tx: Database) => Promise<unknown>) => {
    const store = cloneStore(state.store);
    const tx = {
      select: () => {
        let clinicId = '';
        const query = {
          from: (table: unknown) => {
            expect(table).toBe(clinicSettings);
            return query;
          },
          where: (condition: unknown) => {
            clinicId = predicateClinic(condition);
            return query;
          },
          for: (mode: string) => {
            expect(mode).toBe('update');
            events.push(`lock:${clinicId}`);
            return query;
          },
          limit: async () =>
            store.settings.has(clinicId) ? [{ ...store.settings.get(clinicId)! }] : [],
        };
        return query;
      },
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: (condition: unknown) => ({
            returning: async () => {
              expect(table).toBe(clinicSettings);
              events.push('settings');
              const clinicId = predicateClinic(condition);
              const previous = store.settings.get(clinicId);
              if (!previous) return [];
              const value = { ...previous, ...values };
              store.settings.set(clinicId, value);
              return [value];
            },
          }),
        }),
      }),
      insert: (table: unknown) => ({
        values: async (values: Record<string, unknown>) => {
          expect(table).toBe(auditLogs);
          events.push('audit');
          if (state.failAudit) throw new Error('Audit persistence failed');
          store.audits.push(values);
        },
      }),
    };
    scopes.set(tx, store);
    state.transactions += 1;
    events.push('begin');
    try {
      const result = await work(tx as unknown as Database);
      state.store = store;
      events.push('commit');
      return result;
    } catch (error) {
      events.push('rollback');
      throw error;
    } finally {
      state.transactions -= 1;
    }
  });
  const provider = {
    getScope: vi.fn().mockReturnValue({ orgId: 'org-1', workspaceId: 'workspace-1' }),
    getConfiguration: vi.fn(),
    create: vi.fn(async (_input: unknown) => {
      expect(state.transactions).toBe(0);
      events.push('http:create');
      return { deploymentId: 'created-deployment' };
    }),
    setStatus: vi.fn(async (_id: string, _operation: string) => {
      expect(state.transactions).toBe(0);
      events.push('http:status');
      return { deploymentId: 'deployment-1' };
    }),
  };
  const dbService = {
    withTransaction,
    lockClinicSettings: DatabaseService.prototype.lockClinicSettings,
    isClinicDeleted: vi.fn(async () => false),
    findClinicById: vi.fn(async (clinicId: string) => ({
      id: clinicId,
      name: clinicId === CLINIC ? 'First Clinic' : 'Second Clinic',
      primaryPhone: '9876543210',
      timezone: 'Asia/Kolkata',
    })),
  };
  const service = new ClinicAgentDeploymentService(
    { db: base } as DatabaseConnection,
    dbService as unknown as DatabaseService,
    provider as unknown as SarvamDeploymentProvider,
    {} as NotificationOutboxService,
    { getTodayVoiceUsage: vi.fn().mockResolvedValue(null) } as unknown as ClinicSubscriptionService,
  );
  return { service, state, provider, calls, events, withTransaction, findClinicSubscription };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('clinic voice deployment orchestration', () => {
  it('blocks a direct enable request at the daily limit and pauses an active deployment', async () => {
    const h = harness(true, deployment());
    h.findClinicSubscription.mockResolvedValue([
      {
        dailyAgentMinutesLimit: 30,
        currentAgentMinutes: 30,
        agentUsageOn: '2026-12-01',
        agentUsageDeploymentId: 'deployment-1',
      },
    ]);
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'agent_minutes_exhausted' },
    });
    expect(h.provider.setStatus).not.toHaveBeenCalled();
    await expect(h.service.apply(CLINIC, false, {}, null)).resolves.toMatchObject({
      agentEnabled: false,
    });
    expect(h.provider.setStatus).toHaveBeenCalledWith('deployment-1', 'pause');
    expect(h.state.store.audits.at(-1)).toMatchObject({ actorType: 'system' });
  });

  it('commits a creation claim, performs HTTP outside the transaction, then saves ID before atomically enabling and auditing', async () => {
    const h = harness();
    await expect(
      h.service.apply(CLINIC, true, { bookingMode: 'auto_confirm' }, ACTOR),
    ).resolves.toMatchObject({
      agentEnabled: true,
      bookingMode: 'auto_confirm',
      updatedByUserId: ACTOR,
    });
    expect(h.provider.create).toHaveBeenCalledWith({
      clinicName: 'First Clinic',
      clinicPhone: '+918064264948',
      timezone: 'Asia/Kolkata',
    });
    expect(h.provider.create).toHaveBeenCalledOnce();
    expect(h.events.indexOf('commit')).toBeLessThan(h.events.indexOf('http:create'));
    expect(h.events.indexOf('record-id')).toBeLessThan(h.events.indexOf('complete'));
    expect(h.events.indexOf('complete')).toBeLessThan(h.events.indexOf('settings'));
    expect(h.state.store.deployments.get(CLINIC)).toMatchObject({
      deploymentId: 'created-deployment',
      state: 'active',
      operationToken: null,
    });
    expect(h.state.store.audits).toEqual([
      expect.objectContaining({
        clinicId: CLINIC,
        eventType: 'clinic.agent.enabled',
        oldValuesJson: { agent_enabled: false },
        newValuesJson: { agent_enabled: true },
      }),
    ]);
    expect(h.calls.find).toHaveBeenCalledWith(CLINIC, true);
    expect(h.calls.claim.mock.calls[0]?.[1]).toBe(true);
    expect(h.calls.recordCreated.mock.calls[0]?.[1]).toBe(false);
    expect(h.calls.complete.mock.calls[0]?.[1]).toBe(true);
  });

  it.each([
    { enabled: false, from: 'active' as const, operation: 'pause', to: 'paused' },
    { enabled: true, from: 'paused' as const, operation: 'resume', to: 'active' },
  ])(
    'uses the stored ID to $operation an existing deployment without an assigned number',
    async ({ enabled, from, operation, to }) => {
      const h = harness(!enabled, deployment({ state: from }));
      h.state.store.settings.get(CLINIC)!.agentPhoneNumber = null;
      await h.service.apply(CLINIC, enabled, {}, ACTOR);
      expect(h.provider.setStatus).toHaveBeenCalledWith('deployment-1', operation);
      expect(h.provider.create).not.toHaveBeenCalled();
      expect(h.provider.getConfiguration).not.toHaveBeenCalled();
      expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(enabled);
      expect(h.state.store.deployments.get(CLINIC)?.state).toBe(to);
      expect(h.state.store.audits).toHaveLength(1);
    },
  );

  it('saves OFF locally without requiring configuration or creating a deployment', async () => {
    const h = harness(true);
    h.provider.getScope.mockImplementation(() => {
      throw new Error('Should not inspect configuration');
    });
    await h.service.apply(CLINIC, false, {}, ACTOR);
    expect(h.provider.create).not.toHaveBeenCalled();
    expect(h.provider.setStatus).not.toHaveBeenCalled();
    expect(h.state.store.deployments.has(CLINIC)).toBe(false);
    expect(h.events).toContain(`lock:${CLINIC}`);
    expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(false);
  });

  it('does not call HTTP again when the known deployment already has the requested state', async () => {
    const h = harness(true, deployment());
    await h.service.apply(CLINIC, true, { bookingMode: 'auto_confirm' }, ACTOR);
    expect(h.provider.create).not.toHaveBeenCalled();
    expect(h.provider.setStatus).not.toHaveBeenCalled();
    expect(h.state.store.audits).toHaveLength(0);
    expect(h.state.store.settings.get(CLINIC)?.bookingMode).toBe('auto_confirm');
  });

  it.each(['timeout', 'network_error', 'invalid_response'] as const)(
    'never creates again after an ID-less %s outcome',
    async (reason) => {
      const h = harness();
      h.provider.create.mockRejectedValueOnce(new SarvamDeploymentError(reason, true, false));
      await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
        code: 'PROVIDER_FAILURE',
      });
      expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(false);
      expect(h.state.store.deployments.get(CLINIC)).toMatchObject({
        deploymentId: null,
        state: 'uncertain',
        operationToken: null,
      });
      await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
        code: 'PROVIDER_FAILURE',
      });
      expect(h.provider.create).toHaveBeenCalledOnce();
      expect(h.state.store.audits).toHaveLength(0);
    },
  );

  it('marks an expired ID-less creation uncertain and does not retry its provider POST', async () => {
    const h = harness(
      false,
      deployment({
        deploymentId: null,
        state: 'creating',
        operationToken: OLD_TOKEN,
        operationExpiresAt: new Date(NOW.getTime() - 1),
      }),
    );
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.calls.fail).toHaveBeenCalledWith(
      expect.objectContaining({ token: OLD_TOKEN, uncertain: true, reason: 'operation_expired' }),
      true,
    );
    expect(h.state.store.deployments.get(CLINIC)?.state).toBe('uncertain');
    expect(h.provider.create).not.toHaveBeenCalled();
  });

  it.each(['creating', 'resuming', 'uncertain'] as const)(
    'recovers a known ID from stale state %s by status update',
    async (state) => {
      const h = harness(
        false,
        deployment({
          state,
          operationToken: state === 'uncertain' ? null : OLD_TOKEN,
          operationExpiresAt: state === 'uncertain' ? null : new Date(NOW.getTime() - 1),
        }),
      );
      await h.service.apply(CLINIC, true, {}, ACTOR);
      expect(h.provider.setStatus).toHaveBeenCalledWith('deployment-1', 'resume');
      expect(h.provider.create).not.toHaveBeenCalled();
      expect(h.state.store.deployments.get(CLINIC)?.state).toBe('active');
    },
  );

  it('rejects live operation leases without HTTP or a local flag change', async () => {
    const h = harness(
      false,
      deployment({
        state: 'creating',
        deploymentId: null,
        operationToken: OLD_TOKEN,
        operationExpiresAt: new Date(NOW.getTime() + 30_000),
      }),
    );
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(h.provider.create).not.toHaveBeenCalled();
    expect(h.calls.claim).not.toHaveBeenCalled();
    expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(false);
  });

  it('serializes competing ON and OFF requests while the first creation HTTP is pending', async () => {
    const h = harness();
    const started = deferred<void>();
    const release = deferred<{ deploymentId: string }>();
    h.provider.create.mockImplementationOnce(async () => {
      expect(h.state.transactions).toBe(0);
      started.resolve();
      return release.promise;
    });
    const first = h.service.apply(CLINIC, true, {}, ACTOR);
    await started.promise;
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(h.service.apply(CLINIC, false, {}, ACTOR)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(h.provider.create).toHaveBeenCalledOnce();
    release.resolve({ deploymentId: 'created-deployment' });
    await first;
    expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(true);
  });

  it.each(['create', 'pause'] as const)(
    'leaves the local flag unchanged after a definitive %s rejection',
    async (operation) => {
      const h = operation === 'create' ? harness() : harness(true, deployment());
      if (operation === 'create')
        h.provider.create.mockRejectedValueOnce(new SarvamDeploymentError('authentication_failed'));
      else
        h.provider.setStatus.mockRejectedValueOnce(new SarvamDeploymentError('request_rejected'));
      await expect(
        h.service.apply(CLINIC, operation === 'create', { bookingMode: 'auto_confirm' }, ACTOR),
      ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });
      expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(operation !== 'create');
      expect(h.state.store.settings.get(CLINIC)?.bookingMode).toBe('pending_confirmation');
      expect(h.state.store.audits).toHaveLength(0);
      expect(h.state.store.deployments.get(CLINIC)?.state).toBe(
        operation === 'create' ? 'not_created' : 'active',
      );
    },
  );

  it('retains the created ID when the atomic flag/audit save fails, then resumes it without re-creating', async () => {
    const h = harness();
    h.state.failAudit = true;
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: expect.objectContaining({ reason: 'persistence_failed' }),
    });
    expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(false);
    expect(h.state.store.audits).toHaveLength(0);
    expect(h.state.store.deployments.get(CLINIC)).toMatchObject({
      deploymentId: 'created-deployment',
      state: 'uncertain',
    });
    h.state.failAudit = false;
    await h.service.apply(CLINIC, true, {}, ACTOR);
    expect(h.provider.create).toHaveBeenCalledOnce();
    expect(h.provider.setStatus).toHaveBeenCalledWith('created-deployment', 'resume');
  });

  it('retries persisting a received ID, but never repeats HTTP creation if persistence stays unavailable', async () => {
    const h = harness();
    h.state.failRecordCount = 2;
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.calls.recordCreated).toHaveBeenCalledTimes(2);
    expect(h.state.store.deployments.get(CLINIC)).toMatchObject({
      state: 'uncertain',
      deploymentId: null,
    });
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.provider.create).toHaveBeenCalledOnce();
  });

  it.each(['record', 'complete'])(
    'does not publish settings after losing the %s operation token',
    async (phase) => {
      const h = harness();
      h.state.loseRecordToken = phase === 'record';
      h.state.loseCompleteToken = phase === 'complete';
      await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(false);
      expect(h.state.store.audits).toHaveLength(0);
      expect(h.state.store.deployments.get(CLINIC)?.operationToken).toBe(NEW_TOKEN);
    },
  );

  it('blocks a different workspace for an existing known identity', async () => {
    const h = harness(false, deployment({ state: 'paused', orgId: 'old-org' }));
    await expect(h.service.apply(CLINIC, true, {}, ACTOR)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(h.provider.create).not.toHaveBeenCalled();
    expect(h.provider.setStatus).not.toHaveBeenCalled();
  });

  it('allows corrected configuration after a definitively rejected create with no remote ID', async () => {
    const h = harness(
      false,
      deployment({
        state: 'not_created',
        deploymentId: null,
        orgId: 'old-org',
        workspaceId: 'old-workspace',
      }),
    );
    await h.service.apply(CLINIC, true, {}, ACTOR);
    expect(h.provider.create).toHaveBeenCalledOnce();
    expect(h.state.store.deployments.get(CLINIC)).toMatchObject({
      orgId: 'org-1',
      workspaceId: 'workspace-1',
      deploymentId: 'created-deployment',
      state: 'active',
    });
  });

  it('keeps deployment IDs, flags and audit records isolated across clinics', async () => {
    const h = harness(true, deployment());
    await h.service.apply(OTHER_CLINIC, true, {}, ACTOR);
    expect(h.state.store.settings.get(CLINIC)?.agentEnabled).toBe(true);
    expect(h.state.store.deployments.get(CLINIC)?.deploymentId).toBe('deployment-1');
    expect(h.state.store.deployments.get(OTHER_CLINIC)?.deploymentId).toBe('created-deployment');
    expect(h.provider.create).toHaveBeenCalledWith(
      expect.objectContaining({ clinicName: 'Second Clinic' }),
    );
    expect(h.state.store.audits.map((value) => value.clinicId)).toEqual([OTHER_CLINIC]);
  });
});
