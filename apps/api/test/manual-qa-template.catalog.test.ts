import { describe, expect, it } from 'vitest';

import {
  getManualQaTemplateKey,
  VAIDYA_MANUAL_QA_TEMPLATE,
} from '../src/modules/knowledge/manual-qa-template.catalog';

describe('manual knowledge starter template', () => {
  it('keeps all built-in sections with the requested starter question counts', () => {
    const counts = new Map<string, number>();
    for (const question of VAIDYA_MANUAL_QA_TEMPLATE) {
      counts.set(question.sectionKey, (counts.get(question.sectionKey) ?? 0) + 1);
    }

    expect(Array.from(counts.keys())).toEqual([
      'visit_appointments',
      'first_visit_documents',
      'tests_reports',
      'payments_insurance',
      'facilities',
      'communication',
      'service_specific',
    ]);
    expect(Array.from(counts.values())).toEqual([3, 3, 5, 6, 5, 5, 5]);
    expect(VAIDYA_MANUAL_QA_TEMPLATE).toHaveLength(32);
  });

  it('uses the revised questions and preserves their sections and categories', () => {
    expect(VAIDYA_MANUAL_QA_TEMPLATE).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sectionKey: 'first_visit_documents',
          category: 'first_visit_documents',
          question: 'Should I need to bring previous reports for followup?',
        }),
        expect.objectContaining({
          sectionKey: 'first_visit_documents',
          category: 'insurance_documents',
          question: 'Should I need to bring insurance card or only a number is enough?',
        }),
        expect.objectContaining({
          sectionKey: 'facilities',
          category: 'facility',
          question: 'Is car parking available?',
        }),
        expect.objectContaining({
          sectionKey: 'facilities',
          category: 'facility',
          question: 'Is lift service available?',
        }),
        expect.objectContaining({
          sectionKey: 'communication',
          category: 'communication',
          question: 'Can I get reports by WhatsApp or Email?',
        }),
        expect.objectContaining({
          sectionKey: 'communication',
          category: 'communication',
          question: 'How and when will I get reports?',
        }),
        expect.objectContaining({
          sectionKey: 'payments_insurance',
          category: 'billing',
          question: 'Is anyother charges will be there apart from consultation fees?',
        }),
      ]),
    );
  });

  it('removes only the five specified questions while keeping the remaining communication options', () => {
    const questions = VAIDYA_MANUAL_QA_TEMPLATE.map((item) => item.question);
    for (const removed of [
      'What should I do if I am late for my appointment?',
      'Can I get a same-day appointment if slots are available?',
      'Should I bring my current medicines list?',
      'Is ID proof required?',
      'Can I share photos or documents before visit?',
    ]) {
      expect(questions).not.toContain(removed);
    }
    expect(
      VAIDYA_MANUAL_QA_TEMPLATE.filter((item) => item.sectionKey === 'communication').map(
        (item) => item.question,
      ),
    ).toEqual([
      'Can I get reports by WhatsApp or Email?',
      'Can I get reports by email?',
      'How and when will I get reports?',
      'Can clinic staff call me back for report or insurance questions?',
      'Can I send reports before visiting?',
    ]);
    expect(new Set(questions).size).toBe(questions.length);
  });

  it('keeps the original five template keys while displaying the renamed questions', () => {
    const stableKeysByQuestion = {
      'Should I need to bring previous reports for followup?':
        'first_visit_documents::Should I bring previous reports?',
      'Should I need to bring insurance card or only a number is enough?':
        'first_visit_documents::Should I bring insurance card or policy details?',
      'Is car parking available?': 'facilities::Is parking available?',
      'Is lift service available?': 'facilities::Is lift available?',
      'Can I get reports by WhatsApp or Email?': 'communication::Can I get reports by WhatsApp?',
    };
    expect(VAIDYA_MANUAL_QA_TEMPLATE.filter((preset) => preset.templateKey)).toHaveLength(5);
    for (const [question, templateKey] of Object.entries(stableKeysByQuestion)) {
      const preset = VAIDYA_MANUAL_QA_TEMPLATE.find((item) => item.question === question);
      expect(preset).toBeDefined();
      expect(getManualQaTemplateKey(preset!)).toBe(templateKey);
    }
  });

  it('derives keys for unchanged and new questions without collisions', () => {
    const derivedQuestions = VAIDYA_MANUAL_QA_TEMPLATE.filter((preset) => !preset.templateKey);
    for (const preset of derivedQuestions) {
      expect(getManualQaTemplateKey(preset)).toBe(`${preset.sectionKey}::${preset.question}`);
    }
    expect(derivedQuestions.map((preset) => preset.question)).toEqual(
      expect.arrayContaining([
        'How and when will I get reports?',
        'Is anyother charges will be there apart from consultation fees?',
      ]),
    );
    expect(new Set(VAIDYA_MANUAL_QA_TEMPLATE.map(getManualQaTemplateKey)).size).toBe(32);
  });
});
