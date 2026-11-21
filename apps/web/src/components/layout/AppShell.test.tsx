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

  it('records each admin page visit once while ignoring ordinary rerenders', () => {
    const view = render(
      <AppShell>
        <h1>Home</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenCalledWith('clinic-1', {
      event: 'portal_page_viewed',
      page: 'home',
    });
    view.rerender(
      <AppShell>
        <h1>Updated Home</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenCalledTimes(1);
    navigation.pathname = '/appointments';
    view.rerender(
      <AppShell>
        <h1>Appointments</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenLastCalledWith('clinic-1', {
      event: 'portal_page_viewed',
      page: 'appointments',
    });
    view.rerender(
      <AppShell>
        <h1>Appointments rerender</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenCalledTimes(2);
    navigation.pathname = '/activity-log';
    view.rerender(
      <AppShell>
        <h1>Activity Log</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenLastCalledWith('clinic-1', {
      event: 'portal_page_viewed',
      page: 'activity-log',
    });
    navigation.pathname = '/appointments';
    view.rerender(
      <AppShell>
        <h1>Appointments again</h1>
      </AppShell>,
    );
    expect(recordAdminPortalEvent).toHaveBeenCalledTimes(4);
  });

  it('keeps page events scoped to the current admin account and clinic', () => {
    const view = render(<AppShell>Home</AppShell>);
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2' };
    view.rerender(<AppShell>Another clinic</AppShell>);
    expect(recordAdminPortalEvent).toHaveBeenLastCalledWith('clinic-2', {
      event: 'portal_page_viewed',
      page: 'home',
    });
    auth.me = { user: { id: 'admin-2', name: 'Another admin' } };
    view.rerender(<AppShell>Another account</AppShell>);
    expect(recordAdminPortalEvent).toHaveBeenCalledTimes(3);
  });

  it.each(['doctor', 'inactive admin', 'unknown route'])(
    'does not record an admin event for %s',
    (scenario) => {
      if (scenario === 'doctor') auth.clinicRole.role = 'doctor';
      if (scenario === 'inactive admin') auth.clinicRole.active = false;
      if (scenario === 'unknown route') navigation.pathname = '/internal/platform/jobs';
      render(<AppShell>Workspace</AppShell>);
      expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    },
  );

  it('keeps the workspace usable when recording a page visit fails', async () => {
    vi.mocked(recordAdminPortalEvent).mockRejectedValueOnce(new Error('logging unavailable'));
    const view = render(
      <AppShell>
        <h1>Workspace remains available</h1>
      </AppShell>,
    );
    await Promise.resolve();
    view.rerender(
      <AppShell>
        <h1>Workspace remains available</h1>
      </AppShell>,
    );
    expect(
      screen.getByRole('heading', { name: 'Workspace remains available' }),
    ).toBeInTheDocument();
    expect(recordAdminPortalEvent).toHaveBeenCalledTimes(1);
  });
});
