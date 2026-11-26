/** Exact original defaults removed from the starter template. */
export const RETIRED_MANUAL_QA_QUESTIONS = [
  {
    sectionKey: 'visit_appointments',
    question: 'What should I do if I am late for my appointment?',
  },
  {
    sectionKey: 'visit_appointments',
    question: 'Can I get a same-day appointment if slots are available?',
  },
  {
    sectionKey: 'first_visit_documents',
    question: 'Should I bring my current medicines list?',
  },
  {
    sectionKey: 'first_visit_documents',
    question: 'Is ID proof required?',
  },
  {
    sectionKey: 'communication',
    question: 'Can I share photos or documents before visit?',
  },
] as const;

/** Clinic-authored questions or edits to these defaults remain clinic data. */
export function isRetiredManualQaTemplateEntry(row: {
  templateKey: string | null;
  sectionKey: string | null;
  question: string;
}): boolean {
  return RETIRED_MANUAL_QA_QUESTIONS.some(
    (preset) =>
      row.templateKey === `${preset.sectionKey}::${preset.question}` &&
      row.sectionKey === preset.sectionKey &&
      row.question === preset.question,
  );
}
