import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ManualQAForm } from './ManualQAForm';
import {
  createManualKnowledgeSection,
  createManualKnowledgeEntry,
  fetchManualKnowledgeTemplate,
  patchKnowledgeEntry,
  removeManualKnowledgeQuestion,
  removeManualKnowledgeSection,
  updateManualKnowledgeSection,
  type KnowledgeEntryApiRow,
  type ManualTemplateApiResponse,
  type ManualTemplateQuestionApiRow,
} from '@/lib/api/knowledge';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const KNOWLEDGE_ID = '00000000-0000-0000-0000-000000000501';
const SECOND_KNOWLEDGE_ID = '00000000-0000-0000-0000-000000000502';
const THIRD_KNOWLEDGE_ID = '00000000-0000-0000-0000-000000000503';
let activeClinicId: string | null = CLINIC_ID;

const EMPTY_TEMPLATE: ManualTemplateApiResponse = {
  source: 'manual-template',
  sections: [],
  summary: {
    total: 0,
    completed: 0,
    approved: 0,
    pending: 0,
    not_applicable: 0,
  },
};

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/lib/api/knowledge', () => ({
  createManualKnowledgeSection: vi.fn(),
  createManualKnowledgeEntry: vi.fn(),
  fetchManualKnowledgeTemplate: vi.fn(),
  patchKnowledgeEntry: vi.fn(),
  removeManualKnowledgeQuestion: vi.fn(),
  removeManualKnowledgeSection: vi.fn(),
  updateManualKnowledgeSection: vi.fn(),
}));

const mockedCreateSection = vi.mocked(createManualKnowledgeSection);
const mockedCreateEntry = vi.mocked(createManualKnowledgeEntry);
const mockedFetchTemplate = vi.mocked(fetchManualKnowledgeTemplate);
const mockedPatchKnowledgeEntry = vi.mocked(patchKnowledgeEntry);
const mockedRemoveQuestion = vi.mocked(removeManualKnowledgeQuestion);
const mockedRemoveSection = vi.mocked(removeManualKnowledgeSection);
const mockedUpdateSection = vi.mocked(updateManualKnowledgeSection);

function templateQuestion(
  overrides: Partial<ManualTemplateQuestionApiRow> = {},
): ManualTemplateQuestionApiRow {
  return {
    id: KNOWLEDGE_ID,
    clinic_id: CLINIC_ID,
    question: 'Is UPI accepted?',
    answer: 'Yes, UPI payments are accepted.',
    category: 'payment',
    alternative_phrases_json: [],
    template_key: 'payment::Is UPI accepted?',
    section_key: 'payment',
    source_notes: 'Use the payment policy approved by the clinic.',
    service_name: null,
    applicable: false,
    qa_approved: false,
    status: 'disabled',
    source_file: 'Vaidhyaa Clinic Knowledge Base Q&A Template',
    source_page: null,
    embedding_status: 'not_required',
    embedding_model: null,
    embedding_generated_at: null,
    search_text: null,
    approved_at: null,
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
    exists: true,
    service_name_required: false,
    ui_status: 'inactive',
    ...overrides,
  };
}

function knowledgeRow(overrides: Partial<KnowledgeEntryApiRow> = {}): KnowledgeEntryApiRow {
  const {
    exists: _exists,
    service_name_required: _required,
    ui_status: _uiStatus,
    ...row
  } = templateQuestion();
  return {
    ...row,
    ...overrides,
  };
}

beforeEach(() => {
  activeClinicId = CLINIC_ID;
  mockedFetchTemplate.mockReset().mockResolvedValue(EMPTY_TEMPLATE);
  mockedPatchKnowledgeEntry.mockReset();
  mockedCreateSection.mockReset();
  mockedCreateEntry.mockReset();
  mockedRemoveQuestion.mockReset();
  mockedRemoveSection.mockReset();
  mockedUpdateSection.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('ManualQAForm activation and approval', () => {
  it.each([true, false])('automatically saves availability from active=%s without adding a draft edit', async (initialActive) => {
    const initial = templateQuestion({
      applicable: initialActive,
      qa_approved: initialActive,
      status: initialActive ? 'approved' : 'disabled',
      ui_status: initialActive ? 'approved' : 'inactive',
    });
    mockedFetchTemplate.mockResolvedValue({ ...EMPTY_TEMPLATE,
      sections: [{key: 'payment', title: 'Payment', questions: [initial]}],
    });
    mockedPatchKnowledgeEntry.mockResolvedValue(knowledgeRow({
      applicable: !initialActive,
      status: initialActive ? 'disabled' : 'pending_review',
    }));
    const onSaved = vi.fn();
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} onSaved={onSaved} />);

    fireEvent.click(await screen.findByRole('button', {name: initialActive ? 'Make inactive' : 'Make active'}));
    expect(await screen.findByText(/saved automatically/)).toBeInTheDocument();
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledOnce();
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(KNOWLEDGE_ID, {
      applicable: !initialActive,
      qa_approved: false,
      status: initialActive ? 'disabled' : 'pending_review',
    }, CLINIC_ID);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Save Draft (0)'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Save & Approve Edited (0)'})).toBeDisabled();
    expect(onSaved).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', {name: 'Remove question'})).toBeEnabled();
    expect(screen.getByRole('button', {name: 'Remove section'})).toBeEnabled();
  });

  it('creates an unanswered starter row when disabling it and uses its saved ID on reactivation', async () => {
    const starter = templateQuestion({
      id: 'template:payment:Is UPI accepted?', exists: false, answer: '', applicable: true,
      status: 'needs_update', ui_status: 'draft',
    });
    mockedFetchTemplate.mockResolvedValue({...EMPTY_TEMPLATE,
      sections: [{key: 'payment', title: 'Payment', questions: [starter]}],
    });
    mockedCreateEntry.mockResolvedValue(knowledgeRow({answer: ''}));
    mockedPatchKnowledgeEntry.mockResolvedValue(knowledgeRow({answer: '', applicable: true, status: 'needs_update'}));
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} />);

    fireEvent.click(await screen.findByRole('button', {name: 'Make inactive'}));
    expect(await screen.findByText('Question made inactive and saved automatically.')).toBeInTheDocument();
    expect(mockedCreateEntry).toHaveBeenCalledWith(expect.objectContaining({
      template_key: starter.template_key, answer: '', applicable: false, qa_approved: false, status: 'disabled',
    }));
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Make active'}));
    expect(await screen.findByText('Question made active and saved automatically.')).toBeInTheDocument();
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(KNOWLEDGE_ID, {
      applicable: true, qa_approved: false, status: 'needs_update',
    }, CLINIC_ID);
    expect(mockedCreateEntry).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', {name: 'Save Draft (0)'})).toBeDisabled();
  });

  it('preserves answer edits made before and during availability autosave', async () => {
    mockedFetchTemplate.mockResolvedValue({...EMPTY_TEMPLATE,
      sections: [{key: 'payment', title: 'Payment', questions: [templateQuestion()]}],
    });
    let resolveSave!: (row: KnowledgeEntryApiRow) => void;
    mockedPatchKnowledgeEntry.mockReturnValue(new Promise((resolve) => { resolveSave = resolve; }));
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} />);
    const answer = await screen.findByDisplayValue('Yes, UPI payments are accepted.');
    fireEvent.change(answer, {target: {value: 'An edited answer.'}});
    fireEvent.click(screen.getByRole('button', {name: 'Make active'}));
    expect(screen.getByRole('button', {name: 'Saving…'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Save Draft (1)'})).toBeDisabled();
    fireEvent.change(answer, {target: {value: 'The latest edited answer.'}});
    await act(async () => resolveSave(knowledgeRow({applicable: true, status: 'pending_review'})));

    expect(screen.getByDisplayValue('The latest edited answer.')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Save Draft (1)'})).toBeEnabled();
    expect(mockedPatchKnowledgeEntry.mock.calls[0]?.[1]).not.toHaveProperty('answer');
  });

  it('keeps the original availability and a retryable error if autosave fails', async () => {
    mockedFetchTemplate.mockResolvedValue({...EMPTY_TEMPLATE,
      sections: [{key: 'payment', title: 'Payment', questions: [templateQuestion()]}],
    });
    mockedPatchKnowledgeEntry.mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(knowledgeRow({applicable: true, status: 'pending_review'}));
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} />);
    fireEvent.click(await screen.findByRole('button', {name: 'Make active'}));
    expect(await screen.findByText('Failed to save this question.')).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Save Draft (0)'})).toBeDisabled();
    fireEvent.click(screen.getByRole('button', {name: 'Make active'}));
    expect(await screen.findByText('Question made active and saved automatically.')).toBeInTheDocument();
    expect(screen.queryByText('Failed to save this question.')).not.toBeInTheDocument();
  });

  it('removes an inactive section with legacy approval flags and keeps API errors in the dialog', async () => {
    mockedFetchTemplate.mockResolvedValue({
      ...EMPTY_TEMPLATE,
      sections: [{ key: 'payment', title: 'Payment', questions: [templateQuestion({ qa_approved: true })] }],
    });
    mockedRemoveSection
      .mockRejectedValueOnce(new Error('Request failed'))
      .mockResolvedValueOnce({ result: { removed: true, section_key: 'payment' } });
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} />);

    const remove = await screen.findByRole('button', { name: 'Remove section' });
    expect(remove).toBeEnabled();
    const approvalPanel = screen.getByRole('region', { name: 'Approved questions in Payment' });
    expect(within(approvalPanel).getByText('Awaiting first approval')).toBeInTheDocument();
    expect(within(approvalPanel).queryByText('0')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 approved/)).not.toBeInTheDocument();
    fireEvent.click(remove);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove section' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to remove the section.');
    expect(screen.getByRole('heading', { name: 'Payment' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove section' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Payment' })).not.toBeInTheDocument();
  });

  it('adds and removes questions inside the selected section', async () => {
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({
              exists: false,
              applicable: true,
              status: 'needs_update',
              ui_status: 'draft',
            }),
          ],
        },
      ],
      summary: {
        total: 1,
        completed: 1,
        approved: 0,
        pending: 1,
        not_applicable: 0,
      },
    });
    mockedRemoveQuestion.mockResolvedValue({
      result: { removed: true, knowledge_id: KNOWLEDGE_ID },
    });

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
      />,
    );

    expect(await screen.findByRole('button', { name: '+ Add question' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add Custom Q&A/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Medical advice/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/duplicates are checked/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove question' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Remove this question?' });
    expect(mockedRemoveQuestion).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove question' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove question' }));
    await waitFor(() => expect(mockedRemoveQuestion).toHaveBeenCalledWith(KNOWLEDGE_ID));
    expect(screen.queryByDisplayValue('Is UPI accepted?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add question' }));
    expect(screen.getByText('New row')).toBeInTheDocument();
    expect(screen.getByText(/New question added/)).toBeInTheDocument();
    expect(screen.getByText(/New question — ready/)).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')[0]).toHaveFocus();
  });

  it('adds, renames, and removes a clinic-defined section', async () => {
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [{ key: 'custom', title: 'Custom Q&A', is_custom: true, questions: [] }],
      summary: {
        total: 0,
        completed: 0,
        approved: 0,
        pending: 0,
        not_applicable: 0,
      },
    });
    mockedCreateSection.mockResolvedValue({
      key: 'custom_billing_12345678',
      title: 'Billing Details',
      is_custom: true,
      questions: [],
    });
    mockedUpdateSection.mockResolvedValue({
      key: 'custom_billing_12345678',
      title: 'Billing and Receipts',
      is_custom: true,
    });
    mockedRemoveSection.mockResolvedValue({
      result: { removed: true, section_key: 'custom_billing_12345678' },
    });

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'billing', name: 'Billing', description: 'Billing policies' }]}
      />,
    );

    await screen.findByRole('heading', { name: 'Custom Q&A' });
    fireEvent.click(screen.getByRole('button', { name: '+ Add section' }));
    fireEvent.change(screen.getByLabelText('Section name'), {
      target: { value: 'Billing Details' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('heading', { name: 'Billing Details' })).toBeInTheDocument();
    expect(mockedCreateSection).toHaveBeenCalledWith('Billing Details');

    fireEvent.click(screen.getByRole('button', { name: 'Rename section' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Section name' }), {
      target: { value: 'Billing and Receipts' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      await screen.findByRole('heading', { name: 'Billing and Receipts' }),
    ).toBeInTheDocument();
    expect(mockedUpdateSection).toHaveBeenCalledWith(
      'custom_billing_12345678',
      'Billing and Receipts',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove section' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Remove this section?' });
    expect(mockedRemoveSection).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Remove section' }));
    await waitFor(() =>
      expect(mockedRemoveSection).toHaveBeenCalledWith('custom_billing_12345678'),
    );
    expect(screen.queryByRole('heading', { name: 'Billing and Receipts' })).not.toBeInTheDocument();
  });

  it('requires an approved question to be disabled and saved before removal', async () => {
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({
              applicable: true,
              qa_approved: true,
              status: 'approved',
              ui_status: 'approved',
            }),
          ],
        },
      ],
      summary: {
        total: 1,
        completed: 1,
        approved: 1,
        pending: 0,
        not_applicable: 0,
      },
    });

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
      />,
    );

    expect(await screen.findByRole('button', { name: 'Remove question' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove section' })).toBeDisabled();
    expect(screen.getByText('Make inactive before removal.')).toBeInTheDocument();
    expect(mockedRemoveQuestion).not.toHaveBeenCalled();
    expect(mockedRemoveSection).not.toHaveBeenCalled();
  });

  it('reactivates an inactive question and lists it under the selected section after approval', async () => {
    const assignedService = 'Dental Consultation';
    const revisedAnswer = 'Yes, patients can pay using UPI.';
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [templateQuestion({ service_name: assignedService, service_name_required: true })],
        },
      ],
      summary: {
        total: 1,
        completed: 1,
        approved: 0,
        pending: 0,
        not_applicable: 1,
      },
    });
    mockedPatchKnowledgeEntry.mockResolvedValueOnce(knowledgeRow({
      applicable: true,
      status: 'pending_review',
      service_name: assignedService,
    })).mockResolvedValueOnce(
      knowledgeRow({
        answer: revisedAnswer,
        applicable: true,
        qa_approved: true,
        status: 'approved',
        service_name: assignedService,
        embedding_status: 'generated',
        embedding_model: 'gemini-embedding-001',
        embedding_dimensions: 1024,
        search_text: 'Category: payment Question: Is UPI accepted? Answer: Yes',
        approved_at: '2026-10-06T12:00:00.000Z',
      }),
    );
    const onSaved = vi.fn();

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
        onSaved={onSaved}
      />,
    );

    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import Template Rows' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Approved questions in Payment' })).getByText(
        'No approved questions in this section yet.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Source Notes/i)).not.toBeInTheDocument();

    expect(screen.queryByRole('combobox', { name: /Service Name/i })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('payment');
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: revisedAnswer } });

    fireEvent.click(screen.getByRole('button', { name: 'Make active' }));
    await screen.findByText('Question made active and saved automatically.');
    expect(screen.getByText('Draft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save & Approve Edited \(1\)/ }));

    await waitFor(() => {
      expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
        KNOWLEDGE_ID,
        expect.objectContaining({
          answer: revisedAnswer,
          applicable: true,
          qa_approved: true,
          status: 'approved',
        }),
        CLINIC_ID,
      );
    });
    expect(mockedPatchKnowledgeEntry.mock.calls[1]?.[1]).not.toHaveProperty('service_name');
    expect(mockedPatchKnowledgeEntry.mock.calls[1]?.[1]).not.toHaveProperty('source_notes');
    const approvedRegion = screen.getByRole('region', {
      name: 'Approved questions in Payment',
    });
    expect(
      within(approvedRegion).getByRole('button', { name: 'Is UPI accepted?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('1 question approved successfully.')).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('allows an unassigned service-specific question to be saved as a draft', async () => {
    const initial = templateQuestion({
      id: 'template:service-specific',
      section_key: 'service_specific',
      template_key: 'service_specific::Preparation',
      category: 'service_specific',
      answer: '',
      applicable: true,
      exists: false,
      service_name_required: true,
      status: 'needs_update',
      ui_status: 'draft',
    });
    mockedFetchTemplate.mockResolvedValue({
      ...EMPTY_TEMPLATE,
      sections: [{ key: 'service_specific', title: 'Service Specific', questions: [initial] }],
    });
    mockedCreateEntry.mockResolvedValue(knowledgeRow({
      answer: 'Bring previous reports.',
      applicable: true,
      status: 'pending_review',
    }));
    render(<ManualQAForm isOpen onClose={vi.fn()} categories={[]} />);

    fireEvent.change(await screen.findByLabelText('Answer'), { target: { value: 'Bring previous reports.' } });
    expect(screen.queryByRole('combobox', { name: /Service Name/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save & Approve Edited (1)' }));
    expect(await screen.findByText(/needs an assigned service before approval/)).toBeInTheDocument();
    expect(mockedCreateEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save Draft (1)' }));
    await waitFor(() =>
      expect(mockedCreateEntry).toHaveBeenCalledWith(expect.objectContaining({
        answer: 'Bring previous reports.',
        qa_approved: false,
        status: 'pending_review',
      })),
    );
    expect(mockedCreateEntry.mock.calls[0]?.[0]).not.toHaveProperty('service_name');
  });

  it('keeps an edited inactive question disabled instead of approving it', async () => {
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({
              applicable: true,
              qa_approved: true,
              status: 'approved',
              ui_status: 'approved',
            }),
          ],
        },
      ],
      summary: {
        total: 1,
        completed: 1,
        approved: 1,
        pending: 0,
        not_applicable: 0,
      },
    });
    mockedPatchKnowledgeEntry.mockResolvedValueOnce(knowledgeRow()).mockResolvedValueOnce(
      knowledgeRow({
        answer: 'UPI is currently unavailable.',
        applicable: false,
        qa_approved: false,
        status: 'disabled',
        embedding_status: 'not_required',
        search_text: null,
        approved_at: null,
      }),
    );

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
      />,
    );

    expect(await screen.findByText('Approved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make inactive' }));
    await screen.findByText('Question made inactive and saved automatically.');
    expect(screen.getByRole('button', { name: 'Save Draft (0)' })).toBeDisabled();
    fireEvent.change(screen.getByDisplayValue('Yes, UPI payments are accepted.'), {
      target: { value: 'UPI is currently unavailable.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save & Approve Edited \(1\)/ }));

    await waitFor(() => {
      expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
        KNOWLEDGE_ID,
        expect.objectContaining({
          answer: 'UPI is currently unavailable.',
          applicable: false,
          qa_approved: false,
          status: 'disabled',
        }),
        CLINIC_ID,
      );
    });
    const approvedRegion = screen.getByRole('region', {
      name: 'Approved questions in Payment',
    });
    expect(
      within(approvedRegion).queryByRole('button', { name: 'Is UPI accepted?' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('1 inactive question saved successfully.')).toBeInTheDocument();
  });

  it('does not count an empty or reverted answer as an edited question', async () => {
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({
              applicable: true,
              qa_approved: true,
              status: 'approved',
              ui_status: 'approved',
            }),
          ],
        },
      ],
      summary: {
        total: 1,
        completed: 1,
        approved: 1,
        pending: 0,
        not_applicable: 0,
      },
    });

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
      />,
    );

    const answer = await screen.findByDisplayValue('Yes, UPI payments are accepted.');
    fireEvent.change(answer, { target: { value: '' } });

    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Draft (0)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save & Approve Edited (0)' })).toBeDisabled();

    fireEvent.change(answer, { target: { value: 'UPI and card payments are accepted.' } });
    expect(screen.getByRole('button', { name: 'Save & Approve Edited (1)' })).toBeEnabled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    fireEvent.change(answer, { target: { value: 'Yes, UPI payments are accepted.' } });
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Draft (0)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save & Approve Edited (0)' })).toBeDisabled();
    expect(mockedPatchKnowledgeEntry).not.toHaveBeenCalled();
  });

  it('saves every edited question across sections as drafts', async () => {
    const secondQuestion = templateQuestion({
      id: SECOND_KNOWLEDGE_ID,
      question: 'Are cards accepted?',
      answer: 'Cards are accepted.',
      template_key: 'services::Are cards accepted?',
      section_key: 'services',
      applicable: true,
      status: 'needs_update',
      ui_status: 'draft',
    });
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({ applicable: true, status: 'needs_update', ui_status: 'draft' }),
          ],
        },
        {
          key: 'services',
          title: 'Services',
          questions: [secondQuestion],
        },
      ],
      summary: {
        total: 2,
        completed: 2,
        approved: 0,
        pending: 2,
        not_applicable: 0,
      },
    });
    mockedPatchKnowledgeEntry.mockImplementation(async (knowledgeId, patch) =>
      knowledgeRow({
        id: knowledgeId,
        question: String(patch.question),
        answer: String(patch.answer),
        applicable: true,
        qa_approved: false,
        status: 'pending_review',
        embedding_status: 'not_required',
      }),
    );
    const onSaved = vi.fn();

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(await screen.findByDisplayValue('Yes, UPI payments are accepted.'), {
      target: { value: 'UPI is accepted.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Services/ }));
    fireEvent.change(screen.getByDisplayValue('Cards are accepted.'), {
      target: { value: 'Credit and debit cards are accepted.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Draft (2)' }));

    await waitFor(() => expect(mockedPatchKnowledgeEntry).toHaveBeenCalledTimes(2));
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
      KNOWLEDGE_ID,
      expect.objectContaining({
        answer: 'UPI is accepted.',
        applicable: true,
        qa_approved: false,
        status: 'pending_review',
      }),
      CLINIC_ID,
    );
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
      SECOND_KNOWLEDGE_ID,
      expect.objectContaining({
        answer: 'Credit and debit cards are accepted.',
        applicable: true,
        qa_approved: false,
        status: 'pending_review',
      }),
      CLINIC_ID,
    );
    expect(screen.getByText('2 questions saved as draft successfully.')).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it('approves every valid edited question and ignores answerless changes', async () => {
    const secondQuestion = templateQuestion({
      id: SECOND_KNOWLEDGE_ID,
      question: 'Are cards accepted?',
      answer: 'Cards are accepted.',
      template_key: 'services::Are cards accepted?',
      section_key: 'services',
      applicable: true,
      status: 'needs_update',
      ui_status: 'draft',
    });
    const thirdQuestion = templateQuestion({
      id: THIRD_KNOWLEDGE_ID,
      question: 'Is cash accepted?',
      answer: '',
      template_key: 'payment::Is cash accepted?',
      applicable: true,
      status: 'needs_update',
      ui_status: 'draft',
    });
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'payment',
          title: 'Payment',
          questions: [
            templateQuestion({
              applicable: true,
              status: 'needs_update',
              ui_status: 'draft',
            }),
            thirdQuestion,
          ],
        },
        {
          key: 'services',
          title: 'Services',
          questions: [secondQuestion],
        },
      ],
      summary: {
        total: 3,
        completed: 2,
        approved: 0,
        pending: 3,
        not_applicable: 0,
      },
    });
    mockedPatchKnowledgeEntry.mockImplementation(async (knowledgeId, patch) =>
      knowledgeRow({
        id: knowledgeId,
        question: String(patch.question),
        answer: String(patch.answer),
        applicable: true,
        qa_approved: true,
        status: 'approved',
        embedding_status: 'generated',
        embedding_model: 'gemini-embedding-001',
        embedding_dimensions: 1024,
        approved_at: '2026-10-08T12:00:00.000Z',
      }),
    );
    const onSaved = vi.fn();

    render(
      <ManualQAForm
        isOpen
        onClose={vi.fn()}
        categories={[{ id: 'payment', name: 'Payment', description: 'Payment policies' }]}
        onSaved={onSaved}
      />,
    );

    await screen.findByDisplayValue('Yes, UPI payments are accepted.');
    fireEvent.change(screen.getByDisplayValue('Yes, UPI payments are accepted.'), {
      target: { value: 'UPI is accepted.' },
    });
    fireEvent.change(screen.getByDisplayValue('Is cash accepted?'), {
      target: { value: 'Can patients pay with cash?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Services/ }));
    fireEvent.change(screen.getByDisplayValue('Cards are accepted.'), {
      target: { value: 'Credit and debit cards are accepted.' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save & Approve Edited \(2\)/ }));

    await waitFor(() => expect(mockedPatchKnowledgeEntry).toHaveBeenCalledTimes(2));
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
      KNOWLEDGE_ID,
      expect.objectContaining({ answer: 'UPI is accepted.', status: 'approved' }),
      CLINIC_ID,
    );
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
      SECOND_KNOWLEDGE_ID,
      expect.objectContaining({
        answer: 'Credit and debit cards are accepted.',
        status: 'approved',
      }),
      CLINIC_ID,
    );
    expect(mockedPatchKnowledgeEntry).not.toHaveBeenCalledWith(
      THIRD_KNOWLEDGE_ID,
      expect.anything(),
      CLINIC_ID,
    );
    expect(
      screen.queryByText('Answer is required before approving this question.'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('2 questions approved successfully.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save & Approve Edited \(0\)/ })).toBeDisabled();
    expect(onSaved).toHaveBeenCalledOnce();
  });
});
