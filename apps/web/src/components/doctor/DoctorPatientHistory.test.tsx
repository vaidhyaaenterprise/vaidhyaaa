import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DoctorPatientHistory } from './DoctorPatientHistory';
import {
  searchPatientHistory,
  type PatientHistoryApiRow,
  type PatientHistoryItemApiRow,
} from '@/lib/api/clinic-clinical';
import { updateAppointmentStatus } from '@/lib/api/appointments';
import { recordDoctorPortalEvent } from '@/lib/api/doctor-activity';
import { recordAdminPortalEvent } from '@/lib/api/clinic-activity';

let effectiveRole: 'admin' | 'doctor' = 'admin';
let activeClinicId = 'clinic-1';
let clinicRole: {
  clinic_id: string;
  role: 'clinic_admin' | 'doctor';
  doctor_id: string | null;
  active: boolean;
} | null = null;

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole, clinicRole }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  searchPatientHistory: vi.fn(),
}));

vi.mock('@/lib/api/appointments', () => ({ updateAppointmentStatus: vi.fn() }));
vi.mock('@/lib/api/doctor-activity', () => ({
  recordDoctorPortalEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/api/clinic-activity', () => ({
  recordAdminPortalEvent: vi.fn().mockResolvedValue(undefined),
}));

const mockedSearchPatientHistory = vi.mocked(searchPatientHistory);
const mockedUpdateAppointmentStatus = vi.mocked(updateAppointmentStatus);

beforeEach(() => {
  effectiveRole = 'admin';
  activeClinicId = 'clinic-1';
  clinicRole = null;
  vi.clearAllMocks();
  mockedSearchPatientHistory.mockReset();
  mockedUpdateAppointmentStatus.mockReset();
  vi.mocked(recordAdminPortalEvent).mockReset().mockResolvedValue(undefined);
  vi.mocked(recordDoctorPortalEvent).mockReset().mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('DoctorPatientHistory API loading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not query on tab entry and cancels an active search on navigation', async () => {
    mockedSearchPatientHistory.mockImplementation(
      (_clinicId, _query, signal) =>
        new Promise<never>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const { unmount } = render(<DoctorPatientHistory />);
    expect(mockedSearchPatientHistory).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));

    await waitFor(() => expect(mockedSearchPatientHistory).toHaveBeenCalledTimes(1));
    const signal = mockedSearchPatientHistory.mock.calls[0]?.[2];
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);

    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

const appointment: PatientHistoryItemApiRow = {
  kind: 'appointment',
  id: 'appointment-1',
  at: '2026-11-12T09:00:00Z',
  doctor_id: 'doctor-1',
  doctor_name: 'Kumar',
  clinic_service_id: 'service-1',
  clinic_service_name: 'General consultation',
  reason_for_visit: 'First reason',
  status: 'confirmed',
};
const patient: PatientHistoryApiRow = {
  id: 'patient-1',
  name: 'Rajan',
  phone: '9876543210',
  gender: null,
  age: 60,
  date_of_birth: null,
  history: [
    appointment,
    {
      ...appointment,
      id: 'appointment-2',
      at: '2026-11-11T09:00:00Z',
      reason_for_visit: 'Second reason',
    },
  ],
};

describe('Patient history appointment links', () => {
  const lookup = { phone: '9876543210', appointmentId: appointment.id, clinicId: 'clinic-1' };

  it('shows the clinic appointment and visit clocks in the results and timeline', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      {
        ...patient,
        history: [
          {
            ...appointment,
            kind: 'visit',
            id: 'visit-1',
            at: '2026-11-11T18:45:00Z',
            appointment_request_id: appointment.id,
            status: 'visited',
          },
          {
            ...appointment,
            id: 'separate-appointment',
            at: '2026-11-11T18:40:00Z',
            at_local: '2026-11-12T00:10:00',
          },
        ],
      },
    ]);
    render(<DoctorPatientHistory initialLookup={lookup} />);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('12/11/2026, 12:10 am')).toBeInTheDocument();
    expect(within(dialog).getByText('12/11/2026, 12:15 am')).toBeInTheDocument();
    expect(screen.getByText('Last visited: 12/11/2026, 12:15 am')).toBeInTheDocument();
  });

  it('opens the matching appointment patient among family members sharing the linked phone', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      {
        ...patient,
        id: 'relative-1',
        name: 'Family member',
        history: [{ ...appointment, id: 'relative-appointment' }],
      },
      patient,
    ]);
    render(<DoctorPatientHistory initialLookup={lookup} />);
    expect(screen.getByLabelText('Phone')).toHaveValue(lookup.phone);
    expect(screen.getByLabelText('Patient Name')).toHaveValue('');
    expect(screen.getByLabelText('Date')).toHaveValue('');
    await waitFor(() =>
      expect(mockedSearchPatientHistory).toHaveBeenCalledWith(
        'clinic-1',
        { phone: lookup.phone },
        expect.any(AbortSignal),
      ),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: patient.name })).toBeInTheDocument();
    expect(within(dialog).queryByText('Family member')).not.toBeInTheDocument();
    expect(within(dialog).getByText('First reason')).toBeInTheDocument();
    expect(within(dialog).getByText('Second reason')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.change(screen.getByLabelText('Patient Name'), { target: { value: 'Other name' } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockedSearchPatientHistory).toHaveBeenCalledOnce();
  });

  it('recognizes a linked visit without requiring an appointment timeline row', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      {
        ...patient,
        history: [
          {
            ...appointment,
            kind: 'visit',
            id: 'visit-1',
            appointment_request_id: appointment.id,
            status: 'visited',
          },
        ],
      },
    ]);
    render(<DoctorPatientHistory initialLookup={lookup} />);
    expect(within(await screen.findByRole('dialog')).getByText('Visited')).toBeInTheDocument();
  });

  it('leaves selection to the user if the requested appointment is absent', async () => {
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    render(<DoctorPatientHistory initialLookup={{ ...lookup, appointmentId: 'missing' }} />);
    expect(await screen.findByRole('button', { name: /View details/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not choose between multiple patients matching the appointment', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      patient,
      { ...patient, id: 'duplicate-identity', name: 'Other patient' },
    ]);
    render(<DoctorPatientHistory initialLookup={lookup} />);
    expect(await screen.findAllByRole('button', { name: /View details/ })).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a unique phone match without an appointment and does not repeat on rerender', async () => {
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    const { rerender } = render(<DoctorPatientHistory initialLookup={{ phone: lookup.phone }} />);
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }),
    );
    rerender(<DoctorPatientHistory initialLookup={{ phone: lookup.phone }} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockedSearchPatientHistory).toHaveBeenCalledOnce();
  });

  it('shows family matches for selection when a phone-only lookup is ambiguous', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      patient,
      { ...patient, id: 'relative-1', name: 'Family member', history: [] },
    ]);
    render(<DoctorPatientHistory initialLookup={{ phone: lookup.phone }} />);
    expect(await screen.findAllByRole('button', { name: /View details/ })).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows an empty lookup and supports a manual retry', async () => {
    mockedSearchPatientHistory.mockResolvedValue([]);
    render(<DoctorPatientHistory initialLookup={lookup} />);
    expect(await screen.findByText('No patient records found')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));
    expect(await screen.findByRole('button', { name: /View details/ })).toBeInTheDocument();
    expect(mockedSearchPatientHistory).toHaveBeenCalledTimes(2);
  });

  it('shows lookup failures without opening history and permits a manual retry', async () => {
    mockedSearchPatientHistory.mockRejectedValue(new Error('History temporarily unavailable'));
    render(<DoctorPatientHistory initialLookup={lookup} />);
    expect(await screen.findByText('History temporarily unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));
    expect(await screen.findByRole('button', { name: /View details/ })).toBeInTheDocument();
    expect(screen.queryByText('History temporarily unavailable')).not.toBeInTheDocument();
  });

  it('does not carry a linked phone or lookup into a different clinic', async () => {
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    const { rerender } = render(
      <DoctorPatientHistory initialLookup={{ ...lookup, clinicId: 'clinic-2' }} />,
    );
    expect(screen.getByLabelText('Phone')).toHaveValue('');
    expect(mockedSearchPatientHistory).not.toHaveBeenCalled();
    activeClinicId = 'clinic-2';
    rerender(<DoctorPatientHistory initialLookup={{ ...lookup, clinicId: 'clinic-2' }} />);
    await screen.findByRole('dialog');
    expect(mockedSearchPatientHistory).toHaveBeenCalledWith(
      'clinic-2',
      { phone: lookup.phone },
      expect.any(AbortSignal),
    );
    activeClinicId = 'clinic-3';
    rerender(<DoctorPatientHistory initialLookup={{ ...lookup, clinicId: 'clinic-2' }} />);
    expect(screen.getByLabelText('Phone')).toHaveValue('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(patient.name)).not.toBeInTheDocument();
    expect(mockedSearchPatientHistory).toHaveBeenCalledOnce();
  });
  it('aborts replaced and unmounted lookups and ignores a late response', async () => {
    let finishFirst!: (rows: PatientHistoryApiRow[]) => void;
    let finishSecond!: (rows: PatientHistoryApiRow[]) => void;
    mockedSearchPatientHistory
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecond = resolve;
          }),
      );
    const { rerender, unmount } = render(<DoctorPatientHistory initialLookup={lookup} />);
    const firstSignal = mockedSearchPatientHistory.mock.calls[0]![2]!;
    const nextPatient = {
      ...patient,
      id: 'next-patient',
      name: 'Next Patient',
      phone: '9123456789',
      history: [{ ...appointment, id: 'next-appointment' }],
    };
    const nextLookup = {
      phone: nextPatient.phone,
      appointmentId: 'next-appointment',
      clinicId: 'clinic-1',
    };
    rerender(<DoctorPatientHistory initialLookup={nextLookup} />);
    expect(firstSignal.aborted).toBe(true);
    await act(async () => finishSecond([nextPatient]));
    await act(async () => finishFirst([patient]));
    expect(within(screen.getByRole('dialog')).getByText('Next Patient')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByText(patient.name)).not.toBeInTheDocument();
    mockedSearchPatientHistory.mockImplementationOnce(() => new Promise(() => {}));
    rerender(<DoctorPatientHistory initialLookup={lookup} />);
    const unmountSignal = mockedSearchPatientHistory.mock.calls[2]![2]!;
    unmount();
    expect(unmountSignal.aborted).toBe(true);
  });

  it('discards a pending lookup when the signed-in role changes', async () => {
    let finishFirst!: (rows: PatientHistoryApiRow[]) => void;
    mockedSearchPatientHistory
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockResolvedValueOnce([]);
    const { rerender } = render(<DoctorPatientHistory initialLookup={lookup} />);
    const firstSignal = mockedSearchPatientHistory.mock.calls[0]![2]!;
    effectiveRole = 'doctor';
    clinicRole = { clinic_id: 'clinic-1', role: 'doctor', doctor_id: 'doctor-1', active: true };
    rerender(<DoctorPatientHistory initialLookup={lookup} />);
    expect(firstSignal.aborted).toBe(true);
    expect(await screen.findByText('No patient records found')).toBeInTheDocument();
    await act(async () => finishFirst([patient]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(patient.name)).not.toBeInTheDocument();
  });
});

describe('Patient history date filtering', () => {
  it('searches by date alone only after submission and keeps full patient history', async () => {
    mockedSearchPatientHistory.mockResolvedValue([
      {
        ...patient,
        history: [
          { ...appointment, status: 'cancelled' },
          { ...patient.history[1]!, status: 'no_show' },
        ],
      },
    ]);
    render(<DoctorPatientHistory />);
    const search = screen.getByRole('button', { name: 'Search History' });
    const date = screen.getByLabelText('Date');
    expect(search).toBeDisabled();
    expect(date).toHaveAttribute('placeholder', 'DD/MM/YYYY');
    const calendar = date.parentElement?.querySelector('input[type="date"]');
    expect(calendar).toBeInTheDocument();
    expect(calendar).not.toHaveAttribute('min');
    expect(calendar).not.toHaveAttribute('max');

    fireEvent.change(date, { target: { value: '12/11/2026' } });
    expect(search).toBeEnabled();
    expect(mockedSearchPatientHistory).not.toHaveBeenCalled();
    fireEvent.click(search);

    await waitFor(() =>
      expect(mockedSearchPatientHistory).toHaveBeenCalledWith(
        'clinic-1',
        { date: '2026-11-12' },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: /View details/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('First reason')).toBeInTheDocument();
    expect(within(dialog).getByText('Second reason')).toBeInTheDocument();
    expect(within(dialog).getByText('Cancelled')).toBeInTheDocument();
    expect(within(dialog).getByText('No show')).toBeInTheDocument();
  });

  it('combines the date with phone, patient name and age filters', async () => {
    mockedSearchPatientHistory.mockResolvedValue([]);
    render(<DoctorPatientHistory />);
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: ' 9876543210 ' } });
    fireEvent.change(screen.getByLabelText('Patient Name'), { target: { value: ' Rajan ' } });
    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-01-15' } });
    expect(mockedSearchPatientHistory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));

    await waitFor(() =>
      expect(mockedSearchPatientHistory).toHaveBeenCalledWith(
        'clinic-1',
        { phone: '9876543210', name: 'Rajan', age: 60, date: '2027-01-15' },
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText('No patient records found')).toBeInTheDocument();
    expect(
      screen.getByText(/Try a different phone, name, age, or appointment date/),
    ).toBeInTheDocument();
  });

  it('omits a cleared date and disables search when all filters are empty', async () => {
    mockedSearchPatientHistory.mockResolvedValue([]);
    render(<DoctorPatientHistory />);
    const date = screen.getByLabelText('Date');
    const search = screen.getByRole('button', { name: 'Search History' });
    fireEvent.change(date, { target: { value: '2026-10-12' } });
    expect(search).toBeEnabled();
    fireEvent.change(date, { target: { value: '' } });
    expect(search).toBeDisabled();
    expect(mockedSearchPatientHistory).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9876543210' } });
    fireEvent.click(search);

    await waitFor(() =>
      expect(mockedSearchPatientHistory).toHaveBeenCalledWith(
        'clinic-1',
        { phone: '9876543210' },
        expect.any(AbortSignal),
      ),
    );
  });
});

async function searchAndOpen(history = patient.history) {
  mockedSearchPatientHistory.mockResolvedValue([{ ...patient, history }]);
  render(<DoctorPatientHistory />);
  fireEvent.change(screen.getByLabelText('Phone'), { target: { value: patient.phone } });
  fireEvent.click(screen.getByRole('button', { name: 'Search History' }));
  fireEvent.click(await screen.findByRole('button', { name: /View details/ }));
  return screen.getByRole('dialog');
}

function historyRow(dialog: HTMLElement, text: string) {
  return within(dialog).getByText(text).closest('tr')!;
}

it.each([
  ['confirmed', 'Confirmed'],
  ['cancelled', 'Cancelled'],
  ['no_show', 'No show'],
  ['pending_confirmation', 'Pending confirmation'],
  ['not_confirmed', 'Not confirmed'],
])(
  'describes missing examination details neutrally for a %s appointment',
  async (status, label) => {
    const dialog = await searchAndOpen([{ ...appointment, status }]);
    const row = within(historyRow(dialog, 'First reason'));
    expect(row.getByText(label)).toBeInTheDocument();
    expect(row.getByText('No examination recorded')).toBeInTheDocument();
    expect(row.queryByText('Captured after visit')).not.toBeInTheDocument();
  },
);

describe('Patient history activity tracking', () => {
  it('does not log clinic-admin searches or opening patient history details', async () => {
    clinicRole = { clinic_id: 'clinic-1', role: 'clinic_admin', doctor_id: null, active: true };
    mockedSearchPatientHistory.mockResolvedValue([patient]);
    render(<DoctorPatientHistory />);
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: patient.phone } });
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));
    const open = await screen.findByRole('button', { name: /View details/ });
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    fireEvent.click(open);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    expect(recordDoctorPortalEvent).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
  });

  it('opens history details without issuing an activity request', async () => {
    clinicRole = { clinic_id: 'clinic-1', role: 'clinic_admin', doctor_id: null, active: true };
    const dialog = await searchAndOpen();
    expect(within(dialog).getByText('First reason')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(recordDoctorPortalEvent).not.toHaveBeenCalled();
  });

  it('does not invent an admin identity from an admin-looking effective role alone', async () => {
    await searchAndOpen();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    expect(recordDoctorPortalEvent).not.toHaveBeenCalled();
  });
});

describe('Patient history appointment status editing', () => {
  it('edits only the selected status, saves it, and retains the change when reopening history', async () => {
    mockedUpdateAppointmentStatus.mockResolvedValue({
      appointment: { id: appointment.id, status: 'no_show' },
    });
    const dialog = await searchAndOpen();
    const first = historyRow(dialog, 'First reason');
    const second = historyRow(dialog, 'Second reason');
    fireEvent.click(within(first).getByRole('button', { name: /Edit appointment status/ }));
    const select = within(first).getByRole('combobox');
    expect(within(second).queryByRole('combobox')).not.toBeInTheDocument();
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Confirmed', 'Cancelled', 'No show', 'Visited']);
    fireEvent.change(select, { target: { value: 'no_show' } });
    fireEvent.click(within(first).getByRole('button', { name: 'Save appointment status' }));
    await waitFor(() =>
      expect(mockedUpdateAppointmentStatus).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        'no_show',
      ),
    );
    expect(await within(first).findByText('No show')).toBeInTheDocument();
    expect(within(second).getByText('Confirmed')).toBeInTheDocument();
    expect(within(first).getByText('First reason')).toBeInTheDocument();
    expect(within(first).getByText('Dr. Kumar')).toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Appointment status updated.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: /View details/ }));
    expect(
      within(historyRow(screen.getByRole('dialog'), 'First reason')).getByText('No show'),
    ).toBeInTheDocument();
  });

  it('keeps the existing status on failure and permits cancellation without saving', async () => {
    mockedUpdateAppointmentStatus.mockRejectedValue(new Error('Unable to save status.'));
    const dialog = await searchAndOpen();
    const row = historyRow(dialog, 'First reason');
    fireEvent.click(within(row).getByRole('button', { name: /Edit appointment status/ }));
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'visited' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Save appointment status' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Unable to save status.');
    fireEvent.click(within(row).getByRole('button', { name: 'Cancel editing status' }));
    expect(within(row).getByText('Confirmed')).toBeInTheDocument();
    expect(mockedUpdateAppointmentStatus).toHaveBeenCalledOnce();
  });

  it('focuses the status selector and lets Escape cancel editing before closing details', async () => {
    const dialog = await searchAndOpen();
    const row = historyRow(dialog, 'First reason');
    fireEvent.click(within(row).getByRole('button', { name: /Edit appointment status/ }));
    const select = within(row).getByRole('combobox');
    expect(select).toHaveFocus();
    expect(within(row).getByRole('button', { name: 'Save appointment status' })).toBeDisabled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(row).queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockedUpdateAppointmentStatus).not.toHaveBeenCalled();
  });

  it('uses the appointment ID to correct a single linked visit while preserving clinical notes', async () => {
    const visit: PatientHistoryItemApiRow = {
      ...appointment,
      kind: 'visit',
      id: 'visit-1',
      appointment_request_id: appointment.id,
      status: 'visited',
      reason_for_visit: 'Clinical visit',
      examination_notes: 'Original examination',
      diagnosis: 'Original diagnosis',
      advice: 'Original advice',
    };
    mockedUpdateAppointmentStatus.mockResolvedValue({
      appointment: { id: appointment.id, status: 'cancelled' },
    });
    const dialog = await searchAndOpen([visit]);
    const visitRow = historyRow(dialog, 'Clinical visit');
    expect(within(dialog).getByText('1 record')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('row')).toHaveLength(2);
    fireEvent.click(within(visitRow).getByRole('button', { name: /Edit appointment status/ }));
    fireEvent.change(within(visitRow).getByRole('combobox'), { target: { value: 'cancelled' } });
    fireEvent.click(within(visitRow).getByRole('button', { name: 'Save appointment status' }));
    await waitFor(() =>
      expect(mockedUpdateAppointmentStatus).toHaveBeenCalledWith(
        'clinic-1',
        appointment.id,
        'cancelled',
      ),
    );
    expect(await within(visitRow).findByText('Cancelled')).toBeInTheDocument();
    expect(within(visitRow).getByText('Original examination')).toBeInTheDocument();
    expect(within(visitRow).getByText('Original diagnosis')).toBeInTheDocument();
    expect(within(visitRow).getByText('Original advice')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByText('No completed visit yet')).toBeInTheDocument();
  });

  it('keeps unlinked visit records read-only', async () => {
    const dialog = await searchAndOpen([
      { ...appointment, kind: 'visit', id: 'standalone-visit', status: 'visited' },
    ]);
    expect(
      within(dialog).queryByRole('button', { name: /Edit appointment status/ }),
    ).not.toBeInTheDocument();
  });

  it('shows visited appointment corrections without inventing clinical details', async () => {
    mockedUpdateAppointmentStatus.mockResolvedValue({
      appointment: { id: appointment.id, status: 'visited' },
    });
    const dialog = await searchAndOpen([appointment]);
    const row = historyRow(dialog, 'First reason');
    fireEvent.click(within(row).getByRole('button', { name: /Edit appointment status/ }));
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'visited' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Save appointment status' }));
    await waitFor(() => expect(within(row).queryByRole('combobox')).not.toBeInTheDocument());
    expect(within(row).getByText('Visited')).toBeInTheDocument();
    expect(within(row).getAllByText('Not recorded')).toHaveLength(3);
    expect(within(row).getByText('Appointment')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByText(/Last visited:/)).toBeInTheDocument();
  });

  it("lets a doctor edit every owned appointment record but not another doctor's record", async () => {
    effectiveRole = 'doctor';
    clinicRole = {
      clinic_id: 'clinic-1',
      role: 'doctor',
      doctor_id: 'doctor-1',
      active: true,
    };
    mockedUpdateAppointmentStatus.mockResolvedValue({
      appointment: { id: appointment.id, status: 'cancelled' },
    });
    const dialog = await searchAndOpen([
      ...patient.history,
      {
        ...appointment,
        id: 'appointment-3',
        doctor_id: 'doctor-2',
        doctor_name: 'Dr. Other',
        reason_for_visit: 'Other doctor reason',
      },
    ]);
    expect(recordDoctorPortalEvent).not.toHaveBeenCalled();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    const ownRows = [historyRow(dialog, 'First reason'), historyRow(dialog, 'Second reason')];
    for (const row of ownRows) {
      expect(
        within(row).getByRole('button', { name: /Edit appointment status/ }),
      ).toBeInTheDocument();
    }
    expect(
      within(historyRow(dialog, 'Other doctor reason')).queryByRole('button', {
        name: /Edit appointment status/,
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(within(ownRows[0]!).getByRole('button', { name: /Edit appointment status/ }));
    const select = within(ownRows[0]!).getByRole('combobox');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Confirmed', 'Cancelled', 'No show', 'Visited']);
    fireEvent.change(select, { target: { value: 'cancelled' } });
    fireEvent.click(within(ownRows[0]!).getByRole('button', { name: 'Save appointment status' }));
    await waitFor(() =>
      expect(mockedUpdateAppointmentStatus).toHaveBeenCalledWith(
        'clinic-1',
        appointment.id,
        'cancelled',
      ),
    );
    expect(await within(ownRows[0]!).findByText('Cancelled')).toBeInTheDocument();
    expect(within(ownRows[1]!).getByText('Confirmed')).toBeInTheDocument();
  });

  it('keeps status editing unavailable when a doctor login is not linked to a doctor', async () => {
    effectiveRole = 'doctor';
    clinicRole = {
      clinic_id: 'clinic-1',
      role: 'doctor',
      doctor_id: null,
      active: true,
    };
    const dialog = await searchAndOpen();
    expect(
      within(dialog).queryByRole('button', { name: /Edit appointment status/ }),
    ).not.toBeInTheDocument();
  });

  it('prevents duplicate saves and ignores a save response after a new search', async () => {
    let finishSave!: (value: Awaited<ReturnType<typeof updateAppointmentStatus>>) => void;
    mockedUpdateAppointmentStatus.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    const dialog = await searchAndOpen();
    const row = historyRow(dialog, 'First reason');
    fireEvent.click(within(row).getByRole('button', { name: /Edit appointment status/ }));
    fireEvent.change(within(row).getByRole('combobox'), { target: { value: 'no_show' } });
    const save = within(row).getByRole('button', { name: 'Save appointment status' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(mockedUpdateAppointmentStatus).toHaveBeenCalledOnce();
    mockedSearchPatientHistory.mockResolvedValue([
      { ...patient, name: 'New search patient', history: [] },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Search History' }));
    expect(await screen.findByText('New search patient')).toBeInTheDocument();
    await act(async () => finishSave({ appointment: { id: appointment.id, status: 'no_show' } }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Appointment status updated.')).not.toBeInTheDocument();
    expect(screen.getByText('New search patient')).toBeInTheDocument();
  });
});
