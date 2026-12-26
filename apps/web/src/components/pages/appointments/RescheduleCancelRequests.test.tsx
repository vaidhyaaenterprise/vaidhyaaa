import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RescheduleCancelRequests } from './RescheduleCancelRequests';
import type { AppointmentActionRequest, AppointmentActivity } from './types';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

afterEach(() => {
  cleanup();
});

const request: AppointmentActionRequest = {
  id: 'request-1',
  appointmentId: 'appointment-1',
  patientName: 'Request patient',
  doctorId: 'doctor-1',
  doctorName: 'Doctor',
  serviceId: 'service-1',
  serviceName: 'Consultation',
  requestedDate: '2026-09-25',
  requestedTime: '10:00',
  requestedNewSlotId: 'slot-1',
  reason: 'Patient requested a change',
  actionType: 'cancel',
  status: 'pending',
};

const semanticTimeRescheduleRequest: AppointmentActionRequest = {
  ...request,
  id: 'request-reschedule-1',
  actionType: 'reschedule',
  requestedDate: '2026-09-26',
  requestedTime: 'morning',
  requestedNewSlotId: 'slot-morning',
  originalDate: '2026-09-25',
  originalTime: '10:00',
};

const activity: AppointmentActivity = {
  id: 'activity-1',
  appointmentId: 'appointment-2',
  patientName: 'Activity patient',
  patientPhone: '9876543210',
  doctorId: 'doctor-1',
  doctorName: 'Doctor',
  serviceId: 'service-1',
  serviceName: 'Consultation',
  reasonForVisit: 'Review',
  actionType: 'reschedule',
  occurredAt: '2026-09-23T08:00:00.000Z',
  previousAppointmentDate: '2026-09-24',
  previousAppointmentTime: '09:00',
  appointmentDate: '2026-09-25',
  appointmentTime: '10:00',
};

describe('RescheduleCancelRequests', () => {
  it('shows only the last reschedule for an appointment, with the final old and new slot', () => {
    const earlier = {
      ...activity,
      id: 'earlier',
      occurredAt: '2026-09-23T07:00:00Z',
      previousAppointmentTime: '08:00',
    };
    const last = {
      ...activity,
      id: 'last',
      previousAppointmentTime: '09:30',
      appointmentTime: '11:30',
    };
    render(
      <RescheduleCancelRequests
        requests={[]}
        activities={[earlier, last, activity]}
        onApproveReschedule={vi.fn()}
        onRejectRequest={vi.fn()}
        onCancelAppointment={vi.fn()}
        onEditPatientName={vi.fn()}
      />,
    );
    const history = within(screen.getByRole('region', { name: 'Recent changes' }));
    expect(history.getAllByRole('listitem')).toHaveLength(1);
    // Equal event timestamps use the event ID as the same deterministic tie-breaker as the API.
    expect(history.getByText('Previous: 24/09/2026 at 9:30 AM')).toBeInTheDocument();
    expect(history.getByText('New: 25/09/2026 at 11:30 AM')).toBeInTheDocument();
    expect(history.queryByText('Previous: 24/09/2026 at 8:00 AM')).not.toBeInTheDocument();
  });

  it('replaces old reschedules with the final cancellation without merging another appointment for the same patient', () => {
    const cancellation = {
      ...activity,
      id: 'cancel-last',
      actionType: 'cancel' as const,
      occurredAt: '2026-09-24T08:00:00Z',
    };
    const differentAppointment = { ...activity, id: 'separate', appointmentId: 'appointment-3' };
    render(
      <RescheduleCancelRequests
        requests={[]}
        activities={[activity, cancellation, differentAppointment]}
        onApproveReschedule={vi.fn()}
        onRejectRequest={vi.fn()}
        onCancelAppointment={vi.fn()}
        onEditPatientName={vi.fn()}
      />,
    );
    const history = within(screen.getByRole('region', { name: 'Recent changes' }));
    const cards = history.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText('Cancelled')).toBeInTheDocument();
    expect(within(cards[0]!).queryByText('Rescheduled')).not.toBeInTheDocument();
    expect(within(cards[1]!).getByText('Rescheduled')).toBeInTheDocument();
  });

  it('uses safe controls for a pending cancellation request', async () => {
    const onCancelAppointment = vi.fn().mockResolvedValue(undefined);
    const onRejectRequest = vi.fn().mockResolvedValue(undefined);

    render(
      <RescheduleCancelRequests
        requests={[request]}
        activities={[]}
        onApproveReschedule={vi.fn().mockResolvedValue(undefined)}
        onRejectRequest={onRejectRequest}
        onCancelAppointment={onCancelAppointment}
        onEditPatientName={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByRole('button', { name: 'Approve cancellation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
    expect(screen.queryByText('Previous slot')).not.toBeInTheDocument();
    expect(screen.queryByText(/Exceeds 1 hr threshold/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reject request' }));
    await waitFor(() => expect(onRejectRequest).toHaveBeenCalledWith('request-1'));
    expect(onCancelAppointment).not.toHaveBeenCalled();
  });

  it('renders completed activity as read-only appointment history', () => {
    const occurredAt = '2026-12-25T16:35:18.000Z';
    render(
      <RescheduleCancelRequests
        requests={[]}
        activities={[{ ...activity, occurredAt }]}
        onApproveReschedule={vi.fn().mockResolvedValue(undefined)}
        onRejectRequest={vi.fn().mockResolvedValue(undefined)}
        onCancelAppointment={vi.fn().mockResolvedValue(undefined)}
        onEditPatientName={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const history = screen.getByRole('region', { name: 'Recent changes' });
    expect(within(history).getByText('Activity patient')).toBeInTheDocument();
    expect(within(history).getByText('Rescheduled')).toBeInTheDocument();
    expect(within(history).getByText('25 Dec 2026, 10:05 pm')).toHaveAttribute(
      'datetime',
      occurredAt,
    );
    expect(
      within(history).getByRole('button', { name: 'Edit patient name for Activity patient' }),
    ).toBeInTheDocument();
  });

  it('approves a held requested slot without binding a semantic preference to the time input', async () => {
    const onApproveReschedule = vi.fn().mockResolvedValue(undefined);

    render(
      <RescheduleCancelRequests
        requests={[semanticTimeRescheduleRequest]}
        activities={[]}
        onApproveReschedule={onApproveReschedule}
        onRejectRequest={vi.fn().mockResolvedValue(undefined)}
        onCancelAppointment={vi.fn().mockResolvedValue(undefined)}
        onEditPatientName={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText('Previous slot')).toBeInTheDocument();
    expect(screen.getByText('25/09/2026')).toBeInTheDocument();
    expect(screen.getByText('10:00 AM')).toBeInTheDocument();
    expect(screen.getByText('Requested slot')).toBeInTheDocument();
    expect(screen.getByText('26/09/2026')).toBeInTheDocument();
    expect(screen.getByText('Time preference: morning')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Choose another slot' }));
    expect(screen.getByLabelText('New time')).toHaveValue('');
    expect(screen.getByText('Requested preference: morning')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save reschedule' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve requested slot' }));

    await waitFor(() =>
      expect(onApproveReschedule).toHaveBeenCalledWith(
        'request-reschedule-1',
        '2026-09-26',
        'morning',
      ),
    );
  });

  it('shows the exact held slot across days and uses it for editing and approval', async () => {
    const onApproveReschedule = vi.fn().mockResolvedValue(undefined);
    render(
      <RescheduleCancelRequests
        requests={[
          {
            ...semanticTimeRescheduleRequest,
            originalDate: '2026-12-07',
            originalTime: '09:00:00',
            requestedDate: '2026-12-09',
            requestedSlotDate: '2026-12-08',
            requestedSlotTime: '12:15:00',
          },
        ]}
        activities={[]}
        onApproveReschedule={onApproveReschedule}
        onRejectRequest={vi.fn()}
        onCancelAppointment={vi.fn()}
        onEditPatientName={vi.fn()}
      />,
    );
    expect(screen.getByText('07/12/2026')).toBeInTheDocument();
    expect(screen.getByText('9:00 AM')).toBeInTheDocument();
    expect(screen.getByText('08/12/2026')).toBeInTheDocument();
    expect(screen.getByText('12:15 PM')).toBeInTheDocument();
    expect(screen.queryByText('09/12/2026')).not.toBeInTheDocument();
    expect(screen.queryByText('Time preference: morning')).not.toBeInTheDocument();
    expect(screen.queryByText(/Exceeds 1 hr threshold/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Choose another slot' }));
    expect(screen.getByLabelText('New date')).toHaveValue('2026-12-08');
    expect(screen.getByLabelText('New time')).toHaveValue('12:15');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve requested slot' }));
    await waitFor(() =>
      expect(onApproveReschedule).toHaveBeenCalledWith(
        'request-reschedule-1',
        '2026-12-08',
        '12:15',
      ),
    );
  });

  it('keeps missing original details explicit and does not invent an exact time from a preference', () => {
    render(
      <RescheduleCancelRequests
        requests={[{ ...semanticTimeRescheduleRequest, originalDate: '', originalTime: '' }]}
        activities={[]}
        onApproveReschedule={vi.fn()}
        onRejectRequest={vi.fn()}
        onCancelAppointment={vi.fn()}
        onEditPatientName={vi.fn()}
      />,
    );
    expect(screen.getByText('Slot details unavailable')).toBeInTheDocument();
    expect(screen.getByText('Time preference: morning')).toBeInTheDocument();
    expect(screen.queryByText('12:00 AM')).not.toBeInTheDocument();
  });

  it('retains both slot details and actionable controls when rejecting fails', async () => {
    const onRejectRequest = vi.fn().mockRejectedValue(new Error('Request could not be rejected.'));
    render(
      <RescheduleCancelRequests
        requests={[semanticTimeRescheduleRequest]}
        activities={[]}
        onApproveReschedule={vi.fn()}
        onRejectRequest={onRejectRequest}
        onCancelAppointment={vi.fn()}
        onEditPatientName={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reject request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Request could not be rejected.');
    expect(screen.getByText('25/09/2026')).toBeInTheDocument();
    expect(screen.getByText('26/09/2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject request' })).toBeEnabled();
  });
});
