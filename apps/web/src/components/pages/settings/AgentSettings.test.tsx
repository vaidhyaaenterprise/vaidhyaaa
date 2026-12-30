import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentSettings } from './AgentSettings';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

afterEach(cleanup);

const assignedAgent = {
  agentPhoneNumber: '+918064264948',
  agentNumberRequired: false,
  agentNumberRequestedAt: null,
};

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('AgentSettings', () => {
  it('allows pausing an existing agent without a staff contact field', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(undefined);
    render(
      <AgentSettings
        planName="Basic"
        settings={{
          ...assignedAgent,
          agentEnabled: true,
          bookingMode: 'pending_confirmation',
          language: 'english',
          bookingRulesConfirmed: true,
        }}
        onUpdateSettings={onUpdateSettings}
        onRequestNumber={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(onUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentEnabled: false }),
      ),
    );
  });

  it('locks the draft during a save and waits for the backend before leaving the form', async () => {
    const save = deferred();
    const onUpdateSettings = vi.fn().mockReturnValue(save.promise);
    render(
      <AgentSettings
        planName="Basic"
        settings={{
          ...assignedAgent,
          agentEnabled: false,
          bookingMode: 'pending_confirmation',
          language: 'ta_tanglish',
          bookingRulesConfirmed: true,
        }}
        onUpdateSettings={onUpdateSettings}
        onRequestNumber={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    const saveButton = screen.getByRole('button', { name: 'Save' });
    act(() => {
      fireEvent.click(saveButton);
      fireEvent.click(saveButton);
    });
    expect(onUpdateSettings).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Enable voice agent' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Booking mode' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Agent language' })).toBeDisabled();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
    await act(async () => {
      save.resolve();
      await save.promise;
    });
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    // Status remains controlled by the acknowledged parent snapshot.
    expect(screen.getByText('Inactive')).toBeInTheDocument();
  });

  it.each([false, true])(
    'keeps the edited values and previous saved status after a failed toggle from %s',
    async (enabled) => {
      const save = deferred();
      const onUpdateSettings = vi.fn().mockReturnValue(save.promise);
      render(
        <AgentSettings
          planName="Basic"
          settings={{
            ...assignedAgent,
            agentEnabled: enabled,
            bookingMode: 'pending_confirmation',
            language: 'ta_tanglish',
            bookingRulesConfirmed: true,
          }}
          onUpdateSettings={onUpdateSettings}
          onRequestNumber={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
      fireEvent.change(screen.getByRole('combobox', { name: 'Agent language' }), {
        target: { value: 'english' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await act(async () => {
        save.reject(
          new Error(
            'The voice agent change could not be confirmed. Please check its status before retrying.',
          ),
        );
        await save.promise.catch(() => undefined);
      });
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The voice agent change could not be confirmed.',
      );
      expect(screen.getByRole('checkbox', { name: 'Enable voice agent' })).toHaveProperty(
        'checked',
        !enabled,
      );
      expect(screen.getByRole('combobox', { name: 'Agent language' })).toHaveValue('english');
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByText(enabled ? 'Active' : 'Inactive')).toBeInTheDocument();
      expect(screen.getByText('Tanglish')).toBeInTheDocument();
    },
  );

  it('edits language and booking mode without exposing staff contact or answering controls', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(undefined);

    render(
      <AgentSettings
        planName="Basic"
        settings={{
          ...assignedAgent,
          agentEnabled: false,
          bookingMode: 'pending_confirmation',
          language: 'ta_tanglish',
          bookingRulesConfirmed: true,
        }}
        onUpdateSettings={onUpdateSettings}
        onRequestNumber={vi.fn()}
      />,
    );

    expect(screen.queryByText('Answering mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Fallback phone')).not.toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(screen.queryByText('Answering mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Rings before overflow')).not.toBeInTheDocument();
    expect(screen.queryByText(/Fallback phone/)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Staff contact number' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('+91 98765 43210')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Booking mode' }), {
      target: { value: 'auto_confirm' },
    });
    const languageSelect = screen.getByRole('combobox', { name: 'Agent language' });
    expect(languageSelect).toHaveValue('ta_tanglish');
    fireEvent.change(languageSelect, { target: { value: 'english' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(onUpdateSettings).toHaveBeenCalledWith({
        ...assignedAgent,
        agentEnabled: true,
        bookingMode: 'auto_confirm',
        language: 'english',
        bookingRulesConfirmed: true,
      });
    });
  });
});
