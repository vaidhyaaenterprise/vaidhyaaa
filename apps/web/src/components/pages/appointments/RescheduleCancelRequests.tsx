'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicTimezone } from '@/components/clinic/ClinicProfileProvider';
import { DateInput } from '@/components/ui/DateInput';
import {
  APPOINTMENT_ACTIVITY_RETENTION_DAYS,
  exactTimeInputValue,
  getRequestedRescheduleSlot,
  latestAppointmentActivities,
} from '@/lib/appointment-filters';
import { formatCalendarDate, formatClinicDateTime } from '@/lib/clinic-time';
import { EditablePatientName } from './EditablePatientName';
import type { AppointmentActionRequest, AppointmentActivity } from './types';

interface RescheduleCancelRequestsProps {
  requests: AppointmentActionRequest[];
  activities: AppointmentActivity[];
  dateLabel?: string;
  onApproveReschedule: (requestId: string, newDate: string, newTime: string) => Promise<void>;
  onRejectRequest: (requestId: string) => Promise<void>;
  onCancelAppointment: (requestId: string) => Promise<void>;
  onEditPatientName: (appointmentId: string, patientName: string) => Promise<void>;
}

export function RescheduleCancelRequests({
  requests,
  activities,
  dateLabel,
  onApproveReschedule,
  onRejectRequest,
  onCancelAppointment,
  onEditPatientName,
}: RescheduleCancelRequestsProps) {
  const { effectiveRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const latestActivities = latestAppointmentActivities(activities);
  const retentionDescription = `Completed reschedules and cancellations stay here for ${APPOINTMENT_ACTIVITY_RETENTION_DAYS} days after the change is saved.`;

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">Reschedule / cancel</h2>
        <p className="text-sm text-slate-500">Only admins can view reschedule/cancel requests.</p>
      </div>
    );
  }

  const groupedRequests = requests.reduce(
    (acc, request) => {
      if (!acc[request.doctorId]) {
        acc[request.doctorId] = {
          doctorName: request.doctorName,
          requests: [],
        };
      }
      acc[request.doctorId]?.requests.push(request);
      return acc;
    },
    {} as Record<string, { doctorName: string; requests: AppointmentActionRequest[] }>,
  );

  if (requests.length === 0 && latestActivities.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">Reschedule / cancel</h2>
        <p className="mb-4 text-sm text-slate-500">{retentionDescription}</p>
        <p className="text-sm text-slate-500">
          {dateLabel
            ? `No pending requests or recent changes for appointments on ${dateLabel}.`
            : 'No pending requests or recent changes'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 text-lg font-bold text-slate-900">Reschedule / cancel</h2>
      <p className="mb-4 text-sm text-slate-500">{retentionDescription}</p>
      {requests.length > 0 ? (
        <section aria-labelledby="pending-appointment-requests-heading" className="mb-5">
          <h3
            id="pending-appointment-requests-heading"
            className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-700"
          >
            Pending requests
          </h3>
          <div className="space-y-4">
            {Object.entries(groupedRequests).map(([doctorId, group]) => (
              <div key={doctorId} className="border-t border-slate-200 pt-4">
                <h5 className="mb-3 text-sm font-bold text-slate-700">
                  {formatDoctorName(group.doctorName)}
                </h5>
                <div className="space-y-3">
                  {group.requests.map((request) => (
                    <AppointmentRequestCard
                      key={request.id}
                      request={request}
                      onApproveReschedule={onApproveReschedule}
                      onRejectRequest={onRejectRequest}
                      onCancelAppointment={onCancelAppointment}
                      onEditPatientName={onEditPatientName}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="mb-5 text-sm text-slate-500">
          {dateLabel
            ? `No pending requests for appointments on ${dateLabel}.`
            : 'No pending requests'}
        </p>
      )}

      <section aria-labelledby="appointment-activity-heading">
        <h3
          id="appointment-activity-heading"
          className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-700"
        >
          Recent changes
        </h3>
        {latestActivities.length === 0 ? (
          <p className="text-sm text-slate-500">
            {dateLabel
              ? `No completed reschedules or cancellations for appointments on ${dateLabel}.`
              : 'No completed reschedules or cancellations'}
          </p>
        ) : (
          <ul className="space-y-3">
            {latestActivities.map((activity) => (
              <ActivityCard
                key={activity.id}
                activity={activity}
                onEditPatientName={onEditPatientName}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function formatActivityTime(time: string) {
  const [hours, minutes] = time.split(':');
  const hour = Number.parseInt(hours ?? '0', 10);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${minutes ?? '00'} ${suffix}`;
}

function ActivityCard({
  activity,
  onEditPatientName,
}: {
  activity: AppointmentActivity;
  onEditPatientName: (appointmentId: string, patientName: string) => Promise<void>;
}) {
  const clinicTimezone = useClinicTimezone();
  const previousStart = activity.previousAppointmentDate
    ? `${formatCalendarDate(activity.previousAppointmentDate)} at ${formatActivityTime(activity.previousAppointmentTime)}`
    : '';
  const currentStart = activity.appointmentDate
    ? `${formatCalendarDate(activity.appointmentDate)} at ${formatActivityTime(activity.appointmentTime)}`
    : '';

  return (
    <li className="border-t border-slate-200 pt-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <EditablePatientName
            patientName={activity.patientName}
            onSave={(patientName) => onEditPatientName(activity.appointmentId, patientName)}
            className="font-bold text-slate-900"
          />
          {activity.patientPhone ? (
            <p className="mt-0.5 text-sm text-slate-600">{activity.patientPhone}</p>
          ) : null}
          <p className="mt-1 text-sm text-slate-700">
            {formatDoctorName(activity.doctorName)} · {activity.serviceName}
          </p>
          {activity.reasonForVisit ? (
            <p className="mt-1 text-sm text-slate-600">{activity.reasonForVisit}</p>
          ) : null}
          {activity.actionType === 'reschedule' ? (
            <div className="mt-2 text-xs text-slate-600">
              {previousStart ? <p>Previous: {previousStart}</p> : null}
              {currentStart ? <p>New: {currentStart}</p> : null}
            </div>
          ) : currentStart ? (
            <p className="mt-2 text-xs text-slate-600">Appointment: {currentStart}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          <span
            className={`rounded-full border-2 px-3 py-1 text-xs font-bold ${
              activity.actionType === 'reschedule'
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-red-300 bg-red-50 text-red-700'
            }`}
          >
            {activity.actionType === 'reschedule' ? 'Rescheduled' : 'Cancelled'}
          </span>
          <time dateTime={activity.occurredAt} className="text-xs text-slate-500">
            {formatClinicDateTime(activity.occurredAt, clinicTimezone)}
          </time>
        </div>
      </div>
    </li>
  );
}

interface AppointmentRequestCardProps {
  request: AppointmentActionRequest;
  missed?: boolean;
  onApproveReschedule: (requestId: string, newDate: string, newTime: string) => Promise<void>;
  onRejectRequest: (requestId: string) => Promise<void>;
  onCancelAppointment?: (requestId: string) => Promise<void>;
  onEditPatientName: (appointmentId: string, patientName: string) => Promise<void>;
}

export function AppointmentRequestCard({
  request,
  missed = false,
  onApproveReschedule,
  onRejectRequest,
  onCancelAppointment,
  onEditPatientName,
}: AppointmentRequestCardProps) {
  const { date: requestedDate, time: requestedTime } = getRequestedRescheduleSlot(request);
  const originalTime = exactTimeInputValue(request.originalTime ?? '');
  const canResolve = request.status === 'pending';
  const initialDate = missed ? '' : requestedDate;
  const initialTime = missed ? '' : requestedTime;
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [newDate, setNewDate] = useState(initialDate);
  const [newTime, setNewTime] = useState(initialTime);
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const runAction = async (action: () => Promise<void>, closeEditor = false) => {
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    setActionError(null);
    try {
      await action();
      if (closeEditor) {
        setIsRescheduling(false);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to update this request.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApproveReschedule = async () => {
    if (newDate && newTime) {
      await runAction(() => onApproveReschedule(request.id, newDate, newTime), true);
    }
  };

  const handleApproveRequestedSlot = async () => {
    await runAction(() =>
      onApproveReschedule(request.id, requestedDate, requestedTime || request.requestedTime),
    );
  };

  const handleApproveCancellation = async () => {
    if (onCancelAppointment) await runAction(() => onCancelAppointment(request.id));
  };

  const handleRejectRequest = async () => {
    await runAction(() => onRejectRequest(request.id), true);
  };

  const closeRescheduleEditor = () => {
    if (!isSaving) {
      setIsRescheduling(false);
      setNewDate(initialDate);
      setNewTime(initialTime);
      setActionError(null);
    }
  };

  return (
    <div className="border-t border-slate-200 py-3 first:border-t-0">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex-1">
          <EditablePatientName
            patientName={request.patientName}
            onSave={(patientName) => onEditPatientName(request.appointmentId, patientName)}
          />
          <p className="text-sm text-slate-600">
            {formatDoctorName(request.doctorName)} · {request.serviceName}
          </p>
          <p className="mt-1 text-sm text-slate-700">{request.reason}</p>
        </div>
        <span
          className={`rounded-full border-2 px-3 py-1 text-xs font-bold uppercase tracking-wider ${
            request.actionType === 'reschedule' && !missed
              ? 'border-amber-300 bg-amber-50 text-amber-700'
              : 'border-red-300 bg-red-50 text-red-700'
          }`}
        >
          {missed ? 'Missed reschedule' : request.actionType}
        </span>
      </div>

      {request.actionType === 'reschedule' && (
        <dl className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Previous slot
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-slate-800">
              {request.originalDate
                ? formatCalendarDate(request.originalDate)
                : 'Slot details unavailable'}
            </dd>
            {request.originalDate && (
              <dd className="mt-0.5 text-sm text-slate-600">
                {originalTime ? formatActivityTime(originalTime) : 'Time unavailable'}
              </dd>
            )}
          </div>
          <div className="rounded-xl border border-brand-200 bg-brand-50 p-3">
            <dt className="text-xs font-bold uppercase tracking-wide text-brand-700">
              Requested slot
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-slate-800">
              {requestedDate ? formatCalendarDate(requestedDate) : 'Date not specified'}
            </dd>
            <dd className="mt-0.5 text-sm text-slate-600">
              {requestedTime
                ? formatActivityTime(requestedTime)
                : request.requestedTime
                  ? `Time preference: ${request.requestedTime}`
                  : 'Time not specified'}
            </dd>
          </div>
        </dl>
      )}

      {canResolve && !isRescheduling && (
        <div className="flex flex-wrap gap-2">
          {request.actionType === 'reschedule' && (
            <>
              {!missed && request.requestedNewSlotId ? (
                <button
                  onClick={() => void handleApproveRequestedSlot()}
                  disabled={isSaving}
                  className="rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:cursor-wait disabled:opacity-50"
                >
                  {isSaving ? 'Saving…' : 'Approve requested slot'}
                </button>
              ) : null}
              <button
                onClick={() => setIsRescheduling(true)}
                disabled={isSaving}
                className="rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-50"
              >
                Choose another slot
              </button>
            </>
          )}
          {request.actionType === 'cancel' ? (
            <button
              onClick={() => void handleApproveCancellation()}
              disabled={isSaving}
              className="rounded-xl border-2 border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:cursor-wait disabled:opacity-50"
            >
              {isSaving ? 'Saving…' : 'Approve cancellation'}
            </button>
          ) : null}
          <button
            onClick={() => void handleRejectRequest()}
            disabled={isSaving}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-50"
          >
            Reject request
          </button>
        </div>
      )}
      {canResolve && isRescheduling && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 grid gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`reschedule-date-${request.id}`}
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500"
              >
                New date
              </label>
              <DateInput
                id={`reschedule-date-${request.id}`}
                value={newDate}
                clearOnInvalid
                onValueChange={setNewDate}
                className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/12"
              />
            </div>
            <div>
              <label
                htmlFor={`reschedule-time-${request.id}`}
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500"
              >
                New time
              </label>
              <input
                id={`reschedule-time-${request.id}`}
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
              />
              {!newTime && request.requestedTime ? (
                <p className="mt-1 text-xs text-slate-500">
                  Requested preference: {request.requestedTime}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => void handleApproveReschedule()}
              disabled={isSaving || !newDate || !newTime}
              className="rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSaving ? 'Saving…' : 'Save reschedule'}
            </button>
            <button
              onClick={closeRescheduleEditor}
              disabled={isSaving}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Close
            </button>
            <button
              onClick={() => void handleRejectRequest()}
              disabled={isSaving}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-50"
            >
              Reject request
            </button>
          </div>
        </div>
      )}
      {actionError ? (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-600">
          {actionError}
        </p>
      ) : null}
    </div>
  );
}
