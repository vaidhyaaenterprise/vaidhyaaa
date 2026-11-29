import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppAnnouncementsManager } from './AppAnnouncementsManager';
import { fetchAppAnnouncements, publishAppAnnouncement } from '@/lib/api/notification-preferences';

let platformAdmin = true;
vi.mock('@/hooks/useActiveClinicId', () => ({ useIsPlatformAdmin: () => platformAdmin }));
vi.mock('@/lib/api/notification-preferences', () => ({
  fetchAppAnnouncements: vi.fn(),
  publishAppAnnouncement: vi.fn(),
}));
const fetchAnnouncements = vi.mocked(fetchAppAnnouncements);
const publishAnnouncement = vi.mocked(publishAppAnnouncement);
beforeEach(() => {
  platformAdmin = true;
  fetchAnnouncements.mockReset().mockResolvedValue({ announcements: [] });
  publishAnnouncement.mockReset().mockResolvedValue({
    announcement: {
      id: 'announcement-1',
      category: 'app_release',
      title: 'New app',
      message: 'An update is ready.',
      status: 'published',
      createdAt: '2026-11-27T02:30:00Z',
    },
    delivery_status: 'pending',
    message: 'Saved',
  });
});
afterEach(cleanup);

describe('platform app announcements', () => {
  it('does not load or publish announcements for an ordinary portal user', () => {
    platformAdmin = false;
    render(<AppAnnouncementsManager />);
    expect(screen.getByRole('alert')).toHaveTextContent('Platform admin only');
    expect(screen.queryByRole('button', { name: 'Publish announcement' })).not.toBeInTheDocument();
    expect(fetchAnnouncements).not.toHaveBeenCalled();
    expect(publishAnnouncement).not.toHaveBeenCalled();
  });

  it('requires an explicit publication confirmation and labels delivery as pending', async () => {
    render(<AppAnnouncementsManager />);
    await screen.findByText('No app announcements have been published.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: ' New app ' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: ' An update is ready. ' },
    });
    const publish = screen.getByRole('button', { name: 'Publish announcement' });
    expect(publish).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I confirm this notice should be sent to opted-in recipients.',
      }),
    );
    fireEvent.click(publish);
    expect(
      await screen.findByText('Announcement saved. Delivery to opted-in recipients is pending.'),
    ).toBeInTheDocument();
    expect(publishAnnouncement).toHaveBeenCalledTimes(1);
    expect(publishAnnouncement).toHaveBeenCalledWith({
      category: 'app_release',
      title: 'New app',
      message: 'An update is ready.',
    });
    expect(screen.getByRole('heading', { name: 'New app' })).toBeInTheDocument();
    expect(screen.queryByText(/delivered successfully/i)).not.toBeInTheDocument();
  });

  it('preserves an unsaved announcement and reports a publication failure', async () => {
    publishAnnouncement.mockRejectedValueOnce(new Error('Unavailable'));
    render(<AppAnnouncementsManager />);
    await screen.findByText('No app announcements have been published.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Maintenance' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'Planned maintenance' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Publish announcement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not publish');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Maintenance');
    expect(
      screen.queryByText('Announcement saved. Delivery to opted-in recipients is pending.'),
    ).not.toBeInTheDocument();
  });
});
