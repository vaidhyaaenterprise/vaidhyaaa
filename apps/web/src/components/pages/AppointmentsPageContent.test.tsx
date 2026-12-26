import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppointmentsPageContent } from '@/components/pages/AppointmentsPageContent';
import type {
  AppointmentActivityApiRow,
  AppointmentApiRow,
  AppointmentAvailableSlotApiRow,
} from '@/lib/api/appointments';
import type { AppointmentActionRequest } from '@/components/pages/appointments/types';
import {
  fetchAppointments,
  fetchAppointmentActionRequests,
  fetchAppointmentActivity,
  fetchAvailableAppointmentSlots,
  markAppointmentVisited,
  rescheduleAppointment,
  updateAppointmentPatientName,
  resolveAppointmentActionRequest,
} from '@/lib/api/appointments';
import { fetchDoctorServices, fetchDoctors, fetchServices } from '@/lib/api/clinic-clinical';
import { fetchClinicSettings } from '@/lib/api/clinic-settings';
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
const doctorReadySetup = {
  ...emptySetup,
  guidanceComplete: false,
  completedCount: 1,
  steps: emptySetup.steps.map((step) => ({
    ...step,
    complete: step.id === 'doctors',
  })),
};
const historicallyCompletedEmptySetup = {
  ...emptySetup,
  guidanceComplete: true,
};
const refreshSetup = vi.fn();
vi.mock('@/hooks/useClinicSetupStatus', () => ({ useClinicSetupStatus: vi.fn() }));

const SECOND_CLINIC_ID = '00000000-0000-0000-0000-000000000002';
let effectiveRole: 'admin' | 'doctor' = 'admin';
let activeClinicId = CLINIC_ID;

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    effectiveRole,
  }),
}));

vi.mock('@/components/clinic/ClinicProfileProvider', () => ({
  useClinicProfile: () => ({
    profile: { timezone: 'Asia/Kolkata' },
    status: 'ready',
  }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/lib/api/appointments', () => ({
  fetchAppointments: vi.fn(),
  fetchAvailableAppointmentSlots: vi.fn(),
  fetchAppointmentActionRequests: vi.fn().mockResolvedValue([]),
  fetchAppointmentActivity: vi.fn().mockResolvedValue([]),
  cancelAppointment: vi.fn(),
  confirmAppointment: vi.fn(),
  createManualAppointment: vi.fn(),
  markAppointmentVisited: vi.fn(),
  rescheduleAppointment: vi.fn(),
  resolveAppointmentActionRequest: vi.fn(),
  updateAppointmentPatientName: vi.fn(),
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  fetchDoctorServices: vi.fn().mockResolvedValue([]),
  fetchDoctors: vi.fn().mockResolvedValue([]),
  fetchServices: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/api/clinic-settings', () => ({
  fetchClinicSettings: vi.fn().mockResolvedValue({
    allow_doctor_service_edit: false,
  }),
}));

vi.mock('@/components/pages/appointments/PendingAppointments', () => ({
  PendingAppointments: ({
    appointments,
    emptyMessage,
    onEditPatientName,
  }: {
    appointments: Array<{ id: string; patientName: string; appointmentDate: string }>;
    emptyMessage?: string;
    onEditPatientName: (id: string, patientName: string) => Promise<void>;
  }) => (
    <section aria-label="Pending confirmation">
      {appointments.length === 0 ? <p>{emptyMessage}</p> : null}
      {appointments.map((appointment) => (
        <div key={appointment.id}>
          <p>{appointment.patientName}</p>
          <time dateTime={appointment.appointmentDate}>{appointment.appointmentDate}</time>
          <button
            type="button"
            onClick={() => void onEditPatientName(appointment.id, 'Updated Patient Name')}
          >
            Rename {appointment.patientName}
          </button>
        </div>
      ))}
    </section>
  ),
}));

vi.mock('@/components/pages/appointments/VisitedPatients', () => ({
  VisitedPatients: ({
    appointments,
  }: {
    appointments: Array<{ id: string; patientName: string }>;
  }) => (
    <section aria-label="Visited appointments">
      {appointments.map((appointment) => (
        <p key={appointment.id}>{appointment.patientName}</p>
      ))}
    </section>
  ),
}));

vi.mock('@/components/pages/appointments/RescheduleCancelRequests', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/components/pages/appointments/RescheduleCancelRequests')
  >()),
  RescheduleCancelRequests: ({
    activities,
    requests,
    onRejectRequest,
    onApproveReschedule,
  }: {
    activities: Array<{ id: string; patientName: string }>;
    requests: AppointmentActionRequest[];
    onRejectRequest: (id: string) => Promise<void>;
    onApproveReschedule: (id: string, date: string, time: string) => Promise<void>;
  }) => (
    <section aria-label="Appointment requests">
      {requests.map((request) => (
        <div key={request.id}>
          <p>{request.patientName}</p>
          <button onClick={() => void onRejectRequest(request.id).catch(() => undefined)}>
            Reject {request.patientName}
          </button>
          <button
            onClick={() =>
              void onApproveReschedule(
                request.id,
                request.requestedSlotDate || request.requestedDate,
                request.requestedSlotTime || request.requestedTime,
              ).catch(() => undefined)
            }
          >
            Approve {request.patientName}
          </button>
        </div>
      ))}
      {activities.map((activity) => (
        <p key={activity.id}>{activity.patientName}</p>
      ))}
    </section>
  ),
}));

vi.mock('@/components/pages/appointments/ManualAppointmentModal', () => ({
  ManualAppointmentModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div role="dialog" aria-label="New manual appointment">
        Manual appointment modal
        <button type="button" onClick={onClose}>
          Close manual appointment
        </button>
      </div>
    ) : null,
}));

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days))
    .toISOString()
    .slice(0, 10);
}

function bookingSection(status: string) {
  return status === 'confirmed'
    ? screen.getByRole('heading', { name: 'Confirmed appointments' }).parentElement!
    : screen.getByRole('region', { name: 'Pending confirmation' });
}

function appointmentRow(
  id: string,
  patientName: string,
  date: string,
  status = 'pending_confirmation',
  time = '09:00:00',
): AppointmentApiRow {
  return {
    id,
    patient_name: patientName,
    patient_phone: '9876543210',
    doctor_id: '00000000-0000-0000-0000-000000000201',
    doctor_name: 'Doctor',
    clinic_service_id: '00000000-0000-0000-0000-000000000301',
    service_name: 'Consultation',
    created_at: `${date}T03:30:00.000Z`,
    appointment_start: `${date} ${time}`,
    appointment_end: `${date} ${time === '09:00:00' ? '09:30:00' : '10:30:00'}`,
    reason_for_visit: 'Checkup',
    visit_type: 'new',
    routing_source: 'voice_bot',
    source: 'agent',
    status,
    has_history: false,
  };
}

function appointmentActivityRow(
  id: string,
  patientName: string,
  actionType: 'reschedule' | 'cancel',
  previousDate: string,
  date: string,
): AppointmentActivityApiRow {
  return {
    id,
    appointment_id: `appointment-${id}`,
    patient_name: patientName,
    patient_phone: '9876543210',
    doctor_id: '00000000-0000-0000-0000-000000000201',
    doctor_name: 'Doctor',
    clinic_service_id: '00000000-0000-0000-0000-000000000301',
    service_name: 'Consultation',
    reason_for_visit: 'Checkup',
    action_type: actionType,
    occurred_at: `${date}T08:00:00.000Z`,
    previous_appointment_start: `${previousDate} 09:00:00`,
    previous_appointment_end: `${previousDate} 09:30:00`,
    appointment_start: `${date} 10:00:00`,
    appointment_end: `${date} 10:30:00`,
  };
}

function appointmentSlotRow(
  id: string,
  date: string,
  start: string,
  end: string,
  availableCount = 1,
): AppointmentAvailableSlotApiRow {
  return {
    slot_id: id,
    doctor_id: '00000000-0000-0000-0000-000000000201',
    clinic_service_id: '00000000-0000-0000-0000-000000000301',
    appointment_start: `${date} ${start}:00`,
    appointment_end: `${date} ${end}:00`,
    available_count: availableCount,
  };
}

const mockedFetchAppointments = vi.mocked(fetchAppointments);
const mockedFetchAppointmentActionRequests = vi.mocked(fetchAppointmentActionRequests);
const mockedFetchAppointmentActivity = vi.mocked(fetchAppointmentActivity);
const mockedFetchAvailableAppointmentSlots = vi.mocked(fetchAvailableAppointmentSlots);
const mockedMarkAppointmentVisited = vi.mocked(markAppointmentVisited);
const mockedRescheduleAppointment = vi.mocked(rescheduleAppointment);
const mockedUpdateAppointmentPatientName = vi.mocked(updateAppointmentPatientName);
const mockedFetchClinicSettings = vi.mocked(fetchClinicSettings);
const mockedFetchDoctors = vi.mocked(fetchDoctors);
const mockedFetchServices = vi.mocked(fetchServices);
const mockedFetchDoctorServices = vi.mocked(fetchDoctorServices);

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.mocked(resolveAppointmentActionRequest).mockReset().mockResolvedValue({ action_request: {} });
  refreshSetup.mockReset();
  vi.mocked(useClinicSetupStatus).mockReturnValue({
    status: 'ready',
    data: completedSetup,
    error: null,
    refresh: refreshSetup,
  });
  push.mockReset();
  effectiveRole = 'admin';
  activeClinicId = CLINIC_ID;
  mockedFetchAppointments.mockReset();
  mockedFetchAppointmentActionRequests.mockReset();
  mockedFetchAppointmentActionRequests.mockResolvedValue([]);
  mockedFetchAppointmentActivity.mockReset();
  mockedFetchAppointmentActivity.mockResolvedValue([]);
  mockedFetchAvailableAppointmentSlots.mockReset();
  mockedMarkAppointmentVisited.mockReset();
  mockedRescheduleAppointment.mockReset();
  mockedUpdateAppointmentPatientName.mockReset();
  mockedUpdateAppointmentPatientName.mockResolvedValue({
    appointment: {},
    updated_appointment_count: 1,
  });
  mockedFetchClinicSettings.mockReset();
  mockedFetchClinicSettings.mockResolvedValue({
    clinic_id: CLINIC_ID,
    agent_enabled: false,
    answering_mode: 'always',
    fallback_phone: null,
    overflow_after_rings: null,
    booking_mode: 'request',
    max_concurrent_calls: 1,
    recording_retention_days: 30,
    transcript_retention_days: 30,
    notify_staff_on_pending_appointment: false,
    pending_appointment_notification_channel: null,
    allow_doctor_service_edit: false,
    allow_patient_auto_cancel: false,
  });
  mockedFetchDoctors.mockReset();
  mockedFetchDoctors.mockResolvedValue([]);
  mockedFetchServices.mockReset();
  mockedFetchServices.mockResolvedValue([]);
  mockedFetchDoctorServices.mockReset();
  mockedFetchDoctorServices.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AppointmentsPageContent', () => {
  const pendingReschedule = {
    id: 'request-pending',
    appointment_id: 'reschedule-booking',
    patient_name: 'Latha',
    doctor_id: 'doctor-1',
    doctor_name: 'Prem',
    clinic_service_id: 'service-1',
    service_name: 'Cardiology',
    requested_date: '2026-12-08',
    requested_time_preference: 'morning',
    requested_new_slot_id: 'requested-slot',
    appointment_start: '2026-12-07 09:00:00',
    appointment_end: '2026-12-07 09:30:00',
    requested_appointment_start: '2026-12-08 10:30:00',
    requested_appointment_end: '2026-12-08 11:00:00',
    reason: 'Change time',
    action_type: 'reschedule' as const,
    status: 'pending',
  };

  it.each(['pending_confirmation', 'confirmed'])(
    'hides only the old %s booking while its reschedule request is pending',
    async (status) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
      mockedFetchAppointments.mockResolvedValue([
        appointmentRow('reschedule-booking', 'Latha', '2026-12-07', status),
        appointmentRow('other-booking', 'Other patient', '2026-12-07', status),
      ]);
      mockedFetchAppointmentActionRequests.mockResolvedValue([pendingReschedule]);
      render(<AppointmentsPageContent />);
      const requests = await screen.findByRole('region', { name: 'Appointment requests' });
      expect(within(requests).getByText('Latha')).toBeInTheDocument();
      const confirmed = bookingSection(status);
      expect(within(confirmed).queryByText('Latha')).not.toBeInTheDocument();
      expect(within(confirmed).getByText('Other patient')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
        target: { value: '2026-12-07' },
      });
      expect(within(confirmed).queryByText('Latha')).not.toBeInTheDocument();
    },
  );

  it.each(['pending_confirmation', 'confirmed'])(
    'restores the original %s booking only after a reschedule rejection succeeds',
    async (status) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
      mockedFetchAppointments.mockResolvedValue([
        appointmentRow('reschedule-booking', 'Latha', '2026-12-07', status),
      ]);
      mockedFetchAppointmentActionRequests
        .mockResolvedValueOnce([pendingReschedule])
        .mockResolvedValue([]);
      const decision = deferred<Awaited<ReturnType<typeof resolveAppointmentActionRequest>>>();
      vi.mocked(resolveAppointmentActionRequest).mockReturnValueOnce(decision.promise);
      render(<AppointmentsPageContent />);
      fireEvent.click(await screen.findByRole('button', { name: 'Reject Latha' }));
      const confirmed = bookingSection(status);
      expect(within(confirmed).queryByText('Latha')).not.toBeInTheDocument();
      await act(async () => decision.resolve({ action_request: { status: 'rejected' } }));
      await waitFor(() => expect(within(confirmed).getByText('Latha')).toBeInTheDocument());
      expect(confirmed.querySelector('time[datetime="2026-12-07"]')).toBeInTheDocument();
      expect(vi.mocked(resolveAppointmentActionRequest)).toHaveBeenCalledWith(
        CLINIC_ID,
        pendingReschedule.id,
        { status: 'rejected' },
      );
      expect(screen.queryByRole('button', { name: 'Reject Latha' })).not.toBeInTheDocument();
    },
  );

  it.each(['pending_confirmation', 'confirmed'])(
    'shows the approved slot with status %s and never restores the old slot',
    async (status) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
      mockedFetchAppointments
        .mockResolvedValueOnce([
          appointmentRow('reschedule-booking', 'Latha', '2026-12-07', status),
        ])
        .mockResolvedValue([
          appointmentRow('reschedule-booking', 'Latha', '2026-12-08', status, '10:30:00'),
        ]);
      mockedFetchAppointmentActionRequests
        .mockResolvedValueOnce([pendingReschedule])
        .mockResolvedValue([]);
      render(<AppointmentsPageContent />);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve Latha' }));
      const confirmed = bookingSection(status);
      await waitFor(() => expect(within(confirmed).getByText('Latha')).toBeInTheDocument());
      expect(confirmed.querySelector('time[datetime="2026-12-08"]')).toBeInTheDocument();
      expect(confirmed.querySelector('time[datetime="2026-12-07"]')).not.toBeInTheDocument();
      expect(vi.mocked(resolveAppointmentActionRequest)).toHaveBeenCalledWith(
        CLINIC_ID,
        pendingReschedule.id,
        { status: 'approved', new_slot_id: 'requested-slot' },
      );
      expect(mockedFetchAvailableAppointmentSlots).not.toHaveBeenCalled();
    },
  );

  it('moves a reschedule to missed actions when its requested slot starts in clinic time', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-08T04:59:00Z'));
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('reschedule-booking', 'Latha', '2026-12-07', 'pending_confirmation'),
      appointmentRow('other-booking', 'Other patient', '2026-12-07', 'pending_confirmation'),
    ]);
    mockedFetchAppointmentActionRequests.mockResolvedValue([pendingReschedule]);
    render(<AppointmentsPageContent />);
    const requests = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(requests).getByText('Latha')).toBeInTheDocument();
    const missed = screen.getByRole('region', { name: 'Missed actions' });
    expect(
      within(missed).getByText(
        'Missed actions stay here for 3 days after the appointment date, or after the requested date for reschedules.',
      ),
    ).toBeInTheDocument();
    expect(within(missed).queryByText('Latha')).not.toBeInTheDocument();
    expect(within(missed).getByText('Other patient')).toBeInTheDocument();

    await act(async () => vi.advanceTimersByTime(60_000));
    expect(within(requests).queryByText('Latha')).not.toBeInTheDocument();
    expect(within(missed).getByText('Latha')).toBeInTheDocument();
    expect(within(missed).getByText('10:30 AM')).toBeInTheDocument();
    expect(within(missed).getByText('Missed reschedule')).toBeInTheDocument();
    expect(within(missed).queryByRole('button', { name: 'Approve requested slot' })).toBeNull();
    expect(within(missed).getByRole('button', { name: 'Reject request' })).toBeEnabled();

    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: '2026-12-07' },
    });
    expect(
      within(missed).getByText('Unconfirmed appointments and missed reschedules for 07/12/2026.'),
    ).toBeInTheDocument();
    expect(within(missed).queryByText('Latha')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: '2026-12-08' },
    });
    fireEvent.click(within(missed).getByRole('button', { name: 'Choose another slot' }));
    expect(within(missed).getByLabelText('New date')).toHaveValue('');
    expect(within(missed).getByRole('button', { name: 'Save reschedule' })).toBeDisabled();
  });

  it('shows reschedules closed by no-show reconciliation through the third day after the requested slot', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-11T18:29:00Z'));
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('reschedule-booking', 'Latha', '2026-12-07', 'no_show'),
    ]);
    mockedFetchAppointmentActionRequests.mockResolvedValue([
      { ...pendingReschedule, status: 'rejected' },
    ]);
    render(<AppointmentsPageContent />);
    const missed = await screen.findByRole('region', { name: 'Missed actions' });
    expect(within(missed).getByText('Latha')).toBeInTheDocument();
    expect(within(missed).queryByRole('button', { name: 'Choose another slot' })).toBeNull();
    expect(within(missed).queryByRole('button', { name: 'Reject request' })).toBeNull();
    const noShows = within(screen.getByRole('region', { name: 'No show' }));
    expect(noShows.queryByText('Latha')).not.toBeInTheDocument();

    await act(async () => vi.advanceTimersByTime(60_000));
    expect(within(missed).queryByText('Latha')).not.toBeInTheDocument();
  });

  it('refreshes bookings and requests on focus after Sarvam submits a reschedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('reschedule-booking', 'Latha', '2026-12-07', 'pending_confirmation'),
    ]);
    mockedFetchAppointmentActionRequests
      .mockResolvedValueOnce([])
      .mockResolvedValue([pendingReschedule]);
    render(<AppointmentsPageContent />);
    const pending = await screen.findByRole('region', { name: 'Pending confirmation' });
    await waitFor(() => expect(within(pending).getByText('Latha')).toBeInTheDocument());
    fireEvent(window, new Event('focus'));
    const requests = screen.getByRole('region', { name: 'Appointment requests' });
    await waitFor(() => expect(within(requests).getByText('Latha')).toBeInTheDocument());
    expect(within(pending).queryByText('Latha')).not.toBeInTheDocument();
    expect(mockedFetchAppointments).toHaveBeenCalledTimes(2);
    expect(mockedFetchAppointmentActionRequests).toHaveBeenCalledTimes(2);
  });

  it('picks up a Sarvam reschedule within a minute while the page remains open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('reschedule-booking', 'Latha', '2026-12-07', 'pending_confirmation'),
    ]);
    mockedFetchAppointmentActionRequests
      .mockResolvedValueOnce([])
      .mockResolvedValue([pendingReschedule]);
    render(<AppointmentsPageContent />);
    const pending = await screen.findByRole('region', { name: 'Pending confirmation' });
    await waitFor(() => expect(within(pending).getByText('Latha')).toBeInTheDocument());
    await act(async () => vi.advanceTimersByTime(60_000));
    const requests = screen.getByRole('region', { name: 'Appointment requests' });
    expect(within(requests).getByText('Latha')).toBeInTheDocument();
    expect(within(pending).queryByText('Latha')).not.toBeInTheDocument();
    expect(mockedFetchAppointments).toHaveBeenCalledTimes(2);
    expect(mockedFetchAppointmentActionRequests).toHaveBeenCalledTimes(2);
  });

  it('shows a cancellation made today for a December 8 appointment under the December 8 filter', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T08:00:00Z'));
    // Cancelled appointments leave the active list; completed activity must
    // remain visible independently of pending approval requests.
    mockedFetchAppointments.mockResolvedValue([]);
    mockedFetchAppointmentActionRequests.mockResolvedValue([]);
    mockedFetchAppointmentActivity.mockResolvedValue([
      {
        ...appointmentActivityRow(
          'sarvam-cancel',
          'December 8 patient',
          'cancel',
          '2026-12-08',
          '2026-12-08',
        ),
        occurred_at: '2026-12-03T07:30:00Z',
      },
    ]);
    render(<AppointmentsPageContent />);
    const changes = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(changes).getByText('December 8 patient')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: '2026-12-08' },
    });
    expect(within(changes).getByText('December 8 patient')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: '2026-12-03' },
    });
    expect(within(changes).queryByText('December 8 patient')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All dates' }));
    expect(within(changes).getByText('December 8 patient')).toBeInTheDocument();
  });

  it('opens the selected appointment patient history with the current clinic context', async () => {
    const date = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      {
        ...appointmentRow('history-appointment', 'History Patient', date, 'confirmed'),
        has_history: true,
      },
    ]);
    render(<AppointmentsPageContent />);

    fireEvent.click(await screen.findByRole('button', { name: 'View patient history →' }));

    expect(push).toHaveBeenCalledWith(
      `/patient-history?phone=9876543210&appointment_id=history-appointment&clinic_id=${CLINIC_ID}`,
    );
  });

  it('keeps same-day confirmed appointments visible until clinic midnight, then reloads them as no show', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-14T18:29:59Z')); // 23:59:59 in the clinic.
    mockedFetchAppointments
      .mockResolvedValueOnce([
        appointmentRow('end-of-day', 'End of day patient', '2026-11-14', 'confirmed'),
      ])
      .mockResolvedValue([
        appointmentRow('end-of-day', 'End of day patient', '2026-11-14', 'no_show'),
      ]);
    render(<AppointmentsPageContent />);
    await screen.findByText('End of day patient');
    const confirmedSection = screen.getByRole('heading', {
      name: 'Confirmed appointments',
    }).parentElement!;
    expect(within(confirmedSection).getByText('End of day patient')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'No show' })).queryByText('End of day patient'),
    ).not.toBeInTheDocument();

    vi.setSystemTime(new Date('2026-11-14T18:30:00Z')); // Next clinic day, still the same UTC day.
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(mockedFetchAppointments).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'No show' })).getByText('End of day patient'),
      ).toBeInTheDocument(),
    );
    expect(within(confirmedSection).queryByText('End of day patient')).not.toBeInTheDocument();
  });

  it('limits visits and no-shows to three clinic days after the appointment, even with a date filter', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-16T18:29:00Z')); // 23:59 in the clinic.
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('no-show-recent', 'Yesterday no show', '2026-12-15', 'no_show'),
      appointmentRow('no-show-boundary', 'Third day no show', '2026-12-13', 'no_show'),
      appointmentRow('no-show-expired', 'Expired no show', '2026-12-12', 'no_show'),
      appointmentRow('visited-today', 'Visit today', '2026-12-16', 'visited'),
      appointmentRow('visited-boundary', 'Third day visit', '2026-12-13', 'visited'),
      appointmentRow('visited-expired', 'Expired visit', '2026-12-12', 'visited'),
    ]);
    render(<AppointmentsPageContent />);
    await screen.findByText('Yesterday no show');
    const noShows = within(screen.getByRole('region', { name: 'No show' }));
    const visited = within(screen.getByRole('region', { name: 'Visited appointments' }));
    const dateFilter = screen.getByLabelText('Filter appointments by date');
    expect(noShows.getByText('Third day no show')).toBeInTheDocument();
    expect(noShows.queryByText('Expired no show')).not.toBeInTheDocument();
    expect(visited.getByText('Visit today')).toBeInTheDocument();
    expect(visited.getByText('Third day visit')).toBeInTheDocument();
    expect(visited.queryByText('Expired visit')).not.toBeInTheDocument();

    fireEvent.change(dateFilter, { target: { value: '2026-12-13' } });
    expect(noShows.getByText('Third day no show')).toBeInTheDocument();
    expect(noShows.queryByText('Yesterday no show')).not.toBeInTheDocument();
    expect(visited.getByText('Third day visit')).toBeInTheDocument();
    expect(visited.queryByText('Visit today')).not.toBeInTheDocument();

    fireEvent.change(dateFilter, { target: { value: '2026-12-12' } });
    expect(noShows.getByText('No no-show appointments for 12/12/2026.')).toBeInTheDocument();
    expect(noShows.queryByText('Expired no show')).not.toBeInTheDocument();
    expect(visited.queryByText('Expired visit')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All dates' }));
    expect(
      noShows.getByText('No-shows stay in this list for 3 days after the appointment date.'),
    ).toBeInTheDocument();
    expect(noShows.getByText('Third day no show')).toBeInTheDocument();
    expect(visited.getByText('Third day visit')).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(noShows.queryByText('Third day no show')).not.toBeInTheDocument();
    expect(visited.queryByText('Third day visit')).not.toBeInTheDocument();
    expect(noShows.getByText('Yesterday no show')).toBeInTheDocument();
    expect(visited.getByText('Visit today')).toBeInTheDocument();
  });

  it('persists a patient name and reloads every appointment-related block', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments
      .mockResolvedValueOnce([appointmentRow('patient-name-1', 'Old Patient Name', clinicToday)])
      .mockResolvedValueOnce([
        appointmentRow('patient-name-1', 'Updated Patient Name', clinicToday),
      ]);

    render(<AppointmentsPageContent />);

    fireEvent.click(await screen.findByRole('button', { name: 'Rename Old Patient Name' }));

    await waitFor(() => {
      expect(mockedUpdateAppointmentPatientName).toHaveBeenCalledWith(
        CLINIC_ID,
        'patient-name-1',
        'Updated Patient Name',
      );
      expect(mockedFetchAppointments).toHaveBeenCalledTimes(2);
      expect(mockedFetchAppointmentActionRequests).toHaveBeenCalledTimes(2);
      expect(mockedFetchAppointmentActivity).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('Updated Patient Name')).toBeInTheDocument();
  });

  it('separates missed confirmations from current and future pending appointments', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('past', 'Past pending patient', shiftDate(clinicToday, -1)),
      appointmentRow('today', 'Today pending patient', clinicToday),
      appointmentRow('future', 'Future pending patient', shiftDate(clinicToday, 1)),
    ]);

    render(<AppointmentsPageContent />);

    const pending = await screen.findByRole('region', { name: 'Pending confirmation' });
    const missed = screen.getByRole('region', { name: 'Missed actions' });

    expect(within(pending).getByText('Today pending patient')).toBeInTheDocument();
    expect(within(pending).getByText('Future pending patient')).toBeInTheDocument();
    expect(within(pending).queryByText('Past pending patient')).not.toBeInTheDocument();
    expect(within(missed).getByText('Past pending patient')).toBeInTheDocument();
  });

  it('displays the same date on the filter summary and the confirmed appointment card', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T08:00:00Z'));
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('confirmed', 'Confirmed patient', '2026-12-26', 'confirmed'),
    ]);
    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Confirmed patient')).toBeInTheDocument();
    const date = screen.getByLabelText('Filter appointments by date');
    fireEvent.change(date, { target: { value: '2026-12-26' } });
    expect(date).toHaveValue('2026-12-26');
    expect(screen.getByText('Showing appointments for: 26/12/2026')).toBeInTheDocument();
    expect(within(bookingSection('confirmed')).getByText('26/12/2026')).toHaveAttribute(
      'datetime',
      '2026-12-26',
    );
  });

  it('clears the date filter with All dates and restores current and future appointments', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('today', 'Current pending patient', clinicToday),
      appointmentRow('future', 'Future pending patient', shiftDate(clinicToday, 1)),
    ]);

    const { container } = render(<AppointmentsPageContent />);

    expect(await screen.findByText('Current pending patient')).toBeInTheDocument();
    expect(screen.getByText('Future pending patient')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();

    const dateInput = container.querySelector('input[type="date"]');
    expect(dateInput).not.toBeNull();
    fireEvent.change(dateInput as HTMLInputElement, { target: { value: clinicToday } });
    expect(screen.queryByText('Future pending patient')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All dates' }));
    expect(dateInput).toHaveValue('');
    expect(screen.getByText('Current pending patient')).toBeInTheDocument();
    expect(screen.getByText('Future pending patient')).toBeInTheDocument();
  });

  it('filters the final reschedule or cancellation by its latest slot date and resets with All dates', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const selectedDate = shiftDate(today, 4);
    const otherDate = shiftDate(today, 3);
    mockedFetchAppointments.mockResolvedValue([]);
    const earlier = appointmentActivityRow(
      'earlier',
      'Outdated change',
      'reschedule',
      today,
      selectedDate,
    );
    const latest = {
      ...appointmentActivityRow(
        'latest',
        'Latest other date',
        'reschedule',
        selectedDate,
        otherDate,
      ),
      appointment_id: earlier.appointment_id,
      occurred_at: `${today}T09:00:00Z`,
    };
    earlier.occurred_at = `${today}T08:00:00Z`;
    mockedFetchAppointmentActivity.mockResolvedValue([
      latest,
      earlier,
      {
        ...appointmentActivityRow(
          'matching',
          'Matching reschedule',
          'reschedule',
          otherDate,
          selectedDate,
        ),
        occurred_at: `${today}T07:00:00Z`,
      },
      {
        ...appointmentActivityRow(
          'cancelled',
          'Matching cancellation',
          'cancel',
          today,
          selectedDate,
        ),
        occurred_at: `${today}T06:00:00Z`,
      },
    ]);
    render(<AppointmentsPageContent />);
    const changes = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(changes).getByText('Latest other date')).toBeInTheDocument();
    expect(within(changes).queryByText('Outdated change')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: selectedDate },
    });
    expect(within(changes).queryByText('Latest other date')).not.toBeInTheDocument();
    expect(within(changes).queryByText('Outdated change')).not.toBeInTheDocument();
    expect(within(changes).getByText('Matching reschedule')).toBeInTheDocument();
    expect(within(changes).getByText('Matching cancellation')).toBeInTheDocument();
    const dateLabel = selectedDate.split('-').reverse().join('/');
    expect(screen.getByText(`No pending appointments for ${dateLabel}.`)).toBeInTheDocument();
    expect(screen.getByText(`No confirmed appointments for ${dateLabel}.`)).toBeInTheDocument();
    expect(
      screen.queryByText('Today and upcoming confirmed appointments.'),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All dates' }));
    expect(within(changes).getByText('Latest other date')).toBeInTheDocument();
    expect(within(changes).queryByText('Outdated change')).not.toBeInTheDocument();
    expect(screen.getByText('No current or upcoming pending appointments')).toBeInTheDocument();
    expect(screen.getByText('Today and upcoming confirmed appointments.')).toBeInTheDocument();
  });

  it('filters pending requests by the current appointment date rather than an unapproved proposed date', async () => {
    const today = getClinicDate(new Date(), 'Asia/Kolkata');
    const selectedDate = shiftDate(today, 4);
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('reschedule', 'Reschedule appointment', selectedDate, 'confirmed'),
      appointmentRow('cancel', 'Cancel appointment', today, 'confirmed'),
    ]);
    const baseRequest = {
      patient_name: 'Reschedule request',
      doctor_id: 'doctor-1',
      doctor_name: 'Doctor',
      clinic_service_id: 'service-1',
      service_name: 'Consultation',
      requested_time_preference: 'morning',
      requested_new_slot_id: null,
      reason: 'Change plans',
      status: 'pending',
    };
    mockedFetchAppointmentActionRequests.mockResolvedValue([
      {
        ...baseRequest,
        id: 'reschedule-request',
        appointment_id: 'reschedule',
        action_type: 'reschedule',
        requested_date: today,
      },
      {
        ...baseRequest,
        id: 'cancel-request',
        appointment_id: 'cancel',
        patient_name: 'Cancel request',
        action_type: 'cancel',
        requested_date: null,
      },
    ]);
    render(<AppointmentsPageContent />);
    const requests = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(requests).getByText('Cancel request')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: selectedDate },
    });
    expect(within(requests).getByText('Reschedule request')).toBeInTheDocument();
    expect(within(requests).queryByText('Cancel request')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: today },
    });
    expect(within(requests).queryByText('Reschedule request')).not.toBeInTheDocument();
    expect(within(requests).getByText('Cancel request')).toBeInTheDocument();
  });

  it('shows only today and future appointments in the confirmed block', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('past', 'Past confirmed patient', shiftDate(clinicToday, -1), 'confirmed'),
      appointmentRow('today', 'Today confirmed patient', clinicToday, 'confirmed'),
      appointmentRow('future', 'Future confirmed patient', shiftDate(clinicToday, 1), 'confirmed'),
    ]);

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Today confirmed patient')).toBeInTheDocument();
    expect(screen.getByText('Future confirmed patient')).toBeInTheDocument();
    expect(screen.queryByText('Past confirmed patient')).not.toBeInTheDocument();
  });

  it('enables Mark Visited only for appointments on the clinic-local current date', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('today', 'Today action patient', clinicToday, 'confirmed'),
      appointmentRow('future', 'Future action patient', shiftDate(clinicToday, 1), 'confirmed'),
    ]);

    render(<AppointmentsPageContent />);

    const todayCard = (await screen.findByText('Today action patient')).closest('article');
    const futureCard = screen.getByText('Future action patient').closest('article');
    expect(todayCard).not.toBeNull();
    expect(futureCard).not.toBeNull();

    const todayAction = within(todayCard as HTMLElement).getByRole('button', {
      name: /Mark Visited/i,
    });
    const futureAction = within(futureCard as HTMLElement).getByRole('button', {
      name: /Mark Visited/i,
    });
    expect(todayAction).toBeEnabled();
    expect(futureAction).toBeDisabled();

    fireEvent.click(futureAction);
    expect(screen.queryByRole('textbox', { name: 'Visit reason' })).not.toBeInTheDocument();
    expect(mockedMarkAppointmentVisited).not.toHaveBeenCalled();

    fireEvent.click(todayAction);
    expect(screen.getByRole('textbox', { name: 'Visit reason' })).toBeInTheDocument();
    expect(mockedMarkAppointmentVisited).not.toHaveBeenCalled();
  });

  it('marks a confirmed appointment visited, prevents duplicate saves, and refetches it into Visited', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    let resolveMarkVisited:
      | ((value: { appointment: unknown; patient_visit: unknown }) => void)
      | undefined;

    mockedFetchAppointments
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Visited transition patient', clinicToday, 'confirmed'),
      ])
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Visited transition patient', clinicToday, 'visited'),
      ]);
    mockedMarkAppointmentVisited.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMarkVisited = resolve;
        }),
    );

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Visited transition patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark Visited/i }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Visit reason' }), {
      target: { value: 'Routine consultation completed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Visit' }));

    const savingButton = await screen.findByRole('button', { name: 'Saving Visit…' });
    expect(savingButton).toBeDisabled();
    fireEvent.click(savingButton);
    expect(mockedMarkAppointmentVisited).toHaveBeenCalledTimes(1);
    expect(mockedMarkAppointmentVisited).toHaveBeenCalledWith(CLINIC_ID, 'confirmed-1', {
      visit_reason: 'Routine consultation completed',
    });

    await act(async () => {
      resolveMarkVisited?.({ appointment: {}, patient_visit: {} });
    });

    const visited = screen.getByRole('region', { name: 'Visited appointments' });
    await waitFor(() => {
      expect(mockedFetchAppointments).toHaveBeenCalledTimes(2);
      expect(within(visited).getByText('Visited transition patient')).toBeInTheDocument();
    });
    const confirmed = screen.getByRole('heading', { name: 'Confirmed appointments' }).parentElement;
    expect(confirmed).not.toBeNull();
    expect(within(confirmed as HTMLElement).queryByText('Visited transition patient')).toBeNull();
  });

  it('keeps the mark-visited form open and exposes the API error when saving fails', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('confirmed-1', 'Failed visit patient', clinicToday, 'confirmed'),
    ]);
    mockedMarkAppointmentVisited.mockRejectedValue(new Error('Visit update failed.'));

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Failed visit patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mark Visited/i }));
    const visitReason = screen.getByRole('textbox', { name: 'Visit reason' });
    fireEvent.change(visitReason, { target: { value: 'Consultation completed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Visit' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Visit update failed.');
    expect(visitReason).toHaveValue('Consultation completed');
    expect(visitReason).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save Visit' })).toBeEnabled();
    expect(mockedFetchAppointments).toHaveBeenCalledTimes(1);
  });

  it('lists only available times and saves the selected slot through the existing reschedule flow', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Confirmed patient', clinicToday, 'confirmed'),
      ])
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Confirmed patient', clinicToday, 'confirmed', '10:00:00'),
      ]);
    mockedFetchAvailableAppointmentSlots.mockResolvedValue([
      appointmentSlotRow('slot-11am', clinicToday, '11:00', '11:30'),
      appointmentSlotRow('slot-10am', clinicToday, '10:00', '10:30'),
      appointmentSlotRow('slot-full', clinicToday, '10:30', '11:00', 0),
      appointmentSlotRow('current-slot', clinicToday, '09:00', '09:30'),
    ]);
    mockedRescheduleAppointment.mockResolvedValue({ appointment: {} });

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Confirmed patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Time' }));
    const timeSelect = screen.getByRole('combobox', { name: 'Appointment time' });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await within(timeSelect).findByRole('option', { name: '10:00 AM' });
    expect(
      within(timeSelect)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Select an available time', '10:00 AM', '11:00 AM']);
    expect(timeSelect).toHaveValue('');
    expect(save).toBeDisabled();
    expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledWith(
      CLINIC_ID,
      {
        doctor_id: '00000000-0000-0000-0000-000000000201',
        clinic_service_id: '00000000-0000-0000-0000-000000000301',
        date: clinicToday,
      },
      expect.any(AbortSignal),
    );
    expect(mockedRescheduleAppointment).not.toHaveBeenCalled();

    fireEvent.change(timeSelect, { target: { value: '10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledTimes(2);
      expect(mockedRescheduleAppointment).toHaveBeenCalledWith(
        CLINIC_ID,
        'confirmed-1',
        'slot-10am',
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: 'Appointment time' })).not.toBeInTheDocument();
      expect(screen.getByText('10:00 AM')).toBeInTheDocument();
    });
  });

  it('can retry a failed slot lookup and blocks saving on a date with no openings', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('confirmed-1', 'Confirmed patient', clinicToday, 'confirmed'),
    ]);
    mockedFetchAvailableAppointmentSlots
      .mockRejectedValueOnce(new Error('Unable to load available times.'))
      .mockResolvedValue([]);

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Confirmed patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load available times.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading slots' }));

    expect(
      await screen.findByText('No available slots for this date. Choose another date.'),
    ).toHaveAttribute('role', 'status');
    expect(screen.getByRole('combobox', { name: 'Appointment time' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(mockedRescheduleAppointment).not.toHaveBeenCalled();
  });

  it('keeps the time editor open when the selected slot becomes unavailable while saving', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('confirmed-1', 'Concurrent booking patient', clinicToday, 'confirmed'),
    ]);
    const firstSlot = appointmentSlotRow('slot-10am', clinicToday, '10:00', '10:30');
    mockedFetchAvailableAppointmentSlots
      .mockResolvedValueOnce([firstSlot])
      .mockResolvedValueOnce([firstSlot])
      .mockResolvedValue([appointmentSlotRow('slot-11am', clinicToday, '11:00', '11:30')]);
    mockedRescheduleAppointment.mockRejectedValue(
      new Error('No slots are available at that time. Please choose another time.'),
    );

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Concurrent booking patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Time' }));
    const timeSelect = screen.getByRole('combobox', { name: 'Appointment time' });
    await within(timeSelect).findByRole('option', { name: '10:00 AM' });
    fireEvent.change(timeSelect, { target: { value: '10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('No slots are available at that time. Please choose another time.'),
    ).toHaveAttribute('role', 'alert');
    expect(mockedRescheduleAppointment).toHaveBeenCalledWith(CLINIC_ID, 'confirmed-1', 'slot-10am');
    await within(timeSelect).findByRole('option', { name: '11:00 AM' });
    expect(within(timeSelect).queryByRole('option', { name: '10:00 AM' })).not.toBeInTheDocument();
    expect(timeSelect).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('looks up availability on the edited date before rescheduling', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    const newDate = shiftDate(clinicToday, 2);
    mockedFetchAppointments
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Cross-date patient', clinicToday, 'confirmed'),
      ])
      .mockResolvedValueOnce([
        appointmentRow('confirmed-1', 'Cross-date patient', newDate, 'confirmed', '10:00:00'),
      ]);
    const initialSlots = deferred<AppointmentAvailableSlotApiRow[]>();
    mockedFetchAvailableAppointmentSlots
      .mockReturnValueOnce(initialSlots.promise)
      .mockResolvedValue([appointmentSlotRow('future-slot-10am', newDate, '10:00', '10:30')]);
    mockedRescheduleAppointment.mockResolvedValue({ appointment: {} });

    render(<AppointmentsPageContent />);

    expect(await screen.findByText('Cross-date patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Time' }));
    expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledTimes(1);
    const initialSignal = mockedFetchAvailableAppointmentSlots.mock.calls[0]?.[2];
    fireEvent.change(screen.getByLabelText('Appointment date'), {
      target: { value: newDate },
    });
    expect(initialSignal?.aborted).toBe(true);
    const timeSelect = screen.getByRole('combobox', { name: 'Appointment time' });
    await within(timeSelect).findByRole('option', { name: '10:00 AM' });
    await act(async () => {
      initialSlots.resolve([
        appointmentSlotRow('previous-date-slot', clinicToday, '11:00', '11:30'),
      ]);
    });
    expect(within(timeSelect).queryByRole('option', { name: '11:00 AM' })).not.toBeInTheDocument();
    fireEvent.change(timeSelect, {
      target: { value: '10:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledWith(
        CLINIC_ID,
        {
          doctor_id: '00000000-0000-0000-0000-000000000201',
          clinic_service_id: '00000000-0000-0000-0000-000000000301',
          date: newDate,
        },
        expect.any(AbortSignal),
      );
      expect(mockedRescheduleAppointment).toHaveBeenCalledWith(
        CLINIC_ID,
        'confirmed-1',
        'future-slot-10am',
      );
    });
  });

  it('maps completed appointment activity into the requests block', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    mockedFetchAppointments.mockResolvedValue([]);
    mockedFetchAppointmentActivity.mockResolvedValue([
      appointmentActivityRow(
        'activity-1',
        'Rescheduled activity patient',
        'reschedule',
        clinicToday,
        shiftDate(clinicToday, 1),
      ),
    ]);

    render(<AppointmentsPageContent />);

    const activityBlock = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(activityBlock).getByText('Rescheduled activity patient')).toBeInTheDocument();
  });

  it('shows completed activity only within its three-day retention window', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    const futureAppointment = shiftDate(clinicToday, 7);
    mockedFetchAppointments.mockResolvedValue([]);
    mockedFetchAppointmentActivity.mockResolvedValue([
      appointmentActivityRow(
        'cancel-retained',
        'Retained cancellation',
        'cancel',
        shiftDate(clinicToday, -5),
        shiftDate(clinicToday, -3),
      ),
      appointmentActivityRow(
        'cancel-expired',
        'Expired cancellation',
        'cancel',
        shiftDate(clinicToday, -5),
        shiftDate(clinicToday, -4),
      ),
      appointmentActivityRow(
        'reschedule-retained',
        'Retained reschedule',
        'reschedule',
        shiftDate(clinicToday, -5),
        shiftDate(clinicToday, -3),
      ),
      {
        ...appointmentActivityRow(
          'reschedule-expired',
          'Expired reschedule',
          'reschedule',
          shiftDate(clinicToday, -5),
          futureAppointment,
        ),
        occurred_at: `${shiftDate(clinicToday, -4)}T08:00:00.000Z`,
      },
    ]);

    render(<AppointmentsPageContent />);

    const activityBlock = await screen.findByRole('region', { name: 'Appointment requests' });
    expect(within(activityBlock).getByText('Retained cancellation')).toBeInTheDocument();
    expect(within(activityBlock).getByText('Retained reschedule')).toBeInTheDocument();
    expect(within(activityBlock).queryByText('Expired cancellation')).not.toBeInTheDocument();
    expect(within(activityBlock).queryByText('Expired reschedule')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter appointments by date'), {
      target: { value: futureAppointment },
    });
    expect(within(activityBlock).queryByText('Expired reschedule')).not.toBeInTheDocument();
  });

  it('loads only visible appointment statuses and defers manual-booking reference data', async () => {
    mockedFetchAppointments.mockResolvedValue([]);

    render(<AppointmentsPageContent />);

    await waitFor(() => {
      expect(mockedFetchAppointments).toHaveBeenCalledWith(
        CLINIC_ID,
        ['pending_confirmation', 'confirmed', 'visited', 'no_show'],
        expect.any(AbortSignal),
      );
    });
    expect(mockedFetchAppointmentActionRequests).toHaveBeenCalledTimes(1);
    expect(mockedFetchAppointmentActivity).toHaveBeenCalledTimes(1);
    expect(mockedFetchClinicSettings).toHaveBeenCalledTimes(1);
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    expect(mockedFetchServices).not.toHaveBeenCalled();
    expect(mockedFetchDoctorServices).not.toHaveBeenCalled();
  });

  it('does not request admin-only resources for a doctor', async () => {
    effectiveRole = 'doctor';
    mockedFetchAppointments.mockResolvedValue([]);

    render(<AppointmentsPageContent />);

    await waitFor(() => expect(mockedFetchAppointments).toHaveBeenCalledTimes(1));
    expect(mockedFetchAppointmentActionRequests).not.toHaveBeenCalled();
    expect(mockedFetchAppointmentActivity).not.toHaveBeenCalled();
    expect(mockedFetchClinicSettings).not.toHaveBeenCalled();
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    expect(mockedFetchServices).not.toHaveBeenCalled();
    expect(mockedFetchDoctorServices).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'New appointment' })).not.toBeInTheDocument();
  });

  it('loads manual-booking reference data on first use and reuses the clinic cache', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    mockedFetchDoctors.mockResolvedValue([
      {
        id: 'doctor-1',
        name: 'Dr One',
        qualification: null,
        user_id: null,
        active: true,
      },
    ]);
    mockedFetchServices.mockResolvedValue([
      {
        id: 'service-1',
        service_name: 'General Consultation',
        service_key: 'general_consultation',
        active: true,
      },
    ]);
    mockedFetchDoctorServices.mockResolvedValue([
      {
        id: 'mapping-1',
        doctor_id: 'doctor-1',
        clinic_service_id: 'service-1',
        consultation_fee_amount: null,
        active: true,
      },
    ]);

    render(<AppointmentsPageContent />);

    const newAppointment = await screen.findByRole('button', { name: 'New appointment' });
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    fireEvent.click(newAppointment);

    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
    expect(mockedFetchDoctors).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal));
    expect(mockedFetchServices).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal));
    expect(mockedFetchDoctorServices).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal));

    fireEvent.click(screen.getByRole('button', { name: 'Close manual appointment' }));
    fireEvent.click(screen.getByRole('button', { name: 'New appointment' }));
    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(1);
    expect(mockedFetchServices).toHaveBeenCalledTimes(1);
    expect(mockedFetchDoctorServices).toHaveBeenCalledTimes(1);
  });

  it('keeps the manual modal closed after a reference-data failure and supports retry', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    mockedFetchDoctors.mockRejectedValueOnce(new Error('Doctors unavailable'));

    render(<AppointmentsPageContent />);

    fireEvent.click(await screen.findByRole('button', { name: 'New appointment' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Unable to load appointment booking options. Please try again.',
    );
    expect(
      screen.queryByRole('dialog', { name: 'New manual appointment' }),
    ).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(2);
    expect(mockedFetchServices).toHaveBeenCalledTimes(2);
    expect(mockedFetchDoctorServices).toHaveBeenCalledTimes(2);
  });

  it('ignores an older clinic response after the active clinic changes', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    const firstClinicResponse = deferred<AppointmentApiRow[]>();
    const secondClinicResponse = deferred<AppointmentApiRow[]>();
    mockedFetchAppointments.mockImplementation((clinicId) =>
      clinicId === CLINIC_ID ? firstClinicResponse.promise : secondClinicResponse.promise,
    );

    const { rerender } = render(<AppointmentsPageContent />);
    await waitFor(() => expect(mockedFetchAppointments).toHaveBeenCalledTimes(1));

    activeClinicId = SECOND_CLINIC_ID;
    rerender(<AppointmentsPageContent />);
    await waitFor(() => expect(mockedFetchAppointments).toHaveBeenCalledTimes(2));

    await act(async () => {
      secondClinicResponse.resolve([
        appointmentRow('second-clinic', 'Second clinic patient', clinicToday),
      ]);
    });
    expect(await screen.findByText('Second clinic patient')).toBeInTheDocument();

    await act(async () => {
      firstClinicResponse.resolve([
        appointmentRow('first-clinic', 'First clinic patient', clinicToday),
      ]);
    });
    expect(screen.queryByText('First clinic patient')).not.toBeInTheDocument();
    expect(screen.getByText('Second clinic patient')).toBeInTheDocument();
  });

  it('cancels an edit-time slot lookup and does not mutate after leaving the page', async () => {
    const clinicToday = getClinicDate(new Date(), 'Asia/Kolkata');
    const slotsResponse = deferred<Awaited<ReturnType<typeof fetchAvailableAppointmentSlots>>>();
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow('confirmed-navigation', 'Navigation patient', clinicToday, 'confirmed'),
    ]);
    const slot = appointmentSlotRow('slot-after-navigation', clinicToday, '10:00', '10:30');
    mockedFetchAvailableAppointmentSlots
      .mockResolvedValueOnce([slot])
      .mockReturnValueOnce(slotsResponse.promise);

    const { unmount } = render(<AppointmentsPageContent />);

    expect(await screen.findByText('Navigation patient')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Time' }));
    const timeSelect = screen.getByRole('combobox', { name: 'Appointment time' });
    await within(timeSelect).findByRole('option', { name: '10:00 AM' });
    fireEvent.change(timeSelect, { target: { value: '10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mockedFetchAvailableAppointmentSlots).toHaveBeenCalledTimes(2));
    const requestSignal = mockedFetchAvailableAppointmentSlots.mock.calls[1]?.[2];
    unmount();
    expect(requestSignal?.aborted).toBe(true);

    await act(async () => {
      slotsResponse.resolve([slot]);
      await Promise.resolve();
    });

    expect(mockedRescheduleAppointment).not.toHaveBeenCalled();
  });
});

describe('Appointments getting started', () => {
  it('replaces empty sections with saved-setup guidance for a new clinic', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: emptySetup,
      error: null,
      refresh: refreshSetup,
    });
    render(<AppointmentsPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Get your clinic ready for appointments' }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link')
        .some((link) => link.getAttribute('href') === '/clinic-setup?section=doctors'),
    ).toBe(true);
    expect(screen.queryByRole('region', { name: 'Pending confirmation' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter appointments by date')).not.toBeInTheDocument();
    expect(screen.queryByText('You can also add an appointment manually.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New appointment' })).not.toBeInTheDocument();
    expect(mockedFetchDoctors).not.toHaveBeenCalled();
    expect(mockedFetchServices).not.toHaveBeenCalled();
    expect(mockedFetchDoctorServices).not.toHaveBeenCalled();
  });

  it('offers manual appointment creation after the doctor step is saved', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: doctorReadySetup,
      error: null,
      refresh: refreshSetup,
    });

    render(<AppointmentsPageContent />);

    expect(
      await screen.findByText('You can also add an appointment manually.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New appointment' }));
    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
  });

  it('offers the existing booking flow after setup is saved', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    render(<AppointmentsPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Your appointments will appear here' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New appointment' }));
    expect(
      await screen.findByRole('dialog', { name: 'New manual appointment' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pending confirmation' })).not.toBeInTheDocument();
  });

  it('does not restart guidance or allow manual booking after a completed clinic loses all doctors', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: historicallyCompletedEmptySetup,
      error: null,
      refresh: refreshSetup,
    });

    render(<AppointmentsPageContent />);

    expect(
      await screen.findByRole('heading', { name: 'Your appointments will appear here' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Get your clinic ready for appointments' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New appointment' })).not.toBeInTheDocument();
  });

  it('keeps setup failures distinct and allows retry', async () => {
    mockedFetchAppointments.mockResolvedValue([]);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'error',
      data: null,
      error: 'Setup check failed',
      refresh: refreshSetup,
    });
    render(<AppointmentsPageContent />);
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t check your clinic setup');
    fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
    expect(refreshSetup).toHaveBeenCalledOnce();
    expect(screen.queryByText('Get your clinic ready for appointments')).not.toBeInTheDocument();
  });

  it('preserves activity even if other setup is incomplete', async () => {
    mockedFetchAppointments.mockResolvedValue([
      appointmentRow(
        'existing',
        'Existing patient',
        getClinicDate(new Date(), 'Asia/Kolkata'),
        'pending_confirmation',
      ),
    ]);
    vi.mocked(useClinicSetupStatus).mockReturnValue({
      status: 'ready',
      data: emptySetup,
      error: null,
      refresh: refreshSetup,
    });
    render(<AppointmentsPageContent />);
    expect(await screen.findByText('Existing patient')).toBeInTheDocument();
    expect(screen.queryByText('Get your clinic ready for appointments')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New appointment' })).not.toBeInTheDocument();
    expect(vi.mocked(useClinicSetupStatus)).toHaveBeenLastCalledWith(true);
  });
});
