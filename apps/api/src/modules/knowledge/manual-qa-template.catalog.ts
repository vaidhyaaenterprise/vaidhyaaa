export const VAIDYA_MANUAL_TEMPLATE_SOURCE = 'Vaidhyaa Clinic Knowledge Base Q&A Template';

export type ManualQaTemplateQuestion = {
  sectionKey: string;
  sectionTitle: string;
  question: string;
  templateKey?: string;
  category: string;
  sourceNotes?: string;
  serviceNameRequired?: boolean;
};

/** Preserve saved answers when a built-in question is reworded. */
export function getManualQaTemplateKey(preset: ManualQaTemplateQuestion): string {
  return preset.templateKey ?? `${preset.sectionKey}::${preset.question}`;
}

/** Starter questions for each built-in clinic knowledge section. */
export const VAIDYA_MANUAL_QA_TEMPLATE: ManualQaTemplateQuestion[] = [
  {
    sectionKey: 'visit_appointments',
    sectionTitle: 'Visit & Appointments',
    question: 'Do I need an appointment, or can I walk in?',
    category: 'visit_policy',
  },
  {
    sectionKey: 'visit_appointments',
    sectionTitle: 'Visit & Appointments',
    question: 'How early should I come before my appointment?',
    category: 'visit_policy',
  },
  {
    sectionKey: 'visit_appointments',
    sectionTitle: 'Visit & Appointments',
    question: 'Can I come for follow-up directly, or should I book an appointment?',
    category: 'visit_policy',
  },

  {
    sectionKey: 'first_visit_documents',
    sectionTitle: 'First Visit & Documents',
    question: 'What should I bring for my first visit?',
    category: 'first_visit_documents',
  },
  {
    sectionKey: 'first_visit_documents',
    sectionTitle: 'First Visit & Documents',
    question: 'Should I need to bring previous reports for followup?',
    templateKey: 'first_visit_documents::Should I bring previous reports?',
    category: 'first_visit_documents',
  },
  {
    sectionKey: 'first_visit_documents',
    sectionTitle: 'First Visit & Documents',
    question: 'Should I need to bring insurance card or only a number is enough?',
    templateKey: 'first_visit_documents::Should I bring insurance card or policy details?',
    category: 'insurance_documents',
  },

  {
    sectionKey: 'tests_reports',
    sectionTitle: 'Tests & Reports',
    question: 'Does any blood test require fasting?',
    category: 'test_preparation',
  },
  {
    sectionKey: 'tests_reports',
    sectionTitle: 'Tests & Reports',
    question: 'For scan / ultrasound, is fasting required?',
    category: 'scan_preparation',
  },
  {
    sectionKey: 'tests_reports',
    sectionTitle: 'Tests & Reports',
    question: 'Do I need an appointment for lab sample collection?',
    category: 'lab_process',
  },
  {
    sectionKey: 'tests_reports',
    sectionTitle: 'Tests & Reports',
    question: 'How long will reports take?',
    category: 'report_status',
  },
  {
    sectionKey: 'tests_reports',
    sectionTitle: 'Tests & Reports',
    question: 'How will I receive reports?',
    category: 'report_delivery',
  },

  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'What payment modes are accepted?',
    category: 'payment',
  },
  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'Is insurance accepted?',
    category: 'insurance',
  },
  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'Is cashless insurance available?',
    category: 'insurance',
  },
  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'Which insurance providers / TPA are accepted?',
    category: 'insurance',
  },
  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'Will I get a bill or receipt?',
    category: 'billing',
  },
  {
    sectionKey: 'payments_insurance',
    sectionTitle: 'Payments & Insurance',
    question: 'Is anyother charges will be there apart from consultation fees?',
    category: 'billing',
  },

  {
    sectionKey: 'facilities',
    sectionTitle: 'Facilities',
    question: 'Is car parking available?',
    templateKey: 'facilities::Is parking available?',
    category: 'facility',
  },
  {
    sectionKey: 'facilities',
    sectionTitle: 'Facilities',
    question: 'Is wheelchair access available?',
    category: 'facility',
  },
  {
    sectionKey: 'facilities',
    sectionTitle: 'Facilities',
    question: 'Is lift service available?',
    templateKey: 'facilities::Is lift available?',
    category: 'facility',
  },
  {
    sectionKey: 'facilities',
    sectionTitle: 'Facilities',
    question: 'Is a waiting area available?',
    category: 'facility',
  },
  {
    sectionKey: 'facilities',
    sectionTitle: 'Facilities',
    question: 'Is restroom available?',
    category: 'facility',
  },

  {
    sectionKey: 'communication',
    sectionTitle: 'Communication',
    question: 'Can I get reports by WhatsApp or Email?',
    templateKey: 'communication::Can I get reports by WhatsApp?',
    category: 'communication',
  },
  {
    sectionKey: 'communication',
    sectionTitle: 'Communication',
    question: 'Can I get reports by email?',
    category: 'communication',
  },
  {
    sectionKey: 'communication',
    sectionTitle: 'Communication',
    question: 'How and when will I get reports?',
    category: 'communication',
  },
  {
    sectionKey: 'communication',
    sectionTitle: 'Communication',
    question: 'Can clinic staff call me back for report or insurance questions?',
    category: 'communication',
  },
  {
    sectionKey: 'communication',
    sectionTitle: 'Communication',
    question: 'Can I send reports before visiting?',
    category: 'communication',
  },

  {
    sectionKey: 'service_specific',
    sectionTitle: 'Service Specific',
    question: 'For this service, what should patients bring before the visit?',
    category: 'service_specific',
    serviceNameRequired: true,
  },
  {
    sectionKey: 'service_specific',
    sectionTitle: 'Service Specific',
    question: 'For this service, is any preparation needed before coming?',
    category: 'service_specific',
    serviceNameRequired: true,
  },
  {
    sectionKey: 'service_specific',
    sectionTitle: 'Service Specific',
    question: 'For this service, how long does the visit usually take?',
    category: 'service_specific',
    serviceNameRequired: true,
  },
  {
    sectionKey: 'service_specific',
    sectionTitle: 'Service Specific',
    question: 'For this service, are reports or previous prescriptions required?',
    category: 'service_specific',
    serviceNameRequired: true,
  },
  {
    sectionKey: 'service_specific',
    sectionTitle: 'Service Specific',
    question: 'For this service, when will reports/results be available?',
    category: 'service_specific',
    serviceNameRequired: true,
  },
];
