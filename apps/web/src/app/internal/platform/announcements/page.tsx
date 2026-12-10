import { PortalLayout } from '@/components/layout/PortalLayout';
import { AppAnnouncementsManager } from '@/components/pages/platform/AppAnnouncementsManager';

export default function AppAnnouncementsPage() {
  return (
    <PortalLayout>
      <AppAnnouncementsManager />
    </PortalLayout>
  );
}
