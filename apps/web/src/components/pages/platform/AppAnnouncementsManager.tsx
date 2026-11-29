'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { useIsPlatformAdmin } from '@/hooks/useActiveClinicId';
import { ApiRequestError, isAbortError } from '@/lib/api/client';
import {
  fetchAppAnnouncements,
  publishAppAnnouncement,
  type AppAnnouncement,
  type AppAnnouncementCategory,
} from '@/lib/api/notification-preferences';

const CATEGORIES: Array<{ value: AppAnnouncementCategory; label: string }> = [
  { value: 'app_release', label: 'App release' },
  { value: 'new_feature', label: 'New feature' },
  { value: 'policy_change', label: 'Policy update' },
  { value: 'terms_change', label: 'Terms update' },
  { value: 'scheduled_maintenance', label: 'Maintenance' },
  { value: 'downtime_notice', label: 'Downtime' },
];

export function AppAnnouncementsManager() {
  const isAdmin = useIsPlatformAdmin();
  const active = useRef(false);
  const [announcements, setAnnouncements] = useState<AppAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<AppAnnouncementCategory>('app_release');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    active.current = isAdmin;
    setAnnouncements([]);
    setError(null);
    setLoading(isAdmin);
    if (isAdmin)
      void fetchAppAnnouncements(controller.signal)
        .then((response) => {
          if (!controller.signal.aborted) setAnnouncements(response.announcements);
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted && !isAbortError(cause))
            setError(
              cause instanceof ApiRequestError
                ? cause.apiError.message
                : 'Could not load announcements.',
            );
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    return () => {
      active.current = false;
      controller.abort();
    };
  }, [isAdmin, retry]);

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || saving || !confirmed || !title.trim() || !message.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await publishAppAnnouncement({
        category,
        title: title.trim(),
        message: message.trim(),
      });
      if (!active.current) return;
      setAnnouncements((rows) => [response.announcement, ...rows].slice(0, 30));
      setNotice('Announcement saved. Delivery to opted-in recipients is pending.');
      setTitle('');
      setMessage('');
      setConfirmed(false);
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof ApiRequestError
            ? cause.apiError.message
            : 'Could not publish this announcement.',
        );
    } finally {
      if (active.current) setSaving(false);
    }
  };

  if (!isAdmin) return <p role="alert">Access denied. Platform admin only.</p>;
  return (
    <>
      <PageHeader
        title="App announcements"
        description="Publish major app notices to people who opted in to WhatsApp updates."
      />
      <form
        onSubmit={(event) => void publish(event)}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="text-lg font-bold text-slate-900">Publish a major app update</h2>
        <label className="block text-sm font-semibold">
          Category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as AppAnnouncementCategory)}
            disabled={saving}
            className="mt-1 block w-full rounded-xl border border-slate-200 p-3"
          >
            {CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Title
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={120}
            disabled={saving}
            className="mt-1 block w-full rounded-xl border border-slate-200 p-3"
          />
        </label>
        <label className="block text-sm font-semibold">
          Message
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            required
            maxLength={2000}
            rows={5}
            disabled={saving}
            className="mt-1 block w-full rounded-xl border border-slate-200 p-3"
          />
        </label>
        <label className="flex items-start gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            disabled={saving}
            className="mt-0.5 h-4 w-4"
          />
          I confirm this notice should be sent to opted-in recipients.
        </label>
        <button
          type="submit"
          disabled={saving || !confirmed || !title.trim() || !message.trim()}
          className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Publish announcement'}
        </button>
        {notice ? (
          <p role="status" className="text-sm text-teal-700">
            {notice}
          </p>
        ) : null}
        {error ? (
          <div>
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="mt-2 text-sm font-bold text-teal-700"
            >
              Reload announcements
            </button>
          </div>
        ) : null}
      </form>
      <section className="mt-5 space-y-3" aria-label="Recent announcements">
        <h2 className="text-lg font-bold text-slate-900">Recent announcements</h2>
        {loading ? (
          <p role="status">Loading announcements…</p>
        ) : announcements.length === 0 ? (
          <p className="text-sm text-slate-500">No app announcements have been published.</p>
        ) : (
          announcements.map((item) => (
            <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="font-bold text-slate-900">{item.title}</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{item.message}</p>
              <p className="mt-2 text-xs text-slate-500">
                {CATEGORIES.find((categoryItem) => categoryItem.value === item.category)?.label} ·{' '}
                {item.status === 'completed' ? 'Prepared for delivery' : 'Preparing delivery'} ·{' '}
                {new Date(item.createdAt).toLocaleString()}
              </p>
            </article>
          ))
        )}
      </section>
    </>
  );
}
