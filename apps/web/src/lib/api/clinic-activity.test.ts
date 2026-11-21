import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiPost, apiRequest } from './client';
import { addClinicActivity, fetchClinicActivity, recordAdminPortalEvent } from './clinic-activity';

vi.mock('./client', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiRequest: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

describe('clinic activity API client', () => {
  it('uses the combined clinic endpoint by default and preserves a specific-doctor date filter', async () => {
    await fetchClinicActivity('clinic-1');
    expect(apiGet).toHaveBeenCalledWith('/v1/clinics/clinic-1/activity-log', undefined);
    const signal = new AbortController().signal;
    await fetchClinicActivity(
      'clinic-1',
      {
        doctor_id: 'doctor-1',
        from: '2026-11-20',
        to: '2026-11-21',
        order: 'asc',
        cursor: 'cursor/+==',
      },
      signal,
    );
    expect(apiGet).toHaveBeenLastCalledWith(
      '/v1/clinics/clinic-1/activity-log?doctor_id=doctor-1&from=2026-11-20&to=2026-11-21&order=asc&cursor=cursor%2F%2B%3D%3D',
      signal,
    );
  });
  it('sends clinic-admin filters independently from doctor selection and only text for a manual entry', async () => {
    await fetchClinicActivity('clinic-1', { actor_role: 'clinic_admin' });
    expect(apiGet).toHaveBeenCalledWith(
      '/v1/clinics/clinic-1/activity-log?actor_role=clinic_admin',
      undefined,
    );
    await addClinicActivity('clinic-1', 'Recorded a follow-up call.');
    expect(apiPost).toHaveBeenCalledWith('/v1/clinics/clinic-1/activity-log', {
      summary: 'Recorded a follow-up call.',
    });
  });
  it('records restricted admin portal events without adding actor identities', async () => {
    const signal = new AbortController().signal;
    await recordAdminPortalEvent(
      'clinic-1',
      { event: 'portal_page_viewed', page: 'activity-log' },
      signal,
    );
    expect(apiRequest).toHaveBeenCalledWith('/v1/clinics/clinic-1/activity-log/events', {
      method: 'POST',
      body: JSON.stringify({ event: 'portal_page_viewed', page: 'activity-log' }),
      signal,
    });
  });
});
