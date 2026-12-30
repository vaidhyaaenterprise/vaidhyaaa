import { bookingRecording } from './landing-booking-recording';
import { emergencyRecording } from './landing-emergency-recording';
import { feesRecording } from './landing-fees-recording';
import { rescheduleRecording } from './landing-reschedule-recording';

export type DemoLanguage = 'en' | 'ta' | 'hi';

export type SampleCallRecording = {
  src: string;
  language: DemoLanguage;
  audioLabel: string;
  originalTranscriptLabel?: string;
  duration: number;
  outcomeAt: number;
  cues: readonly {
    start: number;
    end: number;
    speaker: 'agent' | 'patient';
    originalLanguage?: 'ta' | 'en' | 'ta-Latn';
    text: Record<DemoLanguage, string>;
  }[];
};

export const demoScripts = {
  scenarios: [
    {
      id: 'book',
      chip: 'Book an appointment',
      eyebrow: 'Harsha Clinic · General consultation',
      outcomeTitle: 'Appointment created',
      outcomeBadge: 'Booked',
      tone: 'booked',
      rows: [
        ['Patient', 'Prem'],
        ['Doctor', 'Dr. Sachin'],
        ['Appointment', '26 December 2026 · 10:00 AM'],
        ['WhatsApp', 'Caller’s number'],
      ],
      note: 'The caller confirmed the patient, doctor, date and time before the booking.',
      followUp: 'The booking appears in Appointments.',
      recording: bookingRecording,
      inProgress: {
        title: 'Booking in progress',
        description: 'The appointment details appear when the agent confirms the booking.',
      },
    },
    {
      id: 'reschedule',
      chip: 'Reschedule request',
      eyebrow: 'Harsha Clinic · Existing appointment',
      outcomeTitle: 'Reschedule requested',
      outcomeBadge: 'Pending confirmation',
      tone: 'pending',
      rows: [
        ['Patient', 'Pren'],
        ['Doctor', 'Dr. Sachin'],
        ['Original slot', '26 December 2026 · 9:30 AM'],
        ['Requested slot', '28 December 2026 · 10:00 AM'],
      ],
      note: 'The original appointment remains in place until the clinic approves the change.',
      followUp: 'The clinic reviews the change under Reschedule / cancel requests.',
      recording: rescheduleRecording,
      inProgress: {
        title: 'Reschedule in progress',
        description: 'The requested slot appears when the agent submits the change.',
      },
    },
    {
      id: 'question',
      chip: 'Fees & hours',
      eyebrow: 'Harsha Clinic · General consultation',
      outcomeTitle: 'Question answered',
      outcomeBadge: 'Resolved',
      tone: 'resolved',
      rows: [
        ['Doctor', 'Dr. Sachin'],
        ['Consultation fee', '₹200'],
        ['Available on', '26 December 2026 · 9:00 AM–1:00 PM'],
        ['Slot interval', 'Every 15 minutes'],
      ],
      note: 'The caller ended the call before choosing an appointment time.',
      followUp: 'Staff can review the call summary in Call Inbox.',
      recording: feesRecording,
      inProgress: {
        title: 'Checking fees and hours',
        description: 'The details appear once the agent answers both questions.',
      },
    },
    {
      id: 'emergency',
      chip: 'Emergency call',
      eyebrow: 'Harsha Clinic · Urgent call',
      outcomeTitle: 'Emergency guidance given',
      outcomeBadge: 'Urgent',
      tone: 'urgent',
      rows: [
        ['Concern', 'Severe chest pain'],
        ['Guidance', 'Immediate emergency care'],
        ['Appointment', 'None booked'],
      ],
      note: 'The agent directed the caller to the nearest emergency department.',
      followUp: 'Staff can review the call summary in Call Inbox.',
      recording: emergencyRecording,
      inProgress: {
        title: 'Call in progress',
        description: 'The outcome appears when the agent gives emergency guidance.',
      },
    },
  ],
  languages: [
    {
      id: 'en',
      label: 'English',
      name: 'English',
    },
    {
      id: 'ta',
      label: 'தமிழ்',
      name: 'Tamil',
    },
    {
      id: 'hi',
      label: 'हिन्दी',
      name: 'Hindi',
    },
  ],
  speakers: {
    en: {
      patient: 'Patient',
      agent: 'Vaidhyaa',
    },
    ta: {
      patient: 'நோயாளி',
      agent: 'வைத்தியா',
    },
    hi: {
      patient: 'मरीज़',
      agent: 'वैद्या',
    },
  },
  languageNames: {
    en: 'English',
    ta: 'Tamil',
    hi: 'Hindi',
  },
} as const;
