import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardAppointmentRow, DashboardAppointmentsResponse } from '@vaidya/shared';

import { HomePageContent } from '@/components/pages/HomePageContent';
import {
  cancelAppointment,
  confirmAppointment,
  createManualAppointment,
  fetchAvailableAppointmentSlots,
  fetchDashboardAppointments,
} from '@/lib/api/appointments';
import {
  completeCallbackRequest,
  fetchCallbackRequests,
  fetchDoctorServices,
  fetchDoctors,
  fetchHolidays,
  fetchServices,
  searchPatientHistory,
  type CallbackRequestApiRow,
} from '@/lib/api/clinic-clinical';
import {
  fetchClinicProfile,
  fetchClinicSettings,
  patchClinicSettings,
  subscribeClinicSettings,
} from '@/lib/api/clinic-settings';
import { ApiRequestError } from '@/lib/api/client';
import { getClinicDate } from '@/lib/home-dashboard';
import { useClinicSetupStatus } from '@/hooks/useClinicSetupStatus';
import { computeClinicSetupProgress } from '@/lib/clinic-setup-status';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';

const emptySetup = computeClinicSetupProgress(
  { doctors: [], services: [], mappings: [], hours: [], schedules: [], rules: [] },
  '2026-11-26',
);
const completedSetup = {
  ...emptySetup,
  complete: true,
  guidanceComplete: true,
  completedCount: 4,
  steps: emptySetup.steps.map((step) => ({ ...step, complete: true })),
};
const refreshSetup = vi.fn();
vi.mock('@/hooks/useClinicSetupStatus', () => ({ useClinicSetupStatus: vi.fn() }));

const DOCTOR_ID = '00000000-0000-0000-0000-000000000201';
const SERVICE_ID = '00000000-0000-0000-0000-000000000301';

const authContext = vi.hoisted(() => ({
  effectiveRole: 'admin' as 'admin' | 'doctor',
  clinicRole: {
    clinic_id: '00000000-0000-0000-0000-000000000001',
    role: 'clinic_admin' as 'clinic_admin' | 'doctor',
    doctor_id: null as string | null,
    active: true,
  },
}));

const clinicProfileContext = vi.hoisted(() => ({
  clinicId: '00000000-0000-0000-0000-000000000001' as string | null,
  profile: {
    name: 'Test Clinic',
    clinic_unique_number: 100001,
    primary_phone: null,
    address_line1: null,
    address_line2: null,
    city: null,
    state: null,
    postal_code: null,
    country: 'India',
    timezone: 'Asia/Kolkata',
  } as Record<string, unknown> | null,
  status: 'ready' as 'idle' | 'loading' | 'ready' | 'error',
  refresh: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: 'authenticated',
    me: {
      user: {
        id: '00000000-0000-0000-0000-000000000102',
        name: 'Clinic Admin',
        email: 'admin@sri-murugan.local',
        phone: null,
        platform_role: null,
        active: true,
      },
      clinics: [
        {
          clinic_id: CLINIC_ID,
          role: 'clinic_admin',
          doctor_id: null,
          active: true,
        },
      ],
    },
    effectiveRole: authContext.effectiveRole,
    clinicRole: authContext.clinicRole,
    error: null,
    errorCode: null,
    refresh: async () => {},
  }),
}));

vi.mock('@/components/clinic/ClinicProfileProvider', () => ({
  useClinicProfile: () => clinicProfileContext,
}));

vi.mock('@/lib/api/appointments', () => ({
  fetchDashboardAppointments: vi.fn(),
  fetchAvailableAppointmentSlots: vi.fn(),
  confirmAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  createManualAppointment: vi.fn(),
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  completeCallbackRequest: vi.fn(),
  fetchCallbackRequests: vi.fn(),
  fetchDoctorServices: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchHolidays: vi.fn(),
  fetchServices: vi.fn(),
  searchPatientHistory: vi.fn(),
}));

vi.mock('@/lib/api/clinic-settings', () => ({
  fetchClinicSettings: vi.fn(),
  fetchClinicProfile: vi.fn(),
  patchClinicSettings: vi.fn(),
  requestClinicAgentNumber: vi.fn(),
  subscribeClinicSettings: vi.fn(() => () => undefined),
}));

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days));
  return shifted.toISOString().slice(0, 10);
}

function formatTestDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function appointmentRow(
  id: string,
  patientName: string,
  date: string,
  time: string,
  status: string,
  createdAt = `${date}T03:30:00.000Z`,
): DashboardAppointmentRow {
  return {
    id,
    patient_name: patientName,
    patient_phone: '+919876543210',
    doctor_id: DOCTOR_ID,
    doctor_name: 'Dr. Test',
    service_name: 'General Consultation',
    created_at: createdAt,
    appointment_start: `${date} ${time}:00`,
    reason_for_visit: 'Checkup',
    status,
  };
}

function dashboardResponse(
  appointments: DashboardAppointmentRow[] = [],
  clinicDate = getClinicDate(new Date(), 'Asia/Kolkata'),
): DashboardAppointmentsResponse {
  return {
    clinic_date: clinicDate,
    has_appointments: appointments.length > 0,
    appointments,
  };
}

function callbackRow(
  id: string,
  patientName: string,
  createdAt: string,
  overrides: Partial<CallbackRequestApiRow> = {},
): CallbackRequestApiRow {
  return {
    id,
    patient_name: patientName,
    patient_phone: '9876543210',
    reason: 'Please explain the treatment cost.',
    status: 'pending',
    source_session_id: null,
    source_call_id: null,
    created_at: createdAt,
    updated_at: createdAt,
    ...overrides,
  };
}

function clinicDateInstant(date: string, time = '09:00'): string {
  return new Date(`${date}T${time}:00+05:30`).toISOString();
}

const mockedFetchDashboardAppointments = vi.mocked(fetchDashboardAppointments);
const mockedFetchAvailableAppointmentSlots = vi.mocked(fetchAvailableAppointmentSlots);
const mockedConfirmAppointment = vi.mocked(confirmAppointment);
const mockedCancelAppointment = vi.mocked(cancelAppointment);
const mockedCreateManualAppointment = vi.mocked(createManualAppointment);
const mockedFetchCallbackRequests = vi.mocked(fetchCallbackRequests);
const mockedCompleteCallbackRequest = vi.mocked(completeCallbackRequest);
const mockedFetchDoctorServices = vi.mocked(fetchDoctorServices);
const mockedFetchDoctors = vi.mocked(fetchDoctors);
const mockedFetchHolidays = vi.mocked(fetchHolidays);
const mockedFetchServices = vi.mocked(fetchServices);
const mockedSearchPatientHistory = vi.mocked(searchPatientHistory);
const mockedFetchClinicSettings = vi.mocked(fetchClinicSettings);
const mockedFetchClinicProfile = vi.mocked(fetchClinicProfile);

beforeEach(() => {
  vi.mocked(subscribeClinicSettings)
    .mockReset()
    .mockImplementation(() => () => undefined);
  refreshSetup.mockReset();
  vi.mocked(useClinicSetupStatus).mockReturnValue({
    status: 'ready',
    data: completedSetup,
    error: null,
    refresh: refreshSetup,
  });
  authContext.effectiveRole = 'admin';
  authContext.clinicRole = {
    clinic_id: CLINIC_ID,
    role: 'clinic_admin',
    doctor_id: null,
    active: true,
  };
  clinicProfileContext.clinicId = CLINIC_ID;
  clinicProfileContext.profile = {
    name: 'Test Clinic',
    clinic_unique_number: 100001,
    primary_phone: null,
    address_line1: null,
    address_line2: null,
    city: null,
    state: null,
    postal_code: null,
    country: 'India',
    timezone: 'Asia/Kolkata',
  };
  clinicProfileContext.status = 'ready';
  clinicProfileContext.refresh.mockReset();
  clinicProfileContext.updateProfile.mockReset();
  mockedFetchDashboardAppointments.mockReset().mockImplementation(async () => dashboardResponse());
  mockedFetchAvailableAppointmentSlots.mockReset().mockResolvedValue([]);
  mockedConfirmAppointment.mockReset().mockResolvedValue({ appointment: {} });
  mockedCancelAppointment.mockReset().mockResolvedValue({ appointment: {} });
  mockedCreateManualAppointment.mockReset().mockResolvedValue({});
  mockedFetchCallbackRequests.mockReset().mockResolvedValue([]);
  mockedCompleteCallbackRequest.mockReset().mockImplementation(async (_clinicId, callbackId) =>
    callbackRow(callbackId, 'Completed Caller', new Date().toISOString(), {
      status: 'completed',
    }),
  );
  mockedFetchDoctors.mockReset().mockResolvedValue([
    {
      id: DOCTOR_ID,
      name: 'Dr. Test',
      qualification: 'MD',
      user_id: null,
      active: true,
    },
  ]);
  mockedFetchServices.mockReset().mockResolvedValue([
    {
      id: SERVICE_ID,
      service_name: 'General Consultation',
      service_key: 'general_consultation',
      active: true,
    },
  ]);
  mockedFetchDoctorServices.mockReset().mockResolvedValue([
    {
      id: '00000000-0000-0000-0000-000000000401',
      doctor_id: DOCTOR_ID,
      clinic_service_id: SERVICE_ID,
      consultation_fee_amount: '500.00',
      active: true,
    },
  ]);
  mockedFetchHolidays.mockReset().mockResolvedValue([]);
  mockedSearchPatientHistory.mockReset().mockResolvedValue([]);
  mockedFetchClinicSettings.mockReset().mockResolvedValue({
    clinic_id: '00000000-0000-0000-0000-000000000001',
    agent_enabled: false,
    answering_mode: 'always_on',
    fallback_phone: '+919876543210',
    overflow_after_rings: null,
    booking_mode: 'pending_confirmation',
    max_concurrent_calls: 3,
    recording_retention_days: 10,
    transcript_retention_days: 30,
    notify_staff_on_pending_appointment: true,
    pending_appointment_notification_channel: null,
    allow_doctor_service_edit: false,
    allow_patient_auto_cancel: false,
  });
  mockedFetchClinicProfile.mockReset().mockResolvedValue({
    name: 'Test Clinic',
    clinic_unique_number: 100001,
    primary_phone: null,
    address_line1: null,
    address_line2: null,
    city: null,
    state: null,
    postal_code: null,
    country: 'India',
    timezone: 'Asia/Kolkata',
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HomePage dashboard', () => {
  it('keeps the header switch and dashboard status synchronized after an acknowledged change', async () => {
    const listeners = new Set<Parameters<typeof subscribeClinicSettings>[0]>();
    vi.mocked(subscribeClinicSettings).mockImplementation((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    });
    const saved = await mockedFetchClinicSettings(CLINIC_ID);
    render(<HomePageContent />);
    await screen.findByText('Agent: inactive');
    expect(await screen.findByRole('button', { name: 'Request agent number' })).toBeEnabled();
    act(() => {
      for (const listener of listeners) listener(CLINIC_ID, { ...saved, agent_enabled: true });
    });
    expect(screen.getByText('Agent: active')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'AI Voice Agent' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('renders the portal home heading and agent toggle for admin', async () => {
    render(<HomePageContent />);

    expect(screen.getByRole('heading', { name: /^home$/i })).toBeInTheDocument();
    expect(await screen.findByLabelText('AI Voice Agent status')).toBeInTheDocument();
    expect(await screen.findByText('Vaidhyaa dashboard for Clinic Admin')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Missed actions' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Today's summary" })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Session' })).not.toBeInTheDocument();
    expect(mockedFetchClinicProfile).not.toHaveBeenCalled();
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    expect(mockedFetchServices).not.toHaveBeenCalled();
    expect(mockedFetchDoctorServices).not.toHaveBeenCalled();
  });

  it('opens the shared manual-booking modal and creates a slot-backed appointment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T04:00:00Z'));
    const appointmentDate = '2026-12-11';
    const appointmentStart = `${appointmentDate}T09:00:00Z`;
    const appointmentEnd = `${appointmentDate}T09:30:00Z`;
    let resolveCreateAppointment: (value: unknown) => void = () => {};
    const createAppointmentRequest = new Promise<unknown>((resolve) => {
      resolveCreateAppointment = resolve;
    });
    mockedCreateManualAppointment.mockReturnValue(createAppointmentRequest);
    mockedFetchAvailableAppointmentSlots.mockResolvedValue([
      {
        slot_id: '00000000-0000-0000-0000-000000000501',
        doctor_id: DOCTOR_ID,
        clinic_service_id: SERVICE_ID,
        appointment_start: appointmentStart,
        appointment_end: appointmentEnd,
        available_count: 1,
      },
    ]);

    render(<HomePageContent />);

    await screen.findByText('Vaidhyaa dashboard for Clinic Admin');
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    expect(mockedFetchServices).not.toHaveBeenCalled();
    expect(mockedFetchDoctorServices).not.toHaveBeenCalled();
    const manualBookingButton = screen.getByRole('button', { name: 'Add manual booking' });
    expect(manualBookingButton).toBeEnabled();
    await act(async () => {
      fireEvent.click(manualBookingButton);
    });

    const dialog = await screen.findByRole('dialog', { name: 'New manual appointment' });
    const patientNameInput = await within(dialog).findByPlaceholderText('Enter patient name');
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(1);
    expect(mockedFetchDoctors).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal), 'manual-booking');
    expect(mockedFetchServices).toHaveBeenCalledTimes(1);
    expect(mockedFetchDoctorServices).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      const [doctorSelect, serviceSelect] = within(dialog).getAllByRole('combobox');
      expect(doctorSelect).toHaveValue(DOCTOR_ID);
      expect(serviceSelect).toHaveValue(SERVICE_ID);
    });
    fireEvent.change(patientNameInput, {
      target: { value: 'New Patient' },
    });
    const phoneInput = within(dialog).getByRole('textbox', { name: 'Patient phone *' });
    expect(phoneInput).toHaveAttribute('maxlength', '10');
    expect(phoneInput).toHaveAttribute('minlength', '10');
    fireEvent.change(phoneInput, { target: { value: '87784367gh' } });
    expect(phoneInput).toHaveValue('');
    fireEvent.change(phoneInput, {
      target: { value: '9876543210' },
    });
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. 38'), {
      target: { value: '38' },
    });
    fireEvent.change(within(dialog).getByPlaceholderText('Describe the reason for visit'), {
      target: { value: 'Routine checkup' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Select date/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select 11/12/2026' }));
    expect(within(dialog).getByRole('button', { name: '11/12/2026' })).toBeInTheDocument();
    expect(phoneInput).toHaveValue('9876543210');

    await waitFor(
      () => {
        expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledWith(
          CLINIC_ID,
          {
            doctor_id: DOCTOR_ID,
            clinic_service_id: SERVICE_ID,
            date: appointmentDate,
          },
          expect.any(AbortSignal),
        );
      },
      { timeout: 3_000 },
    );

    const createButton = within(dialog).getByRole('button', { name: 'Create appointment' });
    await waitFor(() => expect(createButton).toBeEnabled());
    fireEvent.click(createButton);

    await waitFor(() => {
      expect(mockedCreateManualAppointment).toHaveBeenCalledWith(CLINIC_ID, {
        patient_name: 'New Patient',
        patient_phone: '9876543210',
        patient_age: 38,
        slot_id: '00000000-0000-0000-0000-000000000501',
        doctor_id: DOCTOR_ID,
        clinic_service_id: SERVICE_ID,
        reason_for_visit: 'Routine checkup',
        appointment_start: appointmentStart,
        appointment_end: appointmentEnd,
        is_followup: false,
        status: 'confirmed',
      });
    });
    expect(within(dialog).getByRole('button', { name: 'Creating appointment…' })).toBeDisabled();
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Creating appointment…' }));
    expect(mockedCreateManualAppointment).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreateAppointment({});
      await createAppointmentRequest;
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'New manual appointment' }),
      ).not.toBeInTheDocument();
    });
    expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(2);

    fireEvent.click(manualBookingButton);
    const reopenedDialog = await screen.findByRole('dialog', { name: 'New manual appointment' });
    expect(await within(reopenedDialog).findByPlaceholderText('Enter patient name')).toBeVisible();
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(1);
    expect(mockedFetchServices).toHaveBeenCalledTimes(1);
    expect(mockedFetchDoctorServices).toHaveBeenCalledTimes(1);
    fireEvent.click(within(reopenedDialog).getByRole('button', { name: 'Cancel' }));
  });

  it('shows only clinic-today data in current cards and moves older pending requests to missed actions', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const yesterday = shiftDate(today, -1);
    const tomorrow = shiftDate(today, 1);
    const saved = await mockedFetchClinicSettings(CLINIC_ID);
    mockedFetchClinicSettings.mockResolvedValue({
      ...saved,
      agent_usage: {
        date: today,
        reset_at: new Date(`${tomorrow}T00:00:00+05:30`).toISOString(),
        plan_name: 'Pro',
        included_voice_minutes: 60,
        used_voice_seconds: 180,
        call_count: 3,
        synced_at: new Date().toISOString(),
      },
    });
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow('today-pending', 'Today Pending', today, '09:30', 'pending_confirmation'),
        appointmentRow('today-confirmed', 'Today Confirmed', today, '10:00', 'confirmed'),
        appointmentRow('past-pending', 'Past Pending', yesterday, '11:00', 'pending_confirmation'),
        appointmentRow('past-confirmed', 'Past Confirmed', yesterday, '12:00', 'confirmed'),
        appointmentRow('future-pending', 'Future Pending', tomorrow, '09:00', 'pending_confirmation'),
        appointmentRow('today-cancelled', 'Today Cancelled', today, '08:00', 'cancelled'),
      ]),
    );

    render(<HomePageContent />);

    const needsAction = await screen.findByRole('region', { name: 'Needs your action' });
    const todaySummary = screen.getByRole('region', { name: "Today's summary" });
    const missedActions = screen.getByRole('region', { name: 'Missed actions' });
    const nextAppointments = screen.getByRole('region', { name: 'Next appointments' });

    expect(within(needsAction).getByText('Today Pending')).toBeInTheDocument();
    expect(within(needsAction).queryByText('Past Pending')).not.toBeInTheDocument();

    expect(within(missedActions).getByText('Past Pending')).toBeInTheDocument();
    expect(within(missedActions).getByRole('list')).toBeInTheDocument();
    expect(within(missedActions).getByText('General Consultation — Checkup')).toBeInTheDocument();
    expect(within(missedActions).getByText('Missed confirmation')).toBeInTheDocument();
    expect(
      within(missedActions).queryByRole('button', {
        name: 'Confirm appointment for Past Pending',
      }),
    ).not.toBeInTheDocument();
    expect(
      within(missedActions).queryByRole('button', {
        name: 'Cancel appointment for Past Pending',
      }),
    ).not.toBeInTheDocument();

    expect(within(nextAppointments).getByText('Today Pending')).toBeInTheDocument();
    expect(within(nextAppointments).getByText('Today Confirmed')).toBeInTheDocument();
    expect(within(nextAppointments).queryByText('Past Pending')).not.toBeInTheDocument();
    expect(within(nextAppointments).queryByText('Past Confirmed')).not.toBeInTheDocument();
    expect(screen.queryByText('Future Pending')).not.toBeInTheDocument();
    expect(screen.queryByText('Today Cancelled')).not.toBeInTheDocument();
    expect(within(todaySummary).getByText('Total calls')).toBeInTheDocument();
    expect(within(todaySummary).getByText('3')).toBeInTheDocument();
    expect(within(todaySummary).getByText('Pending confirmations')).toBeInTheDocument();
    expect(within(todaySummary).getByText('1')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Session' })).not.toBeInTheDocument();

    const topCardGrid = needsAction.parentElement;
    expect(topCardGrid?.children[0]).toBe(needsAction);
    expect(topCardGrid?.children[1]).toBe(todaySummary);
    expect(topCardGrid?.children[2]).toBe(nextAppointments);
    expect(missedActions.parentElement).not.toBe(topCardGrid);

    expect(mockedFetchDashboardAppointments).toHaveBeenCalledWith(
      CLINIC_ID,
      expect.any(AbortSignal),
    );
  });

  it("keeps non-cancelled appointments booked today available in Today's summary", async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const yesterday = shiftDate(today, -1);
    const tomorrow = shiftDate(today, 1);
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow(
          'booked-later',
          'Booked Later',
          tomorrow,
          '10:30',
          'confirmed',
          `${today}T06:00:00.000Z`,
        ),
        appointmentRow(
          'booked-earlier',
          'Booked Earlier',
          today,
          '09:30',
          'pending_confirmation',
          `${today}T04:00:00.000Z`,
        ),
        appointmentRow(
          'booked-visited',
          'Booked Visited',
          yesterday,
          '08:30',
          'visited',
          `${today}T05:00:00.000Z`,
        ),
        appointmentRow(
          'booked-yesterday',
          'Booked Yesterday',
          today,
          '11:00',
          'confirmed',
          `${yesterday}T04:00:00.000Z`,
        ),
        appointmentRow(
          'cancelled-today',
          'Cancelled Today',
          today,
          '12:00',
          'cancelled',
          `${today}T07:00:00.000Z`,
        ),
      ]),
    );

    render(<HomePageContent />);

    const summary = await screen.findByRole('region', { name: "Today's summary" });
    fireEvent.click(within(summary).getByText('Appointments booked today'));
    const bookedToday = within(within(summary).getByRole('list'));
    expect(bookedToday.getByText('Booked Later')).toBeInTheDocument();
    expect(bookedToday.getByText('Booked Earlier')).toBeInTheDocument();
    expect(bookedToday.getByText('Booked Visited')).toBeInTheDocument();
    expect(bookedToday.queryByText('Booked Yesterday')).not.toBeInTheDocument();
    expect(bookedToday.queryByText('Cancelled Today')).not.toBeInTheDocument();
    expect(bookedToday.getByText('Visited')).toBeInTheDocument();
    expect(bookedToday.getByText('Booked Later').closest('li')).toHaveTextContent(
      `Appointment: ${formatTestDate(tomorrow)} at 10:30 AM`,
    );

    const names = bookedToday.getAllByRole('listitem').map((item) => item.textContent);
    expect(names[0]).toContain('Booked Later');
    expect(names[1]).toContain('Booked Visited');
    expect(names[2]).toContain('Booked Earlier');
    expect(screen.queryByRole('region', { name: "Today's action" })).not.toBeInTheDocument();
  });

  it('does not call admin-only settings or appointment actions for a doctor session', async () => {
    authContext.effectiveRole = 'doctor';
    authContext.clinicRole = {
      clinic_id: CLINIC_ID,
      role: 'doctor',
      doctor_id: DOCTOR_ID,
      active: true,
    };
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow('doctor-pending', 'Doctor Pending', today, '09:30', 'pending_confirmation'),
      ]),
    );

    render(<HomePageContent />);

    await screen.findByText('Your clinic day at a glance');
    expect(mockedFetchClinicSettings).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Confirm appointment for Doctor Pending' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Cancel appointment for Doctor Pending' }),
    ).not.toBeInTheDocument();
    expect(mockedConfirmAppointment).not.toHaveBeenCalled();
    expect(mockedCancelAppointment).not.toHaveBeenCalled();
    expect(mockedFetchCallbackRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Callback requests' })).not.toBeInTheDocument();
  });

  it('does not classify appointments when the clinic timezone cannot be loaded', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow(
          'unclassified',
          'Must Not Be Classified',
          today,
          '09:30',
          'pending_confirmation',
        ),
      ]),
    );
    clinicProfileContext.profile = null;
    clinicProfileContext.status = 'error';

    render(<HomePageContent />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load the clinic timezone for this dashboard.',
    );
    expect(screen.queryByText('Must Not Be Classified')).not.toBeInTheDocument();
    expect(mockedFetchClinicProfile).not.toHaveBeenCalled();
  });

  it('refreshes the scoped appointments when the clinic enters a new day', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-20T18:29:30.000Z'));
    const firstDate = '2026-12-20';
    const nextDate = '2026-12-21';
    const previousDay = appointmentRow(
      'prior',
      'Prior day patient',
      firstDate,
      '09:00',
      'pending_confirmation',
    );
    const nextDay = appointmentRow(
      'new',
      'New day patient',
      nextDate,
      '11:00',
      'pending_confirmation',
    );
    mockedFetchDashboardAppointments
      .mockResolvedValueOnce(dashboardResponse([previousDay], firstDate))
      .mockResolvedValueOnce(dashboardResponse([previousDay, nextDay], nextDate));

    render(<HomePageContent />);
    const needsAction = await screen.findByRole('region', { name: 'Needs your action' });
    expect(within(needsAction).getByText('Prior day patient')).toBeInTheDocument();

    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(within(needsAction).getByText('New day patient')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Missed actions' })).getByText('Prior day patient'),
    ).toBeInTheDocument();
    expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(2);
  });

  it('shows a retry state when lazy manual-booking reference data fails', async () => {
    mockedFetchDoctors.mockRejectedValueOnce(new Error('Doctors unavailable'));

    render(<HomePageContent />);

    await screen.findByText('Vaidhyaa dashboard for Clinic Admin');
    fireEvent.click(screen.getByRole('button', { name: 'Add manual booking' }));

    const dialog = await screen.findByRole('dialog', { name: 'New manual appointment' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Doctors and services could not be loaded.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));

    expect(await within(dialog).findByPlaceholderText('Enter patient name')).toBeVisible();
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(2);
    expect(mockedFetchServices).toHaveBeenCalledTimes(2);
    expect(mockedFetchDoctorServices).toHaveBeenCalledTimes(2);
  });

  it('aborts dashboard and lazy reference requests when Home unmounts', async () => {
    let dashboardSignal: AbortSignal | undefined;
    let referenceSignal: AbortSignal | undefined;
    mockedFetchDashboardAppointments.mockImplementation((_clinicId, signal) => {
      dashboardSignal = signal;
      return new Promise<DashboardAppointmentsResponse>((_resolve, reject) => {
        signal?.addEventListener('abort', () =>
          reject(new DOMException('Request aborted', 'AbortError')),
        );
      });
    });

    const firstRender = render(<HomePageContent />);
    await waitFor(() => expect(dashboardSignal).toBeDefined());
    firstRender.unmount();
    expect(dashboardSignal?.aborted).toBe(true);

    mockedFetchDashboardAppointments.mockResolvedValue(dashboardResponse());
    mockedFetchDoctors.mockImplementation((_clinicId, signal) => {
      referenceSignal = signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () =>
          reject(new DOMException('Request aborted', 'AbortError')),
        );
      });
    });

    const secondRender = render(<HomePageContent />);
    await screen.findByText('Vaidhyaa dashboard for Clinic Admin');
    fireEvent.click(screen.getByRole('button', { name: 'Add manual booking' }));
    await waitFor(() => expect(referenceSignal).toBeDefined());
    secondRender.unmount();
    expect(referenceSignal?.aborted).toBe(true);
  });

  it('lists only today’s pending callbacks in the Callback requests box above Missed actions', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const yesterday = shiftDate(today, -1);
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow('confirmed', 'Today Appointment', today, '09:30', 'confirmed'),
      ]),
    );
    mockedFetchCallbackRequests.mockResolvedValue([
      callbackRow('callback-today', 'Today Caller', clinicDateInstant(today, '10:15')),
      callbackRow('callback-completed', 'Completed Caller', clinicDateInstant(today, '09:00'), {
        status: 'completed',
      }),
      callbackRow('callback-missed', 'Missed Caller', clinicDateInstant(yesterday, '16:30'), {
        patient_phone: '9123456780',
        reason: 'Please call about accepted insurance providers.',
      }),
    ]);

    render(<HomePageContent />);

    const callbackRequests = await screen.findByRole('region', { name: 'Callback requests' });
    const callbacks = within(callbackRequests);
    const needsAction = screen.getByRole('region', { name: 'Needs your action' });
    expect(within(needsAction).queryByText('Today Caller')).not.toBeInTheDocument();
    expect(callbacks.getByText('Today Caller')).toBeInTheDocument();
    expect(callbacks.queryByText('Today Appointment')).not.toBeInTheDocument();
    expect(callbacks.queryByText('Missed Caller')).not.toBeInTheDocument();
    expect(callbacks.queryByText('Completed Caller')).not.toBeInTheDocument();
    expect(callbacks.getByRole('link', { name: '9876543210' })).toHaveAttribute(
      'href',
      'tel:9876543210',
    );
    expect(callbacks.getByText('Please explain the treatment cost.')).toBeInTheDocument();
    expect(
      callbacks.getByRole('button', {
        name: 'Action taken for callback from Today Caller',
      }),
    ).toHaveTextContent('Action taken');

    const missedActions = screen.getByRole('region', { name: 'Missed actions' });
    expect(callbackRequests.nextElementSibling).toBe(missedActions);
    expect(within(missedActions).getByText('Missed Caller')).toBeInTheDocument();
    expect(within(missedActions).getByText('9123456780')).toBeInTheDocument();
    expect(
      within(missedActions).getByText('Please call about accepted insurance providers.'),
    ).toBeInTheDocument();
    expect(within(missedActions).getByText('Missed callback')).toBeInTheDocument();
    expect(within(missedActions).queryByText('No action taken')).not.toBeInTheDocument();
    expect(within(missedActions).queryAllByRole('button')).toHaveLength(0);
    expect(mockedFetchCallbackRequests).toHaveBeenCalledWith(
      CLINIC_ID,
      'pending',
      expect.any(AbortSignal),
    );
    expect(
      within(screen.getByText('pending staff actions').parentElement!).getByText('1'),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 missed request is listed below\./)).toBeInTheDocument();
  });

  it('completes only the selected callback once and removes it from Callback requests', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const callback = callbackRow(
      'callback-complete',
      'Completed Today Caller',
      clinicDateInstant(today, '11:00'),
    );
    const another = callbackRow('callback-other', 'Another Caller', clinicDateInstant(today, '12:00'));
    mockedFetchCallbackRequests
      .mockResolvedValueOnce([callback, another])
      .mockResolvedValueOnce([another]);
    mockedCompleteCallbackRequest.mockResolvedValue({ ...callback, status: 'completed' });

    render(<HomePageContent />);

    const callbacks = within(await screen.findByRole('region', { name: 'Callback requests' }));
    const complete = callbacks.getByRole('button', {
      name: 'Action taken for callback from Completed Today Caller',
    });
    fireEvent.click(complete);
    fireEvent.click(complete);

    await waitFor(() =>
      expect(mockedCompleteCallbackRequest).toHaveBeenCalledWith(CLINIC_ID, 'callback-complete'),
    );
    expect(mockedCompleteCallbackRequest).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(callbacks.queryByText('Completed Today Caller')).not.toBeInTheDocument(),
    );
    expect(callbacks.getByRole('button', { name: 'Action taken for callback from Another Caller' })).toBeEnabled();
    expect(mockedFetchCallbackRequests).toHaveBeenCalledTimes(2);
  });

  it('keeps a callback actionable and shows the API error when completion fails', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchCallbackRequests.mockResolvedValue([
      callbackRow('callback-failure', 'Retry Caller', clinicDateInstant(today, '12:00')),
    ]);
    mockedCompleteCallbackRequest.mockRejectedValue(
      new ApiRequestError({ code: 'CONFLICT', message: 'Callback could not be completed.' }),
    );

    render(<HomePageContent />);

    const complete = await screen.findByRole('button', {
      name: 'Action taken for callback from Retry Caller',
    });
    fireEvent.click(complete);

    expect(await screen.findByRole('alert')).toHaveTextContent('Callback could not be completed.');
    expect(screen.getByText('Retry Caller')).toBeInTheDocument();
    expect(complete).toBeEnabled();
    expect(complete).toHaveTextContent('Action taken');
    expect(mockedFetchCallbackRequests).toHaveBeenCalledTimes(1);
  });

  it('shows missed requests as read-only history and excludes them from pending staff actions', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow(
          'missed-pending',
          'Missed Patient',
          shiftDate(today, -1),
          '09:00',
          'pending_confirmation',
        ),
      ]),
    );

    render(<HomePageContent />);

    const missedActions = await screen.findByRole('region', { name: 'Missed actions' });
    expect(within(missedActions).getByText('Missed Patient')).toBeInTheDocument();
    expect(within(missedActions).getByText('Missed confirmation')).toBeInTheDocument();
    expect(within(missedActions).queryAllByRole('button')).toHaveLength(0);

    const pendingActionsCounter = screen.getByText('pending staff actions').parentElement;
    expect(pendingActionsCounter).not.toBeNull();
    expect(within(pendingActionsCounter as HTMLElement).getByText('0')).toBeInTheDocument();
    expect(screen.getByText(/1 missed request is listed below\./)).toBeInTheDocument();
    expect(mockedConfirmAppointment).not.toHaveBeenCalled();
    expect(mockedCancelAppointment).not.toHaveBeenCalled();
    expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(1);
  });

  it('keeps current-day requests actionable and prevents duplicate confirmation', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const current = appointmentRow(
      'today-pending',
      'Today Patient',
      today,
      '09:00',
      'pending_confirmation',
    );
    mockedFetchDashboardAppointments
      .mockResolvedValueOnce(dashboardResponse([current]))
      .mockResolvedValueOnce(dashboardResponse());

    render(<HomePageContent />);

    const needsAction = await screen.findByRole('region', { name: 'Needs your action' });
    const confirmButton = within(needsAction).getByRole('button', {
      name: 'Confirm appointment for Today Patient',
    });
    const cancelButton = within(needsAction).getByRole('button', {
      name: 'Cancel appointment for Today Patient',
    });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(confirmButton).toBeDisabled();
    expect(cancelButton).toBeDisabled();

    await waitFor(() => {
      expect(mockedConfirmAppointment).toHaveBeenCalledWith(CLINIC_ID, 'today-pending');
    });
    await waitFor(() => {
      expect(within(needsAction).queryByText('Today Patient')).not.toBeInTheDocument();
    });
    expect(mockedConfirmAppointment).toHaveBeenCalledTimes(1);
    expect(mockedCancelAppointment).not.toHaveBeenCalled();
    expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(2);
  });

  it('ignores an older dashboard reload that finishes after a newer action reload', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const rows = [
      appointmentRow('today-a', 'Today Patient A', today, '09:00', 'pending_confirmation'),
      appointmentRow('today-b', 'Today Patient B', today, '10:00', 'pending_confirmation'),
    ];
    let resolveOlderReload: (response: DashboardAppointmentsResponse) => void = () => {};
    const olderReload = new Promise<DashboardAppointmentsResponse>((resolve) => {
      resolveOlderReload = resolve;
    });
    mockedFetchDashboardAppointments
      .mockResolvedValueOnce(dashboardResponse(rows))
      .mockReturnValueOnce(olderReload)
      .mockResolvedValueOnce(dashboardResponse());

    render(<HomePageContent />);

    const needsAction = await screen.findByRole('region', { name: 'Needs your action' });
    fireEvent.click(
      within(needsAction).getByRole('button', {
        name: 'Confirm appointment for Today Patient A',
      }),
    );
    await waitFor(() => expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(2));

    fireEvent.click(
      within(needsAction).getByRole('button', {
        name: 'Confirm appointment for Today Patient B',
      }),
    );
    await waitFor(() => expect(mockedFetchDashboardAppointments).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByText('Today Patient B')).not.toBeInTheDocument());

    await act(async () => {
      resolveOlderReload(dashboardResponse(rows));
      await olderReload;
    });

    expect(screen.queryByText('Today Patient A')).not.toBeInTheDocument();
    expect(screen.queryByText('Today Patient B')).not.toBeInTheDocument();
    expect(mockedConfirmAppointment).toHaveBeenCalledTimes(2);
  });
});

describe('New clinic welcome', () => {
  it('keeps the dashboard view when a clinic has bookings outside the visible window', async () => {
    mockedFetchDashboardAppointments.mockResolvedValue({
      ...dashboardResponse(),
      has_appointments: true,
    });
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: emptySetup,
      error: null,
      refresh: refreshSetup,
    });

    render(<HomePageContent />);
    expect(await screen.findByRole('heading', { name: /^Home$/ })).toBeInTheDocument();
    expect(await screen.findByText('No appointments for today')).toBeInTheDocument();
  });

  it('guides an unconfigured clinic from the home page', async () => {
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: emptySetup,
      error: null,
      refresh: refreshSetup,
    });
    render(<HomePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Welcome to your clinic' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Request agent number' })).toBeEnabled();
    expect(
      screen
        .getAllByRole('link')
        .some((link) => link.getAttribute('href') === '/clinic-setup?section=doctors'),
    ).toBe(true);
    expect(screen.queryByText('No appointments for today')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add manual booking' }));
    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
  });

  it('shows the remaining setup step with existing bookings and enables directly after setup', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchDashboardAppointments.mockResolvedValue(
      dashboardResponse([
        appointmentRow('existing', 'Existing patient', today, '09:00', 'confirmed'),
      ]),
    );
    const inactiveAgent = {
      ...(await mockedFetchClinicSettings(CLINIC_ID)),
      agent_phone_number: '+918000000001',
      agent_number_required: false,
    };
    mockedFetchClinicSettings.mockResolvedValue(inactiveAgent);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: {
        ...completedSetup,
        complete: false,
        guidanceComplete: false,
        completedCount: 3,
        steps: completedSetup.steps.map((step) => ({ ...step, complete: step.id !== 'booking' })),
      },
      error: null,
      refresh: refreshSetup,
    });
    const view = render(<HomePageContent />);
    expect(await screen.findAllByText('Existing patient')).not.toHaveLength(0);
    expect(screen.getByText('3 of 4 steps saved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set booking rules' })).toHaveAttribute(
      'href',
      '/clinic-setup?section=booking',
    );
    await screen.findByText('Inactive');
    const toggle = screen.getByRole('switch', { name: 'AI Voice Agent' });
    expect(toggle).toBeDisabled();
    expect(patchClinicSettings).not.toHaveBeenCalled();

    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready', data: completedSetup, error: null, refresh: refreshSetup,
    });
    vi.mocked(patchClinicSettings).mockResolvedValue({ ...inactiveAgent, agent_enabled: true });
    view.rerender(<HomePageContent />);
    expect(screen.queryByText('3 of 4 steps saved')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(patchClinicSettings).toHaveBeenCalledWith(CLINIC_ID, { agent_enabled: true });
    expect(await screen.findByRole('switch', { name: 'AI Voice Agent' })).toBeChecked();
  });
});
