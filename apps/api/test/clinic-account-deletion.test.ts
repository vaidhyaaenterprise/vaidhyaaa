import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createRepositories, DatabaseService } from '@vaidya/db';
import { ADAPTER_TOKENS, JOB_TYPES, QUEUE_NAMES, type JobRegistry } from '@vaidya/shared';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { EvolutionMessagingProvider } from '../src/common/adapters/evolution-messaging.provider';
import {
  SarvamDeploymentError,
  SarvamDeploymentProvider,
} from '../src/common/adapters/sarvam-deployment.provider';
import { hashPassword } from '../src/common/crypto/password';
import { AuthService } from '../src/modules/auth/auth.service';
import { EmailService } from '../src/modules/email/email.service';
import { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import { NotificationSchedulerService } from '../src/modules/notification/notification-scheduler.service';
import { SlotGenerationService } from '../src/modules/slots/slot-generation.service';
import { SlotReconciliationService } from '../src/modules/slots/slot-reconciliation.service';
import { getTestDatabaseUrl, prepareTestDatabase } from './db-setup';
import { createTestApp, waitForRequestWindow } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';

const clinicId = SEED.CLINIC_ID;
const otherClinicId = randomUUID();
const appointmentId = randomUUID();
const sessionId = randomUUID();
const recordingId = randomUUID();
const notificationId = randomUUID();
const emailId = randomUUID();
const accountPath = `/v1/clinics/${clinicId}/settings/account`;
const apiHeaders = () => ({ 'x-api-key': process.env.INTEGRATION_API_TOKEN! });
const adminHeaders = devAuthHeaders({
  clinicId,
  userId: SEED.CLINIC_ADMIN_ID,
  role: 'clinic_admin',
});
const doctorHeaders = devAuthHeaders({
  clinicId,
  userId: SEED.DOCTOR_PRIYA_USER_ID,
  role: 'doctor',
  doctorId: SEED.DOCTOR_PRIYA_ID,
});

describe('Clinic account deletion', () => {
  let app: NestFastifyApplication;
  let sql: ReturnType<typeof postgres>;

  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', getTestDatabaseUrl());
    vi.stubEnv('EVOLUTION_ENABLED', 'true');
    vi.stubEnv('EVOLUTION_API_URL', 'https://messaging.example.test');
    vi.stubEnv('EVOLUTION_API_KEY', 'test-fixture-api-key');
    vi.stubEnv('EVOLUTION_INSTANCE', 'test-fixture');
    await prepareTestDatabase();
    sql = postgres(getTestDatabaseUrl());
    app = await createTestApp();
    await sql`
      UPDATE clinic_settings SET agent_enabled = true, answering_mode = 'always_on'
      WHERE clinic_id = ${clinicId}
    `;
    await sql`
      INSERT INTO clinic_agent_deployments (clinic_id, deployment_id, org_id, workspace_id, state)
      VALUES (${clinicId}, 'deletion-fixture', 'test-org', 'test-workspace', 'active')
    `;
    await sql`
      INSERT INTO clinics (id, name, unique_number)
      VALUES (${otherClinicId}, 'Shared staff test clinic', 19482)
    `;
    await sql`
      INSERT INTO clinic_users (clinic_id, user_id, role)
      VALUES (${otherClinicId}, ${SEED.DOCTOR_PRIYA_USER_ID}, 'clinic_admin')
    `;
    await sql`
      INSERT INTO appointment_requests (
        id, clinic_id, patient_name, patient_phone, doctor_id, clinic_service_id,
        reason_for_visit, appointment_start, appointment_end, status
      )
      VALUES (
        ${appointmentId}, ${clinicId}, 'Retained patient', '9000000123', ${SEED.DOCTOR_KUMAR_ID},
        ${SEED.ORTHO_SERVICE_ID}, 'Test visit',
        (now() + interval '90 minutes') AT TIME ZONE 'Asia/Kolkata',
        (now() + interval '120 minutes') AT TIME ZONE 'Asia/Kolkata', 'confirmed'
      ), (
        gen_random_uuid(), ${clinicId}, 'Past appointment', '9000000124', ${SEED.DOCTOR_KUMAR_ID},
        ${SEED.ORTHO_SERVICE_ID}, 'Test visit', now() - interval '2 days',
        now() - interval '47 hours 30 minutes', 'confirmed'
      )
    `;
    await sql`
      INSERT INTO conversation_sessions (id, clinic_id, channel)
      VALUES (${sessionId}, ${clinicId}, 'voice_call')
    `;
    await sql`
      INSERT INTO calls (id, clinic_id, session_id, recording_storage_key, recording_expires_at, created_at)
      VALUES (${recordingId}, ${clinicId}, ${sessionId}, 'retained recording', now() - interval '1 day', now() - interval '90 days')
    `;
    await sql`
      INSERT INTO notification_events (id, clinic_id, event_type, recipient_type, channel, template_key, recipient_phone, recipient_email, payload_json)
      VALUES
        (${notificationId}, ${clinicId}, 'appointment.confirmed', 'patient', 'whatsapp',
          'whatsapp.confirmed.patient', '+919000000123', NULL, ${sql.json({ appointment_id: appointmentId })}),
        (${emailId}, ${clinicId}, 'clinic.user_management_updated', 'clinic_admin', 'email',
          'clinic.user_management_updated', NULL, 'admin@sri-murugan.local', '{}')
    `;
    await sql`
      INSERT INTO background_jobs (clinic_id, job_type, status)
      VALUES (${clinicId}, 'RECONCILE_SLOTS', 'pending')
    `;
  });

  afterAll(async () => {
    await app?.close();
    await sql?.end();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps the clinic open on pause failure and archives it after pause succeeds', async () => {
    const email = app.get(EmailService);
    const queuedEmail = vi
      .spyOn(email, 'sendNotificationEmail')
      .mockRejectedValueOnce(new Error('Temporary email delivery failure'))
      .mockResolvedValue({ messageId: 'test-email' });
    const dispatch = vi.spyOn(app.get(NotificationOutboxService), 'dispatchCommitted');
    const sarvam = app.get(SarvamDeploymentProvider);
    vi.spyOn(sarvam, 'getScope').mockReturnValue({
      orgId: 'test-org',
      workspaceId: 'test-workspace',
    });
    const pause = vi
      .spyOn(sarvam, 'setStatus')
      .mockRejectedValueOnce(new SarvamDeploymentError('request_rejected'))
      .mockImplementation(async () => {
        const [clinic] = await sql`SELECT active, deleted_at FROM clinics WHERE id = ${clinicId}`;
        expect(clinic).toEqual({ active: true, deleted_at: null });
        return { deploymentId: 'deletion-fixture', status: 'paused' as const };
      });
    const denied = await app.inject({ method: 'DELETE', url: accountPath, headers: doctorHeaders });
    expect(denied.statusCode, denied.body).toBe(403);
    expect(pause).not.toHaveBeenCalled();

    const failed = await app.inject({ method: 'DELETE', url: accountPath, headers: adminHeaders });
    expect(failed.statusCode, failed.body).toBe(502);
    const [stillOpen] = await sql`SELECT active, deleted_at FROM clinics WHERE id = ${clinicId}`;
    expect(stillOpen).toEqual({ active: true, deleted_at: null });
    expect(dispatch).not.toHaveBeenCalled();
    expect(queuedEmail).not.toHaveBeenCalled();

    const password = 'Clinic-account-deletion-test';
    const { hash, salt } = hashPassword(password);
    await sql`
      UPDATE users SET password_hash = ${hash}, password_salt = ${salt}
      WHERE id IN (${SEED.CLINIC_ADMIN_ID}, ${SEED.DOCTOR_PRIYA_USER_ID})
    `;
    const auth = app.get(AuthService);
    const adminToken = await auth.createAccessToken(SEED.CLINIC_ADMIN_ID, {
      clinicId,
      clinicRole: 'clinic_admin',
    });
    const doctorToken = await auth.createAccessToken(SEED.DOCTOR_PRIYA_USER_ID, {
      clinicId,
      clinicRole: 'doctor',
    });
    const headers = { authorization: `Bearer ${adminToken}` };
    expect((await app.inject({ method: 'GET', url: '/v1/me', headers })).statusCode).toBe(200);

    await waitForRequestWindow();
    dispatch.mockResolvedValueOnce({ queued: 0, failed: 1 });
    const closed = await app.inject({ method: 'DELETE', url: accountPath, headers });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(pause).toHaveBeenLastCalledWith('deletion-fixture', 'pause');
    const [archived] = await sql`
      SELECT c.active, c.deleted_at, c.deleted_by_user_id, c.onboarding_status, c.unique_number,
        s.agent_enabled, s.answering_mode, d.state AS deployment_state
      FROM clinics c JOIN clinic_settings s ON s.clinic_id = c.id
      JOIN clinic_agent_deployments d ON d.clinic_id = c.id WHERE c.id = ${clinicId}
    `;
    expect(archived).toMatchObject({
      active: false,
      deleted_at: expect.any(Date),
      deleted_by_user_id: SEED.CLINIC_ADMIN_ID,
      onboarding_status: 'archived',
      agent_enabled: false,
      answering_mode: 'off',
      deployment_state: 'paused',
    });
    expect(
      await sql`
      SELECT entity_id FROM audit_logs WHERE clinic_id = ${clinicId} AND event_type = 'clinic.account.deleted'
    `,
    ).toHaveLength(1);
    const [notice] = await sql`
      SELECT id, status, recipient_email, payload_json
      FROM notification_events
      WHERE clinic_id = ${clinicId} AND event_type = 'clinic.account.deleted'
    `;
    const deletedAt = archived!.deleted_at.toISOString();
    expect(notice).toMatchObject({
      status: 'pending',
      recipient_email: 'vaidhyaaenterprise@gmail.com',
      payload_json: {
        clinic_id: clinicId,
        clinic_name: 'Sri Murugan Clinic',
        clinic_number: String(archived!.unique_number),
        deleted_at: deletedAt,
      },
    });
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
    expect(queuedEmail).not.toHaveBeenCalled();

    for (const token of [adminToken, doctorToken]) {
      const deniedRequest = await app.inject({
        method: 'GET',
        url: `/v1/clinics/${clinicId}/settings`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(deniedRequest.statusCode, deniedRequest.body).toBe(403);
    }
    for (const [email, role] of [
      ['admin@sri-murugan.local', 'clinic_admin'],
      ['priya@sri-murugan.local', 'doctor'],
    ]) {
      const login = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { username: email, password, role },
      });
      expect([401, 403]).toContain(login.statusCode);
    }
    const otherClinicSession = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: devAuthHeaders({
        clinicId: otherClinicId,
        userId: SEED.DOCTOR_PRIYA_USER_ID,
        role: 'clinic_admin',
      }),
    });
    expect(otherClinicSession.statusCode, otherClinicSession.body).toBe(200);

    const platformHeaders = devAuthHeaders({
      userId: SEED.PLATFORM_ADMIN_ID,
      role: 'platform_admin',
    });
    const activation = await app.inject({
      method: 'POST',
      url: `/internal/platform/clinics/${clinicId}/activate`,
      headers: platformHeaders,
    });
    expect(activation.statusCode, activation.body).toBe(404);
    const platformList = await app.inject({
      method: 'GET',
      url: '/internal/platform/clinics',
      headers: platformHeaders,
    });
    expect(platformList.statusCode, platformList.body).toBe(200);
    expect(platformList.json().data.clinics).toContainEqual(
      expect.objectContaining({ id: clinicId, active: false, deleted_at: expect.any(String) }),
    );
    const archivedReview = await app.inject({
      method: 'GET',
      url: '/internal/nlu-review/items',
      headers: devAuthHeaders({ clinicId, userId: SEED.PLATFORM_ADMIN_ID, role: 'platform_admin' }),
    });
    expect(archivedReview.statusCode, archivedReview.body).toBe(404);
    const tool = await app.inject({
      method: 'GET',
      url: `/v1/api/tools/clinic-info?clinic_id=${clinicId}&topic=location`,
      headers: apiHeaders(),
    });
    expect(tool.statusCode, tool.body).toBe(404);
    const conversation = await app.inject({
      method: 'GET',
      url: `/v1/conversations/${sessionId}`,
      headers: apiHeaders(),
    });
    expect(conversation.statusCode, conversation.body).toBe(404);

    const whatsapp = vi
      .spyOn(EvolutionMessagingProvider.prototype, 'sendWhatsApp')
      .mockResolvedValue({ providerMessageId: 'test-message' });
    const resetEmail = vi
      .spyOn(email, 'sendPasswordResetCode')
      .mockResolvedValue({ messageId: 'test-reset' });
    const forgotPassword = await app.inject({
      method: 'POST',
      url: '/v1/auth/forgot-password',
      payload: { email: 'admin@sri-murugan.local' },
    });
    expect(forgotPassword.statusCode, forgotPassword.body).toBe(201);
    expect(resetEmail).not.toHaveBeenCalled();

    const registry = app.get<JobRegistry>(ADAPTER_TOKENS.JobRegistry);
    const deliver = registry.getHandler(JOB_TYPES.SEND_NOTIFICATION)!;
    for (const eventId of [notificationId, emailId]) {
      await deliver(
        { clinic_id: clinicId, notification_event_id: eventId },
        {
          jobId: eventId,
          attempt: 1,
          jobType: JOB_TYPES.SEND_NOTIFICATION,
          queue: QUEUE_NAMES.NOTIFICATIONS,
        },
      );
    }
    await expect(app.get(NotificationSchedulerService).run()).resolves.toMatchObject({
      remindersQueued: 0,
    });
    await vi.waitFor(async () => {
      expect(await sql`
        SELECT status, attempt_count FROM notification_events
        WHERE clinic_id = ${clinicId} AND event_type = 'clinic.account.deleted'
      `).toEqual([{ status: 'sent', attempt_count: 1 }]);
    }, { timeout: 4_000 });
    expect(queuedEmail).toHaveBeenCalledTimes(2);
    expect(queuedEmail.mock.calls[0]).toEqual(queuedEmail.mock.calls[1]);
    expect(queuedEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'vaidhyaaenterprise@gmail.com',
      subject: 'Clinic account deleted',
      text: expect.stringContaining(`Deleted at (UTC): ${deletedAt}`),
      idempotencyKey: `notification:${clinicId}:${notice!.id}`,
    }));
    expect(whatsapp).not.toHaveBeenCalled();
    expect(
      await sql`
      SELECT status FROM notification_events WHERE id IN (${notificationId}, ${emailId})
    `,
    ).toEqual([{ status: 'cancelled' }, { status: 'cancelled' }]);
    expect(
      await sql`
      SELECT status FROM background_jobs WHERE clinic_id = ${clinicId} AND job_type = 'RECONCILE_SLOTS'
    `,
    ).toEqual([{ status: 'cancelled' }]);
    expect(await app.get(SlotGenerationService).generateSlots({ clinicId })).toEqual([]);
    await app.get(SlotReconciliationService).retryFailed(clinicId);
    expect(await app.get(SlotReconciliationService).drain(clinicId)).toBe(0);

    const repos = createRepositories(app.get(DatabaseService).database);
    expect(await repos.appointmentLifecycle.markPastConfirmedNoShows(clinicId)).toBe(0);
    expect(await repos.platformOps.listExpiredRecordings(clinicId)).toEqual([]);
    expect(await repos.callInbox.listExpiredCalls(new Date(), 100, clinicId)).toEqual([]);
    expect(await sql`SELECT status FROM appointment_requests WHERE id = ${appointmentId}`).toEqual([
      { status: 'confirmed' },
    ]);
    expect(await sql`SELECT recording_storage_key FROM calls WHERE id = ${recordingId}`).toEqual([
      { recording_storage_key: 'retained recording' },
    ]);
  }, 20_000);
});
