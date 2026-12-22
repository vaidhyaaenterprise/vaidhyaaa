import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsPageContent } from './SettingsPageContent';
import { ApiRequestError } from '@/lib/api/client';
import {
  fetchClinicLanguages,
  fetchClinicSubscription,
  fetchClinicUsage,
  replaceClinicLanguages,
} from '@/lib/api/clinic-subscription';
import {
  fetchClinicSettings,
  patchClinicSettings,
  requestClinicAgentNumber,
  type ClinicSettingsResponse,
} from '@/lib/api/clinic-settings';

const FIRST_CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const SECOND_CLINIC_ID = '00000000-0000-0000-0000-000000000002';
let activeClinicId = FIRST_CLINIC_ID;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function pendingUntilAbort<T>(signal?: AbortSignal): Promise<T> {
  return new Promise<T>((_resolve, reject) => {
    const rejectWithAbort = () => {
      const error = new Error('The operation was aborted.');
      error.name = 'AbortError';
      reject(error);
    };

    if (signal?.aborted) {
      rejectWithAbort();
      return;
    }
    signal?.addEventListener('abort', rejectWithAbort, { once: true });
  });
}

function clinicSettings(clinicId: string): ClinicSettingsResponse {
  return {
    clinic_id: clinicId,
    agent_enabled: true,
    booking_rules_confirmed: true,
    agent_phone_number: '+918064264948',
    agent_number_required: false,
    answering_mode: 'always',
    fallback_phone: null,
    overflow_after_rings: null,
    booking_mode: 'pending_confirmation',
    max_concurrent_calls: 3,
    recording_retention_days: 10,
    transcript_retention_days: 30,
    notify_staff_on_pending_appointment: true,
    pending_appointment_notification_channel: null,
    allow_doctor_service_edit: false,
    allow_patient_auto_cancel: false,
  };
}

function clinicLanguages(defaultLanguageCode: 'ta_tanglish' | 'english' = 'ta_tanglish') {
  return {
    default_language_code: defaultLanguageCode,
    languages: [
      {
        language_code: 'ta_tanglish',
        enabled: true,
        is_default: defaultLanguageCode === 'ta_tanglish',
      },
      {
        language_code: 'english',
        enabled: true,
        is_default: defaultLanguageCode === 'english',
      },
    ],
  };
}

function serviceUnavailable(requestId: string) {
  return new ApiRequestError({
    code: 'INTERNAL_ERROR',
    message: 'The service is temporarily unavailable. Please try again shortly.',
    requestId,
    details: {},
  });
}

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
  useIsPlatformAdmin: () => false,
}));

vi.mock('@/lib/api/clinic-settings', () => ({
  fetchClinicSettings: vi.fn(),
  patchClinicSettings: vi.fn(),
  requestClinicAgentNumber: vi.fn(),
  subscribeClinicSettings: vi.fn(() => () => undefined),
}));

vi.mock('@/lib/api/clinic-subscription', () => ({
  changeClinicSubscription: vi.fn(),
  fetchClinicLanguages: vi.fn(),
  fetchClinicSubscription: vi.fn(),
  fetchClinicUsage: vi.fn(),
  replaceClinicLanguages: vi.fn(),
}));

const mockedFetchClinicSettings = vi.mocked(fetchClinicSettings);
const mockedPatchClinicSettings = vi.mocked(patchClinicSettings);
const mockedFetchClinicLanguages = vi.mocked(fetchClinicLanguages);
const mockedFetchClinicSubscription = vi.mocked(fetchClinicSubscription);
const mockedFetchClinicUsage = vi.mocked(fetchClinicUsage);
const mockedReplaceClinicLanguages = vi.mocked(replaceClinicLanguages);

beforeEach(() => {
  activeClinicId = FIRST_CLINIC_ID;
  mockedFetchClinicSettings.mockReset();
  mockedPatchClinicSettings
    .mockReset()
    .mockImplementation(async (clinicId) => clinicSettings(clinicId));
  mockedFetchClinicLanguages.mockReset().mockResolvedValue(clinicLanguages());
  mockedReplaceClinicLanguages
    .mockReset()
    .mockImplementation(async (_clinicId, payload) =>
      clinicLanguages(payload.default_language_code === 'english' ? 'english' : 'ta_tanglish'),
    );
  mockedFetchClinicSubscription.mockReset().mockResolvedValue({
    plan_key: 'pilot',
    plan_name: 'Pilot',
    status: 'active',
    included_voice_minutes: 500,
    max_concurrent_calls: 3,
    recording_retention_days: 10,
    transcript_retention_days: 30,
  });
  mockedFetchClinicUsage.mockReset().mockResolvedValue({
    month: '2026-10',
    used_voice_minutes: 10,
    included_voice_minutes: 500,
    voice_call_count: 1,
  });
});

afterEach(() => {
  cleanup();
});

describe('SettingsPageContent navigation safety', () => {
  it('requests the number before enabling and clears the pending notice after assignment', async () => {
    const initial = {
      ...clinicSettings(FIRST_CLINIC_ID),
      agent_enabled: false,
      agent_phone_number: null,
      agent_number_required: true,
    };
    mockedFetchClinicSettings.mockResolvedValue(initial);
    vi.mocked(requestClinicAgentNumber).mockResolvedValueOnce({
      ...initial, agent_number_requested_at: '2026-12-21T16:00:00.000Z',
    });
    render(<SettingsPageContent />);
    const request = await screen.findByRole('button', { name: 'Request agent number' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    expect(screen.queryByRole('checkbox', { name: 'Enable voice agent' })).not.toBeInTheDocument();
    fireEvent.click(request);

    expect(await screen.findByText('We’ll email you when your agent number is ready.')).toBeInTheDocument();
    expect(requestClinicAgentNumber).toHaveBeenCalledWith(FIRST_CLINIC_ID);
    expect(mockedPatchClinicSettings).not.toHaveBeenCalled();

    mockedFetchClinicSettings.mockResolvedValue({ ...clinicSettings(FIRST_CLINIC_ID), agent_enabled: false });
    fireEvent.focus(window);
    expect(await screen.findByText('+918064264948')).toBeInTheDocument();
    expect(screen.queryByText('Agent number requested')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Enable voice agent' })).toBeEnabled();
  });

  it('keeps activation disabled for an assigned number until booking rules are confirmed', async () => {
    mockedFetchClinicSettings.mockResolvedValue({
      ...clinicSettings(FIRST_CLINIC_ID),
      agent_enabled: false,
      booking_rules_confirmed: false,
    });
    render(<SettingsPageContent />);
    expect(await screen.findByRole('link', { name: 'Go to booking rules' })).toHaveAttribute(
      'href',
      '/clinic-setup?section=booking',
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    expect(screen.getByRole('checkbox', { name: 'Enable voice agent' })).toBeDisabled();
  });

  it('activates with no saved staff contact and sends only the agent change', async () => {
    mockedFetchClinicSettings.mockResolvedValue({
      ...clinicSettings(FIRST_CLINIC_ID),
      agent_enabled: false,
    });
    render(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    expect(screen.queryByRole('textbox', { name: 'Staff contact number' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockedPatchClinicSettings).toHaveBeenCalledWith(FIRST_CLINIC_ID, {
        agent_enabled: true,
      }),
    );
    expect(await screen.findByText('Active')).toBeInTheDocument();
  });

  it('loads required clinic settings first and caps optional request concurrency', async () => {
    const requiredSettings = deferred<ClinicSettingsResponse>();
    const subscription = deferred<Awaited<ReturnType<typeof fetchClinicSubscription>>>();
    const usage = deferred<Awaited<ReturnType<typeof fetchClinicUsage>>>();
    mockedFetchClinicSettings.mockReturnValue(requiredSettings.promise);
    mockedFetchClinicSubscription.mockReturnValue(subscription.promise);
    mockedFetchClinicUsage.mockReturnValue(usage.promise);

    render(<SettingsPageContent />);

    await waitFor(() => expect(mockedFetchClinicSettings).toHaveBeenCalledOnce());
    expect(mockedFetchClinicLanguages).not.toHaveBeenCalled();
    expect(mockedFetchClinicSubscription).not.toHaveBeenCalled();
    expect(mockedFetchClinicUsage).not.toHaveBeenCalled();

    await act(async () => {
      requiredSettings.resolve(clinicSettings(FIRST_CLINIC_ID));
      await requiredSettings.promise;
    });

    await waitFor(() => {
      expect(mockedFetchClinicLanguages).toHaveBeenCalledWith(
        FIRST_CLINIC_ID,
        expect.any(AbortSignal),
      );
      expect(mockedFetchClinicSubscription).toHaveBeenCalledOnce();
      expect(mockedFetchClinicUsage).toHaveBeenCalledOnce();
    });

    await act(async () => {
      subscription.resolve({
        plan_key: 'pilot',
        plan_name: 'Pilot',
        status: 'active',
        included_voice_minutes: 500,
        max_concurrent_calls: 3,
        recording_retention_days: 10,
        transcript_retention_days: 30,
      });
      await subscription.promise;
    });

    await act(async () => {
      usage.resolve({
        month: '2026-10',
        used_voice_minutes: 10,
        included_voice_minutes: 500,
        voice_call_count: 1,
      });
      await usage.promise;
    });
    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
  });

  it('keeps a required-settings failure terminal until a manual retry succeeds', async () => {
    mockedFetchClinicSettings
      .mockRejectedValueOnce(serviceUnavailable('req_settings_terminal'))
      .mockResolvedValueOnce(clinicSettings(FIRST_CLINIC_ID));

    render(<SettingsPageContent />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load settings');
    expect(alert).toHaveTextContent('req_settings_terminal');
    expect(mockedFetchClinicSettings).toHaveBeenCalledOnce();
    expect(mockedFetchClinicLanguages).not.toHaveBeenCalled();
    expect(mockedFetchClinicSubscription).not.toHaveBeenCalled();
    expect(mockedFetchClinicUsage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
    expect(mockedFetchClinicSettings).toHaveBeenCalledTimes(2);
    expect(mockedFetchClinicLanguages).toHaveBeenCalledOnce();
    expect(mockedFetchClinicSubscription).toHaveBeenCalledOnce();
    expect(mockedFetchClinicUsage).toHaveBeenCalledOnce();
    expect(screen.queryByText('Could not load settings')).not.toBeInTheDocument();
  });

  it('renders required settings with safe fallbacks when every optional request fails', async () => {
    mockedFetchClinicSettings.mockResolvedValue(clinicSettings(FIRST_CLINIC_ID));
    mockedFetchClinicLanguages.mockRejectedValue(new Error('languages unavailable'));
    mockedFetchClinicSubscription.mockRejectedValue(new Error('subscription unavailable'));
    mockedFetchClinicUsage.mockRejectedValue(new Error('usage unavailable'));

    render(<SettingsPageContent />);

    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
    expect(screen.queryByText('Language settings')).not.toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();
    expect(screen.queryByText('Could not load settings')).not.toBeInTheDocument();
    expect(mockedFetchClinicSettings).toHaveBeenCalledOnce();
    expect(mockedFetchClinicLanguages).toHaveBeenCalledOnce();
    expect(mockedFetchClinicSubscription).toHaveBeenCalledOnce();
    expect(mockedFetchClinicUsage).toHaveBeenCalledOnce();
  });

  it('aborts cancellable reads and ignores a stale settings response after clinic switch', async () => {
    const firstSettings = deferred<ClinicSettingsResponse>();
    mockedFetchClinicSettings.mockImplementation((clinicId) =>
      clinicId === FIRST_CLINIC_ID
        ? firstSettings.promise
        : Promise.resolve(clinicSettings(SECOND_CLINIC_ID)),
    );

    const { rerender } = render(<SettingsPageContent />);
    await waitFor(() => expect(mockedFetchClinicSettings).toHaveBeenCalledOnce());
    const firstSettingsSignal = mockedFetchClinicSettings.mock.calls[0]?.[1];
    expect(mockedFetchClinicSubscription).not.toHaveBeenCalled();

    activeClinicId = SECOND_CLINIC_ID;
    rerender(<SettingsPageContent />);

    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
    expect(firstSettingsSignal?.aborted).toBe(true);
    expect(mockedFetchClinicLanguages).toHaveBeenCalledOnce();
    expect(mockedFetchClinicLanguages.mock.calls[0]?.[0]).toBe(SECOND_CLINIC_ID);
    expect(mockedFetchClinicSubscription).toHaveBeenCalledOnce();
    expect(mockedFetchClinicSubscription.mock.calls[0]?.[0]).toBe(SECOND_CLINIC_ID);

    await act(async () => {
      firstSettings.resolve(clinicSettings(FIRST_CLINIC_ID));
      await firstSettings.promise;
    });

    expect(screen.queryByText('Could not load settings')).not.toBeInTheDocument();
  });

  it('defaults to Tanglish and persists a changed language from Agent settings', async () => {
    mockedFetchClinicSettings.mockResolvedValue(clinicSettings(FIRST_CLINIC_ID));

    render(<SettingsPageContent />);

    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    const languageSelect = screen.getByRole('combobox', { name: 'Agent language' });
    expect(languageSelect).toHaveValue('ta_tanglish');
    fireEvent.change(languageSelect, { target: { value: 'english' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedReplaceClinicLanguages).toHaveBeenCalledWith(FIRST_CLINIC_ID, {
        default_language_code: 'english',
        languages: [
          { language_code: 'ta_tanglish', enabled: true, is_default: false },
          { language_code: 'english', enabled: true, is_default: true },
        ],
      });
    });
    expect(await screen.findByText('English')).toBeInTheDocument();
    expect(mockedPatchClinicSettings).not.toHaveBeenCalled();
  });

  it('waits for the toggle acknowledgement before saving a changed language', async () => {
    mockedFetchClinicSettings.mockResolvedValue({
      ...clinicSettings(FIRST_CLINIC_ID),
      agent_enabled: false,
    });
    const toggle = deferred<ClinicSettingsResponse>();
    mockedPatchClinicSettings.mockReturnValueOnce(toggle.promise);
    render(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Agent language' }), {
      target: { value: 'english' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mockedPatchClinicSettings).toHaveBeenCalledWith(FIRST_CLINIC_ID, {
      agent_enabled: true,
    });
    expect(mockedReplaceClinicLanguages).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
    await act(async () => {
      toggle.resolve(clinicSettings(FIRST_CLINIC_ID));
      await toggle.promise;
    });
    await screen.findByText('English');
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(mockedReplaceClinicLanguages).toHaveBeenCalledOnce();
  });

  it('shows a failed deployment change while keeping the saved status and language', async () => {
    mockedFetchClinicSettings.mockResolvedValue(clinicSettings(FIRST_CLINIC_ID));
    mockedPatchClinicSettings.mockRejectedValueOnce(
      new ApiRequestError({
        code: 'PROVIDER_FAILURE',
        message: 'The voice agent could not be paused. Please try again.',
        details: {},
      }),
    );
    render(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Agent language' }), {
      target: { value: 'english' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The voice agent could not be paused.',
    );
    expect(mockedReplaceClinicLanguages).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Enable voice agent' })).not.toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Agent language' })).toHaveValue('english');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();
  });

  it('preserves an acknowledged toggle when language saving fails and retries only the language', async () => {
    mockedFetchClinicSettings.mockResolvedValue({
      ...clinicSettings(FIRST_CLINIC_ID),
      agent_enabled: false,
    });
    mockedReplaceClinicLanguages.mockRejectedValueOnce(
      new Error('Language service is unavailable.'),
    );
    render(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Agent language' }), {
      target: { value: 'english' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Agent settings were saved, but the language could not be updated.',
    );
    expect(mockedPatchClinicSettings).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('English');
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(mockedPatchClinicSettings).toHaveBeenCalledOnce();
    expect(mockedReplaceClinicLanguages).toHaveBeenCalledTimes(2);
  });

  it('does not continue a language mutation or apply an old toggle result after switching clinics', async () => {
    mockedFetchClinicSettings.mockImplementation(async (clinicId) => clinicSettings(clinicId));
    const toggle = deferred<ClinicSettingsResponse>();
    mockedPatchClinicSettings.mockReturnValueOnce(toggle.promise);
    const { rerender } = render(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Agent language' }), {
      target: { value: 'english' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    activeClinicId = SECOND_CLINIC_ID;
    rerender(<SettingsPageContent />);
    await screen.findByText('Agent settings');
    await act(async () => {
      toggle.resolve({ ...clinicSettings(FIRST_CLINIC_ID), agent_enabled: false });
      await toggle.promise;
    });
    expect(mockedReplaceClinicLanguages).not.toHaveBeenCalled();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();
  });

  it('aborts optional reads and does not start queued work for the previous clinic', async () => {
    mockedFetchClinicSettings.mockImplementation(async (clinicId) => clinicSettings(clinicId));
    mockedFetchClinicSubscription.mockImplementation((clinicId, signal) =>
      clinicId === FIRST_CLINIC_ID
        ? pendingUntilAbort(signal)
        : Promise.resolve({
            plan_key: 'pilot',
            plan_name: 'Pilot',
            status: 'active',
            included_voice_minutes: 500,
            max_concurrent_calls: 3,
            recording_retention_days: 10,
            transcript_retention_days: 30,
          }),
    );
    mockedFetchClinicUsage.mockImplementation((clinicId, signal) =>
      clinicId === FIRST_CLINIC_ID
        ? pendingUntilAbort(signal)
        : Promise.resolve({
            month: '2026-10',
            used_voice_minutes: 10,
            included_voice_minutes: 500,
            voice_call_count: 1,
          }),
    );

    const { rerender } = render(<SettingsPageContent />);
    await waitFor(() => {
      expect(mockedFetchClinicSubscription).toHaveBeenCalledOnce();
      expect(mockedFetchClinicUsage).toHaveBeenCalledOnce();
    });
    const firstSubscriptionSignal = mockedFetchClinicSubscription.mock.calls[0]?.[1];
    const firstUsageSignal = mockedFetchClinicUsage.mock.calls[0]?.[1];

    activeClinicId = SECOND_CLINIC_ID;
    rerender(<SettingsPageContent />);

    expect(await screen.findByText('Agent settings')).toBeInTheDocument();
    expect(firstSubscriptionSignal?.aborted).toBe(true);
    expect(firstUsageSignal?.aborted).toBe(true);
    expect(mockedFetchClinicUsage).toHaveBeenCalledTimes(2);
    expect(mockedFetchClinicUsage.mock.calls[1]?.[0]).toBe(SECOND_CLINIC_ID);
    expect(screen.queryByText('Could not load settings')).not.toBeInTheDocument();
  });
});
