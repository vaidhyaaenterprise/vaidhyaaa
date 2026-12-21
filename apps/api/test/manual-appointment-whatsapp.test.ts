import { randomUUID } from 'node:crypto';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { addDays, dayOfWeekMon1, formatDateInTimezone } from '@vaidya/db';
import { ADAPTER_TOKENS, apiSuccessBodySchema, type QueueService } from '@vaidya/shared';

import { EvolutionMessagingProvider } from '../src/common/adapters/evolution-messaging.provider';
import { renderWhatsAppMessage } from '../src/common/adapters/whatsapp-message-templates';
import { slotHour } from '../src/modules/booking/booking-field-extractor';
import { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import { SlotGenerationService } from '../src/modules/slots/slot-generation.service';
import { SlotService } from '../src/modules/slots/slot.service';

import { prepareTestDatabase } from './db-setup';
import { createTestApp } from './test-app';
import { devAuthHeaders, SEED } from './test-constants';

const TIMEZONE = 'Asia/Kolkata';

describe('Manual appointment WhatsApp notifications', () => {
  let app: NestFastifyApplication;
  let sql: postgres.Sql;
  let bookingDate: string;

  beforeAll(async () => {
    const databaseUrl =
      process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/vaidya_test';
    vi.stubEnv('DATABASE_URL', databaseUrl);
    vi.stubEnv('QUEUE_MODE', 'inline');
    vi.stubEnv('REDIS_URL', undefined);
    vi.stubEnv('EVOLUTION_ENABLED', 'true');
    vi.stubEnv('EVOLUTION_API_URL', 'https://provider.example.test');
    vi.stubEnv('EVOLUTION_API_KEY', 'test-fixture-credential');
    vi.stubEnv('EVOLUTION_INSTANCE', 'isolated-test');
    vi.spyOn(EvolutionMessagingProvider.prototype, 'sendWhatsApp').mockImplementation(async () => ({
      providerMessageId: `fixture-${randomUUID()}`,
    }));

    await prepareTestDatabase();
    app = await createTestApp();
    sql = postgres(databaseUrl, { max: 5 });

    await app.get(SlotGenerationService).generateSlots({
      clinicId: SEED.CLINIC_ID,
      doctorId: SEED.DOCTOR_KUMAR_ID,
      clinicServiceId: SEED.ORTHO_SERVICE_ID,
    });
    const today = formatDateInTimezone(new Date(), TIMEZONE);
    const tomorrow = addDays(today, 1, TIMEZONE);
    bookingDate = dayOfWeekMon1(tomorrow, TIMEZONE) === 7 ? addDays(today, 2, TIMEZONE) : tomorrow;
  });

  afterAll(async () => {
    await app?.close();
    await sql?.end({ timeout: 5 });
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('delivers a manual booking confirmation and edited time while outbox recovery is busy', async () => {
    const outbox = app.get(NotificationOutboxService);
    const previousEvent = await outbox.enqueue(
      {
        clinicId: SEED.CLINIC_ID,
        eventType: 'appointment.confirmed',
        recipientType: 'clinic_admin',
        channel: 'dashboard',
        templateKey: 'notification.generic',
        payload: {},
      },
      { deferQueue: true },
    );
    const previousEventId = previousEvent!.id;

    const queue = app.get<QueueService>(ADAPTER_TOKENS.QueueService);
    const originalEnqueue = queue.enqueue.bind(queue);
    let releaseRecovery!: () => void;
    const recoveryPaused = new Promise<void>((resolve) => {
      releaseRecovery = resolve;
    });
    const enqueue = vi.spyOn(queue, 'enqueue').mockImplementation(async (job) => {
      if (job.payload.notification_event_id === previousEventId) await recoveryPaused;
      return originalEnqueue(job);
    });
    const recovery = outbox.recoverPending();

    try {
      await vi.waitFor(() =>
        expect(enqueue).toHaveBeenCalledWith(
          expect.objectContaining({
            payload: expect.objectContaining({ notification_event_id: previousEventId }),
          }),
        ),
      );
      const patientPhone = '9333333360';
      const adminHeaders = devAuthHeaders({
        userId: SEED.CLINIC_ADMIN_ID,
        clinicId: SEED.CLINIC_ID,
        role: 'clinic_admin',
      });
      const response = await app.inject({
        method: 'POST',
        url: `/v1/clinics/${SEED.CLINIC_ID}/appointments`,
        headers: adminHeaders,
        payload: {
          patient_name: 'Manual Booking Patient',
          patient_phone: patientPhone,
          patient_age: 32,
          doctor_id: SEED.DOCTOR_KUMAR_ID,
          clinic_service_id: SEED.ORTHO_SERVICE_ID,
          reason_for_visit: 'Consultation',
          appointment_start: `${bookingDate}T08:00:00Z`,
          appointment_end: `${bookingDate}T08:30:00Z`,
          override_reason: 'Manual booking outside generated slots',
          status: 'confirmed',
        },
      });
      expect(response.statusCode, response.body).toBe(201);
      const { appointment } = apiSuccessBodySchema.parse(response.json()).data as {
        appointment: { id: string; status: string };
      };
      expect(appointment.status).toBe('confirmed');

      await vi.waitFor(async () => {
        const events = await sql`
          SELECT recipient_phone, status, template_key
          FROM notification_events
          WHERE clinic_id = ${SEED.CLINIC_ID}
            AND recipient_type = 'patient'
            AND channel = 'whatsapp'
            AND payload_json->>'appointment_id' = ${appointment.id}
        `;
        expect([...events]).toEqual([
          {
            recipient_phone: `91${patientPhone}`,
            status: 'sent',
            template_key: 'whatsapp.confirmed.patient',
          },
        ]);
      });
      const patientSends = vi
        .mocked(EvolutionMessagingProvider.prototype.sendWhatsApp)
        .mock.calls.filter(([input]) => input.recipient === `91${patientPhone}`);
      expect(patientSends).toEqual([
        [
          expect.objectContaining({
            templateKey: 'whatsapp.confirmed.patient',
            payload: expect.objectContaining({
              appointment_id: appointment.id,
              patient_name: 'Manual Booking Patient',
              booking_status: 'confirmed',
            }),
          }),
        ],
      ]);

      const slotService = app.get(SlotService);
      const slots = await slotService.findAvailableSlots(
        SEED.CLINIC_ID,
        SEED.DOCTOR_KUMAR_ID,
        SEED.ORTHO_SERVICE_ID,
        bookingDate,
      );
      const newSlot = slots.find((slot) => slotHour(slot.start_time) >= 17)!;
      const moved = await app.inject({
        method: 'PATCH',
        url: `/v1/clinics/${SEED.CLINIC_ID}/appointments/${appointment.id}/reschedule`,
        headers: adminHeaders,
        payload: { new_slot_id: newSlot.slot_id },
      });
      expect(moved.statusCode, moved.body).toBe(200);
      expect(apiSuccessBodySchema.parse(moved.json()).data).toMatchObject({
        appointment: {
          id: appointment.id,
          status: 'confirmed',
          appointmentStart: newSlot.start_time,
        },
      });

      await vi.waitFor(async () => {
        const events = await sql`
          SELECT status, payload_json->>'appointment_start' AS appointment_start
          FROM notification_events
          WHERE clinic_id = ${SEED.CLINIC_ID}
            AND recipient_type = 'patient'
            AND event_type = 'appointment.rescheduled'
            AND payload_json->>'appointment_id' = ${appointment.id}
        `;
        expect([...events]).toEqual([{ status: 'sent', appointment_start: newSlot.start_time }]);
      });
      const rescheduleSends = vi
        .mocked(EvolutionMessagingProvider.prototype.sendWhatsApp)
        .mock.calls.map(([input]) => input)
        .filter(
          (input) =>
            input.recipient === `91${patientPhone}` &&
            input.templateKey === 'whatsapp.reschedule.patient',
        );
      expect(rescheduleSends).toHaveLength(1);
      const [message] = rescheduleSends;
      const date = bookingDate.split('-').reverse().join('/');
      expect(renderWhatsAppMessage(message!.templateKey, message!.payload)).toContain(
        `has been rescheduled to ${date} at ${newSlot.start_time.slice(11, 16)}`,
      );
    } finally {
      releaseRecovery();
      try {
        await recovery;
        await vi.waitFor(async () => {
          const [event] = await sql`
            SELECT status FROM notification_events WHERE id = ${previousEventId}
          `;
          expect(event?.status).toBe('sent');
        });
      } finally {
        enqueue.mockRestore();
      }
    }
  });
});
