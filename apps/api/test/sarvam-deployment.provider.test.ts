import { parseApiEnv } from '@vaidya/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SarvamDeploymentError,
  SarvamDeploymentProvider,
  SARVAM_DEPLOYMENT_TIMEOUT_MS,
} from '../src/common/adapters/sarvam-deployment.provider';

const AUTHORING_KEY = 'test-authoring-key';
const clinic = { clinicName: 'Care Clinic', clinicPhone: '9876543210' };
function environment(overrides: Record<string, string | undefined> = {}) {
  return parseApiEnv({
    NODE_ENV: 'test',
    APP_ENV: 'local',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/test',
    JWT_SECRET: 'test-secret',
    SARVAM_API_KEY: 'different-model-key',
    sarvam_org_id: 'org-test',
    sarvam_workspace_id: 'workspace-test',
    sarvam_api_key: AUTHORING_KEY,
    sarvam_app_id: 'app-test',
    sarvam_app_version: '3',
    sarvam_connection_id: 'connection-test',
    ...overrides,
  });
}
function response(overrides: Record<string, unknown> = {}) {
  return {
    deployment_id: 'deployment-test',
    app_id: 'app-test',
    app_version: 3,
    connection_configs: [{ connection_id: 'connection-test', phone_numbers: ['+919876543210'] }],
    status: 'active',
    created_by: 'RESPONSE_MAY_CONTAIN_PRIVATE_API_KEY',
    ...overrides,
  };
}
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn().mockImplementation(async (_url: string, options: RequestInit) => {
    const body = JSON.parse(options.body as string) as { action?: string };
    return new Response(
      JSON.stringify(response({ status: body.action === 'pause' ? 'paused' : 'active' })),
      { status: 200 },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Sarvam interaction usage', () => {
  const input = {
    orgId: 'org-test',
    workspaceId: 'workspace-test',
    deploymentId: 'deployment-test',
    appId: 'app-test',
    start: new Date('2026-12-29T18:30:00.000Z'),
    end: new Date('2026-12-30T18:29:59.999Z'),
  };

  function interaction(id: string, duration: number | null, deploymentId = input.deploymentId) {
    return {
      interaction_id: id,
      deployment_id: deploymentId,
      duration_in_seconds: duration,
      user_contact: 'sensitive-call-data',
    };
  }

  it('sums durations across pages and keeps the deployment and date filters fixed', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({
          items: [interaction('one', 30.6409969329834)],
          next_page_uri: '?offset=1000&filter_conditions=other-deployment',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          items: [
            interaction('one', 30.6409969329834),
            interaction('two', 28.423946380615234),
            interaction('three', null),
          ],
          next_page_uri: '',
        }),
      );
    const provider = new SarvamDeploymentProvider(environment({ sarvam_app_version: undefined }));
    const totals = await provider.getInteractionUsage(input);
    expect(totals).toMatchObject({ appId: 'app-test', callCount: 3 });
    expect(totals.durationSeconds).toBeCloseTo(59.06494331359863);
    await expect(provider.getInteractionUsage(input)).resolves.toEqual(totals);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const first = new URL(fetchMock.mock.calls[0]![0]);
    const second = new URL(fetchMock.mock.calls[1]![0]);
    expect(first.origin + first.pathname).toBe(
      'https://apps.sarvam.ai/api/analytics/v1/org-test/workspace-test/app-test/interactions',
    );
    expect(first.searchParams.get('start_datetime')).toBe(input.start.toISOString());
    expect(first.searchParams.get('end_datetime')).toBe(input.end.toISOString());
    expect(first.searchParams.get('limit')).toBe('1000');
    expect(JSON.parse(first.searchParams.get('filter_conditions')!)).toEqual([
      { field: 'deployment_id', operator: 'equals', value: input.deploymentId },
    ]);
    expect(second.searchParams.get('offset')).toBe('1000');
    second.searchParams.delete('offset');
    expect(second.href).toBe(first.href);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      redirect: 'error',
      headers: { 'X-API-Key': AUTHORING_KEY },
    });
  });

  it('finds the agent app from the linked deployment before querying its analytics', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({
        deployment_id: input.deploymentId,
        app_id: 'linked-app',
      }))
      .mockResolvedValueOnce(Response.json({
        items: [interaction('call', 90)],
        next_page_uri: '',
      }));
    await expect(
      new SarvamDeploymentProvider(environment()).getInteractionUsage({ ...input, appId: null }),
    ).resolves.toEqual({ appId: 'linked-app', callCount: 1, durationSeconds: 90 });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://apps.sarvam.ai/api/app-authoring/v1/orgs/org-test/workspaces/workspace-test/deployments/deployment-test',
    );
    expect(new URL(fetchMock.mock.calls[1]![0]).pathname).toBe(
      '/api/analytics/v1/org-test/workspace-test/linked-app/interactions',
    );
  });

  it('uses a fresh request after the clinic day changes', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ items: [interaction('one', 1800)], next_page_uri: '' }),
      )
      .mockResolvedValueOnce(Response.json({ items: [], next_page_uri: '' }));
    const provider = new SarvamDeploymentProvider(environment());
    await expect(provider.getInteractionUsage(input)).resolves.toMatchObject({
      callCount: 1, durationSeconds: 1800,
    });
    await expect(
      provider.getInteractionUsage({
        ...input,
        start: new Date('2026-12-30T18:30:00.000Z'),
        end: new Date('2026-12-31T18:29:59.999Z'),
      }),
    ).resolves.toMatchObject({ callCount: 0, durationSeconds: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects deployments outside the configured workspace before fetching', async () => {
    const provider = new SarvamDeploymentProvider(environment());
    await expect(
      provider.getInteractionUsage({ ...input, workspaceId: 'other' }),
    ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects interaction rows from another deployment', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        items: [interaction('one', 30, 'other-deployment')],
        next_page_uri: '',
      }),
    );
    await expect(
      new SarvamDeploymentProvider(environment()).getInteractionUsage(input),
    ).rejects.toThrow('Call usage is temporarily unavailable.');
  });
});

describe('Sarvam deployment authoring client', () => {
  it('returns only safe configuration and keeps authoring and model credentials separate', () => {
    const configuration = new SarvamDeploymentProvider(environment()).getConfiguration();
    expect(configuration).toEqual({
      orgId: 'org-test',
      workspaceId: 'workspace-test',
      appId: 'app-test',
      appVersion: 3,
      connectionId: 'connection-test',
    });
    expect(JSON.stringify(configuration)).not.toMatch(/key|different-model/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates the exact all-day seven-day inbound deployment using the lowercase authoring key', async () => {
    const result = await new SarvamDeploymentProvider(environment()).create(clinic);
    expect(result).toEqual({ deploymentId: 'deployment-test', status: 'active' });
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://apps.sarvam.ai/api/app-authoring/v1/orgs/org-test/workspaces/workspace-test/deployments',
      {
        method: 'POST',
        redirect: 'error',
        signal: expect.any(AbortSignal),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-API-Key': AUTHORING_KEY,
        },
        body: JSON.stringify({
          name: 'Care Clinic_919876543210',
          description: 'Inbound support line',
          app_id: 'app-test',
          app_version: 3,
          connection_configs: [
            { connection_id: 'connection-test', phone_numbers: ['+919876543210'] },
          ],
          inbound_config: {
            start_time: '00:00:00',
            end_time: '23:59:59',
            allowed_days: [
              'Monday',
              'Tuesday',
              'Wednesday',
              'Thursday',
              'Friday',
              'Saturday',
              'Sunday',
            ],
            timezone: 'Asia/Kolkata',
          },
        }),
      },
    );
  });

  it('attaches the saved transcript webhook to new deployments', async () => {
    const provider = new SarvamDeploymentProvider(environment({
      SARVAM_WEBHOOK_ID: 'webhook-test',
      SARVAM_WEBHOOK_SIGNING_SECRET: 'whsec_test-signing-secret',
    }));
    await provider.create(clinic);
    const { body } = fetchMock.mock.calls[0]![1];
    expect(JSON.parse(body).webhook_config).toEqual({ webhook_id: 'webhook-test' });
    expect(body).not.toContain('whsec_test-signing-secret');
  });

  it.each(['9876543210', '+919876543210', '00919876543210', '919876543210', '+91 98765-43210'])(
    'normalizes clinic phone %s to E.164',
    async (clinicPhone) => {
      await new SarvamDeploymentProvider(environment()).create({ ...clinic, clinicPhone });
      expect(
        JSON.parse(fetchMock.mock.calls[0]![1].body).connection_configs[0].phone_numbers,
      ).toEqual(['+919876543210']);
    },
  );

  it('encodes opaque org, workspace and deployment IDs and preserves an explicit clinic timezone', async () => {
    const client = new SarvamDeploymentProvider(
      environment({ sarvam_org_id: 'org/tenant', sarvam_workspace_id: 'workspace?x=1' }),
    );
    await client.create({ ...clinic, timezone: 'Europe/London' });
    expect(fetchMock.mock.calls[0]![0]).toContain(
      '/orgs/org%2Ftenant/workspaces/workspace%3Fx%3D1/deployments',
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).inbound_config.timezone).toBe(
      'Europe/London',
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify(response({ deployment_id: 'deployment/opaque', status: 'paused' })),
      ),
    );
    await client.setStatus('deployment/opaque', 'pause');
    expect(fetchMock.mock.calls[1]![0]).toContain('/deployments/deployment%2Fopaque/status');
  });

  it('keeps provider names within the documented 50-character limit without losing the phone suffix', async () => {
    await new SarvamDeploymentProvider(environment()).create({
      ...clinic,
      clinicName: 'A long clinic & branch! '.repeat(10),
    });
    const name = JSON.parse(fetchMock.mock.calls[0]![1].body).name as string;
    expect(name.length).toBeLessThanOrEqual(50);
    expect(name).toMatch(/^[\w -]+_919876543210$/);
  });

  it.each(['pause', 'resume'] as const)(
    'updates status with PUT and validates %s outcome',
    async (action) => {
      const result = await new SarvamDeploymentProvider(environment()).setStatus(
        'deployment-test',
        action,
      );
      expect(result).toEqual({
        deploymentId: 'deployment-test',
        status: action === 'pause' ? 'paused' : 'active',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]![0]).toBe(
        'https://apps.sarvam.ai/api/app-authoring/v1/orgs/org-test/workspaces/workspace-test/deployments/deployment-test/status',
      );
      expect(fetchMock.mock.calls[0]![1]).toMatchObject({
        method: 'PUT',
        body: JSON.stringify({ action }),
      });
    },
  );

  it('uses the supplied shared connection when no override is configured', async () => {
    const client = new SarvamDeploymentProvider(environment({ sarvam_connection_id: undefined }));
    expect(client.getConfiguration().connectionId).toBe('5bc23980-75-29d4b79e-28de');
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify(
          response({
            connection_configs: [
              { connection_id: '5bc23980-75-29d4b79e-28de', phone_numbers: ['+919876543210'] },
            ],
          }),
        ),
      ),
    );
    await expect(client.create(clinic)).resolves.toEqual({
      deploymentId: 'deployment-test',
      status: 'active',
    });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).connection_configs[0].connection_id).toBe(
      '5bc23980-75-29d4b79e-28de',
    );
    expect(
      new SarvamDeploymentProvider(environment({ sarvam_connection_id: '' })).getConfiguration()
        .connectionId,
    ).toBe('5bc23980-75-29d4b79e-28de');
    expect(
      new SarvamDeploymentProvider(environment({ sarvam_connection_id: '   ' })).getConfiguration()
        .connectionId,
    ).toBe('5bc23980-75-29d4b79e-28de');
  });

  it('returns a safe status-operation scope without creation-only application or connection settings', async () => {
    const client = new SarvamDeploymentProvider(
      environment({
        sarvam_app_id: undefined,
        sarvam_app_version: undefined,
        sarvam_connection_id: '\n',
      }),
    );
    expect(client.getScope()).toEqual({ orgId: 'org-test', workspaceId: 'workspace-test' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(() => client.getConfiguration()).toThrow(SarvamDeploymentError);
    await expect(client.setStatus('deployment-test', 'pause')).resolves.toEqual({
      deploymentId: 'deployment-test',
      status: 'paused',
    });
  });

  it.each([
    { sarvam_org_id: undefined },
    { sarvam_workspace_id: undefined },
    { sarvam_api_key: undefined },
  ])('requires authoring scope credentials even for status-only configuration: %j', (patch) => {
    expect(() => new SarvamDeploymentProvider(environment(patch)).getScope()).toThrow(
      SarvamDeploymentError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['\n', 'connection\ninjected'])(
    'rejects an invalid explicit connection override %j',
    async (connection) => {
      const client = new SarvamDeploymentProvider(
        environment({ sarvam_connection_id: connection }),
      );
      await expect(client.create(clinic)).rejects.toMatchObject({
        reason: 'configuration_invalid',
        outcomeUncertain: false,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(['0', '-1', '1.5', '1e2', 'abc', '9007199254740992'])(
    'rejects invalid application version %s at operation time',
    async (version) => {
      const client = new SarvamDeploymentProvider(environment({ sarvam_app_version: version }));
      await expect(client.create(clinic)).rejects.toMatchObject({
        reason: 'configuration_invalid',
        outcomeUncertain: false,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { sarvam_org_id: undefined },
    { sarvam_workspace_id: undefined },
    { sarvam_api_key: undefined },
    { sarvam_app_id: undefined },
    { sarvam_app_version: undefined },
    { sarvam_org_id: '..' },
    { sarvam_workspace_id: 'workspace\ninjected' },
    { sarvam_api_key: 'key\ninjected' },
    { sarvam_connection_id: 'x'.repeat(257) },
  ])(
    'fails incomplete or unsafe authoring configuration without using the model key: %j',
    async (patch) => {
      await expect(
        new SarvamDeploymentProvider(environment(patch)).create(clinic),
      ).rejects.toBeInstanceOf(SarvamDeploymentError);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    '98765',
    '0123456789',
    '+91987654321',
    '0091987654321011',
    'letters',
    '9876543210@g.us',
  ])('rejects invalid clinic phone %s before creating anything', async (clinicPhone) => {
    await expect(
      new SarvamDeploymentProvider(environment()).create({ ...clinic, clinicPhone }),
    ).rejects.toMatchObject({ reason: 'invalid_input', outcomeUncertain: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([{ clinicName: '' }, { timezone: 'not-a-timezone' }, { timezone: '' }])(
    'rejects invalid name or timezone before creating anything: %j',
    async (patch) => {
      await expect(
        new SarvamDeploymentProvider(environment()).create({ ...clinic, ...patch }),
      ).rejects.toMatchObject({ reason: 'invalid_input', outcomeUncertain: false });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    [400, 'request_rejected', false, false],
    [401, 'authentication_failed', false, false],
    [403, 'access_denied', false, false],
    [404, 'not_found', false, false],
    [408, 'timeout', true, false],
    [409, 'conflict', false, false],
    [422, 'request_rejected', false, false],
    [429, 'rate_limited', false, true],
    [500, 'provider_unavailable', true, false],
    [503, 'provider_unavailable', true, false],
  ] as const)(
    'classifies HTTP %s safely and never retries a mutation automatically',
    async (status, reason, outcomeUncertain, retryable) => {
      fetchMock.mockResolvedValueOnce(
        new Response('PRIVATE_KEY PRIVATE_PHONE PRIVATE_PROVIDER_DIAGNOSTICS', { status }),
      );
      try {
        await new SarvamDeploymentProvider(environment()).create(clinic);
        expect.fail('Expected a provider failure');
      } catch (error) {
        expect(error).toMatchObject({ reason, outcomeUncertain, retryable });
        expect(JSON.stringify(error)).not.toMatch(/PRIVATE_|test-authoring|9876543210/);
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('treats connection failure as uncertain without leaking provider diagnostics', async () => {
    fetchMock.mockRejectedValueOnce(
      new Error(`PRIVATE_PHONE ${clinic.clinicPhone} ${AUTHORING_KEY}`),
    );
    await expect(new SarvamDeploymentProvider(environment()).create(clinic)).rejects.toMatchObject({
      reason: 'network_error',
      outcomeUncertain: true,
      retryable: false,
      message: 'The voice deployment change could not be confirmed.',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts timed-out creation and reports an uncertain result without retrying', async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));
    const assertion = expect(
      new SarvamDeploymentProvider(environment()).create(clinic),
    ).rejects.toMatchObject({ reason: 'timeout', outcomeUncertain: true, retryable: false });
    await vi.advanceTimersByTimeAsync(SARVAM_DEPLOYMENT_TIMEOUT_MS);
    await assertion;
    expect(fetchMock.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    null,
    [],
    'not-an-object',
    response({ deployment_id: '' }),
    response({ deployment_id: 'bad\nID' }),
  ])('rejects an invalid success response as uncertain without serializing it', async (body) => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body)));
    await expect(new SarvamDeploymentProvider(environment()).create(clinic)).rejects.toMatchObject({
      reason: 'invalid_response',
      outcomeUncertain: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 'paused' },
    { app_id: 'another-app' },
    { app_version: 4 },
    { connection_configs: [] },
    {
      connection_configs: [{ connection_id: 'other-connection', phone_numbers: ['+919876543210'] }],
    },
    {
      connection_configs: [{ connection_id: 'connection-test', phone_numbers: ['+919876543211'] }],
    },
  ])('rejects mismatched successful creation as uncertain: %j', async (patch) => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(response(patch))));
    await expect(new SarvamDeploymentProvider(environment()).create(clinic)).rejects.toMatchObject({
      reason: 'response_mismatch',
      outcomeUncertain: true,
    });
  });

  it('rejects malformed JSON as uncertain', async () => {
    fetchMock.mockResolvedValueOnce(new Response('PRIVATE_NON_JSON_RESPONSE'));
    await expect(new SarvamDeploymentProvider(environment()).create(clinic)).rejects.toMatchObject({
      reason: 'invalid_response',
      outcomeUncertain: true,
    });
  });

  it.each([{ deployment_id: 'other-deployment', status: 'paused' }, { status: 'active' }])(
    'never claims pause success when its response mismatches: %j',
    async (patch) => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(response(patch))));
      await expect(
        new SarvamDeploymentProvider(environment()).setStatus('deployment-test', 'pause'),
      ).rejects.toMatchObject({ reason: 'response_mismatch', outcomeUncertain: true });
    },
  );

  it('rejects invalid IDs and unsupported actions before HTTP', async () => {
    const client = new SarvamDeploymentProvider(environment());
    await expect(client.setStatus('..', 'pause')).rejects.toMatchObject({
      reason: 'invalid_input',
    });
    await expect(client.setStatus('deployment-test', 'delete' as 'pause')).rejects.toMatchObject({
      reason: 'invalid_input',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
