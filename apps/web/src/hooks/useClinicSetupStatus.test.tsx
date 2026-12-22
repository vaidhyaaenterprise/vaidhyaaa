import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClinicSetupStatus } from './useClinicSetupStatus';
import {
  fetchAllDoctorSchedules,
  fetchBookingRules,
  fetchClinicHours,
  fetchDoctors,
  fetchDoctorServices,
  fetchServices,
} from '@/lib/api/clinic-clinical';
import { completeClinicSetupGuide, fetchClinicSetupGuideStatus } from '@/lib/api/clinic-settings';
import {
  CLINIC_DOCTOR_DETAILS_UPDATED_EVENT,
  CLINIC_SETUP_UPDATED_EVENT,
} from '@/components/pages/clinic-setup/clinicSetupEvents';

const auth = vi.hoisted(() => ({
  status: 'authenticated',
  role: 'admin',
  clinicId: 'clinic-a' as string | null,
  userId: 'admin-1',
  active: true,
}));
const profile = vi.hoisted(() => ({
  status: 'ready',
  timezone: 'Asia/Kolkata' as string | null,
  clinicId: null as string | null,
  refresh: vi.fn(),
}));
vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: auth.status,
    effectiveRole: auth.role,
    me: { user: { id: auth.userId } },
    clinicRole: auth.clinicId
      ? {
          clinic_id: auth.clinicId,
          role: auth.role === 'doctor' ? 'doctor' : 'clinic_admin',
          active: auth.active,
        }
      : null,
  }),
}));
vi.mock('@/components/clinic/ClinicProfileProvider', () => ({
  useClinicProfile: () => ({
    status: profile.status,
    clinicId: profile.clinicId ?? auth.clinicId,
    profile: profile.timezone ? { timezone: profile.timezone } : null,
    refresh: profile.refresh,
  }),
}));
vi.mock('@/lib/api/clinic-clinical', () => ({
  fetchAllDoctorSchedules: vi.fn(),
  fetchBookingRules: vi.fn(),
  fetchClinicHours: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorServices: vi.fn(),
  fetchServices: vi.fn(),
}));
vi.mock('@/lib/api/clinic-settings', () => ({
  completeClinicSetupGuide: vi.fn(),
  fetchClinicSetupGuideStatus: vi.fn(),
}));

const setupReaders = [
  fetchDoctors,
  fetchServices,
  fetchDoctorServices,
  fetchClinicHours,
  fetchAllDoctorSchedules,
  fetchBookingRules,
];
const readers = [...setupReaders, fetchClinicSetupGuideStatus];
const confirmedRules = { completed_once: false, booking_rules_confirmed: true };
const doctor = { id: 'doctor-1', name: 'Doctor', qualification: null, user_id: null, active: true };
const schedule = {
  id: 'schedule-1',
  doctor_id: 'doctor-1',
  day_of_week: 1,
  start_time: '09:00',
  end_time: '12:00',
  active: true,
};

beforeEach(() => {
  auth.status = 'authenticated';
  auth.role = 'admin';
  auth.clinicId = 'clinic-a';
  auth.userId = 'admin-1';
  auth.active = true;
  profile.status = 'ready';
  profile.timezone = 'Asia/Kolkata';
  profile.clinicId = null;
  profile.refresh.mockReset();
  readers.forEach((read) => vi.mocked(read).mockReset());
  vi.mocked(completeClinicSetupGuide)
    .mockReset()
    .mockResolvedValue({ ...confirmedRules, completed_once: true });
  vi.mocked(fetchDoctors).mockResolvedValue([doctor]);
  vi.mocked(fetchServices).mockResolvedValue([
    {
      id: 'service-1',
      service_name: 'Consultation',
      service_key: 'general_consultation',
      active: true,
    },
  ]);
  vi.mocked(fetchDoctorServices).mockResolvedValue([
    {
      id: 'mapping-1',
      doctor_id: 'doctor-1',
      clinic_service_id: 'service-1',
      consultation_fee_amount: '500',
      active: true,
    },
  ]);
  vi.mocked(fetchClinicHours).mockResolvedValue([
    { id: 'hours-1', day_of_week: 1, start_time: '09:00', end_time: '13:00', active: true },
  ]);
  vi.mocked(fetchAllDoctorSchedules).mockResolvedValue([schedule]);
  vi.mocked(fetchBookingRules).mockResolvedValue([
    {
      id: 'rule-1',
      doctor_id: 'doctor-1',
      clinic_service_id: 'service-1',
      slot_duration_minutes: 15,
      capacity_per_slot: 1,
      booking_horizon_days: 45,
      active: true,
    },
  ]);
  vi.mocked(fetchClinicSetupGuideStatus).mockResolvedValue(confirmedRules);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useClinicSetupStatus', () => {
  it.each(['error', 'missing-timezone', 'invalid-timezone', 'wrong-clinic', 'loading'])(
    'refreshes the profile on explicit retry when it is %s and then recovers setup reads',
    async (condition) => {
      if (condition === 'error' || condition === 'loading') profile.status = condition;
      if (condition === 'missing-timezone') profile.timezone = null;
      if (condition === 'invalid-timezone') profile.timezone = 'Invalid/Timezone';
      if (condition === 'wrong-clinic') profile.clinicId = 'other-clinic';
      const { result, rerender } = renderHook(() => useClinicSetupStatus());
      expect(result.current.data).toBeNull();
      expect(profile.refresh).not.toHaveBeenCalled();
      readers.forEach((read) => expect(read).not.toHaveBeenCalled());

      act(() => result.current.refresh());
      expect(profile.refresh).toHaveBeenCalledTimes(1);
      readers.forEach((read) => expect(read).not.toHaveBeenCalled());

      profile.status = 'ready';
      profile.timezone = 'Asia/Kolkata';
      profile.clinicId = null;
      rerender();
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.data?.complete).toBe(true);
      expect(profile.refresh).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['disabled', 'doctor', 'unauthenticated', 'inactive', 'no-clinic'])(
    'does not request admin setup while %s',
    (scenario) => {
      if (scenario === 'doctor') auth.role = 'doctor';
      if (scenario === 'unauthenticated') auth.status = 'unauthenticated';
      if (scenario === 'inactive') auth.active = false;
      if (scenario === 'no-clinic') auth.clinicId = null;
      const { result } = renderHook(() => useClinicSetupStatus(scenario !== 'disabled'));
      expect(result.current).toMatchObject({ status: 'idle', data: null });
      act(() => result.current.refresh());
      expect(profile.refresh).not.toHaveBeenCalled();
      readers.forEach((read) => expect(read).not.toHaveBeenCalled());
    },
  );

  it('loads scoped setup reads with one cancellation signal and latches completed guidance', async () => {
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toMatchObject({
      complete: true,
      guidanceComplete: true,
      completedCount: 4,
    });
    const signal = vi.mocked(fetchDoctors).mock.calls[0]![1];
    readers.forEach((read) => expect(read).toHaveBeenCalledWith('clinic-a', signal));
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(completeClinicSetupGuide).toHaveBeenCalledWith('clinic-a');
  });

  it('keeps booking rules pending until an admin save is reported by the API', async () => {
    vi.mocked(fetchClinicSetupGuideStatus).mockResolvedValueOnce({
      completed_once: false,
      booking_rules_confirmed: false,
    });
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toMatchObject({ completedCount: 3, guidanceComplete: false });
    expect(completeClinicSetupGuide).not.toHaveBeenCalled();

    act(() => window.dispatchEvent(new CustomEvent(CLINIC_SETUP_UPDATED_EVENT, {
      detail: { clinicId: auth.clinicId },
    })));
    await waitFor(() => expect(result.current.data?.completedCount).toBe(4));
    expect(completeClinicSetupGuide).toHaveBeenCalledOnce();
  });

  it('keeps first-use guidance complete after the live setup becomes empty', async () => {
    setupReaders.forEach((read) => vi.mocked(read).mockResolvedValue([]));
    vi.mocked(fetchClinicSetupGuideStatus).mockResolvedValue({ ...confirmedRules, completed_once: true });

    const { result } = renderHook(() => useClinicSetupStatus());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toMatchObject({
      complete: false,
      guidanceComplete: true,
      completedCount: 0,
    });
    expect(completeClinicSetupGuide).not.toHaveBeenCalled();
  });

  it('treats failed reads as unknown setup and supports an explicit retry', async () => {
    vi.mocked(fetchBookingRules).mockRejectedValueOnce(new Error('Private provider error'));
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.data).toBeNull();
    expect(result.current.error).not.toContain('Private');
    expect(vi.mocked(fetchDoctors).mock.calls[0]![1]?.aborted).toBe(true);
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data?.complete).toBe(true);
  });

  it('preserves same-clinic progress during refresh failure without replacing active forms', async () => {
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const previous = result.current.data;
    vi.mocked(fetchBookingRules).mockRejectedValueOnce(new Error('Unavailable'));
    act(() => result.current.refresh());
    expect(result.current.status).toBe('loading');
    expect(result.current.data).toBe(previous);
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.data).toBe(previous);
  });

  it('aborts and ignores an old clinic response after switching away and back', async () => {
    const first = deferred<(typeof doctor)[]>();
    vi.mocked(fetchDoctors).mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(() => useClinicSetupStatus());
    const firstSignal = vi.mocked(fetchDoctors).mock.calls[0]![1];
    setupReaders.forEach((read) => vi.mocked(read).mockResolvedValue([]));
    auth.clinicId = 'clinic-b';
    rerender();
    expect(result.current.data).toBeNull();
    auth.clinicId = 'clinic-a';
    rerender();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data?.completedCount).toBe(0);
    await act(async () => {
      first.resolve([doctor]);
      await first.promise;
    });
    expect(firstSignal?.aborted).toBe(true);
    expect(result.current.data?.completedCount).toBe(0);
  });

  it('reloads only scoped clinic setup and doctor detail events', async () => {
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => {
      window.dispatchEvent(
        new CustomEvent(CLINIC_SETUP_UPDATED_EVENT, { detail: { clinicId: 'other-clinic' } }),
      );
      window.dispatchEvent(new CustomEvent(CLINIC_SETUP_UPDATED_EVENT));
    });
    expect(fetchDoctors).toHaveBeenCalledTimes(1);
    for (const [index, event] of [
      CLINIC_SETUP_UPDATED_EVENT,
      CLINIC_DOCTOR_DETAILS_UPDATED_EVENT,
    ].entries()) {
      act(() => window.dispatchEvent(new CustomEvent(event, { detail: { clinicId: 'clinic-a' } })));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(fetchDoctors).toHaveBeenCalledTimes(index + 2);
    }
  });

  it('does not infer business dates while the clinic profile timezone is unavailable', () => {
    profile.status = 'loading';
    const { result, rerender } = renderHook(() => useClinicSetupStatus());
    expect(result.current.status).toBe('loading');
    readers.forEach((read) => expect(read).not.toHaveBeenCalled());
    profile.status = 'ready';
    profile.timezone = null;
    rerender();
    expect(result.current).toMatchObject({ status: 'error', data: null });
    readers.forEach((read) => expect(read).not.toHaveBeenCalled());
  });

  it('uses the clinic date when excluding an expired schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T20:00:00Z'));
    vi.mocked(fetchAllDoctorSchedules).mockResolvedValue([
      { ...schedule, effective_to: '2026-11-26' },
    ]);
    const { result } = renderHook(() => useClinicSetupStatus());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data?.complete).toBe(false);
    expect(result.current.data?.steps.find((step) => step.id === 'schedules')?.complete).toBe(
      false,
    );
  });

  it('clears progress and cancels reads when disabled or unmounted', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => useClinicSetupStatus(enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const signal = vi.mocked(fetchDoctors).mock.calls[0]![1];
    rerender({ enabled: false });
    expect(result.current).toMatchObject({ status: 'idle', data: null });
    expect(signal?.aborted).toBe(true);
    rerender({ enabled: true });
    const nextSignal = vi.mocked(fetchDoctors).mock.calls.at(-1)![1];
    unmount();
    expect(nextSignal?.aborted).toBe(true);
  });
});
