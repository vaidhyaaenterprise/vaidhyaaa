import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import type { ServiceRouterAdapter } from '@vaidya/shared';
import type { AppointmentStatusVerificationService } from '../src/modules/sarvam-tools/appointment-status-verification.service';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';
import type { SlotService } from '../src/modules/slots/slot.service';
import type { SlotHoldService } from '../src/modules/slots/slot-hold.service';
import type { BookingAppointmentService } from '../src/modules/booking/booking-appointment.service';
import type { KnowledgeSearchService } from '../src/modules/knowledge/knowledge-search.service';
import type { AppointmentLookupService } from '../src/modules/patient-action/appointment-lookup.service';
import type { StaffNotificationService } from '../src/modules/patient-action/staff-notification.service';

const date = '2026-11-02';
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-01T06:00:00Z'));
});
afterEach(() => vi.useRealTimers());
function slot(time: string, availableCount = 1, slotDate = date, endTime = time) {
  return {
    slot_id: `${slotDate}-${time}`,
    start_time: `${slotDate} ${time}:00`,
    end_time: `${slotDate} ${endTime}:00`,
    available_count: availableCount,
  };
}
// Deliberately unsorted; selection must not depend on database return order.
const slots = [
  slot('13:30'),
  slot('10:00'),
  slot('11:45'),
  slot('12:00'),
  slot('09:00'),
  slot('11:15'),
  slot('13:00'),
  slot('11:30'),
  slot('12:30'),
];

function setup(rows = slots) {
  const findAvailableSlots = vi.fn().mockResolvedValue(rows);
  const controller = new SarvamToolsController(
    { db: {} } as DatabaseConnection,
    { findAvailableSlots } as unknown as SlotService,
    {} as SlotHoldService,
    {} as BookingAppointmentService,
    {} as KnowledgeSearchService,
    {} as AppointmentLookupService,
    {} as StaffNotificationService,
    {} as ServiceRouterAdapter,
    {} as ApiEnv,
    {} as AppointmentStatusVerificationService,
  );
  const repos = {
    clinics: {
      findClinicById: vi.fn().mockResolvedValue([]),
      getClinicLocation: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]),
    },
    clinical: {
      listServices: vi
        .fn()
        .mockResolvedValue([
          { id: 'service-1', active: true, serviceName: 'Consultation', serviceKey: 'general' },
        ]),
      listActiveDoctorServices: vi.fn().mockResolvedValue([
        {
          doctorId: 'doctor-1',
          doctorName: 'Dr. Test',
          clinicServiceId: 'service-1',
          qualification: null,
        },
      ]),
    },
  } as unknown as Repositories;
  (controller as unknown as { repos: Repositories }).repos = repos;
  const check = (params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
    controller.checkSlots(
      {
        clinic_id: 'clinic-1',
        doctor_id: 'doctor-1',
        clinic_service_id: 'service-1',
        date,
        ...params,
      },
      { headers } as FastifyRequest,
    );
  return { controller, check, findAvailableSlots };
}

describe('Sarvam check-slots time bounds', () => {
  it('summarizes date-only availability as 24-hour windows with slot frequency', async () => {
    const rows = [
      slot('10:00', 1, date, '10:30'),
      slot('10:30', 1, date, '11:00'),
      slot('11:00', 1, date, '11:30'),
      slot('11:30', 1, date, '12:00'),
      slot('12:00', 1, date, '12:30'),
      slot('12:30', 1, date, '13:00'),
      slot('14:00', 1, date, '14:30'),
      slot('14:30', 1, date, '15:00'),
      slot('15:00', 1, date, '15:30'),
      slot('15:30', 1, date, '16:00'),
      slot('16:00', 1, date, '16:30'),
      slot('16:30', 1, date, '17:00'),
      slot('17:00', 1, date, '17:30'),
      slot('17:30', 1, date, '18:00'),
    ];

    expect(await setup(rows).check()).toMatchObject({
      success: true,
      timePreference: null,
      availabilityWindowsText: '10:00-13:00, 14:00-18:00',
      slotFrequencyMinutes: 30,
      slotFrequencyText: 'every 30 minutes',
      // Keep the existing scalar slot field for older Sarvam variable mappings.
      availableSlotsText: '10:00, 10:30, 11:00, 11:30',
    });
  });

  it('splits availability windows at a real gap without changing the slot frequency', async () => {
    expect(
      await setup([
        slot('10:00', 1, date, '10:30'),
        slot('10:30', 1, date, '11:00'),
        slot('11:30', 1, date, '12:00'),
        slot('12:00', 1, date, '12:30'),
      ]).check(),
    ).toMatchObject({
      availabilityWindowsText: '10:00-11:00, 11:30-12:30',
      slotFrequencyMinutes: 30,
      slotFrequencyText: 'every 30 minutes',
      availableSlotsText: '10:00, 10:30, 11:30, 12:00',
    });
  });

  it('returns an empty date summary when there is no available capacity', async () => {
    expect(
      await setup([
        slot('10:00', 0, date, '10:30'),
        slot('10:30', 1, '2026-11-03', '11:00'),
      ]).check(),
    ).toMatchObject({
      success: true,
      hasAvailability: false,
      availabilityStatus: 'no_slots',
      availabilityWindowsText: 'no slots',
      slotFrequencyMinutes: null,
      slotFrequencyText: '',
      availableSlotsText: 'no slots',
    });
  });

  it('returns nearby same-day slots when an exact requested time is unavailable', async () => {
    expect(
      await setup([
        slot('10:00', 1, date, '10:30'),
        slot('10:30', 1, date, '11:00'),
        slot('11:00', 1, date, '11:30'),
      ]).check({ time: '10:45' }),
    ).toMatchObject({
      success: true,
      availabilityStatus: 'same_day_alternative',
      requestedTime: '10:45',
      requestedTimeAvailable: false,
      nearbySlotsText: '10:00, 10:30, 11:00',
      availableSlotsText: '10:00, 10:30, 11:00',
    });
  });

  it('marks an exact requested time available without labelling it as a nearby alternative', async () => {
    expect(
      await setup([
        slot('10:00', 1, date, '10:30'),
        slot('10:30', 1, date, '11:00'),
        slot('11:00', 1, date, '11:30'),
      ]).check({ time: '10:30' }),
    ).toMatchObject({
      success: true,
      availabilityStatus: 'matched',
      requestedTime: '10:30',
      requestedTimeAvailable: true,
      nearbySlotsText: '',
      availableSlotsText: '10:30',
    });
  });

  it.each(['12', '12:00', '12 PM', '12:00 pm'])(
    'returns the latest three slots strictly before noon (%s)',
    async (beforeTime) => {
      const { check, findAvailableSlots } = setup();
      expect(await check({ before_time: beforeTime })).toMatchObject({
        success: true,
        date,
        doctorId: 'doctor-1',
        clinicServiceId: 'service-1',
        availableSlotsText: '11:15, 11:30, 11:45',
        error: '',
      });
      expect(findAvailableSlots).toHaveBeenCalledWith('clinic-1', 'doctor-1', 'service-1', date);
    },
  );

  it.each(['12', '12:00', '12:00 PM'])(
    'returns the earliest three slots at or after noon (%s)',
    async (afterTime) => {
      expect(await setup().check({ after_time: afterTime })).toMatchObject({
        success: true,
        availableSlotsText: '12:00, 12:30, 13:00',
      });
    },
  );

  it('reads before_time from underscored and hyphenated headers', async () => {
    for (const header of ['before_time', 'before-time']) {
      expect(await setup().check({}, { [header]: '12:00' })).toMatchObject({
        availableSlotsText: '11:15, 11:30, 11:45',
      });
    }
    expect(await setup().check({}, { 'after-time': '12:00' })).toMatchObject({
      availableSlotsText: '12:00, 12:30, 13:00',
    });
  });

  it('intersects both bounds and returns the first three matches', async () => {
    expect(await setup().check({ after_time: '11:15', before_time: '12:30' })).toMatchObject({
      availableSlotsText: '11:15, 11:30, 11:45',
    });
  });

  it('preserves date, time-preference and capacity filtering before taking the last three', async () => {
    const { check } = setup([
      ...slots,
      slot('16:00'),
      slot('16:15', 0),
      slot('16:30'),
      slot('16:45', 1, '2026-11-03'),
      slot('17:00'),
    ]);
    expect(await check({ before_time: '5 PM', time_preference: 'afternoon' })).toMatchObject({
      availableSlotsText: '13:30, 16:00, 16:30',
    });
  });

  it('returns fewer matches and explicitly labels same-day alternatives outside the bounds', async () => {
    const { check } = setup();
    expect(await check({ before_time: '10:30' })).toMatchObject({
      availableSlotsText: '09:00, 10:00',
    });
    expect(await check({ before_time: '9 AM' })).toMatchObject({
      success: true,
      availabilityStatus: 'same_day_alternative',
      matchesPreference: false,
      availableSlotsText: '09:00, 10:00, 11:15',
    });
    expect(await check({ after_time: '2 PM' })).toMatchObject({
      success: true,
      availabilityStatus: 'same_day_alternative',
      matchesPreference: false,
      availableSlotsText: '12:30, 13:00, 13:30',
    });
  });

  it('handles midnight and noon without confusing AM and PM', async () => {
    const { check } = setup([slot('00:00'), slot('00:30'), slot('01:00'), slot('12:00')]);
    expect(await check({ before_time: '12 AM' })).toMatchObject({
      availabilityStatus: 'same_day_alternative',
      availableSlotsText: '00:00, 00:30, 01:00',
    });
    expect(await check({ after_time: '12 AM' })).toMatchObject({
      availableSlotsText: '00:00, 00:30, 01:00',
    });
  });

  it.each(['25:00', '12:60', '13 PM', '00 AM', 'before twelve'])(
    'rejects invalid cutoffs (%s) instead of ignoring them',
    async (time) => {
      const { check, findAvailableSlots } = setup();
      expect(await check({ before_time: time })).toEqual({
        success: false,
        error: 'invalid_before_time',
      });
      expect(await check({ after_time: time })).toEqual({
        success: false,
        error: 'invalid_after_time',
      });
      expect(findAvailableSlots).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['12:00', '12:00'],
    ['13:00', '12:00'],
  ])('rejects an empty or reversed range (%s–%s)', async (after, before) => {
    expect(await setup().check({ after_time: after, before_time: before })).toEqual({
      success: false,
      error: 'invalid_time_range',
    });
  });

  it('accepts ISO-shaped slot starts and retains the existing four-slot default without time bounds', async () => {
    const { check } = setup(
      slots.map((row) => ({ ...row, start_time: row.start_time.replace(' ', 'T') })),
    );
    expect(await check({ before_time: '12:00' })).toMatchObject({
      availableSlotsText: '11:15, 11:30, 11:45',
    });
    expect(await check()).toMatchObject({
      availableSlotsText: '09:00, 10:00, 11:15, 11:30',
    });
  });

  it('returns only 24-hour times in text without a slots array', async () => {
    const { check } = setup([slot('23:30'), slot('12:00'), slot('00:00'), slot('09:00')]);
    const response = await check();
    expect(response).toMatchObject({
      success: true,
      availabilityStatus: 'matched',
      excludedDoctorIdsText: '',
      hasAvailability: true,
      matchesPreference: true,
      suggestAnotherDate: false,
      doctorSelection: 'requested',
      doctorName: 'Dr. Test',
      doctorId: 'doctor-1',
      clinicServiceId: 'service-1',
      date,
      dateDisplay: 'Monday, November 2',
      timePreference: null,
      availableSlotsText: '00:00, 09:00, 12:00, 23:30',
      error: '',
    });
    expect(response).not.toHaveProperty('slots');
    expect(await check({ after_time: '23:00' })).toMatchObject({
      availableSlotsText: '23:30',
    });
    expect(await check({ time_preference: 'evening', before_time: '18:00' })).toMatchObject({
      availabilityStatus: 'same_day_alternative',
      availableSlotsText: '09:00, 12:00, 23:30',
    });
  });
});
