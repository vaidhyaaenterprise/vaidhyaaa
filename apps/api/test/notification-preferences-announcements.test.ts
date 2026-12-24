import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX, type DatabaseConnection } from '@vaidya/db';
import type { AuthContext } from '@vaidya/shared';
import { NotificationPreferencesService } from '../src/modules/notification/notification-preferences.service';
import { NotificationPreferencesController } from '../src/modules/notification/notification-preferences.controller';
import { AppAnnouncementsService } from '../src/modules/notification/app-announcements.service';

const clinicId = '00000000-0000-4000-8000-000000000001';
const auth: AuthContext = { userId: 'user-1', clinicId, clinicRole: 'clinic_admin' };
function preferences() {
  const membership = {
    userId: auth.userId,
    clinicId,
    role: 'clinic_admin',
    active: true,
    deletedAt: null,
    doctorId: null,
  };
  const user = { id: auth.userId, phone: '9876543210', phoneVerifiedAt: null as Date | null, active: true };
  const repos = {
    auth: {
      findClinicMembership: vi.fn().mockResolvedValue([membership]),
      findUserById: vi.fn().mockResolvedValue([user]),
    },
    whatsappNotifications: {
      getUserPreferences: vi.fn().mockResolvedValue({ majorUpdatesOptIn: false }),
      setUserMajorUpdatesOptIn: vi.fn().mockResolvedValue({ majorUpdatesOptIn: true }),
      getAppointmentNotificationPolicies: vi
        .fn()
        .mockResolvedValue(DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX),
      setAppointmentNotificationPolicies: vi
        .fn()
        .mockResolvedValue(DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX),
    },
  };
  const service = new NotificationPreferencesService({ db: {} } as DatabaseConnection);
  Object.defineProperty(service, 'repos', { value: repos });
  return { service, repos, membership, user };
}

describe('personal WhatsApp app update preferences', () => {
  it('reports app updates disabled even for previously opted-in accounts and rejects new opt-ins', async () => {
    const h = preferences();
    h.repos.whatsappNotifications.getUserPreferences.mockResolvedValue({ majorUpdatesOptIn: true });
    await expect(h.service.get(clinicId, auth)).resolves.toEqual({
      major_updates_opt_in: false,
      whatsapp_phone: '9876543210',
      whatsapp_phone_verified: false,
    });
    await expect(h.service.update(clinicId, auth, true)).rejects.toThrow(
      'WhatsApp app updates are currently disabled.',
    );
    expect(h.repos.whatsappNotifications.setUserMajorUpdatesOptIn).not.toHaveBeenCalled();
  });

  it('shows the verified administrator account phone in Settings', async () => {
    const h = preferences();
    h.user.phoneVerifiedAt = new Date();
    await expect(h.service.get(clinicId, auth)).resolves.toMatchObject({
      whatsapp_phone: '9876543210',
      whatsapp_phone_verified: true,
    });
  });

  it('rejects another clinic and non-portal roles before reading or editing preferences', async () => {
    const h = preferences();
    await expect(h.service.update('other-clinic', auth, true)).rejects.toThrow(
      'Only your own clinic',
    );
    await expect(
      h.service.get(clinicId, { ...auth, clinicRole: 'staff' } as unknown as AuthContext),
    ).rejects.toThrow('Only your own clinic');
    expect(h.repos.auth.findClinicMembership).not.toHaveBeenCalled();
    expect(h.repos.whatsappNotifications.setUserMajorUpdatesOptIn).not.toHaveBeenCalled();
  });

  it.each([
    'inactive-membership',
    'deleted-membership',
    'inactive-user',
    'wrong-role',
    'wrong-doctor',
  ])('rejects an invalid current membership: %s', async (reason) => {
    const h = preferences();
    const actor: AuthContext =
      reason === 'wrong-doctor' ? { ...auth, clinicRole: 'doctor', doctorId: 'doctor-1' } : auth;
    if (reason === 'inactive-membership') h.membership.active = false;
    if (reason === 'deleted-membership')
      h.repos.auth.findClinicMembership.mockResolvedValue([
        { ...h.membership, deletedAt: new Date() },
      ]);
    if (reason === 'inactive-user') h.user.active = false;
    if (reason === 'wrong-role') h.membership.role = 'doctor';
    if (reason === 'wrong-doctor')
      h.repos.auth.findClinicMembership.mockResolvedValue([
        { ...h.membership, role: 'doctor', doctorId: 'doctor-2' },
      ]);
    await expect(h.service.update(clinicId, actor, true)).rejects.toThrow(
      'An active clinic membership is required',
    );
    expect(h.repos.whatsappNotifications.setUserMajorUpdatesOptIn).not.toHaveBeenCalled();
  });

  it('keeps opting out available without an account phone', async () => {
    const h = preferences();
    h.user.phone = '';
    await expect(h.service.update(clinicId, auth, true)).rejects.toThrow(
      'WhatsApp app updates are currently disabled.',
    );
    expect(h.repos.whatsappNotifications.setUserMajorUpdatesOptIn).not.toHaveBeenCalled();
    h.repos.whatsappNotifications.setUserMajorUpdatesOptIn.mockResolvedValue({
      majorUpdatesOptIn: false,
    });
    await expect(h.service.update(clinicId, auth, false)).resolves.toMatchObject({
      major_updates_opt_in: false,
    });
  });

  it('does not claim a preference was saved if membership is revoked during the write', async () => {
    const h = preferences();
    h.repos.whatsappNotifications.setUserMajorUpdatesOptIn.mockResolvedValue(null);
    await expect(h.service.update(clinicId, auth, false)).rejects.toThrow(
      'An active clinic membership is required',
    );
  });
});

describe('clinic appointment WhatsApp notification policy', () => {
  it('returns the complete default matrix and saves only the requested role/event values', async () => {
    const h = preferences();
    await expect(h.service.getAppointmentPreferences(clinicId, auth)).resolves.toEqual({
      appointment_notifications: DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
    });
    const patch = {
      pending_appointment: { clinic_admin: true },
      visited_appointment: { doctor: true },
    };
    await expect(h.service.updateAppointmentPreferences(clinicId, auth, patch)).resolves.toEqual({
      appointment_notifications: DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
    });
    expect(h.repos.whatsappNotifications.setAppointmentNotificationPolicies).toHaveBeenCalledWith(
      clinicId,
      auth.userId,
      patch,
    );
  });

  it('does not let a doctor or another clinic read or change the clinic-wide matrix', async () => {
    const h = preferences();
    await expect(
      h.service.getAppointmentPreferences(clinicId, {
        ...auth,
        clinicRole: 'doctor',
        doctorId: 'doctor-1',
      }),
    ).rejects.toThrow('Only clinic administrators');
    await expect(
      h.service.updateAppointmentPreferences('other-clinic', auth, {
        confirmed_appointment: { doctor: false },
      }),
    ).rejects.toThrow('Only your own clinic');
    expect(h.repos.whatsappNotifications.getAppointmentNotificationPolicies).not.toHaveBeenCalled();
    expect(h.repos.whatsappNotifications.setAppointmentNotificationPolicies).not.toHaveBeenCalled();
  });

  it('accepts a strict partial matrix and rejects empty or unknown settings at the controller', async () => {
    const service = {
      updateAppointmentPreferences: vi.fn().mockResolvedValue({ appointment_notifications: {} }),
    };
    const controller = new NotificationPreferencesController(
      service as unknown as NotificationPreferencesService,
    );
    const request = { authContext: auth } as never;
    await controller.updateAppointmentPreferences(
      clinicId,
      { appointment_notifications: { confirmed_appointment: { doctor: false } } },
      request,
    );
    expect(service.updateAppointmentPreferences).toHaveBeenCalledWith(clinicId, auth, {
      confirmed_appointment: { doctor: false },
    });
    expect(() =>
      controller.updateAppointmentPreferences(clinicId, { appointment_notifications: {} }, request),
    ).toThrow('Choose at least one');
    expect(() =>
      controller.updateAppointmentPreferences(
        clinicId,
        { appointment_notifications: { confirmed_appointment: { patient: true } } },
        request,
      ),
    ).toThrow('Choose at least one');
  });
});

describe('disabled WhatsApp app announcements', () => {
  const platform: AuthContext = { userId: 'platform-1', platformRole: 'platform_admin' };
  const body = {
    category: 'app_release',
    title: 'App update',
    message: 'A new version is available.',
  };
  function setup() {
    const repository = {
      createAnnouncement: vi.fn(),
      listAnnouncements: vi.fn().mockResolvedValue([]),
    };
    const service = new AppAnnouncementsService({ db: {} } as DatabaseConnection);
    Object.defineProperty(service, 'repos', { value: { whatsappNotifications: repository } });
    return { service, repository };
  }
  it('still requires platform admin access for historical records and publication requests', async () => {
    const h = setup();
    await expect(h.service.publish(auth, body)).rejects.toThrow('Platform admin');
    await expect(h.service.list(auth)).rejects.toThrow('Platform admin');
    expect(h.repository.createAnnouncement).not.toHaveBeenCalled();
  });
  it('rejects publication without saving an announcement or claiming delivery', async () => {
    const h = setup();
    await expect(h.service.publish(platform, body)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'WhatsApp app updates are currently disabled.',
    });
    expect(h.repository.createAnnouncement).not.toHaveBeenCalled();
  });
  it('retains read access to announcement history for platform administrators', async () => {
    const h = setup();
    await expect(h.service.list(platform)).resolves.toEqual({ announcements: [] });
    expect(h.repository.listAnnouncements).toHaveBeenCalledWith(30);
  });
});
