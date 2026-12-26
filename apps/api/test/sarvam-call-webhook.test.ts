import { createHmac } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  calls,
  clinicAgentDeployments,
  createRepositories,
  eq,
  type DatabaseConnection,
} from '@vaidya/db';
import { callInboxTranscriptResponseSchema } from '@vaidya/shared';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { prepareTestDatabase } from './db-setup';
import { createTestApp } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';

const ORG_ID = 'org-transcript-test';
const WORKSPACE_ID = 'workspace-transcript-test';
const DEPLOYMENT_ID = 'deployment-transcript-test';
const SIGNING_SECRET = 'whsec_transcript-test-secret';
const WEBHOOK_PATH = '/v1/webhooks/sarvam/call-completed';
const INBOX = `/v1/clinics/${SEED.CLINIC_ID}/call-inbox`;
const ADMIN_HEADERS = devAuthHeaders({
  userId: SEED.CLINIC_ADMIN_ID,
  clinicId: SEED.CLINIC_ID,
  role: 'clinic_admin',
});

function callCompleted(interactionId: string) {
  return {
    deployment_id: DEPLOYMENT_ID,
    interaction_id: interactionId,
    start_datetime: new Date(Date.now() - 10_000).toISOString(),
    end_datetime: new Date().toISOString(),
    interaction_transcript: [
      { role: 'agent', en_text: 'Hello. How can I help?', indic_text: null },
      { role: 'user', en_text: 'What are your hours?', indic_text: 'நேரம் என்ன?' },
    ],
  };
}

function signedHeaders(payload: string, timestamp = String(Math.floor(Date.now() / 1_000))) {
  const mac = createHmac('sha256', SIGNING_SECRET).update(`${timestamp}.${payload}`).digest('hex');
  return {
    'content-type': 'application/json',
    'sarvam-signature': `sha256=${mac}`,
    'sarvam-timestamp': timestamp,
  };
}

describe('Sarvam call transcripts', () => {
  let app: NestFastifyApplication;
  let connection: DatabaseConnection;

  beforeAll(async () => {
    vi.stubEnv('sarvam_org_id', ORG_ID);
    vi.stubEnv('sarvam_workspace_id', WORKSPACE_ID);
    vi.stubEnv('SARVAM_WEBHOOK_SIGNING_SECRET', SIGNING_SECRET);
    await prepareTestDatabase();
    app = await createTestApp();
    connection = app.get<DatabaseConnection>(DATABASE_CONNECTION);
    await connection.db.insert(clinicAgentDeployments).values({
      clinicId: SEED.CLINIC_ID,
      orgId: ORG_ID,
      workspaceId: WORKSPACE_ID,
      deploymentId: DEPLOYMENT_ID,
      state: 'active',
    });
  });

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  function sendWebhook(payload: string, headers = signedHeaders(payload)) {
    return app.inject({ method: 'POST', url: WEBHOOK_PATH, headers, payload });
  }

  function recordSummary(input: { summary: string; interaction_id?: string; session_id?: string }) {
    return app.inject({
      method: 'POST',
      url: '/v1/api/tools/record-call',
      headers: { 'x-api-key': process.env.INTEGRATION_API_TOKEN! },
      payload: { clinic_id: SEED.CLINIC_ID, outcome: 'general_inquiry', ...input },
    });
  }

  it('authenticates the exact body bytes, rejects stale signatures, and scopes the deployment', async () => {
    const payload = JSON.stringify(callCompleted('20261226/signature-test'));
    const stale = String(Math.floor(Date.now() / 1_000) - 301);
    expect((await sendWebhook(`${payload}\n`, signedHeaders(payload))).statusCode).toBe(401);
    expect((await sendWebhook(payload, signedHeaders(payload, stale))).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: WEBHOOK_PATH,
          headers: { 'content-type': 'application/json' },
          payload,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await sendWebhook(
          JSON.stringify({
            ...callCompleted('20261226/unknown-deployment'),
            deployment_id: 'unknown-deployment',
          }),
        )
      ).statusCode,
    ).toBe(404);
  });

  it('attaches ordered turns to an existing summary and accepts duplicate deliveries once', async () => {
    const interactionId = '20261226/summary-first';
    const summary = 'The caller asked about clinic hours.';
    const { conversationSessions } = createRepositories(connection.db);
    const session = await conversationSessions.getOrCreateSarvamCall(
      SEED.CLINIC_ID,
      interactionId,
      '+919870000001',
    );
    const recorded = await recordSummary({ summary, session_id: session!.id });
    expect(recorded.statusCode).toBe(201);
    const { callId } = recorded.json<{ callId: string }>();

    const payload = JSON.stringify(callCompleted(interactionId), null, 2);
    const responses = await Promise.all([sendWebhook(payload), sendWebhook(payload)]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);

    const list = await app.inject({
      method: 'GET',
      url: `${INBOX}?limit=100`,
      headers: ADMIN_HEADERS,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: callId, summary, transcript_available: true }),
      ]),
    );
    expect(list.body).not.toContain('How can I help?');

    const details = await app.inject({
      method: 'GET',
      url: `${INBOX}/${callId}/transcript`,
      headers: ADMIN_HEADERS,
    });
    expect(details.statusCode).toBe(200);
    expect(details.headers['cache-control']).toContain('no-store');
    expect(callInboxTranscriptResponseSchema.parse(details.json().data).turns).toMatchObject([
      { speaker: 'assistant', transcript_text: 'Hello. How can I help?' },
      { speaker: 'patient', transcript_text: 'நேரம் என்ன?' },
    ]);

    const doctor = await app.inject({
      method: 'GET',
      url: `${INBOX}/${callId}/transcript`,
      headers: devAuthHeaders({
        userId: SEED.DOCTOR_PRIYA_USER_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'doctor',
        doctorId: SEED.DOCTOR_PRIYA_ID,
      }),
    });
    expect(doctor.statusCode).toBe(403);
    const otherClinic = await app.inject({
      method: 'GET',
      url: `/v1/clinics/00000000-0000-0000-0000-000000000099/call-inbox/${callId}/transcript`,
      headers: ADMIN_HEADERS,
    });
    expect(otherClinic.statusCode).toBe(403);
  });

  it('links a transcript that arrives first and hides expired text before cleanup runs', async () => {
    const interactionId = '20261226/transcript-first';
    const payload = JSON.stringify(callCompleted(interactionId));
    expect((await sendWebhook(payload)).statusCode).toBe(200);
    const [stub] = await connection.db
      .select()
      .from(calls)
      .where(eq(calls.sarvamInteractionId, interactionId));
    expect(stub?.summary).toBeNull();

    const summary = 'The caller asked about the clinic schedule.';
    const recorded = await recordSummary({ summary, interaction_id: interactionId });
    expect(recorded.json()).toMatchObject({ success: true, callId: stub?.id });
    const callId = recorded.json<{ callId: string }>().callId;
    const rows = await connection.db
      .select()
      .from(calls)
      .where(eq(calls.sarvamInteractionId, interactionId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.summary).toBe(summary);

    await connection.db
      .update(calls)
      .set({ transcriptExpiresAt: new Date(0) })
      .where(eq(calls.id, callId));
    expect((await sendWebhook(payload)).statusCode).toBe(200);
    const details = await app.inject({
      method: 'GET',
      url: `${INBOX}/${callId}/transcript`,
      headers: ADMIN_HEADERS,
    });
    expect(details.statusCode).toBe(200);
    expect(details.json().data).toEqual({ turns: [] });
  });
});
