import type { CallInboxOutcome } from '@vaidya/shared';

export type CallOutcome = CallInboxOutcome;
export type CallLinkType = 'appointment' | 'callback' | 'emergency' | 'none';

export interface Call {
  id: string;
  /** Feed IDs may refer to appointments; this is the actual call record ID. */
  callTime: string;
  /** The API already supplied this clock value in IST; display it unchanged. */
  callTimeIsLocal?: boolean;
  callerPhone: string;
  patientName?: string;
  duration: number;
  summary: string;
  outcome: CallOutcome;
  sourceStatus?: string;
  linkedAppointmentId?: string;
  linkedAppointmentStart?: string;
  linkedCallbackId?: string;
  linkedEmergencyId?: string;
  recordingUrl?: string;
  recordingExpiresAt?: string;
  transcriptCallId?: string;
  transcriptExpiresAt?: string;
  intent?: string;
  source: 'voice_bot' | 'manual';
}

export interface CallFilters {
  outcomes: CallOutcome[];
}
