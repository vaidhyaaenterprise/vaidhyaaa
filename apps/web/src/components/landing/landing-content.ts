export const registerHref = '/login?mode=register';
export const supportEmail = 'vaidhyaaenterprises@gmail.com';
export const pricingHref =
  'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20plan%20enquiry&body=Clinic%20name%3A%0D%0ACity%3A%0D%0ANumber%20of%20doctors%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A';

export const homeCopy = {
  announcement: 'WhatsApp confirmations, 1 day & 3 hr reminders and a daily 08:00 admin summary.',
  whyLead:
    'Day or night, in the caller’s language — with live availability and WhatsApp keeping the patient, doctor and your team in the loop.',
  exploreLead:
    'Every part of Vaidhyaa has its own page. Open any option below to see the sample call, how a booking stays safe, the clinic workspace and more.',
  footerDescription:
    'The AI voice receptionist for Indian clinics. Answers every call day and night, books from live availability and keeps your whole team in the loop.',
  copyright: '© 2026 Vaidhyaa Enterprises. All rights reserved.',
};

export const sampleBooking = {
  doctor: 'Dr. Prem · Cardiology',
  schedule: 'Tomorrow · 10:30 AM',
  confirmation: 'Yes, please book it.',
};

export const benefits = [
  {
    icon: 'clock',
    title: 'Answers 24/7',
    detail: 'all seven days',
  },
  {
    icon: 'message',
    title: 'Tamil · Hindi · English',
    detail: 'natural code-switching',
  },
  {
    icon: 'calendar',
    title: 'Live-availability booking',
    detail: 'never a taken slot',
  },
  {
    icon: 'bell',
    title: 'WhatsApp confirmations',
    detail: '1 day & 3 hr reminders',
  },
] as const;

export const topicCards = [
  {
    id: 'demo',
    icon: 'phone',
    label: 'Interactive demo',
    title: 'See a sample call',
    description:
      'Hear how Vaidhyaa books, reschedules, answers questions and handles an emergency — in English, Tamil or Hindi.',
  },
  {
    id: 'how-it-works',
    icon: 'sparkle',
    label: 'Journey & setup',
    title: 'How it works',
    description:
      'Follow one call from hello to a confirmed visit, see the WhatsApp updates, and how Vaidhyaa is set up around your clinic.',
  },
  {
    id: 'booking-safety',
    icon: 'shield',
    label: 'Four promises',
    title: 'Booking safety',
    description:
      'It never guesses. It checks live availability, reads every detail back and books only on a clear yes.',
  },
  {
    id: 'workspace',
    icon: 'calendar',
    label: 'For admins, front desk & doctors',
    title: 'Clinic workspace',
    description:
      'Appointments, callbacks, patient context and analytics arrive as organized work for every role in the clinic.',
  },
  {
    id: 'pricing',
    icon: 'clinic',
    label: 'Plans',
    title: 'Pricing',
    description:
      'Plans sized to your doctors, schedules and call volume — with a clear, written quote before you commit.',
  },
  {
    id: 'security',
    icon: 'lock',
    label: 'Trust & retention',
    title: 'Security & privacy',
    description:
      'Clinic-scoped, role-based access, 45-day call-log retention and clear boundaries on what Vaidhyaa will never do.',
  },
  {
    id: 'calculator',
    icon: 'calculator',
    label: 'Ten-second estimate',
    title: 'Missed-call calculator',
    description:
      'Move three sliders to see what unanswered calls could mean in consultations for a clinic like yours.',
  },
  {
    id: 'faq',
    icon: 'message',
    label: 'Questions clinics ask',
    title: 'FAQ',
    description:
      'Straight answers about languages, confirmations, emergencies, data and switching Vaidhyaa on or off.',
  },
] as const;

export const topicTitles = {
  demo: 'Sample call demo',
  'how-it-works': 'How it works',
  'booking-safety': 'Booking safety',
  workspace: 'Clinic workspace',
  pricing: 'Pricing',
  security: 'Security & privacy',
  calculator: 'Missed-call calculator',
  faq: 'Frequently asked questions',
  about: 'About',
  contact: 'Contact',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
};
export type LandingTopic = keyof typeof topicTitles;

export function isLandingTopic(value: string): value is LandingTopic {
  return Object.hasOwn(topicTitles, value);
}

export const mainLinks = [
  {
    id: 'demo',
    label: 'Sample call',
  },
  {
    id: 'how-it-works',
    label: 'How it works',
  },
  {
    id: 'booking-safety',
    label: 'Booking safety',
  },
  {
    id: 'workspace',
    label: 'Clinic workspace',
  },
  {
    id: 'pricing',
    label: 'Pricing',
  },
  {
    id: 'faq',
    label: 'FAQ',
  },
] as const;

export const mobileLinks = [
  {
    id: 'demo',
    label: 'Sample call',
  },
  {
    id: 'how-it-works',
    label: 'How it works',
  },
  {
    id: 'booking-safety',
    label: 'Booking safety',
  },
  {
    id: 'workspace',
    label: 'Clinic workspace',
  },
  {
    id: 'pricing',
    label: 'Pricing',
  },
  {
    id: 'faq',
    label: 'FAQ',
  },
  {
    id: 'calculator',
    label: 'Missed-call calculator',
  },
  {
    id: 'security',
    label: 'Security & privacy',
  },
  {
    id: 'about',
    label: 'About',
  },
  {
    id: 'contact',
    label: 'Contact',
  },
] as const;
