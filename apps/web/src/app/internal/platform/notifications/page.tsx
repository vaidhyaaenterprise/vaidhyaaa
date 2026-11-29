import { PortalLayout } from '@/components/layout/PortalLayout';
import { NotificationEventsList } from '@/components/pages/platform/NotificationEventsList';
import Link from 'next/link';

export default function NotificationsPage() {
  return (
    <PortalLayout>
      <Link
        href="/internal/platform/announcements"
        className="mb-4 inline-block rounded-xl border border-teal-200 bg-white px-4 py-2 text-sm font-bold text-teal-700"
      >
        Manage app announcements
      </Link>
      <NotificationEventsList />
    </PortalLayout>
  );
}
