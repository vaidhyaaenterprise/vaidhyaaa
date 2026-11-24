'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useAuth } from '@/components/auth/AuthProvider';
import { AppointmentCard } from './AppointmentCard';
import type { Appointment } from './types';

interface PendingAppointmentsProps {
  appointments: Appointment[];
  emptyMessage?: string;
  onConfirm: (id: string) => void;
  onEditTime: (id: string, newDate: string, newTime: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onEditPatientName: (id: string, patientName: string) => Promise<void>;
  onViewHistory: (patientPhone: string, appointmentId?: string) => void;
}

export function PendingAppointments({
  appointments,
  emptyMessage = 'No pending appointments',
  onConfirm,
  onEditTime,
  onCancel,
  onEditPatientName,
  onViewHistory,
}: PendingAppointmentsProps) {
  const { effectiveRole, clinicRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const currentDoctorId = clinicRole?.doctor_id;

  // Filter appointments based on role
  const filteredAppointments = isAdmin
    ? appointments
    : appointments.filter((apt) => apt.doctorId === currentDoctorId);

  // Group by doctor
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
        <h3 className="mb-4 text-lg font-bold text-slate-900">Pending confirmation</h3>
        <p className="text-sm text-slate-500">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-lg font-bold text-slate-900">Pending confirmation</h3>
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
                  onConfirm={onConfirm}
                  onEditTime={onEditTime}
                  onCancel={onCancel}
                  onEditPatientName={onEditPatientName}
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
