'use client';

import { APPOINTMENT_ACTIVITY_RETENTION_DAYS } from '@/lib/appointment-filters';
import { formatDoctorName } from '@/lib/doctor-name';

import { useAuth } from '@/components/auth/AuthProvider';
import { AppointmentCard } from './AppointmentCard';
import type { Appointment } from './types';

interface VisitedPatientsProps {
  appointments: Appointment[];
  dateLabel?: string;
  onViewHistory: (patientPhone: string, appointmentId?: string) => void;
  onEditPatientName: (id: string, patientName: string) => Promise<void>;
}

export function VisitedPatients({
  appointments,
  dateLabel,
  onViewHistory,
  onEditPatientName,
}: VisitedPatientsProps) {
  const { effectiveRole, clinicRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id;
  const retentionDescription = `Visits stay in this list for ${APPOINTMENT_ACTIVITY_RETENTION_DAYS} days after the appointment date.`;
  const description = dateLabel
    ? `Completed visits for ${dateLabel}. ${retentionDescription}`
    : retentionDescription;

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
        <h2 className="mb-4 text-lg font-bold text-slate-900">Visited</h2>
        <p className="mb-2 text-sm text-slate-500">{description}</p>
        <p className="text-sm text-slate-500">
          {dateLabel ? `No visited patients for ${dateLabel}.` : 'No recent visits.'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 text-lg font-bold text-slate-900">Visited</h2>
      <p className="mb-4 text-sm text-slate-500">{description}</p>
      <div className="space-y-4">
        {Object.entries(groupedAppointments).map(([doctorId, group]) => (
          <div key={doctorId} className="border-t border-slate-200 pt-4">
            <h3 className="mb-3 text-sm font-bold tracking-wider text-slate-700">
              {formatDoctorName(group.doctorName)}
            </h3>
            <div className="space-y-3">
              {group.appointments.map((appointment) => (
                <AppointmentCard
                  key={appointment.id}
                  appointment={appointment}
                  onViewHistory={onViewHistory}
                  onEditPatientName={onEditPatientName}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
