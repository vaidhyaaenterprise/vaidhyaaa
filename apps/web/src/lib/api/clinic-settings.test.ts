import { describe, expect, it, vi } from 'vitest';
import { apiPatch } from './client';
import {
  patchClinicSettings,
  subscribeClinicSettings,
  type ClinicSettingsResponse,
} from './clinic-settings';

vi.mock('./client', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPatch: vi.fn() }));

describe('clinic settings synchronization', () => {
  it('publishes only acknowledged settings and stops after unsubscribe', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeClinicSettings(listener);
    const saved = { clinic_id: 'clinic-1', agent_enabled: true } as ClinicSettingsResponse;
    try {
      vi.mocked(apiPatch).mockResolvedValueOnce({ settings: saved });
      expect(await patchClinicSettings('clinic-1', { agent_enabled: true })).toBe(saved);
      expect(listener).toHaveBeenCalledWith('clinic-1', saved);
      vi.mocked(apiPatch).mockRejectedValueOnce(new Error('Provider failed'));
      await expect(patchClinicSettings('clinic-1', { agent_enabled: false })).rejects.toThrow(
        'Provider failed',
      );
      expect(listener).toHaveBeenCalledOnce();
      unsubscribe();
      vi.mocked(apiPatch).mockResolvedValueOnce({ settings: saved });
      await patchClinicSettings('clinic-1', { agent_enabled: true });
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });
});
