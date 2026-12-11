'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { EditablePatientName } from './EditablePatientName';
import type { Appointment } from './types';

interface AppointmentCardProps {
  appointment: Appointment;
  minimumEditDate?: string | undefined;
  currentClinicDate?: string | undefined;
  onConfirm?: (id: string) => void;
  onEditTime?: (id: string, newDate: string, newTime: string) => Promise<void>;
  onCancel?: (id: string) => Promise<void>;
  onEditPatientName?: (id: string, patientName: string) => Promise<void>;
  onMarkVisited?: (id: string, visitReason: string) => Promise<void>;
  onViewHistory?: (patientPhone: string, appointmentId?: string) => void;
}

export function AppointmentCard({
  appointment,
  minimumEditDate,
  currentClinicDate,
  onConfirm,
  onEditTime,
  onCancel,
  onEditPatientName,
  onMarkVisited,
  onViewHistory,
}: AppointmentCardProps) {
  const { effectiveRole, clinicRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id;
  const isOwnAppointment = currentDoctorId ? currentDoctorId === appointment.doctorId : false;

  const [isEditingTime, setIsEditingTime] = useState(false);
  const [editedDate, setEditedDate] = useState(appointment.appointmentDate);
  const [editedTime, setEditedTime] = useState(appointment.appointmentTime);
  const [isSavingTime, setIsSavingTime] = useState(false);
  const [editTimeError, setEditTimeError] = useState<string | null>(null);
  const [isMarkingVisited, setIsMarkingVisited] = useState(false);
  const [isSavingVisit, setIsSavingVisit] = useState(false);
  const [visitError, setVisitError] = useState<string | null>(null);
  const [visitReason, setVisitReason] = useState('');
  const [isConfirmingCancellation, setIsConfirmingCancellation] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const canEdit = isAdmin;
  // The confirmation and reschedule lifecycle endpoints are clinic-admin-only.
  // Doctors can still mark their own confirmed appointments as visited.
  const canConfirm = isAdmin;
  const hasMarkVisitedPermission = isAdmin || isOwnAppointment;
  const isScheduledForToday = Boolean(
    currentClinicDate && appointment.appointmentDate === currentClinicDate,
  );
  const canMarkVisited = hasMarkVisitedPermission && isScheduledForToday;

  const handleConfirm = () => {
    if (onConfirm && canConfirm) {
      onConfirm(appointment.id);
    }
  };

  const handleEditTimeSave = async () => {
    if (!onEditTime || !canEdit || !editedDate || !editedTime || isSavingTime) {
      return;
    }

    setIsSavingTime(true);
    setEditTimeError(null);
    try {
      await onEditTime(appointment.id, editedDate, editedTime);
      setIsEditingTime(false);
    } catch (error) {
      setEditTimeError(
        error instanceof Error ? error.message : 'Unable to update the appointment time.',
      );
    } finally {
      setIsSavingTime(false);
    }
  };

  const handleMarkVisitedSave = async () => {
    const trimmedVisitReason = visitReason.trim();
    if (!onMarkVisited || !canMarkVisited || !trimmedVisitReason || isSavingVisit) {
      return;
    }

    setIsSavingVisit(true);
    setVisitError(null);
    try {
      await onMarkVisited(appointment.id, trimmedVisitReason);
      setIsMarkingVisited(false);
      setVisitReason('');
    } catch (error) {
      setVisitError(
        error instanceof Error ? error.message : 'Unable to mark the appointment as visited.',
      );
    } finally {
      setIsSavingVisit(false);
    }
  };

  const handleCancelAppointment = async () => {
    if (!onCancel || isCancelling) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      await onCancel(appointment.id);
      setIsConfirmingCancellation(false);
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : 'Unable to cancel the appointment.');
    } finally {
      setIsCancelling(false);
    }
  };

  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(':');
    const hour = parseInt(hours ?? '0', 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const formattedHour = hour % 12 || 12;
    return `${formattedHour}:${minutes ?? '00'} ${ampm}`;
  };

  const getStatusBadge = () => {
    switch (appointment.status) {
      case 'pending_confirmation':
        return (
          <span className="rounded-full border-2 border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
            Pending
          </span>
        );
      case 'confirmed':
        return (
          <span className="rounded-full border-2 border-green-300 bg-green-50 px-3 py-1 text-xs font-bold text-green-700">
            Confirmed
          </span>
        );
      case 'visited':
        return (
          <span className="rounded-full border-2 border-blue-300 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            Visited
          </span>
        );
      case 'cancelled':
        return (
          <span className="rounded-full border-2 border-red-300 bg-red-50 px-3 py-1 text-xs font-bold text-red-700">
            Cancelled
          </span>
        );
      default:
        return null;
    }
  };

  const getVisitTypeBadge = () => {
    return (
      <span
        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
          appointment.visitType === 'new'
            ? 'border-purple-300 bg-purple-50 text-purple-700'
            : 'border-brand-300 bg-brand-50 text-brand-700'
        }`}
      >
        {appointment.visitType === 'new' ? 'New' : 'Follow-up'}
      </span>
    );
  };

  const getSourceBadge = () => {
    return (
      <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
        {appointment.source === 'agent'
          ? 'Bot'
          : appointment.source === 'manual'
            ? 'Manual'
            : 'Admin'}
      </span>
    );
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="mb-2 flex items-center gap-2 flex-wrap">
            <EditablePatientName
              patientName={appointment.patientName}
              onSave={
                isAdmin && onEditPatientName
                  ? (patientName) => onEditPatientName(appointment.id, patientName)
                  : undefined
              }
            />
            {getVisitTypeBadge()}
            {getSourceBadge()}
          </div>
          <p className="text-sm text-slate-600">{appointment.patientPhone}</p>
          <p className="mt-1 text-sm text-slate-700">
            <span className="font-semibold">{formatDoctorName(appointment.doctorName)}</span> ·{' '}
            {appointment.serviceName}
          </p>
          <p className="mt-1 text-sm text-slate-600">{appointment.reasonForVisit}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="text-right">
            <p className="text-lg font-bold text-slate-900">
              {formatTime(appointment.appointmentTime)}
            </p>
            <p className="text-xs text-slate-500">{appointment.appointmentDate}</p>
          </div>
          {getStatusBadge()}
        </div>
      </div>

      {appointment.hasHistory && onViewHistory && (
        <button
          type="button"
          onClick={() => onViewHistory(appointment.patientPhone, appointment.id)}
          className="mb-3 text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
        >
          View patient history →
        </button>
      )}

      {appointment.overrideReason && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2">
          <p className="text-xs font-bold text-amber-800">Override: {appointment.overrideReason}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {appointment.status === 'pending_confirmation' && canConfirm && (
          <button
            onClick={handleConfirm}
            className="rounded-xl border-2 border-green-300 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-700 hover:bg-green-100"
          >
            Confirm
          </button>
        )}

        {appointment.status === 'confirmed' && hasMarkVisitedPermission && (
          <button
            type="button"
            disabled={!canMarkVisited}
            title={
              canMarkVisited ? undefined : 'Mark Visited is available only on the appointment date.'
            }
            onClick={() => {
              if (!canMarkVisited) return;
              setVisitError(null);
              setIsMarkingVisited(true);
            }}
            className="rounded-xl border-2 border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:hover:bg-slate-100"
          >
            ✓ Mark Visited
          </button>
        )}

        {appointment.status === 'confirmed' && canEdit && (
          <button
            onClick={() => {
              setEditedDate(appointment.appointmentDate);
              setEditedTime(appointment.appointmentTime);
              setEditTimeError(null);
              setIsEditingTime(true);
            }}
            className="rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
          >
            Edit Time
          </button>
        )}

        {(appointment.status === 'pending_confirmation' || appointment.status === 'confirmed') &&
          isAdmin && (
            <button
              onClick={() => {
                setCancelError(null);
                setIsConfirmingCancellation(true);
              }}
              className="rounded-xl border-2 border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
            >
              Cancel
            </button>
          )}
      </div>

      {isConfirmingCancellation ? (
        <div
          role="alertdialog"
          aria-label={`Confirm cancellation for ${appointment.patientName}`}
          className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3"
        >
          <p className="text-sm font-bold text-red-900">Cancel this appointment?</p>
          <p className="mt-1 text-xs text-red-700">
            This will cancel the appointment for {appointment.patientName}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCancelAppointment()}
              disabled={isCancelling}
              className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 disabled:cursor-wait disabled:opacity-50"
            >
              {isCancelling ? 'Cancelling…' : 'Yes, cancel appointment'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsConfirmingCancellation(false);
                setCancelError(null);
              }}
              disabled={isCancelling}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Keep appointment
            </button>
          </div>
          {cancelError ? (
            <p role="alert" className="mt-2 text-xs font-semibold text-red-700">
              {cancelError}
            </p>
          ) : null}
        </div>
      ) : null}

      {isEditingTime && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Appointment date
              <input
                type="date"
                min={minimumEditDate}
                value={editedDate}
                onChange={(e) => {
                  setEditedDate(e.target.value);
                  setEditTimeError(null);
                }}
                disabled={isSavingTime}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold normal-case tracking-normal text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
              />
            </label>
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Appointment time
              <input
                type="time"
                value={editedTime}
                onChange={(e) => {
                  setEditedTime(e.target.value);
                  setEditTimeError(null);
                }}
                disabled={isSavingTime}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold normal-case tracking-normal text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
              />
            </label>
          </div>
          <div className="mb-2 flex items-center gap-2">
            <button
              onClick={() => void handleEditTimeSave()}
              disabled={isSavingTime || !editedDate || !editedTime}
              className="rounded-lg border-2 border-green-300 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-700 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingTime ? 'Saving…' : 'Save'}
            </button>
            <button
              disabled={isSavingTime}
              onClick={() => {
                setIsEditingTime(false);
                setEditedDate(appointment.appointmentDate);
                setEditedTime(appointment.appointmentTime);
                setEditTimeError(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
          {editTimeError && (
            <p role="alert" className="mb-2 text-xs font-semibold text-red-600">
              {editTimeError}
            </p>
          )}
        </div>
      )}

      {isMarkingVisited && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          {!canMarkVisited ? (
            <p role="alert" className="mb-2 text-xs font-semibold text-amber-700">
              Mark Visited is available only on the appointment date.
            </p>
          ) : null}
          <textarea
            value={visitReason}
            onChange={(e) => {
              setVisitReason(e.target.value);
              setVisitError(null);
            }}
            disabled={isSavingVisit}
            aria-label="Visit reason"
            aria-invalid={visitError ? true : undefined}
            aria-describedby={visitError ? `visit-error-${appointment.id}` : undefined}
            placeholder="Enter visit reason (required)..."
            className="mb-2 w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
            rows={2}
          />
          <div className="flex gap-2">
            <button
              onClick={() => void handleMarkVisitedSave()}
              disabled={isSavingVisit || !visitReason.trim() || !canMarkVisited}
              className="rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSavingVisit ? 'Saving Visit…' : 'Save Visit'}
            </button>
            <button
              disabled={isSavingVisit}
              onClick={() => {
                setIsMarkingVisited(false);
                setVisitReason('');
                setVisitError(null);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
          {visitError && (
            <p
              id={`visit-error-${appointment.id}`}
              role="alert"
              className="mt-2 text-xs font-semibold text-red-600"
            >
              {visitError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
