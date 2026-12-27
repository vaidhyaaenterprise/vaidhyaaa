export type AppointmentStatus =
  | 'pending_confirmation'
  | 'confirmed'
  | 'visited'
  | 'cancelled'
  | 'no_show';
export type AppointmentSource = 'agent' | 'manual' | 'admin';
export type RoutingSource = 'voice_bot' | 'manual_booking' | 'admin_override';
export type VisitType = 'new' | 'follow_up';

export interface DashboardAppointment {
  id: string;
  patientName: string;
  patientPhone: string;
  doctorId: string;
  doctorName: string;
  serviceName: string;
  appointmentDate: string;
  appointmentTime: string;
  reasonForVisit: string;
  status: AppointmentStatus;
  bookedAt: string;
}

export interface Appointment extends DashboardAppointment {
  serviceId: string;
  visitType: VisitType;
  routingSource: RoutingSource;
  source: AppointmentSource;
  hasHistory: boolean;
  overrideReason?: string;
}

export interface AppointmentActionRequest {
  id: string;
  appointmentId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  serviceId: string;
  serviceName: string;
  requestedDate: string;
  requestedTime: string;
  requestedNewSlotId?: string | null;
  originalDate?: string;
  originalTime?: string;
  requestedSlotDate?: string;
  requestedSlotTime?: string;
  reason: string;
  actionType: 'reschedule' | 'cancel';
  status: 'pending' | 'approved' | 'rejected';
}

export interface AppointmentActivity {
  id: string;
  appointmentId: string;
  patientName: string;
  patientPhone: string;
  doctorId: string;
  doctorName: string;
  serviceId: string;
  serviceName: string;
  reasonForVisit: string;
  actionType: 'reschedule' | 'cancel';
  occurredAt: string;
  previousAppointmentDate: string;
  previousAppointmentTime: string;
  appointmentDate: string;
  appointmentTime: string;
}

export interface BookingRules {
  slotDurationMinutes: number;
  capacityPerSlot: number;
  bookingHorizonDays: number;
  allowDoctorServiceEdit: boolean;
}

export interface PatientHistory {
  id: string;
  patientName: string;
  patientPhone: string;
  previousVisits: PreviousVisit[];
}

export interface PreviousVisit {
  id: string;
  date: string;
  doctorName: string;
  serviceName: string;
  diagnosis?: string;
  notes?: string;
}
