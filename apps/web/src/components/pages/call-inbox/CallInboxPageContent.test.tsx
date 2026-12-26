import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CallInboxPageContent } from '@/components/pages/call-inbox/CallInboxPageContent';
import { fetchCallInbox, fetchCallTranscript, type CallInboxApiRow } from '@/lib/api/clinic-clinical';
import { recordAdminPortalEvent } from '@/lib/api/clinic-activity';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
let activeClinicId = CLINIC_ID;
const { auth } = vi.hoisted(() => ({
  auth: {
    effectiveRole: 'admin',
    clinicRole: {
      clinic_id: '00000000-0000-0000-0000-000000000001',
      role: 'clinic_admin',
      active: true,
    },
  },
}));
const { setupState, useSetupStatus } = vi.hoisted(() => {
  const state = {
    status: 'ready',
    hasData: true,
    refresh: vi.fn(),
    data: {
      complete: true,
      guidanceComplete: true,
      completedCount: 4,
      steps: ['doctors', 'hours', 'schedules', 'booking'].map((id) => ({
        id,
        title: id === 'doctors' ? 'Add doctors' : id,
        description: `Configure ${id}`,
        href: `/clinic-setup?section=${id}`,
        complete: true,
      })),
    },
  };
  return {
    setupState: state,
    useSetupStatus: vi.fn((enabled: boolean) => ({
      status: enabled ? state.status : 'idle',
      data: enabled && state.hasData ? state.data : null,
      error: state.status === 'error' ? 'Setup unavailable' : null,
      refresh: state.refresh,
    })),
  };
});
vi.mock('@/hooks/useClinicSetupStatus', () => ({ useClinicSetupStatus: useSetupStatus }));

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => auth,
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => activeClinicId,
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  fetchCallInbox: vi.fn(),
  fetchCallTranscript: vi.fn(),
}));
vi.mock('@/lib/api/clinic-activity', () => ({ recordAdminPortalEvent: vi.fn() }));

const mockedFetchCallInbox = vi.mocked(fetchCallInbox);

function inboxRow(
  index: number,
  outcome: CallInboxApiRow['outcome'],
  summary: string,
): CallInboxApiRow {
  const id = `00000000-0000-0000-0000-${String(index).padStart(12, '0')}`;
  return {
    id,
    call_id: id,
    source_type: 'call',
    source_id: id,
    patient_phone: `98765432${String(index).padStart(2, '0')}`,
    patient_name: `Patient ${index}`,
    patient_id: null,
    occurred_at: `2026-09-22T0${index}:00:00.000Z`,
    started_at: `2026-09-22T0${index}:00:00.000Z`,
    ended_at: `2026-09-22T0${index}:05:00.000Z`,
    duration_seconds: 300,
    outcome,
    action_needed: 'none',
    summary,
    recording_url: null,
    recording_expires_at: null,
    transcript_expires_at: null,
    created_appointment_request_id: null,
    created_callback_request_id: null,
    created_emergency_incident_id: null,
    appointment_action_request_id: null,
    appointment_start: outcome === 'appointment_booked' ? '2026-10-15 09:30:00' : null,
    source_status: null,
  };
}

const ROWS: CallInboxApiRow[] = [
  inboxRow(1, 'appointment_booked', 'Booked summary'),
  inboxRow(2, 'appointment_cancelled', 'Cancelled summary'),
  inboxRow(3, 'appointment_rescheduled', 'Rescheduled summary'),
  inboxRow(4, 'general_inquiry', 'Inquiry summary'),
  inboxRow(5, 'callback_requested', 'Callback summary'),
  inboxRow(6, 'emergency', 'Emergency summary'),
];

beforeEach(() => {
  useSetupStatus.mockClear();
  setupState.status = 'ready';
  setupState.hasData = true;
  activeClinicId = CLINIC_ID;
  setupState.refresh.mockClear();
  setupState.data.complete = true;
  setupState.data.guidanceComplete = true;
  setupState.data.completedCount = 4;
  setupState.data.steps.forEach((step) => {
    step.complete = true;
  });
  auth.effectiveRole = 'admin';
  auth.clinicRole = { clinic_id: CLINIC_ID, role: 'clinic_admin', active: true };
  vi.mocked(recordAdminPortalEvent).mockReset().mockResolvedValue(undefined);
  vi.mocked(fetchCallTranscript).mockReset().mockResolvedValue([]);
  mockedFetchCallInbox
    .mockReset()
    .mockImplementation(async (_clinicId, outcomes = []) =>
      outcomes.length > 0 ? ROWS.filter((row) => outcomes.includes(row.outcome)) : ROWS,
    );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CallInboxPageContent', () => {
  it.each([
    {
      description: 'the supplied IST clock for a rescheduled call',
      local: '2026-12-03T21:54:00',
      occurredAt: '2026-12-03T16:28:00Z',
      startedAt: '2026-12-03T21:54:00Z',
      dateLabel: '3 Dec 2026',
      timeLabel: '09:54 pm',
    },
    {
      description: 'the supplied IST date after midnight',
      local: '2026-12-03 01:15:00',
      occurredAt: '2026-12-02T19:49:00Z',
      startedAt: '2026-12-03T01:15:00Z',
      dateLabel: '3 Dec 2026',
      timeLabel: '01:15 am',
    },
    {
      description: 'a call just after midnight in the clinic when the instant is on the previous day',
      local: undefined,
      occurredAt: '2026-12-02T18:40:00Z',
      startedAt: '2026-12-02T18:40:00Z',
      dateLabel: '3 Dec 2026',
      timeLabel: '12:10 am',
    },
    {
      description: 'UTC timestamps from an older API in IST',
      local: undefined,
      occurredAt: '2026-12-03T16:24:00Z',
      startedAt: '2026-12-03T16:24:00Z',
      dateLabel: '3 Dec 2026',
      timeLabel: '09:54 pm',
    },
    {
      description: 'timestamps with an explicit IST offset without adding it twice',
      local: undefined,
      occurredAt: '2026-12-03T21:54:00+05:30',
      startedAt: '2026-12-03T21:54:00+05:30',
      dateLabel: '3 Dec 2026',
      timeLabel: '09:54 pm',
    },
    {
      description: 'the saved timestamp in IST when a call start is missing',
      local: undefined,
      occurredAt: '2026-12-03T16:28:00Z',
      startedAt: null,
      dateLabel: '3 Dec 2026',
      timeLabel: '09:58 pm',
    },
  ])('shows $description consistently in the list and drawer', async (testCase) => {
    mockedFetchCallInbox.mockResolvedValueOnce([
      {
        ...inboxRow(1, 'appointment_rescheduled', 'Call timing summary'),
        occurred_at: testCase.occurredAt,
        started_at: testCase.startedAt,
        ...(testCase.local ? { occurred_at_local: testCase.local } : {}),
      },
    ]);
    render(<CallInboxPageContent />);
    const callButton = await screen.findByRole('button', {
      name: `View call details for Patient 1, ${testCase.dateLabel} at ${testCase.timeLabel}`,
    });
    expect(screen.getByText(/Times use Asia\/Kolkata/)).toBeInTheDocument();
    expect(within(callButton).getByText(testCase.dateLabel)).toBeInTheDocument();
    expect(within(callButton).getByText(testCase.timeLabel)).toBeInTheDocument();
    fireEvent.click(callButton);
    const drawer = screen.getByRole('dialog', { name: 'Call details' });
    expect(
      within(drawer).getByText(`${testCase.dateLabel} at ${testCase.timeLabel}`),
    ).toBeInTheDocument();
  });

  it('keeps saved summaries visible with unknown, missing, or formatted outcomes', async () => {
    mockedFetchCallInbox.mockResolvedValueOnce([
      { ...inboxRow(7, 'other', 'Completed post-call summary'), outcome: 'completed' },
      { ...inboxRow(8, 'other', 'Unclassified post-call summary'), outcome: null },
      {
        ...inboxRow(9, 'appointment_booked', 'Formatted booking summary'),
        outcome: ' Appointment Booked ',
      },
    ] as unknown as CallInboxApiRow[]);
    render(<CallInboxPageContent />);
    expect(await screen.findByText('Completed post-call summary')).toBeInTheDocument();
    expect(screen.getByText('Unclassified post-call summary')).toBeInTheDocument();
    expect(screen.getByText('Formatted booking summary')).toBeInTheDocument();
    expect(screen.getAllByText('Other call')).toHaveLength(2);
    expect(screen.getByText('Booked')).toBeInTheDocument();
    expect(screen.queryByText('Inquiry')).not.toBeInTheDocument();
  });

  it('offers an honest Other call filter alongside the existing outcomes', async () => {
    const other = inboxRow(7, 'other', 'Other summary');
    mockedFetchCallInbox.mockImplementation(async (_clinicId, outcomes = []) =>
      [...ROWS, other].filter((row) => outcomes.length === 0 || outcomes.includes(row.outcome)),
    );
    render(<CallInboxPageContent />);
    await screen.findByText('Other summary');
    fireEvent.click(screen.getByRole('button', { name: 'All outcomes' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Other call' }));
    await waitFor(() =>
      expect(mockedFetchCallInbox).toHaveBeenLastCalledWith(
        CLINIC_ID,
        ['other'],
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByText('Other summary')).toBeInTheDocument();
    expect(screen.queryByText('Booked summary')).not.toBeInTheDocument();
  });

  it('refreshes newly recorded calls explicitly and prevents duplicate simultaneous refreshes', async () => {
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');
    let finish!: (rows: CallInboxApiRow[]) => void;
    mockedFetchCallInbox.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const refresh = screen.getByRole('button', { name: 'Refresh calls' });
    act(() => {
      fireEvent.click(refresh);
      fireEvent.click(refresh);
    });
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(2);
    expect(refresh).toBeDisabled();
    await act(async () => finish([...ROWS, inboxRow(7, 'other', 'Newly recorded summary')]));
    expect(screen.getByText('Newly recorded summary')).toBeInTheDocument();
    expect(refresh).toBeEnabled();
  });

  it('refreshes on visible return, coalesces focus and visibility events, and keeps selected details open', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    render(<CallInboxPageContent />);
    fireEvent.click(
      await screen.findByRole('button', { name: /View call details for Patient 1,/ }),
    );
    mockedFetchCallInbox.mockResolvedValueOnce([
      ...ROWS,
      inboxRow(7, 'other', 'New call after focus'),
    ]);
    act(() => {
      fireEvent(window, new Event('focus'));
      fireEvent(document, new Event('visibilitychange'));
    });
    await screen.findByText('New call after focus');
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('dialog', { name: 'Call details' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog', { name: 'Call details' })).getByText('Booked summary'),
    ).toBeInTheDocument();
  });

  it('waits to refresh until a hidden tab is visible', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');
    fireEvent(document, new Event('visibilitychange'));
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    mockedFetchCallInbox.mockResolvedValueOnce([
      ...ROWS,
      inboxRow(7, 'other', 'Visible return summary'),
    ]);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('Visible return summary')).toBeInTheDocument();
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])(
    'keeps the initial loader until setup resolves to complete=%s',
    async (complete) => {
      setupState.status = 'loading';
      setupState.hasData = false;
      let finishCalls!: (rows: CallInboxApiRow[]) => void;
      mockedFetchCallInbox.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishCalls = resolve;
          }),
      );
      const { rerender } = render(<CallInboxPageContent />);
      expect(screen.getByRole('heading', { name: 'Loading calls' })).toBeInTheDocument();
      await act(async () => finishCalls([]));
      expect(useSetupStatus).toHaveBeenLastCalledWith(true);
      expect(screen.getByRole('heading', { name: 'Loading calls' })).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Your next call will appear here' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Get your clinic ready for calls' }),
      ).not.toBeInTheDocument();
      setupState.status = 'ready';
      setupState.hasData = true;
      setupState.data.complete = complete;
      setupState.data.guidanceComplete = complete;
      setupState.data.completedCount = complete ? 4 : 0;
      setupState.data.steps.forEach((step) => {
        step.complete = complete;
      });
      rerender(<CallInboxPageContent />);
      expect(screen.queryByRole('heading', { name: 'Loading calls' })).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', {
          name: complete ? 'Your next call will appear here' : 'Get your clinic ready for calls',
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', {
          name: complete ? 'Get your clinic ready for calls' : 'Your next call will appear here',
        }),
      ).not.toBeInTheDocument();
    },
  );

  it('treats an idle setup check as unresolved instead of showing a configured-clinic welcome', async () => {
    mockedFetchCallInbox.mockResolvedValue([]);
    setupState.status = 'idle';
    setupState.hasData = false;
    render(<CallInboxPageContent />);
    await waitFor(() => expect(useSetupStatus).toHaveBeenLastCalledWith(true));
    expect(screen.getByRole('heading', { name: 'Loading calls' })).toBeInTheDocument();
    expect(screen.queryByText('Your next call will appear here')).not.toBeInTheDocument();
    expect(screen.queryByText('Get your clinic ready for calls')).not.toBeInTheDocument();
  });

  it('guides a newly configured clinic with no recent calls to the next setup step', async () => {
    mockedFetchCallInbox.mockResolvedValue([]);
    setupState.data.complete = false;
    setupState.data.guidanceComplete = false;
    setupState.data.completedCount = 0;
    setupState.data.steps.forEach((step) => {
      step.complete = false;
    });
    render(<CallInboxPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Get your clinic ready for calls' }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link')
        .some((link) => link.getAttribute('href') === '/clinic-setup?section=doctors'),
    ).toBe(true);
    expect(
      screen.queryByText('No calls in the last 30 days match the current filters.'),
    ).not.toBeInTheDocument();
    expect(useSetupStatus).toHaveBeenLastCalledWith(true);
  });

  it.each([false, true])(
    'keeps a complete=%s setup snapshot visible during refresh and retryable errors',
    async (complete) => {
      mockedFetchCallInbox.mockResolvedValue([]);
      setupState.data.complete = complete;
      setupState.data.guidanceComplete = complete;
      setupState.data.completedCount = complete ? 4 : 0;
      setupState.data.steps.forEach((step) => {
        step.complete = complete;
      });
      const { rerender } = render(<CallInboxPageContent />);
      const title = complete
        ? 'Your next call will appear here'
        : 'Get your clinic ready for calls';
      const alternateTitle = complete
        ? 'Get your clinic ready for calls'
        : 'Your next call will appear here';
      await screen.findByRole('heading', { name: title });
      setupState.status = 'loading';
      rerender(<CallInboxPageContent />);
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: alternateTitle })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Loading calls' })).not.toBeInTheDocument();
      setupState.status = 'error';
      rerender(<CallInboxPageContent />);
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t check your clinic setup.');
      fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
      expect(setupState.refresh).toHaveBeenCalledOnce();
      setupState.status = 'loading';
      rerender(<CallInboxPageContent />);
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: alternateTitle })).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('explains what will appear for a configured clinic with an empty inbox', async () => {
    mockedFetchCallInbox.mockResolvedValue([]);
    render(<CallInboxPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Review voice assistant settings' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add clinic answers' })).not.toBeInTheDocument();
    expect(screen.getByText('Post-call summaries')).toBeInTheDocument();
    expect(screen.queryByText('Callback requests')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Call list' })).not.toBeInTheDocument();
  });

  it('uses a neutral state with retry when setup cannot be checked', async () => {
    mockedFetchCallInbox.mockResolvedValue([]);
    setupState.status = 'error';
    setupState.hasData = false;
    const { rerender } = render(<CallInboxPageContent />);
    expect(await screen.findByText('We couldn’t check your clinic setup.')).toBeInTheDocument();
    expect(screen.queryByText('Get your clinic ready for calls')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry setup check' }));
    expect(setupState.refresh).toHaveBeenCalledOnce();
    setupState.status = 'loading';
    rerender(<CallInboxPageContent />);
    expect(screen.getByRole('heading', { name: 'Loading calls' })).toBeInTheDocument();
    expect(screen.queryByText('Your next call will appear here')).not.toBeInTheDocument();
    expect(screen.queryByText('Get your clinic ready for calls')).not.toBeInTheDocument();
    setupState.status = 'ready';
    setupState.hasData = true;
    setupState.data.complete = false;
    setupState.data.guidanceComplete = false;
    rerender(<CallInboxPageContent />);
    expect(
      screen.getByRole('heading', { name: 'Get your clinic ready for calls' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Your next call will appear here')).not.toBeInTheDocument();
  });

  it('keeps failed call loads as errors instead of treating them as a new clinic', async () => {
    mockedFetchCallInbox.mockRejectedValue(new Error('Call inbox unavailable'));
    render(<CallInboxPageContent />);
    expect(await screen.findByText('Could not load calls')).toBeInTheDocument();
    expect(useSetupStatus.mock.calls.some(([enabled]) => enabled)).toBe(false);
    expect(screen.queryByText('Your next call will appear here')).not.toBeInTheDocument();
  });

  it('never paints the previous clinic’s calls while the next clinic is loading', async () => {
    const nextClinicId = '00000000-0000-0000-0000-000000000002';
    const nextClinicFrames: string[] = [];
    const inbox = () => (
      <Profiler
        id="call-inbox"
        onRender={() => {
          if (activeClinicId === nextClinicId) {
            nextClinicFrames.push(document.body.textContent ?? '');
          }
        }}
      >
        <CallInboxPageContent />
      </Profiler>
    );
    const { rerender } = render(inbox());
    await screen.findByText('Booked summary');
    let finishCalls!: (rows: CallInboxApiRow[]) => void;
    mockedFetchCallInbox.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishCalls = resolve;
        }),
    );

    activeClinicId = nextClinicId;
    auth.clinicRole.clinic_id = nextClinicId;
    rerender(inbox());

    expect(screen.getByRole('heading', { name: 'Loading calls' })).toBeInTheDocument();
    expect(screen.queryByText('Booked summary')).not.toBeInTheDocument();
    expect(nextClinicFrames.length).toBeGreaterThan(0);
    expect(nextClinicFrames.every((frame) => !frame.includes('Booked summary'))).toBe(true);
    await act(async () => finishCalls([]));
    expect(
      screen.getByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeInTheDocument();
    expect(nextClinicFrames.every((frame) => !frame.includes('Booked summary'))).toBe(true);
  });

  it('does not classify an empty outcome filter as first use and can clear the filter', async () => {
    mockedFetchCallInbox.mockImplementation(async (_clinic, outcomes = []) =>
      outcomes.length > 0 ? [] : ROWS,
    );
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');
    fireEvent.click(screen.getByRole('button', { name: 'All outcomes' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Emergency' }));
    expect(
      await screen.findByText('No calls in the last 30 days match the current filters.'),
    ).toBeInTheDocument();
    expect(useSetupStatus.mock.calls.some(([enabled]) => enabled)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Clear outcome filters' }));
    expect(await screen.findByText('Booked summary')).toBeInTheDocument();
    expect(screen.queryByText('Your next call will appear here')).not.toBeInTheDocument();
  });
  it('excludes an appointment feed row even when it links to a canonical call ID', async () => {
    const canonicalCallId = '00000000-0000-4000-8000-000000000912';
    const feedRow = {
      ...ROWS[0]!,
      call_id: canonicalCallId,
      source_type: 'appointment_request' as const,
      source_id: '00000000-0000-4000-8000-000000000913',
    };
    mockedFetchCallInbox.mockResolvedValueOnce([feedRow]);
    render(<CallInboxPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /View call details for Patient 1,/ }),
    ).not.toBeInTheDocument();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();
  });

  it('excludes a conversation-message feed item from the Call List', async () => {
    mockedFetchCallInbox.mockResolvedValueOnce([
      { ...ROWS[0]!, call_id: null, source_type: 'conversation_message' },
    ]);
    render(<CallInboxPageContent />);
    expect(
      await screen.findByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /View call details for Patient 1,/ }),
    ).not.toBeInTheDocument();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();
  });

  it('opens call details without an activity request', async () => {
    render(<CallInboxPageContent />);
    fireEvent.click(
      await screen.findByRole('button', { name: /View call details for Patient 1,/ }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Call details' });
    expect(within(dialog).getByText('Booked summary')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
  });

  it('does not impersonate an active clinic admin when the membership is inactive', async () => {
    auth.clinicRole.active = false;
    render(<CallInboxPageContent />);
    fireEvent.click(
      await screen.findByRole('button', { name: /View call details for Patient 1,/ }),
    );
    expect(recordAdminPortalEvent).not.toHaveBeenCalled();
  });

  it('loads call-sourced post-call summaries and shows all six outcomes', async () => {
    render(<CallInboxPageContent />);

    expect(await screen.findByText('Booked summary')).toBeInTheDocument();
    expect(screen.getByText('Cancelled summary')).toBeInTheDocument();
    expect(screen.getByText('Rescheduled summary')).toBeInTheDocument();
    expect(screen.getByText('Inquiry summary')).toBeInTheDocument();
    expect(screen.getByText('Callback summary')).toBeInTheDocument();
    expect(screen.getByText('Emergency summary')).toBeInTheDocument();
    expect(screen.queryByText('5:00')).not.toBeInTheDocument();
    expect(mockedFetchCallInbox).toHaveBeenCalledWith(CLINIC_ID, [], expect.any(AbortSignal));
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Emergency only')).not.toBeInTheDocument();
    expect(screen.queryByText('Callback only')).not.toBeInTheDocument();
    expect(screen.queryByText('Appointment requests only')).not.toBeInTheDocument();
    expect(screen.queryByText('Action needed')).not.toBeInTheDocument();
  });

  it('excludes callback API and other non-call records while retaining call-source callback summaries', async () => {
    const callbackSummary = {
      ...inboxRow(7, 'callback_requested', 'Post-call callback summary'),
      source_type: 'call' as const,
    };
    const callbackApiRow = {
      ...inboxRow(8, 'callback_requested', 'Callback API reason'),
      source_type: 'callback_request' as const,
    };
    const appointmentApiRow = {
      ...inboxRow(9, 'appointment_booked', 'Appointment API reason'),
      source_type: 'appointment_request' as const,
    };
    const blankPostCallSummary = {
      ...inboxRow(10, 'general_inquiry', '   '),
      source_type: 'call' as const,
    };
    mockedFetchCallInbox.mockResolvedValueOnce([
      callbackSummary,
      callbackApiRow,
      appointmentApiRow,
      blankPostCallSummary,
    ]);

    render(<CallInboxPageContent />);

    expect(await screen.findByText('Post-call callback summary')).toBeInTheDocument();
    expect(screen.getByText('Callback')).toBeInTheDocument();
    expect(screen.queryByText('Callback API reason')).not.toBeInTheDocument();
    expect(screen.queryByText('Appointment API reason')).not.toBeInTheDocument();
    expect(screen.queryByText('Patient 10')).not.toBeInTheDocument();
  });

  it('treats a feed containing only callback API records as an empty Call List', async () => {
    mockedFetchCallInbox.mockResolvedValueOnce([
      {
        ...inboxRow(11, 'callback_requested', 'Callback API only'),
        source_type: 'callback_request',
      },
    ]);

    render(<CallInboxPageContent />);

    expect(
      await screen.findByRole('heading', { name: 'Your next call will appear here' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Callback API only')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Call list' })).not.toBeInTheDocument();
  });

  it('shows the existing call details when no transcript is available', async () => {
    render(<CallInboxPageContent />);

    fireEvent.click(await screen.findByText('Booked summary'));

    expect(screen.getByText('Call details')).toBeInTheDocument();
    expect(screen.queryByText('Action needed')).not.toBeInTheDocument();
    expect(screen.queryByText('Confirm')).not.toBeInTheDocument();
    expect(screen.queryByText('Linked appointment')).not.toBeInTheDocument();
    expect(screen.getByText('Appointment date and time')).toBeInTheDocument();
    expect(screen.getByText('15 Oct 2026 at 9:30 AM')).toBeInTheDocument();
    expect(screen.queryByText('Recording')).not.toBeInTheDocument();
    expect(screen.queryByText('Transcript')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Recording unavailable (expired or not available)'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Transcript unavailable (expired or not available)'),
    ).not.toBeInTheDocument();
    expect(fetchCallTranscript).not.toHaveBeenCalled();
  });

  it('loads the selected call transcript beside its original summary', async () => {
    const call = { ...ROWS[0]!, transcript_available: true };
    mockedFetchCallInbox.mockResolvedValue([call, ROWS[1]!]);
    vi.mocked(fetchCallTranscript).mockResolvedValue([
      { id: 'line-1', speaker: 'assistant', transcript_text: 'How can I help?' },
      { id: 'line-2', speaker: 'patient', transcript_text: 'I would like an appointment.' },
    ]);

    render(<CallInboxPageContent />);
    const openCall = await screen.findByText('Booked summary');
    expect(fetchCallTranscript).not.toHaveBeenCalled();
    fireEvent.click(openCall);
    const details = screen.getByRole('dialog', { name: 'Call details' });
    expect(within(details).getByText('Booked summary')).toBeInTheDocument();
    const transcript = within(details).getByRole('region', { name: 'Transcript' });
    expect(await within(transcript).findByText('How can I help?')).toBeInTheDocument();
    expect(within(transcript).getAllByRole('listitem').map((turn) => turn.textContent)).toEqual([
      'AI agentHow can I help?',
      'CallerI would like an appointment.',
    ]);
    expect(fetchCallTranscript).toHaveBeenCalledOnce();
    expect(fetchCallTranscript).toHaveBeenCalledWith(CLINIC_ID, call.call_id, expect.any(AbortSignal));

    fireEvent.click(within(details).getByRole('button', { name: 'Close call details' }));
    fireEvent.click(screen.getByText('Cancelled summary'));
    expect(screen.queryByText('How can I help?')).not.toBeInTheDocument();
    expect(fetchCallTranscript).toHaveBeenCalledOnce();
  });

  it('opens lower calls in a viewport panel and restores focus without scrolling on close', async () => {
    const { container } = render(<CallInboxPageContent />);
    const callButton = await screen.findByRole('button', {
      name: /View call details for Patient 6,/,
    });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const previousOverflow = document.body.style.overflow;
    callButton.focus();
    fireEvent.click(callButton);

    const panel = screen.getByRole('dialog', { name: 'Call details' });
    expect(panel).toHaveAttribute('aria-modal', 'true');
    expect(container.contains(panel)).toBe(false);
    expect(panel.parentElement).toHaveClass('fixed', 'inset-0');
    expect(within(panel).getByText('Patient 6')).toBeInTheDocument();
    expect(within(panel).getByText('Emergency summary')).toBeInTheDocument();
    const close = within(panel).getByRole('button', { name: 'Close call details' });
    expect(close).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(close, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe(previousOverflow);
    expect(callButton).toHaveFocus();
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it('closes with the button or backdrop, reopens another call, and cleans up on navigation', async () => {
    const previousOverflow = document.body.style.overflow;
    const { unmount } = render(<CallInboxPageContent />);
    const first = await screen.findByRole('button', { name: /View call details for Patient 1,/ });
    fireEvent.click(first);
    fireEvent.mouseDown(screen.getByRole('heading', { name: 'Patient information' }));
    expect(screen.getByRole('dialog', { name: 'Call details' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close call details' }));
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View call details for Patient 2,/ }));
    let panel = screen.getByRole('dialog', { name: 'Call details' });
    expect(within(panel).getByText('Cancelled summary')).toBeInTheDocument();
    expect(within(panel).queryByText('Booked summary')).not.toBeInTheDocument();
    fireEvent.mouseDown(panel.parentElement!);
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();

    fireEvent.click(first);
    panel = screen.getByRole('dialog', { name: 'Call details' });
    expect(within(panel).getByText('Booked summary')).toBeInTheDocument();
    unmount();
    expect(screen.queryByRole('dialog', { name: 'Call details' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe(previousOverflow);
  });

  it('supports checkbox multi-selection with OR semantics and All outcomes reset', async () => {
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');

    fireEvent.click(screen.getByRole('button', { name: 'All outcomes' }));
    expect(screen.getByRole('dialog', { name: 'Filter by outcomes' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Cancelled Appointment' }));
    expect(
      await screen.findByRole('button', { name: 'Cancelled Appointment' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Cancelled summary')).toBeInTheDocument();
    expect(screen.queryByText('Booked summary')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Appointment Rescheduled' }));
    expect(await screen.findByRole('button', { name: '2 outcomes selected' })).toBeInTheDocument();
    expect(await screen.findByText('Cancelled summary')).toBeInTheDocument();
    expect(await screen.findByText('Rescheduled summary')).toBeInTheDocument();
    expect(screen.queryByText('Inquiry summary')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'All outcomes' }));
    await waitFor(() => {
      expect(screen.getByText('Booked summary')).toBeInTheDocument();
      expect(screen.getByText('Inquiry summary')).toBeInTheDocument();
    });
  });

  it('debounces rapid outcome selections into one final filtered request', async () => {
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');

    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'All outcomes' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cancelled Appointment' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Appointment Rescheduled' }));

    // The existing rows are filtered immediately while the server request is
    // delayed long enough to collapse a rapid multi-selection into one fetch.
    expect(screen.getByText('Cancelled summary')).toBeInTheDocument();
    expect(screen.getByText('Rescheduled summary')).toBeInTheDocument();
    expect(screen.queryByText('Booked summary')).not.toBeInTheDocument();
    expect(mockedFetchCallInbox).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(mockedFetchCallInbox).toHaveBeenCalledTimes(2));
    expect(mockedFetchCallInbox).toHaveBeenLastCalledWith(
      CLINIC_ID,
      ['appointment_cancelled', 'appointment_rescheduled'],
      expect.any(AbortSignal),
    );
  });

  it('closes the outcome menu with Escape', async () => {
    render(<CallInboxPageContent />);
    await screen.findByText('Booked summary');

    const trigger = screen.getByRole('button', { name: 'All outcomes' });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: 'Filter by outcomes' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
