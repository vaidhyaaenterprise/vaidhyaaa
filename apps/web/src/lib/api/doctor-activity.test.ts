import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiRequest } from './client';
import { fetchDoctorActivity, recordDoctorPortalEvent } from './doctor-activity';

vi.mock('./client', () => ({ apiGet: vi.fn(), apiRequest: vi.fn() }));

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

  it('omits unused filters from the default read without creating activity', async () => {
    await fetchDoctorActivity('clinic-1');
    expect(apiGet).toHaveBeenCalledWith('/v1/clinics/clinic-1/doctor-activity', undefined);
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('records only an explicit sign-out event without identity, page or target fields', async () => {
    await recordDoctorPortalEvent('clinic-1', { event: 'portal_signed_out' });
    expect(apiRequest).toHaveBeenCalledWith('/v1/clinics/clinic-1/doctor-activity/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'portal_signed_out' }),
    });
    const signal = new AbortController().signal;
    await recordDoctorPortalEvent('clinic-1', { event: 'portal_signed_out' }, signal);
    expect(apiRequest).toHaveBeenLastCalledWith('/v1/clinics/clinic-1/doctor-activity/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'portal_signed_out' }),
      signal,
    });
  });
});
