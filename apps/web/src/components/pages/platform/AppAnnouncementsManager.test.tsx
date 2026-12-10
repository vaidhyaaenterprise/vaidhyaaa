import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppAnnouncementsManager } from './AppAnnouncementsManager';
import { apiGet, apiPost } from '@/lib/api/client';

let platformAdmin = true;
vi.mock('@/hooks/useActiveClinicId', () => ({ useIsPlatformAdmin: () => platformAdmin }));
vi.mock('@/lib/api/client', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('unavailable WhatsApp app announcements', () => {
  it('keeps the direct platform page restricted', () => {
    platformAdmin = false;
    render(<AppAnnouncementsManager />);
    expect(screen.getByRole('alert')).toHaveTextContent('Platform admin only');
    expect(apiGet).not.toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalled();
  });
  it('offers no publication form or requests even for a platform admin', () => {
    platformAdmin = true;
    render(<AppAnnouncementsManager />);
    expect(
      screen.getByText('WhatsApp app announcements are currently unavailable.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish announcement' })).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalled();
  });
});
