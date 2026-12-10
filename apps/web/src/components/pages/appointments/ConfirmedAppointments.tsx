'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useAuth } from '@/components/auth/AuthProvider';
import { AppointmentCard } from './AppointmentCard';
import type { Appointment } from './types';

interface ConfirmedAppointmentsProps {
  appointments: Appointment[];
  dateLabel?: string;
  minimumEditDate?: string | undefined;
  currentClinicDate?: string | undefined;
  onEditTime: (id: string, newDate: string, newTime: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onEditPatientName: (id: string, patientName: string) => Promise<void>;
  onMarkVisited: (id: string, visitReason: string) => Promise<void>;
  onViewHistory: (patientPhone: string, appointmentId?: string) => void;
}

export function ConfirmedAppointments({
  appointments,
  dateLabel,
  minimumEditDate,
  currentClinicDate,
  onEditTime,
  onCancel,
  onEditPatientName,
  onMarkVisited,
  onViewHistory,
}: ConfirmedAppointmentsProps) {
  const { effectiveRole, clinicRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id;
  const description = dateLabel
    ? `Confirmed appointments for ${dateLabel}.`
    : 'Today and upcoming confirmed appointments.';
  const emptyMessage = dateLabel
    ? `No confirmed appointments for ${dateLabel}.`
    : 'No current or upcoming confirmed appointments';

  const filteredAppointments = isAdmin
    ? appointments
    : appointments.filter((apt) => apt.doctorId === currentDoctorId);

  const groupedAppointments = filteredAppointments.reduce(
    (acc, appointment) => {
      if (!acc[appointment.doctorId]) {
        acc[appointment.doctorId] = {
          doctorName: appointment.doctorName,
          appointments: [],
        };
      }
      acc[appointment.doctorId]?.appointments.push(appointment);
      return acc;
    },
    {} as Record<string, { doctorName: string; appointments: Appointment[] }>,
  );

  if (filteredAppointments.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-1 text-lg font-bold text-slate-900">Confirmed appointments</h3>
        <p className="mb-4 text-sm text-slate-500">{description}</p>
        <p className="text-sm text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="mb-1 text-lg font-bold text-slate-900">Confirmed appointments</h3>
      <p className="mb-4 text-sm text-slate-500">{description}</p>
      <div className="space-y-4">
        {Object.entries(groupedAppointments).map(([doctorId, group]) => (
          <div key={doctorId} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h4 className="mb-3 text-sm font-bold tracking-wider text-slate-700">
              {formatDoctorName(group.doctorName)}
            </h4>
            <div className="space-y-3">
              {group.appointments.map((appointment) => (
                <AppointmentCard
                  key={appointment.id}
                  appointment={appointment}
                  minimumEditDate={minimumEditDate}
                  currentClinicDate={currentClinicDate}
                  onEditTime={onEditTime}
                  onCancel={onCancel}
                  onEditPatientName={onEditPatientName}
                  onMarkVisited={onMarkVisited}
                  onViewHistory={onViewHistory}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
