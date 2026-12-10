import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchAdminAnalytics } from './admin-analytics';
import { apiGet } from './client';

vi.mock('./client', () => ({ apiGet: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe('clinic admin analytics API client', () => {
  it('uses the current-month all-doctor endpoint when filters are omitted', async () => {
    await fetchAdminAnalytics('clinic-1');
    expect(apiGet).toHaveBeenCalledWith(
      '/v1/clinics/clinic-1/appointments/admin-analytics',
      undefined,
    );
  });

  it('serializes doctor and date filters and forwards cancellation', async () => {
    const signal = new AbortController().signal;
    await fetchAdminAnalytics(
      'clinic-1',
      { doctor_id: 'doctor/1', from: '2027-01-01', to: '2027-01-31' },
      signal,
    );
    expect(apiGet).toHaveBeenCalledWith(
      '/v1/clinics/clinic-1/appointments/admin-analytics?doctor_id=doctor%2F1&from=2027-01-01&to=2027-01-31',
      signal,
    );
  });
});
