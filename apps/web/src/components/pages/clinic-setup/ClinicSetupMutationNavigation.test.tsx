import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingRules } from './BookingRules';
import { DoctorManagement } from './DoctorManagement';
import { DoctorSchedule } from './DoctorSchedule';
import { HolidaySetup } from './HolidaySetup';
import { notifyClinicDoctorDetailsUpdated } from './clinicSetupEvents';
import {
  confirmBookingRule,
  createDoctor,
  createDoctorService,
  deleteDoctor,
  fetchAllDoctorSchedules,
  fetchBookingRules,
  fetchDoctors,
  fetchDoctorServices,
  fetchHolidays,
  fetchServices,
  patchBookingRule,
  patchHoliday,
  type BookingRuleApiRow,
  type HolidayApiRow,
} from '@/lib/api/clinic-clinical';
import { previewBookingRuleChange } from '@/lib/api/clinic-subscription';

const FIRST_CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const SECOND_CLINIC_ID = '00000000-0000-0000-0000-000000000002';
const DOCTOR_ID = '00000000-0000-0000-0000-000000000101';
const ADDED_DOCTOR_ID = '00000000-0000-0000-0000-000000000102';
const DOCTOR = {
  id: DOCTOR_ID,
  name: 'Dr. Context',
  qualification: 'MD',
  user_id: null,
  active: true,
};
const ADDED_DOCTOR = { ...DOCTOR, id: ADDED_DOCTOR_ID, name: 'Dr. Added' };
let activeClinicId = FIRST_CLINIC_ID;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function bookingRule(id: string, serviceId: string): BookingRuleApiRow {
  return {
    id,
    doctor_id: DOCTOR_ID,
    clinic_service_id: serviceId,
    slot_duration_minutes: 30,
    capacity_per_slot: 1,
    booking_horizon_days: 30,
    version: 1,
    active: true,
  };
}

const FIRST_RULE = bookingRule('rule-1', 'service-1');
const SECOND_RULE = bookingRule('rule-2', 'service-2');
const FIRST_HOLIDAY: HolidayApiRow = {
  id: 'holiday-1',
  holiday_date: '2026-10-02',
  reason: 'First closure',
  is_full_day: true,
  active: true,
  applies_to_clinic: true,
  doctor_ids: [],
};
const SECOND_HOLIDAY: HolidayApiRow = {
  ...FIRST_HOLIDAY,
  id: 'holiday-2',
  holiday_date: '2026-10-03',
  reason: 'Second closure',
};

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin', me: { clinics: [] } }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/components/clinic/ClinicProfileProvider', () => ({
  useClinicProfile: () => ({ profile: { timezone: 'Asia/Kolkata' }, status: 'ready' }),
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  confirmBookingRule: vi.fn(),
  createDoctor: vi.fn(),
  createDoctorService: vi.fn(),
  createHoliday: vi.fn(),
  deleteDoctor: vi.fn(),
  fetchAllDoctorSchedules: vi.fn(),
  fetchBookingRules: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorServices: vi.fn(),
  fetchHolidays: vi.fn(),
  fetchServices: vi.fn(),
  patchBookingRule: vi.fn(),
  patchHoliday: vi.fn(),
  replaceAllDoctorSchedules: vi.fn(),
  replaceDoctorSchedules: vi.fn(),
}));

vi.mock('@/lib/api/clinic-subscription', () => ({
  previewBookingRuleChange: vi.fn(),
}));

vi.mock('@/lib/api/slot-updates', () => ({
  fetchSlotUpdateStatus: vi.fn().mockResolvedValue({ state: 'ready', remaining: 0, failed: 0 }),
  retrySlotUpdates: vi.fn(),
}));

const mockedFetchBookingRules = vi.mocked(fetchBookingRules);
const mockedFetchDoctors = vi.mocked(fetchDoctors);
const mockedFetchHolidays = vi.mocked(fetchHolidays);
const mockedPatchBookingRule = vi.mocked(patchBookingRule);
const mockedPatchHoliday = vi.mocked(patchHoliday);
const mockedPreviewBookingRuleChange = vi.mocked(previewBookingRuleChange);

beforeEach(() => {
  activeClinicId = FIRST_CLINIC_ID;
  vi.clearAllMocks();
  mockedPreviewBookingRuleChange.mockResolvedValue({
    blocked: false,
    conflicts: [],
  });
  mockedFetchBookingRules.mockImplementation((clinicId) =>
    Promise.resolve(clinicId === FIRST_CLINIC_ID ? [FIRST_RULE, SECOND_RULE] : []),
  );
  mockedFetchDoctors.mockImplementation(async (clinicId) =>
    clinicId === FIRST_CLINIC_ID ? [DOCTOR] : [],
  );
  vi.mocked(fetchAllDoctorSchedules).mockResolvedValue([]);
  mockedFetchHolidays.mockImplementation((clinicId) =>
    Promise.resolve(clinicId === FIRST_CLINIC_ID ? [FIRST_HOLIDAY, SECOND_HOLIDAY] : []),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Clinic Setup mutation navigation safety', () => {
  it('updates all doctor pickers after adding or removing a doctor from the same page', async () => {
    const service = {
      id: FIRST_RULE.clinic_service_id,
      service_key: 'general_consultation',
      service_name: 'General Consultation',
      active: true,
    };
    const doctorService = (id: string) => ({
      id: `mapping-${id}`,
      doctor_id: id,
      clinic_service_id: service.id,
      consultation_fee_amount: '0.00',
      active: true,
    });
    const mockDoctorRows = (rows: typeof DOCTOR[]) => {
      mockedFetchDoctors.mockResolvedValue(rows);
      vi.mocked(fetchDoctorServices).mockResolvedValue(rows.map(({ id }) => doctorService(id)));
      mockedFetchBookingRules.mockResolvedValue(
        rows.map(({ id }) => ({ ...FIRST_RULE, id: `rule-${id}`, doctor_id: id })),
      );
    };
    mockDoctorRows([DOCTOR]);
    vi.mocked(fetchServices).mockResolvedValue([service]);
    mockedFetchHolidays.mockResolvedValue([]);
    vi.mocked(createDoctor).mockResolvedValueOnce(ADDED_DOCTOR);
    vi.mocked(createDoctorService).mockImplementationOnce(async () => {
      mockDoctorRows([DOCTOR, ADDED_DOCTOR]);
      return doctorService(ADDED_DOCTOR_ID);
    });
    vi.mocked(deleteDoctor).mockImplementationOnce(async () => {
      mockDoctorRows([DOCTOR]);
    });

    render(
      <>
        <section aria-label="Doctors panel">
          <DoctorManagement />
        </section>
        <section aria-label="Schedules panel">
          <DoctorSchedule />
        </section>
        <section aria-label="Booking panel">
          <BookingRules />
        </section>
        <section aria-label="Holiday panel">
          <HolidaySetup />
        </section>
      </>,
    );
    const doctors = within(screen.getByRole('region', { name: 'Doctors panel' }));
    const schedules = within(screen.getByRole('region', { name: 'Schedules panel' }));
    const booking = within(screen.getByRole('region', { name: 'Booking panel' }));
    const holidays = within(screen.getByRole('region', { name: 'Holiday panel' }));
    await schedules.findByRole('combobox', { name: 'Select doctor' });
    await booking.findByRole('combobox', { name: 'Select doctor' });
    fireEvent.click(await holidays.findByRole('button', { name: 'Edit' }));
    fireEvent.click(holidays.getByRole('button', { name: '+ Add holiday' }));
    fireEvent.change(holidays.getByLabelText('Holiday reason'), { target: { value: 'Draft leave' } });
    fireEvent.click(holidays.getByRole('checkbox', { name: 'Applies to whole clinic' }));

    await act(async () => notifyClinicDoctorDetailsUpdated(SECOND_CLINIC_ID));
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(4);

    fireEvent.click(await doctors.findByRole('button', { name: 'Edit' }));
    fireEvent.click(doctors.getByRole('button', { name: '+ Add doctor' }));
    const newDoctor = within(doctors.getAllByTestId('doctor-editor-row')[1]!);
    fireEvent.change(newDoctor.getByLabelText('Doctor name'), { target: { value: 'Added' } });
    fireEvent.change(newDoctor.getByLabelText('Service for Dr. Added'), {
      target: { value: service.service_key },
    });
    fireEvent.click(doctors.getByRole('button', { name: 'Save' }));
    expect(await schedules.findByRole('option', { name: 'Dr. Added' })).toBeInTheDocument();
    expect(await booking.findByRole('option', { name: 'Dr. Added' })).toBeInTheDocument();
    expect(await holidays.findByRole('checkbox', { name: 'Dr. Added' })).toBeInTheDocument();
    expect(holidays.getByLabelText('Holiday reason')).toHaveValue('Draft leave');

    for (const panel of [schedules, booking]) {
      fireEvent.change(panel.getByRole('combobox', { name: 'Select doctor' }), {
        target: { value: ADDED_DOCTOR_ID },
      });
      fireEvent.click(panel.getByRole('button', { name: 'Edit' }));
    }
    fireEvent.click(holidays.getByRole('checkbox', { name: 'Dr. Added' }));
    fireEvent.click(doctors.getByRole('button', { name: 'Edit' }));
    fireEvent.click(doctors.getByRole('button', { name: 'Remove Dr. Added' }));
    fireEvent.click(doctors.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(schedules.getByRole('combobox', { name: 'Select doctor' })).toHaveValue('all');
      expect(booking.getByRole('combobox', { name: 'Select doctor' })).toHaveValue(DOCTOR_ID);
      expect(holidays.getByRole('checkbox', { name: 'Dr. Context' })).toBeInTheDocument();
    });
    expect(schedules.queryByRole('option', { name: 'Dr. Added' })).not.toBeInTheDocument();
    expect(booking.queryByRole('option', { name: 'Dr. Added' })).not.toBeInTheDocument();
    expect(holidays.queryByRole('checkbox', { name: 'Dr. Added' })).not.toBeInTheDocument();
    expect(schedules.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(booking.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(holidays.getByLabelText('Holiday reason')).toHaveValue('Draft leave');
  });

  it('refreshes the roster after an in-progress booking-rule save completes', async () => {
    const confirmation = deferred<{ booking_rules_confirmed: boolean }>();
    vi.mocked(confirmBookingRule).mockReturnValueOnce(confirmation.promise);
    render(<BookingRules />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(confirmBookingRule).toHaveBeenCalledOnce();

    mockedFetchDoctors.mockResolvedValue([DOCTOR, ADDED_DOCTOR]);
    mockedFetchBookingRules.mockResolvedValue([
      FIRST_RULE,
      { ...SECOND_RULE, doctor_id: ADDED_DOCTOR_ID },
    ]);
    await act(async () => notifyClinicDoctorDetailsUpdated(FIRST_CLINIC_ID));
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(1);

    await act(async () => confirmation.resolve({ booking_rules_confirmed: true }));
    expect(await screen.findByRole('option', { name: 'Dr. Added' })).toBeInTheDocument();
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(2);
  });

  it('confirms the displayed defaults when an admin saves the onboarding step unchanged', async () => {
    vi.mocked(confirmBookingRule).mockResolvedValue({ booking_rules_confirmed: true });
    render(<BookingRules />);
    expect(confirmBookingRule).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Booking rules saved.');
    expect(confirmBookingRule).toHaveBeenCalledWith(FIRST_CLINIC_ID, FIRST_RULE.id, {
      slot_duration_minutes: 30,
      capacity_per_slot: 1,
    });
    expect(patchBookingRule).not.toHaveBeenCalled();
  });

  it('edits only the latest rule of each service, not the earlier effective snapshots', async () => {
    mockedFetchBookingRules.mockResolvedValue([
      { ...FIRST_RULE, id: 'snapshot', version: 1 },
      { ...FIRST_RULE, version: 3 },
    ]);
    mockedPatchBookingRule.mockResolvedValue({ ...FIRST_RULE, version: 4, capacity_per_slot: 2 });
    render(<BookingRules />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Capacity per slot'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockedPatchBookingRule).toHaveBeenCalledTimes(1));
    expect(mockedPatchBookingRule).toHaveBeenCalledWith(FIRST_CLINIC_ID, FIRST_RULE.id, {
      capacity_per_slot: 2,
    });
  });
  it('does not display or allow editing the horizon or retired edit settings', async () => {
    render(<BookingRules />);
    const edit = await screen.findByRole('button', { name: 'Edit' });
    expect(
      screen.queryByText(/Booking horizon|Edit cutoff|Max edit shift/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Doctor service edit')).not.toBeInTheDocument();
    fireEvent.click(edit);
    expect(
      screen.queryByLabelText(/Booking horizon|Edit cutoff|Max edit shift/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: 'Allow doctor service edit' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
  });

  it.each(['Slot duration (minutes)', 'Capacity per slot'])(
    'keeps %s digits-only and allows clearing and typing fresh',
    async (label) => {
      render(<BookingRules />);
      fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
      const input = screen.getByRole('textbox', { name: label });
      expect(input).toHaveAttribute('type', 'text');
      expect(input).toHaveAttribute('inputmode', 'numeric');
      fireEvent.change(input, { target: { value: '' } });
      expect(input).toHaveValue('');
      for (const invalid of ['e', '-', '+', '.', '1e2', 'abc']) {
        fireEvent.change(input, { target: { value: invalid } });
        expect(input).toHaveValue('');
      }
      fireEvent.change(input, { target: { value: '25' } });
      expect(input).toHaveValue('25');
    },
  );

  it.each(['0', '5', '10', '14'])(
    'rejects a slot duration of %s minutes before any API update',
    async (duration) => {
      render(<BookingRules />);
      fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
      fireEvent.change(screen.getByLabelText('Slot duration (minutes)'), {
        target: { value: duration },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('Slot duration must be a number between 15 and 120.'),
      ).toBeInTheDocument();
      expect(mockedPatchBookingRule).not.toHaveBeenCalled();
    },
  );

  it('allows blank booking numbers during editing and validates before sending a numeric update', async () => {
    mockedPatchBookingRule.mockImplementation(async (_clinicId, ruleId, patch) => ({
      ...FIRST_RULE,
      id: ruleId,
      ...patch,
    }));
    render(<BookingRules />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const capacity = screen.getByRole('textbox', { name: 'Capacity per slot' });
    fireEvent.change(capacity, { target: { value: '' } });
    expect(capacity).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Capacity per slot must be a number between 1 and 10.'),
    ).toBeInTheDocument();
    expect(mockedPatchBookingRule).not.toHaveBeenCalled();
    fireEvent.change(capacity, { target: { value: '3' } });
    expect(capacity).toHaveValue('3');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockedPatchBookingRule).toHaveBeenCalledTimes(2));
    expect(mockedPatchBookingRule).toHaveBeenCalledWith(FIRST_CLINIC_ID, FIRST_RULE.id, {
      capacity_per_slot: 3,
    });
  });

  it('does not patch later booking rules after an A-B-A clinic switch', async () => {
    const firstPatch = deferred<BookingRuleApiRow>();
    mockedPatchBookingRule.mockReturnValueOnce(firstPatch.promise);

    const { rerender } = render(<BookingRules />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Capacity per slot'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedPatchBookingRule).toHaveBeenCalledTimes(1);
    });

    activeClinicId = SECOND_CLINIC_ID;
    rerender(<BookingRules />);
    activeClinicId = FIRST_CLINIC_ID;
    rerender(<BookingRules />);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();

    await act(async () => {
      firstPatch.resolve({ ...FIRST_RULE, capacity_per_slot: 3 });
      await firstPatch.promise;
    });

    expect(mockedPatchBookingRule).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Failed to save booking rules.')).not.toBeInTheDocument();
  });

  it('stops a multi-holiday save before issuing the next write after an A-B-A switch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
    const firstPatch = deferred<HolidayApiRow>();
    mockedPatchHoliday.mockReturnValueOnce(firstPatch.promise);

    const { rerender } = render(<HolidaySetup />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    for (const removeButton of screen.getAllByRole('button', { name: /^Remove holiday / })) {
      fireEvent.click(removeButton);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedPatchHoliday).toHaveBeenCalledTimes(1);
    });

    activeClinicId = SECOND_CLINIC_ID;
    rerender(<HolidaySetup />);
    activeClinicId = FIRST_CLINIC_ID;
    rerender(<HolidaySetup />);
    expect(await screen.findByText('First closure')).toBeInTheDocument();

    await act(async () => {
      firstPatch.resolve({ ...FIRST_HOLIDAY, active: false });
      await firstPatch.promise;
    });

    expect(mockedPatchHoliday).toHaveBeenCalledTimes(1);
    expect(screen.getByText('First closure')).toBeInTheDocument();
    expect(screen.getByText('Second closure')).toBeInTheDocument();
  });
});
