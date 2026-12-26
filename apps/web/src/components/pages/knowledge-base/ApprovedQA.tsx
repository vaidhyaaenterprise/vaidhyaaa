'use client';

import { useState } from 'react';
import { useClinicTimezone } from '@/components/clinic/ClinicProfileProvider';
import { formatClinicDateTime } from '@/lib/clinic-time';
import {
  formatKnowledgeCategoryName,
  getKnowledgeCategoryDisplayName,
} from './knowledge-categories';
import type { KnowledgeEntry, Category } from './types';

interface ApprovedQAProps {
  entries: KnowledgeEntry[];
  categories: Category[];
  onEdit: (id: string, entry: Partial<KnowledgeEntry>) => Promise<void>;
  onDisable: (id: string) => void;
}

export function ApprovedQA({ entries, categories, onEdit, onDisable }: ApprovedQAProps) {
  const clinicTimezone = useClinicTimezone();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<KnowledgeEntry>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const handleEditStart = (entry: KnowledgeEntry) => {
    setEditingId(entry.id);
    setEditError(null);
    setEditForm({
      question: entry.question,
      answer: entry.answer,
      category: entry.category,
      alternativePhrases: entry.alternativePhrases,
    });
  };

  const handleEditSave = async () => {
    if (editingId && editForm.question && editForm.answer && editForm.category && !isSavingEdit) {
      setIsSavingEdit(true);
      setEditError(null);
      try {
        await onEdit(editingId, editForm);
      } catch (error) {
        setEditError(
          error instanceof Error && error.message
            ? error.message
            : 'Failed to save the answer. Please try again.',
        );
        return;
      } finally {
        setIsSavingEdit(false);
      }
      setEditingId(null);
      setEditForm({});
    }
  };

  const handleEditCancel = () => {
    setEditingId(null);
    setEditForm({});
    setEditError(null);
  };

  const getVersionBadge = (version?: number) => {
    if (!version) return null;
    return (
      <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
        v{version}
      </span>
    );
  };

  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-4 text-lg font-bold text-slate-900">Approved Q&A</h3>
        <p className="text-sm text-slate-500">No approved entries yet</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="mb-4 text-lg font-bold text-slate-900">Approved Q&A</h3>

      <div className="space-y-3">
        {entries.map((entry) => (
          <div
            key={entry.id}
            className={`rounded-xl border p-4 ${
              editingId === entry.id ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="mb-3">
              {editingId === entry.id ? (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Question
                    </label>
                    <textarea
                      value={editForm.question}
                      onChange={(e) => setEditForm({ ...editForm, question: e.target.value })}
                      disabled={isSavingEdit}
                      className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      rows={2}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Answer
                    </label>
                    <textarea
                      value={editForm.answer}
                      onChange={(e) => setEditForm({ ...editForm, answer: e.target.value })}
                      disabled={isSavingEdit}
                      className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                      rows={3}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Category
                    </label>
                    <select
                      value={editForm.category}
                      onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                      disabled={isSavingEdit}
                      className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                      {editForm.category &&
                        !categories.some((category) => category.id === editForm.category) && (
                          <option value={editForm.category}>
                            {formatKnowledgeCategoryName(editForm.category)}
                          </option>
                        )}
                    </select>
                  </div>
                  {editError && (
                    <p role="alert" className="text-xs font-semibold text-red-700">
                      {editError}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900">{entry.question}</h4>
                    {getVersionBadge(entry.version)}
                  </div>
                  <p className="text-sm text-slate-600">{entry.answer}</p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold">
                      {getKnowledgeCategoryDisplayName(entry, categories)}
                    </span>
                    <span>•</span>
                    <span>
                      Updated{' '}
                      {formatClinicDateTime(
                        entry.updatedAt,
                        clinicTimezone,
                        { day: '2-digit', month: '2-digit', year: 'numeric' },
                        'en-GB',
                      )}
                    </span>
                  </div>
                  {Array.isArray(entry.alternativePhrases) &&
                    entry.alternativePhrases.length > 0 && (
                      <div className="mt-2">
                        <p className="text-xs font-semibold text-slate-500">Alternative phrases:</p>
                        <p className="text-xs text-slate-600">
                          {entry.alternativePhrases.join(', ')}
                        </p>
                      </div>
                    )}
                </>
              )}
            </div>

            <div className="flex gap-2">
              {editingId === entry.id ? (
                <>
                  <button
                    onClick={() => void handleEditSave()}
                    disabled={isSavingEdit}
                    className="rounded-xl bg-brand-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSavingEdit ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    onClick={handleEditCancel}
                    disabled={isSavingEdit}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => handleEditStart(entry)}
                    className="rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => onDisable(entry.id)}
                    className="rounded-xl border-2 border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    Disable
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
