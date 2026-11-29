import type { DatabaseConnection } from '@vaidya/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StaffNotificationService } from '../src/modules/patient-action/staff-notification.service';
import type { AppointmentWhatsAppService } from '../src/modules/notification/appointment-whatsapp.service';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';

const mocks = vi.hoisted(() => ({
  findClinicSettings: vi.fn(),
}));

vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: () => ({ clinics: { findClinicSettings: mocks.findClinicSettings } }),
}));

describe('staff appointment request notifications', () => {
  const notifyStaffActionRequest = vi.fn();
  const actionRequested = vi.fn();
  const kick = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findClinicSettings.mockResolvedValue([
      { pendingAppointmentNotificationChannel: 'dashboard', fallbackPhone: '9876543210' },
    ]);
    notifyStaffActionRequest.mockResolvedValue({ id: 'legacy-event' });
    actionRequested.mockResolvedValue(undefined);
  });

  function service() {
    return new StaffNotificationService(
      { db: {} } as DatabaseConnection,
      { notifyStaffActionRequest } as unknown as NotificationOutboxService,
      { actionRequested, kick } as unknown as AppointmentWhatsAppService,
    );
  }

  it.each(['reschedule', 'cancel'] as const)(
    'fans out a %s request through role notification policies',
    async (requestType) => {
      await service().notifyStaffActionRequest({
        clinicId: 'clinic-1',
        eventType: 'staff.action_request',
        templateKey: 'reschedule.request_submitted',
        deduplicationKey: `request:${requestType}`,
        payload: {
          appointment_id: 'appointment-1',
          action_request_id: 'request-1',
          request_type: requestType,
        },
      });

      expect(actionRequested).toHaveBeenCalledWith('clinic-1', 'appointment-1', {
        requestId: 'request-1',
        requestType,
      });
      expect(kick).toHaveBeenCalledOnce();
      expect(notifyStaffActionRequest).toHaveBeenCalledOnce();
    },
  );

  it('does not treat cancellation completion or incomplete payloads as an action request', async () => {
    await service().notifyStaffActionRequest({
      clinicId: 'clinic-1',
      eventType: 'appointment.cancelled',
      templateKey: 'cancel.completed',
      deduplicationKey: 'cancelled:appointment-1',
      payload: { appointment_id: 'appointment-1', request_type: 'cancel' },
    });

    expect(actionRequested).not.toHaveBeenCalled();
    expect(kick).not.toHaveBeenCalled();
    expect(notifyStaffActionRequest).toHaveBeenCalledOnce();
  });
});
