import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppShell } from '@/components/layout/AppShell';
import { recordAdminPortalEvent } from '@/lib/api/clinic-activity';

const { auth, navigation } = vi.hoisted(() => ({
  navigation: { pathname: '/' },
  auth: {
    me: { user: { id: 'admin-1', name: 'Merp' } },
    clinicRole: { clinic_id: 'clinic-1', role: 'clinic_admin', active: true },
  },
}));

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => auth,
}));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));
vi.mock('@/lib/api/clinic-activity', () => ({ recordAdminPortalEvent: vi.fn() }));

vi.mock('@/components/auth/DevAuthSwitcher', () => ({
  DevAuthSwitcher: () => <button type="button">Sign out</button>,
}));

vi.mock('@/components/layout/ClinicSwitcher', () => ({
  ClinicSwitcher: () => <div>Clinic details</div>,
}));

vi.mock('@/components/layout/SidebarNav', () => ({
  SidebarNav: () => <nav>Main navigation</nav>,
}));

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  navigation.pathname = '/';
  auth.me = { user: { id: 'admin-1', name: 'Merp' } };
  auth.clinicRole = { clinic_id: 'clinic-1', role: 'clinic_admin', active: true };
  vi.mocked(recordAdminPortalEvent).mockResolvedValue(undefined);
});

describe('AppShell', () => {
  it('moves the signed-in account to the sidebar and removes the voice-bot card', () => {
    render(
      <AppShell>
        <h1>Home</h1>
      </AppShell>,
    );

    const sidebar = screen.getByRole('complementary');
    expect(screen.getByRole('main')).toHaveClass('portal-main');
    const sidebarAccount = within(sidebar).getByRole('region', { name: 'Signed-in account' });

    expect(within(sidebarAccount).getByText('Signed in')).toBeInTheDocument();
    expect(within(sidebarAccount).getByText('Merp')).toBeInTheDocument();
    expect(within(sidebarAccount).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByText('Voice bot active')).not.toBeInTheDocument();

    const main = screen.getByRole('main');
    expect(main.firstElementChild).toContainElement(screen.getByRole('heading', { name: 'Home' }));
  });

  it('does not record navigation, rerenders or account refreshes as activity', () => {
    const view = render(
      <AppShell>
        <h1>Home</h1>
      </AppShell>,
    );
    for (const pathname of ['/appointments', '/activity-log', '/settings', '/']) {
      navigation.pathname = pathname;
      view.rerender(
        <AppShell>
          <h1>Workspace</h1>
        </AppShell>,
      );
    }
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2' };
    auth.me = { user: { id: 'admin-2', name: 'Another admin' } };
    view.rerender(
      <AppShell>
        <h1>Updated account</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Updated account' })).toBeInTheDocument();
  });
});
