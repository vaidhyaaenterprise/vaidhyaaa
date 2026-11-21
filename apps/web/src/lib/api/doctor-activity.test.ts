import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiPost, apiRequest } from './client';
import { addDoctorActivity, fetchDoctorActivity, recordDoctorPortalEvent } from './doctor-activity';

vi.mock('./client', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiRequest: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe('doctor activity API client', () => {
  it('preserves date bounds and sort while safely encoding the pagination cursor', async () => {
    const signal = new AbortController().signal;
    await fetchDoctorActivity(
      'clinic-1',
      { from: '2026-10-01', to: '2026-10-15', order: 'asc', cursor: 'cursor/+==' },
      signal,
    );
    expect(apiGet).toHaveBeenCalledWith(
      '/v1/clinics/clinic-1/doctor-activity?from=2026-10-01&to=2026-10-15&order=asc&cursor=cursor%2F%2B%3D%3D',
      signal,
    );
  });

  it('omits unused filters from the default request and sends only manual text on creation', async () => {
    await fetchDoctorActivity('clinic-1');
    expect(apiGet).toHaveBeenCalledWith('/v1/clinics/clinic-1/doctor-activity', undefined);
    await addDoctorActivity('clinic-1', 'Called a patient about follow-up.');
    expect(apiPost).toHaveBeenCalledWith('/v1/clinics/clinic-1/doctor-activity', {
      summary: 'Called a patient about follow-up.',
    });
  });

  it('records explicit portal events without adding stale identity or target fields', async () => {
    await recordDoctorPortalEvent('clinic-1', { event: 'portal_page_viewed', page: 'activity' });
    expect(apiRequest).toHaveBeenCalledWith('/v1/clinics/clinic-1/doctor-activity/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'portal_page_viewed', page: 'activity' }),
    });
    const signal = new AbortController().signal;
    await recordDoctorPortalEvent(
      'clinic-1',
      { event: 'consultation_started', target_id: 'appointment-1' },
      signal,
    );
    expect(apiRequest).toHaveBeenLastCalledWith('/v1/clinics/clinic-1/doctor-activity/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'consultation_started', target_id: 'appointment-1' }),
      signal,
    });
  });
});
