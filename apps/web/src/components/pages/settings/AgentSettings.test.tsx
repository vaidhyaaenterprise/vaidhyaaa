import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentSettings } from './AgentSettings';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

afterEach(cleanup);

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
  it('allows pausing an existing agent without forcing an unrelated legacy contact correction', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(undefined);
    render(
      <AgentSettings
        settings={{
          agentEnabled: true,
          fallbackPhone: 'old-invalid-number',
          bookingMode: 'pending_confirmation',
          language: 'english',
          onboardingComplete: true,
        }}
        onUpdateSettings={onUpdateSettings}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enable voice agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(onUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentEnabled: false, fallbackPhone: 'old-invalid-number' }),
      ),
    );
  });

  it('locks the draft during a save and waits for the backend before leaving the form', async () => {
    const save = deferred();
    const onUpdateSettings = vi.fn().mockReturnValue(save.promise);
    render(
      <AgentSettings
        settings={{
          agentEnabled: false,
          bookingMode: 'pending_confirmation',
          language: 'ta_tanglish',
          onboardingComplete: true,
        }}
        onUpdateSettings={onUpdateSettings}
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
    expect(screen.getByRole('textbox', { name: 'Staff contact number' })).toBeDisabled();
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
          settings={{
            agentEnabled: enabled,
            bookingMode: 'pending_confirmation',
            language: 'ta_tanglish',
            onboardingComplete: true,
          }}
          onUpdateSettings={onUpdateSettings}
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

  it('edits the language and required staff contact without exposing answering modes', async () => {
    const onUpdateSettings = vi.fn().mockResolvedValue(undefined);

    render(
      <AgentSettings
        settings={{
          agentEnabled: false,
          bookingMode: 'pending_confirmation',
          language: 'ta_tanglish',
          onboardingComplete: true,
        }}
        onUpdateSettings={onUpdateSettings}
      />,
    );

    expect(screen.queryByText('Answering mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Fallback phone')).not.toBeInTheDocument();
    expect(screen.getByText('Tanglish')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(screen.queryByText('Answering mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Rings before overflow')).not.toBeInTheDocument();
    expect(screen.queryByText(/Fallback phone/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Staff contact number' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Staff contact number' }), {
      target: { value: '+919876543210' },
    });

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
        agentEnabled: true,
        bookingMode: 'auto_confirm',
        language: 'english',
        onboardingComplete: true,
        fallbackPhone: '+919876543210',
      });
    });
  });

  it('keeps an invalid staff contact in the form instead of starting activation', async () => {
    const onUpdateSettings = vi.fn();
    render(
      <AgentSettings
        settings={{
          agentEnabled: false,
          bookingMode: 'pending_confirmation',
          language: 'english',
          onboardingComplete: true,
        }}
        onUpdateSettings={onUpdateSettings}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Staff contact number' }), {
      target: { value: '123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid staff contact number.');
    expect(onUpdateSettings).not.toHaveBeenCalled();
  });
});
