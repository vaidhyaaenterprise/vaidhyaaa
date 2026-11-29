import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { NotificationSettings } from './NotificationSettings';

afterEach(cleanup);

describe('notification matrix in clinic settings', () => {
  it('shows exactly eight notification rows without obsolete switches or confirmation-only claims', () => {
    render(<NotificationSettings />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(9);
    expect(screen.getByText('24 hours and 1 hour before the appointment')).toBeInTheDocument();
    expect(screen.getByText('Daily digest · 08:00 IST')).toBeInTheDocument();
    expect(screen.getByText('Opted-in portal users')).toBeInTheDocument();
    expect(screen.getByText(/Email verification stays enabled/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByText(/only after appointment confirmation/)).not.toBeInTheDocument();
  });
});
