import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLayoutEffect, useRef } from 'react';

import { KnowledgeBasePageContent } from './KnowledgeBasePageContent';
import {
  bulkApproveKnowledgeEntriesInChunks,
  fetchKnowledgeEmbeddingStatus,
  fetchKnowledgeEntries,
  fetchManualKnowledgeTemplate,
  patchKnowledgeEntry,
  type KnowledgeEntryApiRow,
} from '@/lib/api/knowledge';
import { watchKnowledgeRefresh } from '@/lib/knowledge-refresh';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const OTHER_CLINIC_ID = '00000000-0000-0000-0000-000000000002';
let activeClinicId: string | null = CLINIC_ID;
const { setupState, useSetupStatus } = vi.hoisted(() => {
  const state = {
    status: 'ready',
    hasData: true,
    refresh: vi.fn(),
    data: {
      complete: true,
      guidanceComplete: true,
      completedCount: 4,
      steps: ['doctors', 'hours', 'schedules', 'booking'].map((id) => ({
        id,
        title: id === 'doctors' ? 'Add doctors' : id,
        description: `Configure ${id}`,
        href: `/clinic-setup?section=${id}`,
        complete: true,
      })),
    },
  };
  return {
    setupState: state,
    useSetupStatus: vi.fn((enabled: boolean) => ({
      status: enabled ? state.status : 'idle',
      data: enabled && state.hasData ? state.data : null,
      error: state.status === 'error' ? 'Setup unavailable' : null,
      refresh: state.refresh,
    })),
  };
});
vi.mock('@/hooks/useClinicSetupStatus', () => ({ useClinicSetupStatus: useSetupStatus }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/lib/api/knowledge', () => ({
  bulkApproveKnowledgeEntriesInChunks: vi.fn(),
  createManualKnowledgeEntry: vi.fn(),
  createManualKnowledgeSection: vi.fn(),
  removeManualKnowledgeQuestion: vi.fn(),
  removeManualKnowledgeSection: vi.fn(),
  updateManualKnowledgeSection: vi.fn(),
  fetchKnowledgeEmbeddingStatus: vi.fn(),
  fetchKnowledgeEntries: vi.fn(),
  fetchManualKnowledgeTemplate: vi.fn(),
  patchKnowledgeEntry: vi.fn(),
}));

vi.mock('@/lib/knowledge-refresh', () => ({
  watchKnowledgeRefresh: vi.fn(),
}));

const mockedBulkApprove = vi.mocked(bulkApproveKnowledgeEntriesInChunks);
const mockedFetchEntries = vi.mocked(fetchKnowledgeEntries);
const mockedFetchEmbeddingStatus = vi.mocked(fetchKnowledgeEmbeddingStatus);
const mockedFetchTemplate = vi.mocked(fetchManualKnowledgeTemplate);
const mockedPatchKnowledgeEntry = vi.mocked(patchKnowledgeEntry);
const mockedSubscribe = vi.mocked(watchKnowledgeRefresh);

function knowledgeRow(id: string): KnowledgeEntryApiRow {
  return {
    id,
    clinic_id: '00000000-0000-0000-0000-000000000001',
    question: `Question ${id}`,
    answer: `Answer ${id}`,
    category: 'general',
    alternative_phrases_json: [],
    template_key: null,
    section_key: null,
    source_notes: null,
    service_name: null,
    applicable: true,
    qa_approved: false,
    status: 'pending_review',
    source_file: null,
    source_page: null,
    embedding_status: 'not_required',
    embedding_model: null,
    embedding_generated_at: null,
    search_text: null,
    approved_at: null,
    created_at: '2026-09-24T00:00:00.000Z',
    updated_at: '2026-09-24T00:00:00.000Z',
  };
}

beforeEach(() => {
  useSetupStatus.mockClear();
  setupState.status = 'ready';
  setupState.hasData = true;
  setupState.refresh.mockClear();
  setupState.data.complete = true;
  setupState.data.guidanceComplete = true;
  setupState.data.completedCount = 4;
  setupState.data.steps.forEach((step) => {
    step.complete = true;
  });
  activeClinicId = CLINIC_ID;
  mockedBulkApprove.mockReset();
  mockedFetchEntries.mockReset().mockResolvedValue([]);
  mockedFetchEmbeddingStatus.mockReset().mockResolvedValue(null);
  mockedFetchTemplate.mockReset().mockResolvedValue({
    source: 'manual-template',
    sections: [],
    summary: { total: 0, completed: 0, approved: 0, pending: 0, not_applicable: 0 },
  });
  mockedPatchKnowledgeEntry.mockReset();
  mockedSubscribe.mockReset().mockReturnValue(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('KnowledgeBasePageContent first use', () => {
  it.each([
    { status: 'loading', complete: false },
    { status: 'idle', complete: false },
    { status: 'loading', complete: true },
    { status: 'idle', complete: true },
  ])(
    'waits for $status setup to resolve before choosing the empty state (complete=$complete)',
    async ({ status, complete }) => {
      setupState.status = status;
      setupState.hasData = false;
      const { rerender } = render(<KnowledgeBasePageContent />);
      await waitFor(() => expect(useSetupStatus).toHaveBeenLastCalledWith(true));
      expect(screen.getByRole('heading', { name: 'Loading knowledge base' })).toBeInTheDocument();
      expect(
        screen.queryByText('Give your voice assistant clinic answers'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText('Set up your clinic, then add its answers'),
      ).not.toBeInTheDocument();
      setupState.status = 'ready';
      setupState.hasData = true;
      setupState.data.complete = complete;
      setupState.data.guidanceComplete = complete;
      setupState.data.completedCount = complete ? 4 : 0;
      setupState.data.steps.forEach((step) => {
        step.complete = complete;
      });
      rerender(<KnowledgeBasePageContent />);
      expect(
        await screen.findByRole('heading', {
          name: complete
            ? 'Give your voice assistant clinic answers'
            : 'Set up your clinic, then add its answers',
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Loading knowledge base' }),
      ).not.toBeInTheDocument();
      expect(mockedFetchEntries).toHaveBeenCalledOnce();
    },
  );

  it('keeps the setup guide during a background refresh and exposes retained-data failures without replacing it', async () => {
    setupState.data.complete = false;
    setupState.data.guidanceComplete = false;
    setupState.data.completedCount = 0;
    setupState.data.steps.forEach((step) => {
      step.complete = false;
    });
    const { rerender } = render(<KnowledgeBasePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
    setupState.status = 'loading';
    rerender(<KnowledgeBasePageContent />);
    expect(
      screen.getByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Give your voice assistant clinic answers')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading knowledge base')).not.toBeInTheDocument();
    setupState.status = 'error';
    rerender(<KnowledgeBasePageContent />);
    expect(
      screen.getByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t check your clinic setup.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
    expect(setupState.refresh).toHaveBeenCalledOnce();
    setupState.status = 'loading';
    rerender(<KnowledgeBasePageContent />);
    expect(
      screen.getByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
  });

  it('returns to the loading view while retrying an initial setup failure', async () => {
    setupState.status = 'error';
    setupState.hasData = false;
    const { rerender } = render(<KnowledgeBasePageContent />);
    expect(await screen.findByText('We couldn’t check your clinic setup.')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Give your voice assistant clinic answers' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
    expect(setupState.refresh).toHaveBeenCalledOnce();
    setupState.status = 'loading';
    rerender(<KnowledgeBasePageContent />);
    expect(screen.getByRole('heading', { name: 'Loading knowledge base' })).toBeInTheDocument();
    expect(screen.queryByText('Give your voice assistant clinic answers')).not.toBeInTheDocument();
    setupState.status = 'ready';
    setupState.hasData = true;
    setupState.data.complete = false;
    setupState.data.guidanceComplete = false;
    rerender(<KnowledgeBasePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
  });

  it('preserves an open answer draft while a setup retry has no retained snapshot', async () => {
    setupState.status = 'error';
    setupState.hasData = false;
    const row = knowledgeRow('draft-question');
    mockedFetchTemplate.mockResolvedValue({
      source: 'manual-template',
      sections: [
        {
          key: 'custom',
          title: 'Custom Q&A',
          questions: [
            {
              ...row,
              section_key: 'custom',
              exists: true,
              service_name_required: false,
              ui_status: 'draft',
            },
          ],
        },
      ],
      summary: { total: 1, completed: 1, approved: 0, pending: 1, not_applicable: 0 },
    });
    const { rerender } = render(<KnowledgeBasePageContent />);
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Knowledge Q&A' }));
    const answer = await screen.findByDisplayValue(row.answer);
    fireEvent.change(answer, { target: { value: 'Unsaved answer draft' } });
    setupState.status = 'loading';
    rerender(<KnowledgeBasePageContent />);
    expect(screen.getByDisplayValue('Unsaved answer draft')).toBe(answer);
    expect(screen.getByRole('heading', { name: 'Manual Knowledge Template' })).toBeInTheDocument();
    expect(mockedFetchTemplate).toHaveBeenCalledOnce();
    setupState.status = 'ready';
    setupState.hasData = true;
    rerender(<KnowledgeBasePageContent />);
    expect(screen.getByDisplayValue('Unsaved answer draft')).toBe(answer);
    expect(mockedFetchTemplate).toHaveBeenCalledOnce();
  });

  it('never paints the previous clinic’s answers while a new clinic starts loading', async () => {
    const row = knowledgeRow('previous-clinic');
    const nextClinic = deferred<KnowledgeEntryApiRow[]>();
    mockedFetchEntries.mockResolvedValueOnce([row]).mockReturnValueOnce(nextClinic.promise);
    const firstCommits: string[] = [];
    function ObserveFirstCommit() {
      const root = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        if (activeClinicId === OTHER_CLINIC_ID) firstCommits.push(root.current?.textContent ?? '');
      });
      return (
        <div ref={root}>
          <KnowledgeBasePageContent />
        </div>
      );
    }
    const { rerender } = render(<ObserveFirstCommit />);
    expect(await screen.findByText(row.question)).toBeInTheDocument();
    activeClinicId = OTHER_CLINIC_ID;
    rerender(<ObserveFirstCommit />);
    expect(firstCommits.length).toBeGreaterThan(0);
    expect(firstCommits.every((text) => !text.includes(row.question))).toBe(true);
    expect(screen.getByRole('heading', { name: 'Loading knowledge base' })).toBeInTheDocument();
    expect(screen.queryByText(row.question)).not.toBeInTheDocument();
  });

  it('guides an empty clinic to its missing setup step without hiding knowledge management', async () => {
    setupState.data.complete = false;
    setupState.data.guidanceComplete = false;
    setupState.data.completedCount = 0;
    setupState.data.steps.forEach((step) => {
      step.complete = false;
    });
    render(<KnowledgeBasePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Set up your clinic, then add its answers' }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link')
        .some((link) => link.getAttribute('href') === '/clinic-setup?section=doctors'),
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Manage Knowledge Q&A' }));
    expect(
      await screen.findByRole('heading', { name: 'Manual Knowledge Template' }),
    ).toBeInTheDocument();
    expect(mockedFetchTemplate).toHaveBeenCalledOnce();
  });

  it('opens the existing answer form from the configured clinic empty state', async () => {
    render(<KnowledgeBasePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Give your voice assistant clinic answers' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('No pending entries to review')).not.toBeInTheDocument();
    expect(screen.queryByText('No approved entries yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/embeddings|0\/0|from the API/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add your first answers' }));
    expect(
      await screen.findByRole('heading', { name: 'Manual Knowledge Template' }),
    ).toBeInTheDocument();
    expect(mockedFetchTemplate).toHaveBeenCalledOnce();
  });

  it.each(['inactive', 'unanswered'])(
    'does not treat saved %s rows as a brand-new knowledge base',
    async (kind) => {
      const row = knowledgeRow('saved-row');
      mockedFetchEntries.mockResolvedValue([
        {
          ...row,
          answer: kind === 'unanswered' ? '' : row.answer,
          status: kind === 'inactive' ? 'disabled' : 'needs_update',
          applicable: kind !== 'inactive',
        },
      ]);
      render(<KnowledgeBasePageContent />);
      expect(await screen.findByText('No pending entries to review')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Manage Knowledge Q&A' })).toBeInTheDocument();
      expect(
        screen.queryByText('Give your voice assistant clinic answers'),
      ).not.toBeInTheDocument();
      expect(useSetupStatus.mock.calls.some(([enabled]) => enabled)).toBe(false);
    },
  );

  it('uses a neutral empty state and retry when setup checking fails', async () => {
    setupState.status = 'error';
    setupState.hasData = false;
    render(<KnowledgeBasePageContent />);
    expect(await screen.findByText('We couldn’t check your clinic setup.')).toBeInTheDocument();
    expect(screen.queryByText('Set up your clinic, then add its answers')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
    expect(setupState.refresh).toHaveBeenCalledOnce();
  });

  it('keeps required knowledge load failures separate from first-use guidance', async () => {
    const entry = knowledgeRow('recovered-draft');
    mockedFetchEntries
      .mockRejectedValueOnce(new Error('Knowledge unavailable'))
      .mockResolvedValueOnce([entry]);
    render(<KnowledgeBasePageContent />);
    expect(await screen.findByText('Could not load knowledge base')).toBeInTheDocument();
    expect(screen.queryByText('Give your voice assistant clinic answers')).not.toBeInTheDocument();
    expect(useSetupStatus.mock.calls.some(([enabled]) => enabled)).toBe(false);

    const refresh = mockedSubscribe.mock.calls[0]?.[0];
    vi.useFakeTimers();
    act(() => refresh?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(screen.getByText(entry.question)).toBeInTheDocument();
    expect(screen.queryByText('Could not load knowledge base')).not.toBeInTheDocument();
  });
});

describe('KnowledgeBasePageContent bulk refresh behavior', () => {
  it('does not request clinic knowledge without an active clinic context', async () => {
    activeClinicId = null;

    render(<KnowledgeBasePageContent />);

    expect(await screen.findByText('No pending entries to review')).toBeInTheDocument();
    expect(mockedFetchEntries).not.toHaveBeenCalled();
    expect(mockedFetchEmbeddingStatus).not.toHaveBeenCalled();
    expect(mockedSubscribe).not.toHaveBeenCalled();
  });

  it('uses the returned entries to show answer readiness from one read', async () => {
    const approved = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000200'),
      status: 'approved',
      qa_approved: true,
      embedding_status: 'generated',
    };
    mockedFetchEntries.mockResolvedValue([
      approved,
      {
        ...knowledgeRow('approved-pending'),
        status: 'approved',
        qa_approved: true,
        embedding_status: 'pending',
      },
      knowledgeRow('unapproved-draft'),
    ]);

    render(<KnowledgeBasePageContent />);

    expect(await screen.findByText(approved.question)).toBeInTheDocument();
    expect(
      screen.getByText('1 of 2 approved answers are ready for your voice assistant.'),
    ).toBeInTheDocument();
    expect(mockedFetchEntries).toHaveBeenCalledOnce();
    expect(mockedFetchEmbeddingStatus).not.toHaveBeenCalled();
  });

  it('shows the manual-template category names in the review queue', async () => {
    const visitPolicy = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000201'),
      question: 'Do I need an appointment, or can I walk in?',
      category: 'visit_policy',
      template_key: 'visit_appointments::Do I need an appointment, or can I walk in?',
      section_key: 'visit_appointments',
    };
    const scanPreparation = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000202'),
      question: 'For scan / ultrasound, is fasting required?',
      category: 'scan_preparation',
      template_key: 'tests_reports::For scan / ultrasound, is fasting required?',
      section_key: 'tests_reports',
    };
    mockedFetchEntries.mockResolvedValue([visitPolicy, scanPreparation]);

    render(<KnowledgeBasePageContent />);

    expect(await screen.findByText(visitPolicy.question)).toBeInTheDocument();
    expect(screen.getByText('Visit & Appointments')).toBeInTheDocument();
    expect(screen.getByText('Tests & Reports')).toBeInTheDocument();
    expect(screen.queryByText('visit_policy')).not.toBeInTheDocument();
    expect(screen.queryByText('scan_preparation')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage Knowledge Q&A' })).toBeInTheDocument();
    expect(screen.queryByText('Upload DOCX template')).not.toBeInTheDocument();
  });

  it('keeps unanswered drafts out of the review queue', async () => {
    const answered = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000211'),
      status: 'needs_update',
    };
    const unanswered = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000212'),
      answer: '',
      status: 'needs_update',
    };
    const whitespaceOnly = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000213'),
      answer: '   \n\t',
      status: 'pending_review',
    };
    mockedFetchEntries.mockResolvedValue([answered, unanswered, whitespaceOnly]);

    render(<KnowledgeBasePageContent />);

    expect(await screen.findByText(answered.question)).toBeInTheDocument();
    expect(screen.queryByText(unanswered.question)).not.toBeInTheDocument();
    expect(screen.queryByText(whitespaceOnly.question)).not.toBeInTheDocument();
  });

  it('keeps inactive records out of Approved Q&A even if legacy data has approved status', async () => {
    const inconsistentInactiveRow = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000213'),
      applicable: false,
      qa_approved: true,
      status: 'approved',
    };
    mockedFetchEntries.mockResolvedValue([inconsistentInactiveRow]);

    render(<KnowledgeBasePageContent />);

    expect(await screen.findByText('No approved entries yet')).toBeInTheDocument();
    expect(screen.queryByText(inconsistentInactiveRow.question)).not.toBeInTheDocument();
  });

  it('coalesces a burst of automatic refresh signals into one knowledge reload', async () => {
    render(<KnowledgeBasePageContent />);

    expect(
      await screen.findByRole('heading', { name: 'Give your voice assistant clinic answers' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockedSubscribe).toHaveBeenCalledOnce());
    expect(mockedFetchEntries).toHaveBeenCalledOnce();

    const onRealtimeChange = mockedSubscribe.mock.calls[0]?.[0];
    expect(onRealtimeChange).toBeDefined();
    vi.useFakeTimers();

    act(() => {
      onRealtimeChange?.();
      onRealtimeChange?.();
      onRealtimeChange?.();
    });
    expect(mockedFetchEntries).toHaveBeenCalledOnce();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(mockedFetchEntries).toHaveBeenCalledTimes(2);
  });

  it('lets the initial read finish when an automatic refresh arrives mid-load', async () => {
    const firstRead = deferred<KnowledgeEntryApiRow[]>();
    const entry = knowledgeRow('initial-draft');
    mockedFetchEntries
      .mockReturnValueOnce(firstRead.promise)
      .mockRejectedValueOnce(new Error('Replacement request timed out'));
    vi.useFakeTimers();

    render(<KnowledgeBasePageContent />);
    const firstSignal = mockedFetchEntries.mock.calls[0]?.[0];
    const refresh = mockedSubscribe.mock.calls[0]?.[0];
    expect(firstSignal).toBeDefined();
    expect(refresh).toBeDefined();
    act(() => refresh?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(firstSignal?.aborted).toBe(false);
    expect(mockedFetchEntries).toHaveBeenCalledOnce();
    await act(async () => firstRead.resolve([entry]));
    expect(screen.getByText(entry.question)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Loading knowledge base' }),
    ).not.toBeInTheDocument();
  });

  it('aborts the previous clinic load and ignores its stale response after a clinic switch', async () => {
    const firstClinicEntries = deferred<KnowledgeEntryApiRow[]>();
    const firstClinicRow = knowledgeRow('00000000-0000-0000-0000-000000000301');
    const secondClinicRow = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000302'),
      clinic_id: OTHER_CLINIC_ID,
    };
    mockedFetchEntries
      .mockImplementationOnce(() => firstClinicEntries.promise)
      .mockResolvedValueOnce([secondClinicRow]);

    const { rerender } = render(<KnowledgeBasePageContent />);
    await waitFor(() => expect(mockedFetchEntries).toHaveBeenCalledOnce());
    const firstSignal = mockedFetchEntries.mock.calls[0]?.[0];

    activeClinicId = OTHER_CLINIC_ID;
    rerender(<KnowledgeBasePageContent />);

    expect(await screen.findByText(secondClinicRow.question)).toBeInTheDocument();
    expect(firstSignal?.aborted).toBe(true);

    await act(async () => {
      firstClinicEntries.resolve([firstClinicRow]);
      await firstClinicEntries.promise;
    });

    expect(screen.queryByText(firstClinicRow.question)).not.toBeInTheDocument();
    expect(screen.getByText(secondClinicRow.question)).toBeInTheDocument();
  });

  it('aborts an in-flight automatic reload when the page unmounts', async () => {
    render(<KnowledgeBasePageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Give your voice assistant clinic answers' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockedSubscribe).toHaveBeenCalledOnce());

    const realtimeEntries = deferred<KnowledgeEntryApiRow[]>();
    mockedFetchEntries.mockImplementationOnce(() => realtimeEntries.promise);
    const onRealtimeChange = mockedSubscribe.mock.calls[0]?.[0];
    vi.useFakeTimers();

    act(() => {
      onRealtimeChange?.();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(mockedFetchEntries).toHaveBeenCalledTimes(2);
    const realtimeSignal = mockedFetchEntries.mock.calls[1]?.[0];
    cleanup();
    expect(realtimeSignal?.aborted).toBe(true);

    await act(async () => {
      realtimeEntries.resolve([]);
      await realtimeEntries.promise;
    });
  });

  it('does not apply a completed approval to a newly selected clinic', async () => {
    const firstClinicRow = knowledgeRow('00000000-0000-0000-0000-000000000401');
    const secondClinicRow = {
      ...knowledgeRow('00000000-0000-0000-0000-000000000402'),
      clinic_id: OTHER_CLINIC_ID,
    };
    const approval = deferred<KnowledgeEntryApiRow>();
    mockedFetchEntries
      .mockResolvedValueOnce([firstClinicRow])
      .mockResolvedValueOnce([secondClinicRow]);
    mockedPatchKnowledgeEntry.mockImplementation(() => approval.promise);

    const { rerender } = render(<KnowledgeBasePageContent />);
    expect(await screen.findByText(firstClinicRow.question)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(mockedPatchKnowledgeEntry).toHaveBeenCalledWith(
      firstClinicRow.id,
      { status: 'approved', qa_approved: true, applicable: true },
      CLINIC_ID,
    );

    activeClinicId = OTHER_CLINIC_ID;
    rerender(<KnowledgeBasePageContent />);
    expect(await screen.findByText(secondClinicRow.question)).toBeInTheDocument();

    await act(async () => {
      approval.resolve({
        ...firstClinicRow,
        status: 'approved',
        qa_approved: true,
      });
      await approval.promise;
    });

    expect(screen.queryByText(firstClinicRow.question)).not.toBeInTheDocument();
    expect(screen.getByText(secondClinicRow.question)).toBeInTheDocument();
  });

  it('keeps skipped entries selected and warns about skipped and embedding-failed entries', async () => {
    const approved = knowledgeRow('00000000-0000-0000-0000-000000000101');
    const skipped = knowledgeRow('00000000-0000-0000-0000-000000000102');
    mockedFetchEntries.mockResolvedValueOnce([approved, skipped]).mockResolvedValueOnce([skipped]);
    mockedBulkApprove.mockImplementation(async (_ids, onChunkApproved) => {
      const result = {
        requested: 2,
        approved: 1,
        skipped: 1,
        knowledge_ids: [approved.id],
        skipped_knowledge_ids: [skipped.id],
        skipped_entries: [
          {
            knowledge_id: skipped.id,
            reason: 'changed_during_approval' as const,
          },
        ],
        embedding_jobs_queued: 0,
        embedding_jobs_failed: 1,
        embedding_job_failed_knowledge_ids: [approved.id],
        embedding_failure_state_persisted: true,
      };
      onChunkApproved?.(result);
      return [result];
    });

    render(<KnowledgeBasePageContent />);
    expect(await screen.findByText(`Question ${approved.id}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve selected (2)' }));

    expect(
      await screen.findByText(/1 entry changed during approval and must be reviewed again/),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 approved entry needs an embedding retry/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
    });
    expect(screen.getByRole('checkbox')).toBeChecked();
  });
});
