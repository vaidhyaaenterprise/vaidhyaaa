import { describe, expect, it, vi } from 'vitest';

import { KnowledgeAdminService } from '../src/modules/knowledge/knowledge-admin.service';
import {
  getManualQaTemplateKey,
  VAIDYA_MANUAL_QA_TEMPLATE,
} from '../src/modules/knowledge/manual-qa-template.catalog';
import { RETIRED_MANUAL_QA_QUESTIONS } from '../src/modules/knowledge/manual-qa-template.revisions';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const KNOWLEDGE_ID = '00000000-0000-0000-0000-000000000501';

function knowledgeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: KNOWLEDGE_ID,
    clinicId: CLINIC_ID,
    question: 'Can I share photos or documents before visit?',
    answer: 'You can share documents through the clinic portal.',
    category: 'communication',
    alternativePhrasesJson: [],
    sourceFileId: null,
    sourceFile: 'Vaidhyaa Clinic Knowledge Base Q&A Template',
    sourcePage: null,
    templateKey: 'communication::Can I share photos or documents before visit?',
    sectionKey: 'communication',
    sourceNotes: 'Do not give diagnosis advice.',
    serviceName: null,
    applicable: true,
    qaApproved: true,
    status: 'needs_update',
    searchText: 'Existing search text',
    embeddingModel: null,
    embeddingDimensions: null,
    embeddingStatus: 'pending',
    embeddingGeneratedAt: null,
    embeddingError: null,
    embeddingSourceHash: null,
    lastEmbeddingJobId: null,
    approvedByUserId: null,
    approvedAt: null,
    createdAt: new Date('2026-09-24T13:39:31.186Z'),
    updatedAt: new Date('2026-09-24T17:46:11.997Z'),
    ...overrides,
  };
}

describe('KnowledgeAdminService response contract', () => {
  it('loads the revised starter questions for a new clinic', async () => {
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listManualTemplateEntries: vi.fn().mockResolvedValue([]),
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
      },
    });

    const template = await service.listManualTemplate(CLINIC_ID);
    const predefinedSections = template.sections.filter((section) => section.key !== 'custom');
    expect(predefinedSections).toHaveLength(7);
    expect(predefinedSections.map((section) => section.questions.length)).toEqual([
      3, 3, 5, 6, 5, 5, 5,
    ]);
    expect(template.summary.total).toBe(32);
    expect(template.sections.find((section) => section.key === 'custom')?.questions).toEqual([]);

    const questions = predefinedSections.flatMap((section) => section.questions);
    for (const question of [
      'Is anyother charges will be there apart from consultation fees?',
      'How and when will I get reports?',
    ]) {
      expect(questions.find((row) => row.question === question)).toMatchObject({
        exists: false,
        answer: '',
        qa_approved: false,
        ui_status: 'draft',
      });
    }
  });

  it('rewords original default questions under their stable keys while preserving saved answers and status', async () => {
    const renamed = VAIDYA_MANUAL_QA_TEMPLATE.filter((preset) => preset.templateKey);
    expect(renamed).toHaveLength(5);
    const existingRows = renamed.map((preset, index) =>
      knowledgeRow({
        id: `existing-renamed-${index}`,
        sectionKey: preset.sectionKey,
        templateKey: getManualQaTemplateKey(preset),
        question: getManualQaTemplateKey(preset).split('::')[1],
        answer: `Saved clinic answer ${index}`,
        status: index === 0 ? 'disabled' : 'approved',
        applicable: index !== 0,
        qaApproved: index !== 0,
      }),
    );
    const originalQuestions = existingRows.map((row) => row.question);
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listManualTemplateEntries: vi.fn().mockResolvedValue(existingRows),
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
      },
    });

    const template = await service.listManualTemplate(CLINIC_ID);
    const questions = template.sections.flatMap((section) => section.questions);
    renamed.forEach((preset, index) => {
      expect(
        questions.find((row) => row.template_key === getManualQaTemplateKey(preset)),
      ).toMatchObject({
        id: `existing-renamed-${index}`,
        question: preset.question,
        answer: `Saved clinic answer ${index}`,
        status: index === 0 ? 'disabled' : 'approved',
        applicable: index !== 0,
        qa_approved: index !== 0,
        exists: true,
        ui_status: index === 0 ? 'inactive' : 'approved',
      });
      expect(
        questions.filter((row) => row.template_key === getManualQaTemplateKey(preset)),
      ).toHaveLength(1);
    });
    expect(template.summary.total).toBe(32);
    expect(existingRows.map((row) => row.question)).toEqual(originalQuestions);
  });

  it('keeps clinic edits to a renamed question and does not resurrect removed defaults', async () => {
    const renamed = VAIDYA_MANUAL_QA_TEMPLATE.filter((preset) => preset.templateKey);
    const existingRows = renamed.map((preset, index) =>
      knowledgeRow({
        id: `renamed-${index}`,
        sectionKey: preset.sectionKey,
        templateKey: getManualQaTemplateKey(preset),
        question:
          index === 0
            ? 'Clinic-specific preparation question?'
            : getManualQaTemplateKey(preset).split('::')[1],
        ...(index ? { removedAt: new Date('2026-11-01T00:00:00.000Z') } : {}),
      }),
    );
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listManualTemplateEntries: vi.fn().mockResolvedValue(existingRows),
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
      },
    });

    const template = await service.listManualTemplate(CLINIC_ID);
    const questions = template.sections.flatMap((section) => section.questions);
    expect(questions.find((row) => row.id === 'renamed-0')).toMatchObject({
      question: 'Clinic-specific preparation question?',
      answer: existingRows[0]!.answer,
      exists: true,
    });
    for (const preset of renamed.slice(1)) {
      expect(questions.some((row) => row.template_key === getManualQaTemplateKey(preset))).toBe(
        false,
      );
    }
    expect(template.summary.total).toBe(28);
  });

  it('omits all retired defaults even when answered, while preserving custom and edited clinic questions', async () => {
    const retiredRows = RETIRED_MANUAL_QA_QUESTIONS.map((preset, index) =>
      knowledgeRow({
        id: `retired-${index}`,
        sectionKey: preset.sectionKey,
        templateKey: `${preset.sectionKey}::${preset.question}`,
        question: preset.question,
        status: 'approved',
      }),
    );
    const firstRetired = retiredRows[0]!;
    const preservedRows = [
      knowledgeRow({ ...firstRetired, id: 'custom-null-key', templateKey: null }),
      knowledgeRow({
        ...firstRetired,
        id: 'clinic-edited',
        question: 'What is our clinic late-arrival policy?',
      }),
      knowledgeRow({
        ...firstRetired,
        id: 'unrelated-key',
        templateKey: 'visit_appointments::clinic-policy',
      }),
      knowledgeRow({ ...firstRetired, id: 'unrelated-section', sectionKey: 'custom' }),
    ];
    const allRows = [...retiredRows, ...preservedRows];
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listManualTemplateEntries: vi.fn().mockResolvedValue(allRows),
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
        listKnowledgeEntries: vi.fn().mockResolvedValue(allRows),
      },
    });

    const template = await service.listManualTemplate(CLINIC_ID);
    const questions = template.sections.flatMap((section) => section.questions);
    const entries = await service.listEntries(CLINIC_ID);
    expect(entries.map((row) => row.id)).toEqual(preservedRows.map((row) => row.id));
    for (const row of preservedRows) {
      expect(questions.find((question) => question.id === row.id)).toMatchObject({
        question: row.question,
        answer: row.answer,
        status: row.status,
      });
    }
    expect(questions.some((question) => question.id.startsWith('retired-'))).toBe(false);
    expect(template.summary.total).toBe(36);
  });

  it('uses stable keys when importing revisions so saved answers and removal markers are not recreated', async () => {
    const existingByKey = new Map(
      VAIDYA_MANUAL_QA_TEMPLATE.map((preset) => [
        getManualQaTemplateKey(preset),
        knowledgeRow({
          templateKey: getManualQaTemplateKey(preset),
          question: getManualQaTemplateKey(preset).split('::')[1],
          ...(preset.templateKey ? { removedAt: new Date('2026-11-01T00:00:00.000Z') } : {}),
        }),
      ]),
    );
    const findByTemplateKey = vi
      .fn()
      .mockImplementation(async (_clinicId, key) => [existingByKey.get(key)]);
    const createKnowledgeEntry = vi.fn();
    const enqueueEmbeddingJob = vi.fn();
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', { knowledge: { findByTemplateKey, createKnowledgeEntry } });
    Reflect.set(service, 'embeddingService', { enqueueEmbeddingJob });

    await expect(service.importManualTemplate({ clinicId: CLINIC_ID })).resolves.toEqual({
      imported: 0,
      existing: 32,
    });
    expect(createKnowledgeEntry).not.toHaveBeenCalled();
    expect(enqueueEmbeddingJob).not.toHaveBeenCalled();
    for (const preset of VAIDYA_MANUAL_QA_TEMPLATE) {
      expect(findByTemplateKey).toHaveBeenCalledWith(CLINIC_ID, getManualQaTemplateKey(preset));
    }
  });

  it('resolves a revised virtual question removal to the saved legacy key', async () => {
    const preset = VAIDYA_MANUAL_QA_TEMPLATE.find((row) => row.templateKey)!;
    const findByTemplateKey = vi
      .fn()
      .mockResolvedValue([
        knowledgeRow({
          id: 'saved-legacy',
          templateKey: preset.templateKey,
          qaApproved: false,
          status: 'disabled',
        }),
      ]);
    const removeKnowledgeEntry = vi.fn().mockResolvedValue([]);
    const createKnowledgeEntry = vi.fn();
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: { findByTemplateKey, removeKnowledgeEntry, createKnowledgeEntry },
    });
    const virtualId = `template:${preset.sectionKey}:${preset.question}`;

    await expect(
      service.removeManualQuestion({ clinicId: CLINIC_ID, knowledgeId: virtualId }),
    ).resolves.toEqual({
      removed: true,
      knowledge_id: virtualId,
    });
    expect(findByTemplateKey).toHaveBeenCalledWith(CLINIC_ID, preset.templateKey);
    expect(removeKnowledgeEntry).toHaveBeenCalledWith(CLINIC_ID, 'saved-legacy');
    expect(createKnowledgeEntry).not.toHaveBeenCalled();
  });

  it('omits unanswered legacy starter rows even with stale approval flags while keeping clinic answers', async () => {
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    const legacyRows = [
      knowledgeRow({
        id: 'legacy-blank',
        templateKey: 'communication::Legacy question',
        answer: '',
        qaApproved: true,
      }),
      knowledgeRow({
        id: 'legacy-disabled',
        templateKey: 'communication::Legacy disabled question',
        answer: '  ',
        status: 'disabled',
        applicable: false,
      }),
      knowledgeRow({
        id: 'legacy-answered',
        templateKey: 'communication::Legacy answered question',
        answer: 'Contact the clinic.',
      }),
    ];
    Reflect.set(service, 'repos', {
      knowledge: {
        listManualTemplateEntries: vi.fn().mockResolvedValue(legacyRows),
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
      },
    });

    const template = await service.listManualTemplate(CLINIC_ID);
    const questions = template.sections.find(
      (section) => section.key === 'communication',
    )!.questions;
    expect(questions).toHaveLength(6);
    expect(questions.map((question) => question.id)).not.toContain('legacy-blank');
    expect(questions.map((question) => question.id)).not.toContain('legacy-disabled');
    expect(questions.map((question) => question.id)).toContain('legacy-answered');
  });

  it('rejects removal of an approved question until it is disabled', async () => {
    const findKnowledgeEntry = vi
      .fn()
      .mockResolvedValue([
        knowledgeRow({ status: 'approved', qaApproved: true, applicable: true }),
      ]);
    const removeKnowledgeEntry = vi.fn();
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: { findKnowledgeEntry, removeKnowledgeEntry },
    });

    await expect(
      service.removeManualQuestion({ clinicId: CLINIC_ID, knowledgeId: KNOWLEDGE_ID }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Approved questions must be disabled before they can be removed.',
    });
    expect(removeKnowledgeEntry).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'disabled', qaApproved: false, applicable: false },
    { status: 'disabled', qaApproved: true, applicable: false },
    { status: 'approved', qaApproved: true, applicable: false },
    { status: 'needs_update', qaApproved: true, applicable: true },
  ])('removes an unapproved question despite legacy flags: %j', async (state) => {
    const findKnowledgeEntry = vi.fn().mockResolvedValue([knowledgeRow(state)]);
    const removeKnowledgeEntry = vi.fn().mockResolvedValue([knowledgeRow()]);
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: { findKnowledgeEntry, removeKnowledgeEntry },
    });

    await expect(
      service.removeManualQuestion({ clinicId: CLINIC_ID, knowledgeId: KNOWLEDGE_ID }),
    ).resolves.toEqual({ removed: true, knowledge_id: KNOWLEDGE_ID });
    expect(removeKnowledgeEntry).toHaveBeenCalledWith(CLINIC_ID, KNOWLEDGE_ID);
  });

  it('rejects section removal while it contains an approved question', async () => {
    const archiveKnowledgeSection = vi.fn();
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
        listVisibleSectionEntries: vi
          .fn()
          .mockResolvedValue([knowledgeRow({ status: 'approved', qaApproved: true })]),
        archiveKnowledgeSection,
      },
    });

    await expect(
      service.removeManualSection({ clinicId: CLINIC_ID, sectionKey: 'communication' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message:
        'This section contains approved questions. Disable them before removing the section.',
    });
    expect(archiveKnowledgeSection).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'disabled', qaApproved: false, applicable: false },
    { status: 'disabled', qaApproved: true, applicable: false },
    { status: 'approved', qaApproved: true, applicable: false },
    { status: 'needs_update', qaApproved: true, applicable: true },
    { status: 'approved', qaApproved: true, applicable: true, answer: '   ' },
  ])('archives a section with no effective approvals: %j', async (state) => {
    const archiveKnowledgeSection = vi.fn().mockResolvedValue({
      blocked: false,
      section: { sectionKey: 'communication' },
    });
    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        listKnowledgeSections: vi.fn().mockResolvedValue([]),
        listVisibleSectionEntries: vi.fn().mockResolvedValue([knowledgeRow(state)]),
        archiveKnowledgeSection,
      },
    });

    await expect(
      service.removeManualSection({ clinicId: CLINIC_ID, sectionKey: 'communication' }),
    ).resolves.toEqual({ removed: true, section_key: 'communication' });
    expect(archiveKnowledgeSection).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: CLINIC_ID,
        sectionKey: 'communication',
        active: false,
      }),
    );
  });

  it('returns the same snake_case shape after patching a manual-template entry', async () => {
    const existing = knowledgeRow({ status: 'approved' });
    const updated = knowledgeRow({
      answer: 'Yes, you can share photos before the visit.',
      status: 'approved',
      embeddingStatus: 'pending',
    });
    const refreshed = knowledgeRow({
      answer: 'Yes, you can share photos before the visit.',
      status: 'approved',
      embeddingStatus: 'failed',
      embeddingError: 'expected 1024 dimensions, received 768',
    });
    const findKnowledgeEntry = vi
      .fn()
      .mockResolvedValueOnce([existing])
      .mockResolvedValueOnce([refreshed]);
    const updateKnowledgeEntry = vi.fn().mockResolvedValue([updated]);
    const generateEmbedding = vi.fn().mockResolvedValue({ status: 'failed' });

    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        findKnowledgeEntry,
        updateKnowledgeEntry,
      },
    });
    Reflect.set(service, 'embeddingService', { generateEmbedding });

    const result = await service.patchKnowledgeEntry({
      clinicId: CLINIC_ID,
      knowledgeId: KNOWLEDGE_ID,
      patch: { answer: 'Yes, you can share photos before the visit.' },
    });

    expect(generateEmbedding).toHaveBeenCalledWith(CLINIC_ID, KNOWLEDGE_ID);
    expect(result).toMatchObject({
      id: KNOWLEDGE_ID,
      clinic_id: CLINIC_ID,
      alternative_phrases_json: [],
      source_file_id: null,
      template_key: 'communication::Can I share photos or documents before visit?',
      section_key: 'communication',
      source_notes: 'Do not give diagnosis advice.',
      qa_approved: true,
      embedding_status: 'failed',
      embedding_error: 'expected 1024 dimensions, received 768',
    });
    expect(result).not.toHaveProperty('alternativePhrasesJson');
    expect(result).not.toHaveProperty('clinicId');
  });

  it('reactivates a disabled manual-template entry when applicable is enabled', async () => {
    const existing = knowledgeRow({
      applicable: false,
      qaApproved: false,
      status: 'disabled',
      embeddingStatus: 'not_required',
      approvedAt: null,
    });
    const updated = knowledgeRow({
      applicable: true,
      qaApproved: false,
      status: 'pending_review',
      embeddingStatus: 'not_required',
    });
    const findKnowledgeEntry = vi.fn().mockResolvedValueOnce([existing]);
    const updateKnowledgeEntry = vi.fn().mockResolvedValue([updated]);
    const generateEmbedding = vi.fn().mockResolvedValue({ status: 'generated' });

    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        findKnowledgeEntry,
        updateKnowledgeEntry,
      },
    });
    Reflect.set(service, 'embeddingService', { generateEmbedding });

    const result = await service.patchKnowledgeEntry({
      clinicId: CLINIC_ID,
      knowledgeId: KNOWLEDGE_ID,
      patch: { applicable: true },
    });

    expect(updateKnowledgeEntry).toHaveBeenCalledWith(
      CLINIC_ID,
      KNOWLEDGE_ID,
      expect.objectContaining({
        applicable: true,
        status: 'pending_review',
      }),
    );
    expect(result).toMatchObject({
      applicable: true,
      status: 'pending_review',
      embedding_status: 'not_required',
    });
    expect(generateEmbedding).not.toHaveBeenCalled();
  });

  it('clears approval and embeddings when an approved entry is made inactive', async () => {
    const existing = knowledgeRow({
      status: 'approved',
      applicable: true,
      qaApproved: true,
      embeddingStatus: 'generated',
      approvedAt: new Date('2026-10-08T10:00:00.000Z'),
    });
    const updated = knowledgeRow({
      answer: 'Updated while inactive.',
      status: 'disabled',
      applicable: false,
      qaApproved: false,
      searchText: null,
      embeddingStatus: 'not_required',
      approvedAt: null,
    });
    const findKnowledgeEntry = vi.fn().mockResolvedValueOnce([existing]);
    const updateKnowledgeEntry = vi.fn().mockResolvedValue([updated]);
    const generateEmbedding = vi.fn();

    const service = Object.create(KnowledgeAdminService.prototype) as KnowledgeAdminService;
    Reflect.set(service, 'repos', {
      knowledge: {
        findKnowledgeEntry,
        updateKnowledgeEntry,
      },
    });
    Reflect.set(service, 'embeddingService', { generateEmbedding });

    const result = await service.patchKnowledgeEntry({
      clinicId: CLINIC_ID,
      knowledgeId: KNOWLEDGE_ID,
      patch: {
        answer: 'Updated while inactive.',
        applicable: false,
        status: 'disabled',
      },
    });

    expect(updateKnowledgeEntry).toHaveBeenCalledWith(
      CLINIC_ID,
      KNOWLEDGE_ID,
      expect.objectContaining({
        answer: 'Updated while inactive.',
        applicable: false,
        qaApproved: false,
        status: 'disabled',
        searchText: null,
        embeddingStatus: 'not_required',
        approvedAt: null,
      }),
    );
    expect(generateEmbedding).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      applicable: false,
      qa_approved: false,
      status: 'disabled',
      embedding_status: 'not_required',
      approved_at: null,
    });
  });
});
