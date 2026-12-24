'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { ClinicGettingStarted } from '@/components/clinic/ClinicGettingStarted';
import { WorkspaceEmptyState } from '@/components/clinic/WorkspaceEmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { ManualQAForm } from '@/components/pages/knowledge-base/ManualQAForm';
import { ReviewQueue } from '@/components/pages/knowledge-base/ReviewQueue';
import { ApprovedQA } from '@/components/pages/knowledge-base/ApprovedQA';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { KNOWLEDGE_CATEGORIES } from '@/components/pages/knowledge-base/knowledge-categories';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { useClinicSetupStatus } from '@/hooks/useClinicSetupStatus';
import { ApiRequestError } from '@/lib/api/client';
import {
  bulkApproveKnowledgeEntriesInChunks,
  fetchKnowledgeEmbeddingStatus,
  fetchKnowledgeEntries,
  patchKnowledgeEntry,
  type BulkKnowledgeApprovalSkippedEntry,
  type KnowledgeEntryApiRow,
} from '@/lib/api/knowledge';
import { watchKnowledgeRefresh } from '@/lib/knowledge-refresh';
import type { KnowledgeEntry } from '@/components/pages/knowledge-base/types';

const AUTOMATIC_RELOAD_DEBOUNCE_MS = 350;

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

function mapEntry(row: KnowledgeEntryApiRow): KnowledgeEntry {
  const normalizedStatus =
    row.status === 'approved' ||
    row.status === 'disabled' ||
    row.status === 'pending_review' ||
    row.status === 'needs_update'
      ? row.status
      : 'pending_review';

  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    category: row.category ?? 'general',
    alternativePhrases: row.alternative_phrases_json ?? [],
    status: normalizedStatus,
    uiStatus:
      row.applicable === false
        ? 'inactive'
        : row.status === 'approved' && row.qa_approved
          ? 'approved'
          : 'draft',
    language: 'english',
    source: row.source_file ? 'upload' : 'manual',
    templateKey: row.template_key ?? undefined,
    sectionKey: row.section_key ?? undefined,
    sourceNotes: row.source_notes ?? undefined,
    serviceName: row.service_name ?? undefined,
    applicable: row.applicable,
    qaApproved: row.qa_approved,
    sourceFile: row.source_file ?? undefined,
    sourcePage: row.source_page ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isAnsweredReviewEntry(entry: KnowledgeEntry): boolean {
  return (
    (entry.status === 'pending_review' || entry.status === 'needs_update') &&
    typeof entry.answer === 'string' &&
    entry.answer.trim().length > 0
  );
}

function isApprovedEntry(entry: KnowledgeEntry): boolean {
  return entry.status === 'approved' && entry.applicable !== false && entry.qaApproved === true;
}

export function KnowledgeBasePageContent() {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isManualFormOpen, setIsManualFormOpen] = useState(false);
  const [pendingEntries, setPendingEntries] = useState<KnowledgeEntry[]>([]);
  const [approvedEntries, setApprovedEntries] = useState<KnowledgeEntry[]>([]);
  const [loadedEntries, setLoadedEntries] = useState<{ clinicId: string; count: number } | null>(
    null,
  );
  const [embeddingStatus, setEmbeddingStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);
  const bulkUpdateInProgressRef = useRef(false);
  const bulkOperationSequenceRef = useRef(0);
  const automaticReloadPendingRef = useRef(false);
  const automaticReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLoadControllerRef = useRef<AbortController | null>(null);
  const loadSequenceRef = useRef(0);
  const mountedRef = useRef(false);
  const loadContextRef = useRef({ clinicId, isAdmin });
  loadContextRef.current = { clinicId, isAdmin };
  const isKnowledgeEmpty = Boolean(
    isAdmin &&
    clinicId &&
    !loading &&
    !error &&
    loadedEntries?.clinicId === clinicId &&
    loadedEntries.count === 0,
  );
  const clinicSetup = useClinicSetupStatus(isKnowledgeEmpty);
  const awaitingSetup =
    isKnowledgeEmpty &&
    !clinicSetup.data &&
    (clinicSetup.status === 'loading' || clinicSetup.status === 'idle');
  const awaitingKnowledgeContext = Boolean(
    clinicId && !error && loadedEntries?.clinicId !== clinicId,
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isActiveKnowledgeContext = useCallback(
    (targetClinicId: string | null) =>
      targetClinicId !== null &&
      mountedRef.current &&
      loadContextRef.current.clinicId === targetClinicId &&
      loadContextRef.current.isAdmin,
    [],
  );

  useEffect(() => {
    bulkOperationSequenceRef.current += 1;
    bulkUpdateInProgressRef.current = false;
    automaticReloadPendingRef.current = false;
    if (automaticReloadTimerRef.current) {
      clearTimeout(automaticReloadTimerRef.current);
      automaticReloadTimerRef.current = null;
    }
    setActionError(null);
    setActionWarning(null);
    setIsManualFormOpen(false);
  }, [clinicId, isAdmin]);

  const loadEntries = useCallback(
    async (showLoading = true) => {
      const isActiveContext = () =>
        mountedRef.current &&
        loadContextRef.current.clinicId === clinicId &&
        loadContextRef.current.isAdmin === isAdmin;
      if (!isActiveContext()) {
        return;
      }

      activeLoadControllerRef.current?.abort();
      const controller = new AbortController();
      activeLoadControllerRef.current = controller;
      const loadSequence = ++loadSequenceRef.current;
      const isCurrentLoad = () =>
        isActiveContext() && !controller.signal.aborted && loadSequence === loadSequenceRef.current;

      if (!isAdmin || !clinicId) {
        if (isCurrentLoad()) {
          setError(null);
          setPendingEntries([]);
          setApprovedEntries([]);
          setLoadedEntries(null);
          setEmbeddingStatus(null);
          setLoading(false);
          activeLoadControllerRef.current = null;
        }
        return;
      }
      if (showLoading) {
        setLoading(true);
        setError(null);
      }
      try {
        // Q&A entries are the page's required data. Embedding statistics are
        // supplementary and must never prevent administrators from managing
        // otherwise available knowledge entries.
        const entries = await fetchKnowledgeEntries(controller.signal);
        if (!isCurrentLoad()) {
          return;
        }
        const mapped = entries.map(mapEntry);
        setLoadedEntries({ clinicId, count: entries.length });
        setPendingEntries(mapped.filter(isAnsweredReviewEntry));
        setApprovedEntries(mapped.filter(isApprovedEntry));
        setLoading(false);

        try {
          const status = await fetchKnowledgeEmbeddingStatus(controller.signal);
          if (isCurrentLoad()) {
            setEmbeddingStatus(
              status && status.approved_total > 0
                ? `${status.generated_count} of ${status.approved_total} approved answers are ready for your voice assistant.`
                : null,
            );
          }
        } catch (statusError) {
          if (isCurrentLoad() && !isAbortError(statusError)) {
            setEmbeddingStatus(null);
          }
        }
      } catch (err) {
        if (showLoading && isCurrentLoad() && !isAbortError(err)) {
          setError(
            err instanceof ApiRequestError
              ? err.apiError.message
              : 'Failed to load knowledge base.',
          );
        }
      } finally {
        if (isCurrentLoad()) {
          setLoading(false);
        }
        if (isCurrentLoad() && activeLoadControllerRef.current === controller) {
          activeLoadControllerRef.current = null;
        }
      }
    },
    [clinicId, isAdmin],
  );

  const applyKnowledgeRows = useCallback((rows: KnowledgeEntryApiRow[]) => {
    const changedIds = new Set(rows.map((row) => row.id));
    const changedEntries = rows.map(mapEntry);

    setPendingEntries((current) => [
      ...current.filter((entry) => !changedIds.has(entry.id)),
      ...changedEntries.filter(isAnsweredReviewEntry),
    ]);
    setApprovedEntries((current) => [
      ...current.filter((entry) => !changedIds.has(entry.id)),
      ...changedEntries.filter(isApprovedEntry),
    ]);
  }, []);

  useEffect(() => {
    void loadEntries();
    return () => {
      activeLoadControllerRef.current?.abort();
      activeLoadControllerRef.current = null;
      loadSequenceRef.current += 1;
    };
  }, [loadEntries]);

  const scheduleAutomaticReload = useCallback(() => {
    automaticReloadPendingRef.current = true;
    if (bulkUpdateInProgressRef.current) {
      return;
    }

    if (automaticReloadTimerRef.current) {
      clearTimeout(automaticReloadTimerRef.current);
    }
    automaticReloadTimerRef.current = setTimeout(() => {
      automaticReloadTimerRef.current = null;
      automaticReloadPendingRef.current = false;
      void loadEntries(false);
    }, AUTOMATIC_RELOAD_DEBOUNCE_MS);
  }, [loadEntries]);

  useEffect(() => {
    if (!isAdmin || !clinicId) {
      return;
    }

    const unsubscribe = watchKnowledgeRefresh(() => {
      scheduleAutomaticReload();
    });

    return () => {
      unsubscribe?.();
      if (automaticReloadTimerRef.current) {
        clearTimeout(automaticReloadTimerRef.current);
        automaticReloadTimerRef.current = null;
      }
      automaticReloadPendingRef.current = false;
    };
  }, [clinicId, isAdmin, scheduleAutomaticReload]);

  useEffect(
    () => () => {
      if (automaticReloadTimerRef.current) {
        clearTimeout(automaticReloadTimerRef.current);
      }
    },
    [],
  );

  // Keep this keyed editor mounted across setup checks so a retry cannot
  // discard an answer draft that is already open.
  const manualKnowledgeForm = (
    <ManualQAForm
      key={`manual-knowledge-form:${clinicId ?? 'none'}`}
      isOpen={isManualFormOpen && loadedEntries?.clinicId === clinicId}
      onClose={() => setIsManualFormOpen(false)}
      categories={KNOWLEDGE_CATEGORIES}
      onSaved={() => {
        const targetClinicId = clinicId;
        if (isActiveKnowledgeContext(targetClinicId)) {
          void loadEntries(false);
        }
      }}
    />
  );

  if (!isAdmin) {
    return (
      <>
        <PageHeader
          title="Knowledge base"
          description="Review and approve the clinic answers your voice assistant can share."
        />
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Access denied. Knowledge base is admin-only.</p>
        </div>
      </>
    );
  }

  if (loading || awaitingSetup || awaitingKnowledgeContext) {
    return (
      <>
        <PageHeader
          title="Knowledge base"
          description="Review and approve the clinic answers your voice assistant can share."
        />
        <LoadingState
          title="Loading knowledge base"
          description="Getting your clinic answers ready."
        />
        {manualKnowledgeForm}
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader
          title="Knowledge base"
          description="Review and approve the clinic answers your voice assistant can share."
        />
        <ErrorState title="Could not load knowledge base" description={error}>
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </>
    );
  }

  const handleApprove = async (id: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    const updated = await patchKnowledgeEntry(
      id,
      { status: 'approved', qa_approved: true, applicable: true },
      targetClinicId,
    );
    if (isActiveKnowledgeContext(targetClinicId)) {
      applyKnowledgeRows([updated]);
    }
  };

  const handleBulkApprove = async (ids: string[]) => {
    if (!clinicId) {
      const clinicContextError = new Error('Clinic context is required for bulk approval.');
      setActionError(clinicContextError.message);
      throw clinicContextError;
    }

    const targetClinicId = clinicId;
    const operationSequence = ++bulkOperationSequenceRef.current;
    const isCurrentBulkContext = () =>
      operationSequence === bulkOperationSequenceRef.current &&
      isActiveKnowledgeContext(targetClinicId);

    setActionError(null);
    setActionWarning(null);
    bulkUpdateInProgressRef.current = true;
    const requestedIds = new Set(ids);
    const selectedEntries = new Map(
      pendingEntries
        .filter((entry) => requestedIds.has(entry.id))
        .map((entry) => [entry.id, entry]),
    );
    let approvedCount = 0;
    const approvedKnowledgeIds: string[] = [];
    const skippedKnowledgeIds: string[] = [];
    const skippedEntries: BulkKnowledgeApprovalSkippedEntry[] = [];
    const embeddingFailedKnowledgeIds: string[] = [];
    let embeddingFailureStatePersisted = true;

    try {
      await bulkApproveKnowledgeEntriesInChunks(
        ids,
        (result) => {
          if (!isCurrentBulkContext()) {
            return;
          }
          const approvedIds = new Set(result.knowledge_ids);
          approvedCount += result.approved;
          approvedKnowledgeIds.push(...result.knowledge_ids);
          skippedKnowledgeIds.push(...result.skipped_knowledge_ids);
          skippedEntries.push(...(result.skipped_entries ?? []));
          embeddingFailedKnowledgeIds.push(...result.embedding_job_failed_knowledge_ids);
          embeddingFailureStatePersisted =
            embeddingFailureStatePersisted && result.embedding_failure_state_persisted;

          setPendingEntries((current) => current.filter((entry) => !approvedIds.has(entry.id)));
          setApprovedEntries((current) => {
            const currentIds = new Set(current.map((entry) => entry.id));
            const newlyApproved = result.knowledge_ids
              .map((id) => selectedEntries.get(id))
              .filter((entry): entry is KnowledgeEntry => entry !== undefined)
              .filter((entry) => !currentIds.has(entry.id))
              .map((entry) => ({
                ...entry,
                status: 'approved' as const,
                uiStatus: 'approved' as const,
                applicable: true,
                qaApproved: true,
              }));
            return [...current, ...newlyApproved];
          });
        },
        isCurrentBulkContext,
      );

      if (!isCurrentBulkContext()) {
        return {
          approvedIds: approvedKnowledgeIds,
          skippedIds: skippedKnowledgeIds,
        };
      }

      const warnings: string[] = [];
      if (skippedKnowledgeIds.length > 0) {
        const countReason = (reason: BulkKnowledgeApprovalSkippedEntry['reason']) =>
          skippedEntries.filter((entry) => entry.reason === reason).length;
        const answerRequired = countReason('answer_required');
        const notApplicable = countReason('not_applicable');
        const statusNotReviewable = countReason('status_not_reviewable');
        const notFound = countReason('not_found_or_inaccessible');
        const changed = countReason('changed_during_approval');

        if (answerRequired > 0) {
          warnings.push(
            `${answerRequired} ${answerRequired === 1 ? 'entry needs an answer' : 'entries need answers'} before approval. Complete the answers and try again.`,
          );
        }
        if (notApplicable > 0) {
          warnings.push(
            `${notApplicable} inactive ${notApplicable === 1 ? 'entry was' : 'entries were'} not approved.`,
          );
        }
        if (statusNotReviewable > 0) {
          warnings.push(
            `${statusNotReviewable} ${statusNotReviewable === 1 ? 'entry is' : 'entries are'} no longer awaiting review.`,
          );
        }
        if (notFound > 0) {
          warnings.push(
            `${notFound} ${notFound === 1 ? 'entry was' : 'entries were'} not available for this clinic.`,
          );
        }
        if (changed > 0) {
          warnings.push(
            `${changed} ${changed === 1 ? 'entry changed' : 'entries changed'} during approval and must be reviewed again.`,
          );
        }
        if (skippedEntries.length === 0) {
          warnings.push(
            `${skippedKnowledgeIds.length} selected ${skippedKnowledgeIds.length === 1 ? 'entry was' : 'entries were'} not approved because the data changed or was no longer eligible. Unapproved entries remain selected for review.`,
          );
        }
      }
      if (embeddingFailedKnowledgeIds.length > 0) {
        warnings.push(
          embeddingFailureStatePersisted
            ? `${embeddingFailedKnowledgeIds.length} approved ${embeddingFailedKnowledgeIds.length === 1 ? 'entry needs' : 'entries need'} an embedding retry. The approval was saved and the retry state was recorded.`
            : `${embeddingFailedKnowledgeIds.length} approved ${embeddingFailedKnowledgeIds.length === 1 ? 'entry needs' : 'entries need'} an embedding retry. The approval was saved, but the retry state could not be recorded; retry embeddings manually.`,
        );
      }
      setActionWarning(warnings.length > 0 ? warnings.join(' ') : null);

      return {
        approvedIds: approvedKnowledgeIds,
        skippedIds: skippedKnowledgeIds,
      };
    } catch (err) {
      const message =
        err instanceof ApiRequestError
          ? err.apiError.message
          : 'Bulk approval failed. Please try the remaining entries again.';
      if (isCurrentBulkContext()) {
        setActionError(
          approvedCount > 0
            ? `${approvedCount} entries were approved before the request failed. ${message}`
            : message,
        );
      }
      throw err;
    } finally {
      if (operationSequence === bulkOperationSequenceRef.current) {
        // All events emitted by completed chunks are covered by this refresh.
        // If another event arrives while the refresh is in flight, schedule one
        // final coalesced read after bulk mode is released.
        if (isCurrentBulkContext()) {
          automaticReloadPendingRef.current = false;
          await loadEntries(false);
          const needsFollowupReload = automaticReloadPendingRef.current;
          automaticReloadPendingRef.current = false;
          if (automaticReloadTimerRef.current) {
            clearTimeout(automaticReloadTimerRef.current);
            automaticReloadTimerRef.current = null;
          }
          if (needsFollowupReload) {
            scheduleAutomaticReload();
          }
        }
        bulkUpdateInProgressRef.current = false;
      }
    }
  };

  const handleDisable = async (id: string) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    const updated = await patchKnowledgeEntry(
      id,
      { status: 'disabled', applicable: false, qa_approved: false },
      targetClinicId,
    );
    if (isActiveKnowledgeContext(targetClinicId)) {
      applyKnowledgeRows([updated]);
    }
  };

  const handleEdit = async (id: string, updatedData: Partial<KnowledgeEntry>) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    const updated = await patchKnowledgeEntry(
      id,
      {
        ...(updatedData.question !== undefined ? { question: updatedData.question } : {}),
        ...(updatedData.answer !== undefined ? { answer: updatedData.answer } : {}),
        ...(updatedData.category !== undefined ? { category: updatedData.category } : {}),
        ...(updatedData.alternativePhrases !== undefined
          ? { alternative_phrases_json: updatedData.alternativePhrases }
          : {}),
      },
      targetClinicId,
    );
    if (isActiveKnowledgeContext(targetClinicId)) {
      applyKnowledgeRows([updated]);
    }
  };

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description="Review and approve the clinic answers your voice assistant can share."
      />
      {!isKnowledgeEmpty && embeddingStatus ? (
        <p className="mb-4 text-sm text-slate-500">{embeddingStatus}</p>
      ) : null}

      <div className="mb-4 flex justify-end">
        <button
          onClick={() => setIsManualFormOpen(true)}
          className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800"
        >
          Manage Knowledge Q&A
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {actionError}
        </div>
      )}

      {actionWarning && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800"
        >
          {actionWarning}
        </div>
      )}

      {isKnowledgeEmpty && clinicSetup.status === 'error' ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p role="alert">We couldn’t check your clinic setup.</p>
          <button
            type="button"
            onClick={clinicSetup.refresh}
            className="mt-2 font-bold underline underline-offset-4"
          >
            Retry setup check
          </button>
        </div>
      ) : null}

      {isKnowledgeEmpty ? (
        clinicSetup.data && !clinicSetup.data.guidanceComplete ? (
          <ClinicGettingStarted
            data={clinicSetup.data}
            title="Set up your clinic, then add its answers"
            description="Add your doctors and working hours so your voice assistant has the right booking information. You can also use Manage Knowledge Q&A to answer common clinic questions."
          />
        ) : (
          <WorkspaceEmptyState
            icon="book"
            title="Give your voice assistant clinic answers"
            description="Add answers about visits, facilities, payments, and other common questions. Review and approve them before your voice assistant shares them with callers."
            features={['Starter questions', 'Clinic-specific answers', 'Review before sharing']}
          >
            <button
              type="button"
              onClick={() => setIsManualFormOpen(true)}
              className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800"
            >
              Add your first answers
            </button>
          </WorkspaceEmptyState>
        )
      ) : (
        <div className="portal-card-grid gap-4">
          <ReviewQueue
            entries={pendingEntries}
            categories={KNOWLEDGE_CATEGORIES}
            onApprove={(id) => void handleApprove(id)}
            onBulkApprove={handleBulkApprove}
            onEdit={handleEdit}
            onDisable={(id) => void handleDisable(id)}
          />
          <ApprovedQA
            entries={approvedEntries}
            categories={KNOWLEDGE_CATEGORIES}
            onEdit={handleEdit}
            onDisable={(id) => void handleDisable(id)}
          />
        </div>
      )}

      {manualKnowledgeForm}
    </>
  );
}
