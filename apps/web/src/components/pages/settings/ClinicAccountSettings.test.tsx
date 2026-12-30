import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClinicAccountSettings } from './ClinicAccountSettings';

const { deleteClinicAccount, refresh, replace, publishPortalSessionChange } = vi.hoisted(() => ({
  deleteClinicAccount: vi.fn(),
  refresh: vi.fn().mockResolvedValue(undefined),
  replace: vi.fn(),
  publishPortalSessionChange: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => ({ refresh }) }));
vi.mock('@/lib/api/clinic-settings', () => ({ deleteClinicAccount }));
vi.mock('@/lib/portal-session', () => ({
  publishPortalSessionChange,
  getAuthSessionVersion: () => 1,
}));

const clinicId = '00000000-0000-0000-0000-000000000001';

describe('Clinic account settings', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('waits for explicit confirmation and signs the admin out after success', async () => {
    deleteClinicAccount.mockResolvedValue({ deleted: true });
    render(<ClinicAccountSettings clinicId={clinicId} />);
    const actions = screen.getByText('Account actions');
    expect(actions.parentElement).not.toHaveAttribute('open');
    fireEvent.click(actions);
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete clinic account?' });
    expect(dialog).toHaveAccessibleDescription(
      'You and your clinic team will permanently lose access to this account. The voice agent will pause, and scheduling and notifications will stop.',
    );
    expect(deleteClinicAccount).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(actions.parentElement).not.toHaveAttribute('open');
    expect(actions).toHaveFocus();
    expect(deleteClinicAccount).not.toHaveBeenCalled();

    fireEvent.click(actions);
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete account' }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(deleteClinicAccount).toHaveBeenCalledOnce();
    expect(deleteClinicAccount).toHaveBeenCalledWith(clinicId);
    expect(publishPortalSessionChange).toHaveBeenCalledOnce();
  });

  it('shows a pause failure and keeps the admin in Settings', async () => {
    deleteClinicAccount.mockRejectedValue(
      new Error('The voice agent pause could not be confirmed.'),
    );
    render(<ClinicAccountSettings clinicId={clinicId} />);
    fireEvent.click(screen.getByText('Account actions'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete account' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'pause could not be confirmed',
    );
    expect(publishPortalSessionChange).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
