import { Inject, Injectable } from '@nestjs/common';
import { AppError, type DashboardAppointmentsResponse } from '@vaidya/shared';

import {
  appointmentRequests,
  createRepositories,
  DatabaseService,
  formatDateInTimezone,
  type Repositories,
} from '@vaidya/db';
import type { DatabaseConnection } from '@vaidya/db';

import { DATABASE_CONNECTION } from '../database/database.module';
import { SlotService } from '../slots/slot.service';
import { SlotGenerationService } from '../slots/slot-generation.service';

export type AppointmentListItem = {
  id: string;
  patient_name: string;
  patient_phone: string | null;
  patient_age: number | null;
  patient_gender: string | null;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  appointment_start: string;
  appointment_end: string;
  reason_for_visit: string;
  visit_type: 'new' | 'follow_up';
  routing_source: string | null;
  source: 'agent' | 'manual';
  status: string;
  created_at: string;
  has_history: boolean;
  visit_reason?: string | null;
  examination_notes?: string | null;
  diagnosis?: string | null;
  advice?: string | null;
};

export type AppointmentActionRequestItem = {
  id: string;
  appointment_id: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  appointment_start: string;
  appointment_end: string;
  requested_appointment_start: string | null;
  requested_appointment_end: string | null;
  requested_date: string | null;
  requested_time_preference: string | null;
  requested_new_slot_id: string | null;
  reason: string | null;
  action_type: 'cancel' | 'reschedule';
  status: string;
};

export type AppointmentAvailableSlotItem = {
  slot_id: string;
  doctor_id: string;
  clinic_service_id: string;
  appointment_start: string;
  appointment_end: string;
  available_count: number;
};

export type AppointmentActivityItem = {
  id: string;
  appointment_id: string;
  patient_name: string;
  patient_phone: string | null;
  doctor_id: string;
  doctor_name: string;
  clinic_service_id: string;
  service_name: string;
  reason_for_visit: string;
  action_type: 'reschedule' | 'cancel';
  occurred_at: string;
  previous_appointment_start: string | null;
  previous_appointment_end: string | null;
  appointment_start: string;
  appointment_end: string;
};

export type DoctorAnalyticsItem = {
  stats: {
    confirmed_this_month: number;
    new_confirmed_this_month: number;
    follow_up_confirmed_this_month: number;
    visited_this_month: number;
    average_confirmed_per_day: number;
  };
  trends: {
    confirmed: DoctorAnalyticsTrendSet;
    visited: DoctorAnalyticsTrendSet;
  };
  top_conditions: Array<{ condition: string; count: number }>;
  age_groups: Array<{ label: string; count: number }>;
  monthly_summary: Array<DoctorAnalyticsTrendItem & { average_per_day: number }>;
};

export type ClinicAnalyticsItem = {
  analytics: DoctorAnalyticsItem;
  doctors: Array<{ id: string; name: string; active: boolean }>;
  filters: {
    doctor_id: string | null;
    from: string;
    to: string;
    timezone: string;
    defaulted_to_current_month: boolean;
  };
};

export type DoctorAnalyticsTrendSet = {
  daily: DoctorAnalyticsTrendItem[];
  weekly: DoctorAnalyticsTrendItem[];
  monthly: DoctorAnalyticsTrendItem[];
};

export type DoctorAnalyticsTrendItem = {
  period_start: string;
  label: string;
  total: number;
  new_patients: number;
  follow_ups: number;
};

type AnalyticsRepositoryResult = Awaited<
  ReturnType<Repositories['appointmentLifecycle']['getDoctorAnalytics']>
>;

function presentAnalytics(analytics: AnalyticsRepositoryResult): DoctorAnalyticsItem {
  const mapPoint = (point: (typeof analytics.trends.confirmed.daily)[number]) => ({
    period_start: point.periodStart,
    label: point.label,
    total: point.total,
    new_patients: point.newPatients,
    follow_ups: point.followUps,
  });

  return {
    stats: {
      confirmed_this_month: analytics.stats.confirmedThisMonth,
      new_confirmed_this_month: analytics.stats.newConfirmedThisMonth,
      follow_up_confirmed_this_month: analytics.stats.followUpConfirmedThisMonth,
      visited_this_month: analytics.stats.visitedThisMonth,
      average_confirmed_per_day: analytics.stats.averageConfirmedPerDay,
    },
    trends: {
      confirmed: {
        daily: analytics.trends.confirmed.daily.map(mapPoint),
        weekly: analytics.trends.confirmed.weekly.map(mapPoint),
        monthly: analytics.trends.confirmed.monthly.map(mapPoint),
      },
      visited: {
        daily: analytics.trends.visited.daily.map(mapPoint),
        weekly: analytics.trends.visited.weekly.map(mapPoint),
        monthly: analytics.trends.visited.monthly.map(mapPoint),
      },
    },
    top_conditions: analytics.topConditions,
    age_groups: analytics.ageGroups,
    monthly_summary: analytics.monthlySummary.map((point) => ({
      ...mapPoint(point),
      average_per_day: point.averagePerDay,
    })),
  };
}

function validCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function calendarDayNumber(value: string): number {
  return Math.floor(new Date(`${value}T00:00:00Z`).getTime() / 86_400_000);
}

function currentMonthRange(today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return {
    from: `${today.slice(0, 7)}-01`,
    to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

function monthlyHistoryRange(
  from: string,
  to: string,
  defaultedToCurrentMonth: boolean,
): { from: string; to: string } {
  const toYear = Number(to.slice(0, 4));
  const toMonthIndex = Number(to.slice(5, 7)) - 1;
  const sixMonthStart = new Date(Date.UTC(toYear, toMonthIndex - 5, 1)).toISOString().slice(0, 10);
  const requestedStart = defaultedToCurrentMonth ? sixMonthStart : from;

  return {
    from: requestedStart < sixMonthStart ? sixMonthStart : requestedStart,
    to,
  };
}

function readJsonString(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const candidate = (value as Record<string, unknown>)[key];
  return typeof candidate === 'string' ? candidate : null;
}

function slotDatePart(value: string): string {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) {
    return match[1] ?? '';
  }
  return value.split(/[T\s]/)[0] ?? '';
}

@Injectable()
export class AppointmentsService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(SlotService) private readonly slotService: SlotService,
    @Inject(SlotGenerationService)
    private readonly slotGenerationService: SlotGenerationService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  getAppointment(clinicId: string, appointmentId: string) {
    return this.dbService.getClinicScopedRecordOrThrow<typeof appointmentRequests.$inferSelect>(
      appointmentRequests,
      clinicId,
      appointmentId,
      'APPOINTMENT_NOT_FOUND',
    );
  }

  async listAppointments(input: {
    clinicId: string;
    doctorId?: string | null;
    status?: string[];
    date?: string;
  }): Promise<AppointmentListItem[]> {
    if (input.date !== undefined) {
      const parsed = new Date(`${input.date}T00:00:00Z`);
      if (
        typeof input.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
        input.date.startsWith('0000') ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== input.date
      ) {
        throw new AppError(
          'VALIDATION_ERROR',
          'date must be a valid calendar date in YYYY-MM-DD format.',
        );
      }
    }
    // Catch up before reading, including when a scheduled run was delayed.
    await this.repos.appointmentLifecycle.markPastConfirmedNoShows(input.clinicId);
    const rows = await this.repos.appointmentLifecycle.listAppointmentsForClinic({
      clinicId: input.clinicId,
      ...(input.doctorId ? { doctorId: input.doctorId } : {}),
      ...(input.status?.length ? { statuses: input.status } : {}),
      ...(input.date ? { date: input.date } : {}),
    });

    const visitedAppointmentIds = rows
      .filter((row) => row.status === 'visited')
      .map((row) => row.id);
    const [doctors, services, visits] = await Promise.all([
      this.repos.clinical.listDoctors(input.clinicId),
      this.repos.clinical.listServices(input.clinicId),
      this.repos.patients.listVisitsByAppointmentIds(input.clinicId, visitedAppointmentIds),
    ]);
    const doctorMap = new Map(doctors.map((doctor) => [doctor.id, doctor.name]));
    const serviceMap = new Map(services.map((service) => [service.id, service.serviceName]));
    const visitByAppointmentId = new Map<string, (typeof visits)[number]>();
    for (const visit of visits) {
      const appointmentRequestId = visit.appointmentRequestId;
      if (!appointmentRequestId || visitByAppointmentId.has(appointmentRequestId)) {
        continue;
      }
      visitByAppointmentId.set(appointmentRequestId, visit);
    }

    return rows.map((row: (typeof rows)[number]) => {
      const visit = visitByAppointmentId.get(row.id);

      return {
        id: row.id,
        patient_name: row.patientName,
        patient_phone: row.patientPhone,
        patient_age: row.patientAge ?? null,
        patient_gender: row.patientGender ?? null,
        doctor_id: row.doctorId,
        doctor_name: doctorMap.get(row.doctorId) ?? 'Doctor',
        clinic_service_id: row.clinicServiceId,
        service_name: serviceMap.get(row.clinicServiceId) ?? 'Service',
        appointment_start: row.appointmentStart,
        appointment_end: row.appointmentEnd,
        reason_for_visit: row.reasonForVisit,
        visit_type: row.isFollowup ? ('follow_up' as const) : ('new' as const),
        routing_source: row.routingSource,
        source: row.createdByUserId ? ('manual' as const) : ('agent' as const),
        status: row.status,
        created_at: row.createdAt.toISOString(),
        has_history: row.hasHistory ?? false,
        ...(visit ? { visit_reason: visit.reasonForVisit } : {}),
        ...(visit?.examinationNotes !== undefined
          ? { examination_notes: visit.examinationNotes }
          : {}),
        ...(visit?.diagnosis !== undefined ? { diagnosis: visit.diagnosis } : {}),
        ...(visit?.advice !== undefined ? { advice: visit.advice } : {}),
      };
    });
  }

  async getDashboardAppointments(input: {
    clinicId: string;
    doctorId?: string;
  }): Promise<DashboardAppointmentsResponse> {
    // Preserve the appointment list's catch-up before reading current statuses.
    await this.repos.appointmentLifecycle.markPastConfirmedNoShows(input.clinicId);
    const dashboard = await this.repos.appointmentLifecycle.getDashboardAppointments({
      ...input,
      now: new Date(),
    });

    return {
      clinic_date: dashboard.clinicDate,
      has_appointments: dashboard.hasAppointments,
      appointments: dashboard.appointments.map((appointment) => ({
        id: appointment.id,
        patient_name: appointment.patientName,
        patient_phone: appointment.patientPhone,
        doctor_id: appointment.doctorId,
        doctor_name: appointment.doctorName ?? 'Doctor',
        service_name: appointment.serviceName ?? 'Service',
        appointment_start: appointment.appointmentStart,
        reason_for_visit: appointment.reasonForVisit,
        status: appointment.status,
        created_at: appointment.createdAt.toISOString(),
      })),
    };
  }

  async getDoctorAnalytics(input: {
    clinicId: string;
    doctorId: string;
  }): Promise<DoctorAnalyticsItem> {
    await this.repos.appointmentLifecycle.markPastConfirmedNoShows(input.clinicId);
    const analytics = await this.repos.appointmentLifecycle.getDoctorAnalytics(
      input.clinicId,
      input.doctorId,
    );
    return presentAnalytics(analytics);
  }

  async getClinicAnalytics(input: {
    clinicId: string;
    doctorId?: string;
    from?: string;
    to?: string;
  }): Promise<ClinicAnalyticsItem> {
    if ((input.from && !input.to) || (!input.from && input.to)) {
      throw new AppError('VALIDATION_ERROR', 'From and To dates must be selected together.');
    }
    if (input.from && !validCalendarDate(input.from)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'from must be a valid calendar date in YYYY-MM-DD format.',
      );
    }
    if (input.to && !validCalendarDate(input.to)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'to must be a valid calendar date in YYYY-MM-DD format.',
      );
    }
    if (input.from && input.to) {
      const rangeDays = calendarDayNumber(input.to) - calendarDayNumber(input.from) + 1;
      if (rangeDays < 1) {
        throw new AppError('VALIDATION_ERROR', 'From date must be on or before To date.');
      }
      if (rangeDays > 366) {
        throw new AppError('VALIDATION_ERROR', 'Analytics date range cannot exceed 366 days.');
      }
    }

    const [[clinic], doctors] = await Promise.all([
      this.repos.clinics.findClinicById(input.clinicId),
      this.repos.clinical.listDoctors(input.clinicId),
    ]);
    if (!clinic) {
      throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
    }
    if (input.doctorId && !doctors.some((doctor) => doctor.id === input.doctorId)) {
      throw new AppError('NOT_FOUND', 'Selected doctor was not found in this clinic.');
    }

    const defaultedToCurrentMonth = !input.from && !input.to;
    const defaultRange = currentMonthRange(formatDateInTimezone(new Date(), clinic.timezone));
    const fromDate = input.from ?? defaultRange.from;
    const toDate = input.to ?? defaultRange.to;
    const monthlyRange = monthlyHistoryRange(fromDate, toDate, defaultedToCurrentMonth);

    await this.repos.appointmentLifecycle.markPastConfirmedNoShows(input.clinicId);
    const analytics = await this.repos.appointmentLifecycle.getClinicAnalytics({
      clinicId: input.clinicId,
      ...(input.doctorId ? { doctorId: input.doctorId } : {}),
      fromDate,
      toDate,
      monthlyFromDate: monthlyRange.from,
      monthlyToDate: monthlyRange.to,
    });

    return {
      analytics: presentAnalytics(analytics),
      doctors: doctors
        .map((doctor) => ({ id: doctor.id, name: doctor.name, active: doctor.active }))
        .sort(
          (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
        ),
      filters: {
        doctor_id: input.doctorId ?? null,
        from: fromDate,
        to: toDate,
        timezone: clinic.timezone,
        defaulted_to_current_month: defaultedToCurrentMonth,
      },
    };
  }

  async listActionRequests(
    clinicId: string,
    includeMissedReschedules = false,
  ): Promise<AppointmentActionRequestItem[]> {
    const actionRows = await this.repos.appointmentLifecycle.listPendingActionRequests(
      clinicId,
      includeMissedReschedules,
    );
    const appointmentIds = [...new Set(actionRows.map((action) => action.appointmentId))];
    const [doctors, services, appointments] = await Promise.all([
      this.repos.clinical.listDoctors(clinicId),
      this.repos.clinical.listServices(clinicId),
      this.repos.appointmentLifecycle.findAppointmentsByIds(clinicId, appointmentIds),
    ]);
    const doctorMap = new Map(doctors.map((doctor) => [doctor.id, doctor.name]));
    const serviceMap = new Map(services.map((service) => [service.id, service.serviceName]));
    const appointmentById = new Map(
      appointments.map((appointment) => [appointment.id, appointment]),
    );

    const results: AppointmentActionRequestItem[] = [];
    for (const action of actionRows) {
      const appointment = appointmentById.get(action.appointmentId);
      if (!appointment) {
        continue;
      }
      const hasMatchingRequestedSlot =
        action.requestType === 'reschedule' &&
        action.requestedNewSlotId !== null &&
        action.requestedSlotClinicId === clinicId &&
        action.requestedSlotDoctorId === appointment.doctorId &&
        action.requestedSlotClinicServiceId === appointment.clinicServiceId;
      results.push({
        id: action.id,
        appointment_id: action.appointmentId,
        patient_name: appointment.patientName,
        doctor_id: appointment.doctorId,
        doctor_name: doctorMap.get(appointment.doctorId) ?? 'Doctor',
        clinic_service_id: appointment.clinicServiceId,
        service_name: serviceMap.get(appointment.clinicServiceId) ?? 'Service',
        appointment_start: appointment.appointmentStart,
        appointment_end: appointment.appointmentEnd,
        requested_appointment_start: hasMatchingRequestedSlot
          ? (action.requestedAppointmentStart ?? null)
          : null,
        requested_appointment_end: hasMatchingRequestedSlot
          ? (action.requestedAppointmentEnd ?? null)
          : null,
        requested_date: action.requestedNewDate,
        requested_time_preference: action.requestedNewTimePreference,
        requested_new_slot_id: action.requestedNewSlotId,
        reason: action.reason,
        action_type: action.requestType as 'cancel' | 'reschedule',
        status: action.status,
      });
    }
    return results;
  }

  async listAppointmentActivities(clinicId: string): Promise<AppointmentActivityItem[]> {
    const rows =
      await this.repos.appointmentLifecycle.listClinicAdminAppointmentActivities(clinicId);

    return rows.map((row) => ({
      id: row.id,
      appointment_id: row.appointmentId,
      patient_name: row.patientName,
      patient_phone: row.patientPhone,
      doctor_id: row.doctorId,
      doctor_name: row.doctorName,
      clinic_service_id: row.clinicServiceId,
      service_name: row.serviceName,
      reason_for_visit: row.reasonForVisit,
      action_type: row.eventType === 'appointment.rescheduled' ? 'reschedule' : 'cancel',
      occurred_at: row.occurredAt.toISOString(),
      previous_appointment_start: readJsonString(row.oldValuesJson, 'appointment_start'),
      previous_appointment_end: readJsonString(row.oldValuesJson, 'appointment_end'),
      appointment_start: row.appointmentStart,
      appointment_end: row.appointmentEnd,
    }));
  }

  async listAvailableSlots(input: {
    clinicId: string;
    doctorId: string;
    clinicServiceId: string;
    date: string;
  }): Promise<AppointmentAvailableSlotItem[]> {
    const mapSlotsForDate = (slots: Awaited<ReturnType<SlotService['listProposableSlots']>>) =>
      slots
        .filter((slot) => slotDatePart(slot.start_time) === input.date)
        .sort((left, right) => left.start_time.localeCompare(right.start_time))
        .map((slot) => ({
          slot_id: slot.slot_id,
          doctor_id: slot.doctor_id,
          clinic_service_id: slot.clinic_service_id,
          appointment_start: slot.start_time,
          appointment_end: slot.end_time,
          available_count: slot.available_count,
        }));

    let slots = await this.slotService.listProposableSlots(
      input.clinicId,
      input.doctorId,
      input.clinicServiceId,
      input.date,
    );

    let rows = mapSlotsForDate(slots);
    const hasStaleSlots = await this.repos.slots.hasStaleOpenSlotsForDate(
      input.clinicId,
      input.doctorId,
      input.clinicServiceId,
      input.date,
    );
    if (rows.length === 0 || hasStaleSlots) {
      const [timezoneRow] = await this.repos.slots.findClinicTimezone(input.clinicId);
      const clinicToday = formatDateInTimezone(new Date(), timezoneRow?.timezone ?? 'Asia/Kolkata');

      if (input.date >= clinicToday) {
        const existingSlotsForDate = await this.repos.slots.listAvailableOpenSlots(
          input.clinicId,
          input.doctorId,
          input.clinicServiceId,
          input.date,
        );

        // A fully booked valid day must not be regenerated to create capacity.
        // Repair missing dates and unoccupied rows left by an older configuration.
        if (existingSlotsForDate.length === 0 || hasStaleSlots) {
          try {
            await this.slotGenerationService.generateSlots({
              clinicId: input.clinicId,
              doctorId: input.doctorId,
              clinicServiceId: input.clinicServiceId,
              date: input.date,
            });
            slots = await this.slotService.listProposableSlots(
              input.clinicId,
              input.doctorId,
              input.clinicServiceId,
              input.date,
            );
            rows = mapSlotsForDate(slots);
          } catch (error) {
            if (error instanceof AppError) throw error;
            throw new AppError(
              'SLOT_UPDATE_FAILED',
              'Appointment slots could not be refreshed. Retry the slot update in Clinic setup → Booking rules.',
            );
          }
        }
      }
    }

    return rows;
  }
}
