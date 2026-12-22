import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NestFastifyApplication } from '@nestjs/platform-fastify';

import { apiErrorBodySchema, apiSuccessBodySchema } from '@vaidya/shared';

import { prepareTestDatabase } from './db-setup';
import { createTestApp, waitForRequestWindow } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';
import { SarvamDeploymentProvider } from '../src/common/adapters/sarvam-deployment.provider';
import { EmailService } from '../src/modules/email/email.service';

describe('C06 platform admin onboarding and user management', () => {
  let app: NestFastifyApplication;
  let sql: postgres.Sql;
  let createdClinicId: string;
  let createdAdminUserId: string;
  let doctorWithoutLoginId: string;
  let doctorMembershipId: string;
  let doctorLoginUserId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/vaidya_test';
    await prepareTestDatabase();
    app = await createTestApp();
    const provider = app.get(SarvamDeploymentProvider);
    vi.spyOn(provider, 'getScope').mockReturnValue({
      orgId: 'test-org',
      workspaceId: 'test-workspace',
    });
    vi.spyOn(provider, 'getConfiguration').mockReturnValue({
      orgId: 'test-org',
      workspaceId: 'test-workspace',
      appId: 'test-app',
      appVersion: 1,
      connectionId: 'test-connection',
    });
    vi.spyOn(provider, 'create').mockResolvedValue({
      deploymentId: 'c06-seed-deployment',
      status: 'active',
    });
    vi.spyOn(provider, 'setStatus').mockImplementation(async (deploymentId, action) => ({
      deploymentId,
      status: action === 'pause' ? 'paused' : 'active',
    }));
    sql = postgres(process.env.DATABASE_URL, { max: 1 });
  });

  afterAll(async () => {
    await app.close();
    await sql.end({ timeout: 5 });
  });

  it('1. platform admin can create clinic using nested onboarding payload', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/internal/platform/clinics',
      headers: devAuthHeaders({
        userId: SEED.PLATFORM_ADMIN_ID,
        role: 'platform_admin',
      }),
      payload: {
        clinic: {
          name: 'C06 Nested Centre',
          phone: '+919888888801',
          address_line1: 'Anna Nagar',
          city: 'Chennai',
          state: 'Tamil Nadu',
          country: 'India',
          timezone: 'Asia/Kolkata',
          default_language_code: 'ta_tanglish',
        },
        settings: {
          fallback_phone: '+919888888802',
          booking_mode: 'pending_confirmation',
          answering_mode: 'off',
          max_concurrent_calls: 1,
        },
        admin: {
          name: 'C06 Clinic Admin',
          email: 'c06-admin@example.com',
          phone: '+919888888803',
        },
        subscription: {
          plan_key: 'pilot',
          status: 'trialing',
        },
      },
    });

    expect(response.statusCode).toBe(201);
    const body = apiSuccessBodySchema.parse(response.json());
    const data = body.data as {
      clinic: { id: string; name: string };
      admin_user: { id: string };
    };
    createdClinicId = data.clinic.id;
    createdAdminUserId = data.admin_user.id;
    expect(data.clinic.name).toBe('C06 Nested Centre');
  });

  it('2. clinic created with agent_enabled=false and expected defaults', async () => {
    const [settings] = await sql<
      {
        agent_enabled: boolean;
        answering_mode: string;
        booking_mode: string;
        fallback_phone: string | null;
        recording_retention_days: number;
        transcript_retention_days: number;
      }[]
    >`
      SELECT agent_enabled, answering_mode, booking_mode, fallback_phone,
             recording_retention_days, transcript_retention_days
      FROM clinic_settings
      WHERE clinic_id = ${createdClinicId}::uuid
    `;

    expect(settings?.agent_enabled).toBe(false);
    expect(settings?.answering_mode).toBe('off');
    expect(settings?.booking_mode).toBe('pending_confirmation');
    expect(settings?.fallback_phone).toBe('+919888888802');
    expect(settings?.recording_retention_days).toBe(10);
    expect(settings?.transcript_retention_days).toBe(30);
  });

  it('3. clinic languages include ta_tanglish default and english enabled', async () => {
    const languages = await sql<{ language_code: string; is_default: boolean; enabled: boolean }[]>`
      SELECT language_code, is_default, enabled
      FROM clinic_languages
      WHERE clinic_id = ${createdClinicId}::uuid
      ORDER BY language_code
    `;

    expect(languages.some((row) => row.language_code === 'ta_tanglish' && row.is_default)).toBe(
      true,
    );
    expect(languages.some((row) => row.language_code === 'english' && row.enabled)).toBe(true);
  });

  it('4. first clinic admin membership and onboarding rows are created', async () => {
    const memberships = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM clinic_users
      WHERE clinic_id = ${createdClinicId}::uuid AND role = 'clinic_admin'
    `;
    expect(Number(memberships[0]?.count)).toBe(1);

    const [checklist] = await sql<{ admin_user_done: boolean }[]>`
      SELECT admin_user_done FROM clinic_onboarding_checklist
      WHERE clinic_id = ${createdClinicId}::uuid
    `;
    expect(checklist?.admin_user_done).toBe(true);

    const [subscription] = await sql<{ status: string }[]>`
      SELECT status FROM clinic_subscriptions WHERE clinic_id = ${createdClinicId}::uuid
    `;
    expect(subscription?.status).toBe('trialing');

    const audits = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM audit_logs
      WHERE clinic_id = ${createdClinicId}::uuid
        AND event_type = 'platform.clinic.created'
    `;
    expect(Number(audits[0]?.count)).toBe(1);
  });

  it('5. failed onboarding rolls back when subscription plan is invalid', async () => {
    const beforeCount = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM clinics WHERE name = 'C06 Rollback Centre'
    `;

    const response = await app.inject({
      method: 'POST',
      url: '/internal/platform/clinics',
      headers: devAuthHeaders({
        userId: SEED.PLATFORM_ADMIN_ID,
        role: 'platform_admin',
      }),
      payload: {
        name: 'C06 Rollback Centre',
        admin: { name: 'Rollback Admin', email: 'rollback@example.com' },
        plan_key: 'does_not_exist',
      },
    });

    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    const afterCount = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM clinics WHERE name = 'C06 Rollback Centre'
    `;
    expect(afterCount[0]?.count).toBe(beforeCount[0]?.count);
  });

  it('6. non-platform users cannot call internal platform API', async () => {
    const clinicAdminResponse = await app.inject({
      method: 'GET',
      url: '/internal/platform/clinics',
      headers: devAuthHeaders({
        userId: SEED.CLINIC_ADMIN_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'clinic_admin',
      }),
    });
    expect(clinicAdminResponse.statusCode).toBe(403);

    const doctorResponse = await app.inject({
      method: 'GET',
      url: '/internal/platform/clinics',
      headers: devAuthHeaders({
        userId: SEED.DOCTOR_PRIYA_USER_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'doctor',
        doctorId: SEED.DOCTOR_PRIYA_ID,
      }),
    });
    expect(doctorResponse.statusCode).toBe(403);
  });

  it('7. doctor profile can exist without user_id', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/v1/clinics/${createdClinicId}/doctors`,
      headers: devAuthHeaders({
        userId: createdAdminUserId,
        clinicId: createdClinicId,
        role: 'clinic_admin',
      }),
      payload: {
        name: 'Dr. C06 No Login',
        qualification: 'MBBS',
      },
    });

    expect(response.statusCode).toBe(201);
    doctorWithoutLoginId = (
      apiSuccessBodySchema.parse(response.json()).data as {
        doctor: { id: string };
      }
    ).doctor.id;

    const [doctor] = await sql<{ user_id: string | null }[]>`
      SELECT user_id FROM doctors WHERE id = ${doctorWithoutLoginId}::uuid
    `;
    expect(doctor?.user_id).toBeNull();
  });

  it('8. clinic admin can invite doctor login and link existing doctor_id', async () => {
    const inviteResponse = await app.inject({
      method: 'POST',
      url: '/v1/clinic/users/invite',
      headers: devAuthHeaders({
        userId: createdAdminUserId,
        clinicId: createdClinicId,
        role: 'clinic_admin',
      }),
      payload: {
        name: 'Dr. C06 No Login',
        email: 'dr-c06@example.com',
        phone: '+919888888804',
        role: 'doctor',
        doctor_id: doctorWithoutLoginId,
      },
    });

    expect(inviteResponse.statusCode).toBe(201);
    const inviteBody = apiSuccessBodySchema.parse(inviteResponse.json());
    doctorLoginUserId = (inviteBody.data as { user: { id: string } }).user.id;
    doctorMembershipId = (inviteBody.data as { membership: { id: string; doctor_id: string } })
      .membership.id;

    const [membership] = await sql<{ doctor_id: string; role: string }[]>`
      SELECT doctor_id, role FROM clinic_users WHERE id = ${doctorMembershipId}::uuid
    `;
    expect(membership?.role).toBe('doctor');
    expect(membership?.doctor_id).toBe(doctorWithoutLoginId);
  });

  it('9. disabled clinic_user cannot access clinic APIs', async () => {
    const disableResponse = await app.inject({
      method: 'POST',
      url: `/v1/clinic/users/${doctorMembershipId}/disable`,
      headers: devAuthHeaders({
        userId: createdAdminUserId,
        clinicId: createdClinicId,
        role: 'clinic_admin',
      }),
    });
    expect(disableResponse.statusCode).toBe(201);

    const forbiddenResponse = await app.inject({
      method: 'POST',
      url: `/v1/clinics/${createdClinicId}/doctors`,
      headers: devAuthHeaders({
        userId: doctorLoginUserId,
        clinicId: createdClinicId,
        role: 'doctor',
        doctorId: doctorWithoutLoginId,
      }),
      payload: { name: 'Should Fail' },
    });
    expect(forbiddenResponse.statusCode).toBe(403);
  });

  it('10. disabling doctor profile sets doctors.active=false', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/clinics/${createdClinicId}/doctors/${doctorWithoutLoginId}`,
      headers: devAuthHeaders({
        userId: createdAdminUserId,
        clinicId: createdClinicId,
        role: 'clinic_admin',
      }),
      payload: { active: false },
    });

    expect(response.statusCode).toBe(200);
    const [doctor] = await sql<{ active: boolean }[]>`
      SELECT active FROM doctors WHERE id = ${doctorWithoutLoginId}::uuid
    `;
    expect(doctor?.active).toBe(false);
  });

  it('11. agent enable fails if setup incomplete', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/v1/clinics/${createdClinicId}/settings`,
      headers: devAuthHeaders({
        userId: createdAdminUserId,
        clinicId: createdClinicId,
        role: 'clinic_admin',
      }),
      payload: { agent_enabled: true },
    });

    expect(response.statusCode).toBe(409);
    const body = apiErrorBodySchema.parse(response.json());
    expect(body.error.code).toBe('CLINIC_SETUP_INCOMPLETE');
  });

  it('12. requires admin-confirmed booking rules and an assigned number for the first deployment', async () => {
    const headers = devAuthHeaders({
      userId: SEED.CLINIC_ADMIN_ID,
      clinicId: SEED.CLINIC_ID,
      role: 'clinic_admin',
    });
    const provider = app.get(SarvamDeploymentProvider);
    const email = vi.spyOn(app.get(EmailService), 'sendNotificationEmail')
      .mockResolvedValue({ messageId: 'test-agent-number-email' });
    const settingsUrl = `/v1/clinics/${SEED.CLINIC_ID}/settings`;
    const enable = () => app.inject({
      method: 'PATCH', url: settingsUrl, headers, payload: { agent_enabled: true },
    });
    const blocked = await enable();
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({
      error: { code: 'CLINIC_SETUP_INCOMPLETE', details: { missing: ['booking_rules_confirmation'] } },
    });
    expect(provider.create).not.toHaveBeenCalled();

    const guideUrl = `/v1/clinics/${SEED.CLINIC_ID}/setup-guide`;
    const guide = await app.inject({ method: 'GET', url: guideUrl, headers });
    expect(guide.json()).toMatchObject({
      data: { setup_guide: { completed_once: false, booking_rules_confirmed: false } },
    });
    expect((await app.inject({ method: 'POST', url: guideUrl, headers })).statusCode).toBe(409);

    const [rule] = await sql<{
      id: string; slot_duration_minutes: number; capacity_per_slot: number; version: number;
    }[]>`
      SELECT id, slot_duration_minutes, capacity_per_slot, version
      FROM doctor_service_booking_rules
      WHERE clinic_id = ${SEED.CLINIC_ID}::uuid AND doctor_id = ${SEED.DOCTOR_PRIYA_ID}::uuid
      ORDER BY version DESC LIMIT 1
    `;
    expect(rule).toBeDefined();
    const confirmUrl = `/v1/clinics/${SEED.CLINIC_ID}/booking-rules/${rule!.id}/confirm`;
    const values = {
      slot_duration_minutes: rule!.slot_duration_minutes,
      capacity_per_slot: rule!.capacity_per_slot,
    };
    const doctorConfirmation = await app.inject({
      method: 'POST', url: confirmUrl, payload: values,
      headers: devAuthHeaders({
        userId: SEED.DOCTOR_PRIYA_USER_ID, clinicId: SEED.CLINIC_ID,
        role: 'doctor', doctorId: SEED.DOCTOR_PRIYA_ID,
      }),
    });
    expect(doctorConfirmation.statusCode).toBe(403);
    const confirmed = await app.inject({ method: 'POST', url: confirmUrl, payload: values, headers });
    expect(confirmed.statusCode).toBe(200);
    const [savedRule] = await sql<{ version: number }[]>`
      SELECT version FROM doctor_service_booking_rules WHERE id = ${rule!.id}::uuid
    `;
    expect(savedRule?.version).toBe(rule!.version);
    await waitForRequestWindow();
    const completed = await app.inject({ method: 'POST', url: guideUrl, headers });
    expect(completed.json()).toMatchObject({
      data: { setup_guide: { completed_once: true, booking_rules_confirmed: true } },
    });
    const noNumber = await enable();
    expect(noNumber.statusCode).toBe(409);
    expect(noNumber.json()).toMatchObject({ error: { details: { reason: 'agent_number_required' } } });

    const request = () => app.inject({
      method: 'POST', url: `${settingsUrl}/agent-number-request`, headers,
    });
    const pending = await request();
    expect(pending.statusCode).toBe(200);
    expect(pending.json()).toMatchObject({ data: { settings: {
      agent_phone_number: null,
      agent_number_required: true,
      agent_number_requested_at: expect.any(String),
    } } });
    await waitForRequestWindow();
    expect((await request()).statusCode).toBe(200);
    expect(email.mock.calls.filter(([input]) => input.to === 'vaidhyaaenterprise@gmail.com'))
      .toEqual([[expect.objectContaining({
        subject: 'New AI Voice Agent number requested',
        text: expect.stringContaining(SEED.CLINIC_ID),
      })]]);

    const phone = '+918064264948';
    const assignmentUrl = `/internal/platform/clinics/${SEED.CLINIC_ID}/agent-number`;
    const payload = { agent_phone_number: phone };
    expect((await app.inject({ method: 'PATCH', url: assignmentUrl, headers, payload })).statusCode)
      .toBe(403);
    const platformHeaders = devAuthHeaders({ userId: SEED.PLATFORM_ADMIN_ID, role: 'platform_admin' });
    const assigned = await app.inject({ method: 'PATCH', url: assignmentUrl, headers: platformHeaders, payload });
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json()).toMatchObject({ data: { agent_number: {
      agent_phone_number: phone, agent_number_required: false,
    } } });
    const taken = await app.inject({
      method: 'PATCH', url: `/internal/platform/clinics/${createdClinicId}/agent-number`,
      headers: platformHeaders, payload,
    });
    expect(taken.statusCode).toBe(409);
    await vi.waitFor(() => expect(email).toHaveBeenCalledWith(expect.objectContaining({
      to: 'admin@sri-murugan.local',
      subject: 'Your AI Voice Agent number is ready',
      text: expect.stringContaining(phone),
    })));

    const routed = await app.inject({
      method: 'GET',
      url: `/v1/api/tools/clinic-by-phone?clinic_phone=${encodeURIComponent(phone)}`,
      headers: { 'x-api-key': process.env.INTEGRATION_API_TOKEN! },
    });
    expect(routed.json()).toMatchObject({ found: true, clinicId: SEED.CLINIC_ID });

    const response = await enable();

    expect(response.statusCode).toBe(200);
    const body = apiSuccessBodySchema.parse(response.json());
    expect((body.data as { settings: { agent_enabled: boolean } }).settings.agent_enabled).toBe(
      true,
    );

    const [deployment] = await sql<{ deployment_id: string; state: string }[]>`
      SELECT deployment_id, state FROM clinic_agent_deployments WHERE clinic_id = ${SEED.CLINIC_ID}::uuid
    `;
    expect(deployment).toMatchObject({ deployment_id: 'c06-seed-deployment', state: 'active' });
    for (const enabled of [false, true, false]) {
      await waitForRequestWindow();
      const changed = await app.inject({
        method: 'PATCH',
        url: `/v1/clinics/${SEED.CLINIC_ID}/settings`,
        headers: devAuthHeaders({
          userId: SEED.CLINIC_ADMIN_ID,
          clinicId: SEED.CLINIC_ID,
          role: 'clinic_admin',
        }),
        payload: { agent_enabled: enabled },
      });
      expect(changed.statusCode).toBe(200);
    }
    expect(provider.create).toHaveBeenCalledTimes(1);
    expect(provider.create).toHaveBeenCalledWith(expect.objectContaining({ clinicPhone: phone }));
    expect(vi.mocked(provider.setStatus).mock.calls).toEqual([
      ['c06-seed-deployment', 'pause'],
      ['c06-seed-deployment', 'resume'],
      ['c06-seed-deployment', 'pause'],
    ]);
    const [paused] = await sql<{ deployment_id: string; state: string; agent_enabled: boolean }[]>`
      SELECT d.deployment_id, d.state, s.agent_enabled FROM clinic_agent_deployments d
      JOIN clinic_settings s ON s.clinic_id = d.clinic_id WHERE d.clinic_id = ${SEED.CLINIC_ID}::uuid
    `;
    expect(paused).toMatchObject({
      deployment_id: 'c06-seed-deployment',
      state: 'paused',
      agent_enabled: false,
    });
  });
});
