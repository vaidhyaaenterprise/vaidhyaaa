import { describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';
import type { AuthContext } from '@vaidya/shared';
import type { EmailService } from '../src/modules/email/email.service';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import {
  PortalMajorUpdateService,
  portalMajorUpdateSummary,
} from '../src/modules/notification/portal-major-update.service';

const clinicId = 'clinic-1';
const actorId = 'admin-1';
function member(
  id: string,
  options: {
    role?: string;
    email?: string | null;
    clinic?: string;
    memberActive?: boolean;
    userActive?: boolean;
    deletedAt?: Date | null;
    doctorId?: string | null;
  } = {},
) {
  return {
    membership: {
      id: `membership-${id}`,
      clinicId: options.clinic ?? clinicId,
      userId: id,
      role: options.role ?? 'clinic_admin',
      active: options.memberActive ?? true,
      deletedAt: options.deletedAt ?? null,
      doctorId: options.doctorId ?? null,
    },
    user: {
      id,
      name: `Name ${id}`,
      email: options.email === undefined ? `${id}@example.com` : options.email,
      active: options.userActive ?? true,
      username: 'never-use-this@example.com',
      phone: '9876543210',
      passwordHash: 'private-hash',
    },
  };
}
function setup(providerConfigured = true) {
  const listClinicUsers = vi.fn().mockResolvedValue([member(actorId)]);
  const findClinicById = vi.fn().mockResolvedValue([{ id: clinicId, name: 'Clinic One' }]);
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const service = new PortalMajorUpdateService(
    { db: {} } as DatabaseConnection,
    { providerConfigured } as EmailService,
    { enqueue } as unknown as NotificationOutboxService,
  );
  Object.defineProperty(service, 'repos', {
    value: { auth: { listClinicUsers }, clinics: { findClinicById } },
  });
  const auth: AuthContext = { userId: actorId, clinicId, clinicRole: 'clinic_admin' };
  const input = {
    auth,
    clinicId,
    requestId: 'request-1',
    controller: 'ClinicProfileController',
    handler: 'patchProfile',
  };
  return { service, input, listClinicUsers, findClinicById, enqueue };
}

describe('major portal update email recipients', () => {
  it('emails only active administrators in this clinic with valid actual email fields, deduplicating addresses', async () => {
    const h = setup();
    h.listClinicUsers.mockResolvedValue([
      member(actorId, { email: ' Manager@Example.com ' }),
      member('duplicate', { email: 'manager@example.com' }),
      member('second', { email: 'second@example.com' }),
      member('doctor', { role: 'doctor', email: 'doctor@example.com', doctorId: 'doctor-1' }),
      member('other-clinic', { clinic: 'clinic-2' }),
      member('paused', { memberActive: false }),
      member('disabled', { userActive: false }),
      member('deleted', { deletedAt: new Date() }),
      member('username-only', { email: null }),
      member('invalid', { email: 'invalid-address' }),
    ]);
    await h.service.enqueue(h.input);
    expect(h.listClinicUsers).toHaveBeenCalledWith(clinicId);
    expect(h.findClinicById).toHaveBeenCalledWith(clinicId);
    expect(h.enqueue.mock.calls.map(([event]) => event.recipientEmail)).toEqual([
      'manager@example.com',
      'second@example.com',
    ]);
    expect(h.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId,
        channel: 'email',
        recipientType: 'clinic_admin',
        eventType: 'portal.major_update',
        templateKey: 'portal.major_update',
        payload: {
          clinicName: 'Clinic One',
          actorName: `Name ${actorId}`,
          actorRole: 'clinic_admin',
          summary: 'Clinic details were updated.',
          occurredAt: expect.any(String),
        },
      }),
    );
    const serialized = JSON.stringify(h.enqueue.mock.calls);
    expect(serialized).not.toContain('private-hash');
    expect(serialized).not.toContain('9876543210');
    expect(serialized).not.toContain('never-use-this');
    expect(serialized).not.toContain('doctor@example.com');
  });

  it('notifies administrators about a doctor save without emailing the doctor', async () => {
    const h = setup();
    h.listClinicUsers.mockResolvedValue([
      member(actorId),
      member('doctor-user', { role: 'doctor', doctorId: 'doctor-1' }),
    ]);
    await h.service.enqueue({
      ...h.input,
      auth: { userId: 'doctor-user', clinicId, clinicRole: 'doctor', doctorId: 'doctor-1' },
      controller: 'ClinicClinicalController',
      handler: 'replaceDoctorSchedules',
    });
    expect(h.enqueue).toHaveBeenCalledOnce();
    expect(h.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientEmail: 'admin-1@example.com',
        payload: expect.objectContaining({
          actorName: 'Name doctor-user',
          actorRole: 'doctor',
          summary: 'Doctor working hours were updated.',
        }),
      }),
    );
  });

  it('skips all work when no real email provider is configured', async () => {
    const h = setup(false);
    await h.service.enqueue(h.input);
    expect(h.listClinicUsers).not.toHaveBeenCalled();
    expect(h.findClinicById).not.toHaveBeenCalled();
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    { clinicId: 'another-clinic' },
    { requestId: '' },
    { controller: 'AppointmentsController', handler: 'markVisited' },
    { controller: 'AuthController', handler: 'login' },
    { controller: 'ClinicClinicalController', handler: 'previewHours' },
  ])('skips invalid scope or non-major changes: %j', async (change) => {
    const h = setup();
    await h.service.enqueue({ ...h.input, ...change });
    expect(h.listClinicUsers).not.toHaveBeenCalled();
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('does not attribute platform-only users or mismatched actor memberships to a clinic role', async () => {
    const h = setup();
    await h.service.enqueue({
      ...h.input,
      auth: { userId: actorId, platformRole: 'support', clinicId },
    });
    expect(h.listClinicUsers).not.toHaveBeenCalled();
    h.listClinicUsers.mockResolvedValue([
      member(actorId, { role: 'doctor', doctorId: 'doctor-1' }),
    ]);
    await h.service.enqueue(h.input);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('does not use a doctor profile that differs from the authenticated doctor', async () => {
    const h = setup();
    h.listClinicUsers.mockResolvedValue([
      member(actorId),
      member('doctor-user', { role: 'doctor', doctorId: 'doctor-2' }),
    ]);
    await h.service.enqueue({
      ...h.input,
      auth: { userId: 'doctor-user', clinicId, clinicRole: 'doctor', doctorId: 'doctor-1' },
    });
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('skips an absent or mismatched clinic', async () => {
    const h = setup();
    h.findClinicById.mockResolvedValue([]);
    await h.service.enqueue(h.input);
    h.findClinicById.mockResolvedValue([{ id: 'other-clinic', name: 'Other' }]);
    await h.service.enqueue(h.input);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('attempts the remaining administrators when one recipient cannot be queued', async () => {
    const h = setup();
    h.listClinicUsers.mockResolvedValue([member(actorId), member('second')]);
    h.enqueue.mockRejectedValueOnce(new Error('Sensitive provider response'));
    await expect(h.service.enqueue(h.input)).rejects.toThrow('Clinic update email enqueue failed.');
    expect(h.enqueue).toHaveBeenCalledTimes(2);
    expect(h.enqueue.mock.calls[1]![0].recipientEmail).toBe('second@example.com');
  });

  it('uses stable per-recipient deduplication keys for retried requests and distinct keys for new requests or actions', async () => {
    const h = setup();
    h.listClinicUsers.mockResolvedValue([member(actorId), member('second')]);
    await h.service.enqueue(h.input);
    const firstKeys = h.enqueue.mock.calls.map(([event]) => event.deduplicationKey);
    h.enqueue.mockClear();
    await h.service.enqueue(h.input);
    expect(h.enqueue.mock.calls.map(([event]) => event.deduplicationKey)).toEqual(firstKeys);
    h.enqueue.mockClear();
    await h.service.enqueue({ ...h.input, requestId: 'request-2' });
    const secondKeys = h.enqueue.mock.calls.map(([event]) => event.deduplicationKey);
    expect(secondKeys.every((key) => !firstKeys.includes(key))).toBe(true);
    h.enqueue.mockClear();
    await h.service.enqueue({
      ...h.input,
      controller: 'DoctorsController',
      handler: 'createDoctor',
    });
    expect(
      h.enqueue.mock.calls.every(([event]) => !firstKeys.includes(event.deduplicationKey)),
    ).toBe(true);
    expect(new Set(firstKeys).size).toBe(2);
    expect(firstKeys).toEqual([
      expect.stringMatching(/^portal\.major_update:[a-f0-9]{64}$/),
      expect.stringMatching(/^portal\.major_update:[a-f0-9]{64}$/),
    ]);
  });
});

describe('major portal update whitelist', () => {
  it.each([
    ['ClinicProfileController', 'patchProfile'],
    ['ClinicSettingsController', 'patchSettings'],
    ['DoctorsController', 'createDoctor'],
    ['DoctorsController', 'updateDoctor'],
    ['DoctorsController', 'linkDoctorLogin'],
    ['ClinicUsersController', 'inviteUser'],
    ['ClinicUsersController', 'createLogin'],
    ['ClinicUsersController', 'updateLogin'],
    ['ClinicUsersController', 'revokeLogin'],
    ['ClinicUsersController', 'disableUser'],
    ['ClinicUsersController', 'enableUser'],
    ['ClinicClinicalController', 'replaceHours'],
    ['ClinicClinicalController', 'replaceAllDoctorSchedules'],
    ['ClinicClinicalController', 'replaceDoctorSchedules'],
    ['ClinicClinicalController', 'createHoliday'],
    ['ClinicClinicalController', 'patchHoliday'],
    ['ClinicClinicalController', 'patchBookingRule'],
    ['ClinicClinicalController', 'patchDoctorService'],
    ['ClinicClinicalController', 'createDoctorService'],
  ])('includes %s.%s', (controller, handler) => {
    expect(portalMajorUpdateSummary(controller!, handler!)).toEqual(expect.any(String));
  });

  it.each([
    ['ClinicClinicalController', 'previewHours'],
    ['ClinicClinicalController', 'previewHoliday'],
    ['ClinicClinicalController', 'previewBookingRuleChange'],
    ['ClinicClinicalController', 'searchPatientHistory'],
    ['KnowledgeController', 'patchKnowledgeEntry'],
    ['AppointmentsController', 'markVisited'],
    ['AuthController', 'login'],
    ['toString', 'valueOf'],
    ['DoctorsController', 'toString'],
  ])('excludes %s.%s', (controller, handler) => {
    expect(portalMajorUpdateSummary(controller!, handler!)).toBeNull();
  });
});
