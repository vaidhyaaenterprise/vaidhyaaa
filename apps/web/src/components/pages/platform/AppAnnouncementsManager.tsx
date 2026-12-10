'use client';

import { PageHeader } from '@/components/layout/PageHeader';
import { useIsPlatformAdmin } from '@/hooks/useActiveClinicId';

export function AppAnnouncementsManager() {
  const isAdmin = useIsPlatformAdmin();
  if (!isAdmin) return <p role="alert">Access denied. Platform admin only.</p>;
  return (
    <PageHeader
      title="App announcements"
      description="WhatsApp app announcements are currently unavailable."
    />
  );
}
