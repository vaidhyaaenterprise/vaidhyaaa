import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VerifyWhatsAppPhone } from './VerifyWhatsAppPhone';
import { ApiRequestError } from '@/lib/api/client';
import {
  requestPhoneVerification,
  verifyPhoneVerification,
} from '@/lib/api/notification-preferences';

vi.mock('@/lib/api/notification-preferences', () => ({
  requestPhoneVerification: vi.fn(),
  verifyPhoneVerification: vi.fn(),
}));

const requestCode = vi.mocked(requestPhoneVerification);
const verifyCode = vi.mocked(verifyPhoneVerification);
const ORIGINAL = '+919876543210';
const REPLACEMENT = '+919876543211';
const challenge = { challenge_id: 'challenge-1', expires_at: '2026-12-03T08:05:00Z' };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function submit() {
  fireEvent.submit(screen.getByRole('form', { name: 'Update notification number' }));
}

async function changeNumber() {
  fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
    target: { value: REPLACEMENT },
  });
  submit();
  await screen.findByRole('textbox', { name: 'Verification code' });
}

beforeEach(() => {
  requestCode.mockReset().mockResolvedValue(challenge);
  verifyCode.mockReset().mockResolvedValue({ verified: true, phone: REPLACEMENT });
});
afterEach(cleanup);

describe('VerifyWhatsAppPhone', () => {
  it('shows the saved notification number and opens editing only on request', () => {
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={vi.fn()} />);
    expect(screen.getByText('Notification number')).toBeInTheDocument();
    expect(screen.getByText(ORIGINAL)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/app updates/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    expect(screen.getByRole('textbox', { name: 'WhatsApp number' })).toHaveValue(ORIGINAL);
    expect(requestCode).not.toHaveBeenCalled();
  });

  it('lets an account without a number add one using the verification form', async () => {
    render(<VerifyWhatsAppPhone phone={null} onVerified={vi.fn()} />);
    expect(screen.getByText('No number added')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add number' }));
    expect(screen.getByRole('button', { name: 'Send verification code' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: ` ${REPLACEMENT} ` },
    });
    submit();
    await screen.findByRole('textbox', { name: 'Verification code' });
    expect(requestCode).toHaveBeenCalledWith(REPLACEMENT);
    expect(screen.getByRole('button', { name: 'Verify and save' })).toBeDisabled();
    expect(screen.getByRole('status')).not.toHaveTextContent('10 minutes');
  });

  it.each(['87787584612345', '987654321', '9876x543211'])(
    'rejects invalid input %s before requesting a code',
    (number) => {
      render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
      const input = screen.getByRole('textbox', { name: 'WhatsApp number' });
      fireEvent.change(input, { target: { value: number } });

      expect(input).toHaveValue(number);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAccessibleDescription(/with 10 digits/);
      expect(screen.getByRole('button', { name: 'Send verification code' })).toBeDisabled();
      submit();
      expect(requestCode).not.toHaveBeenCalled();
    },
  );

  it.each(['9876543211', '+91 98765-43211'])(
    'verifies and saves after correcting the number to %s',
    async (number) => {
      const onVerified = vi.fn();
      render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
      fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
      const input = screen.getByRole('textbox', { name: 'WhatsApp number' });
      fireEvent.change(input, { target: { value: '87787584612345' } });
      fireEvent.change(input, { target: { value: number } });

      expect(input).not.toHaveAttribute('aria-invalid');
      const send = screen.getByRole('button', { name: 'Send verification code' });
      expect(send).toBeEnabled();
      fireEvent.click(send);
      const code = await screen.findByRole('textbox', { name: 'Verification code' });
      expect(requestCode).toHaveBeenCalledOnce();
      expect(requestCode).toHaveBeenCalledWith(number);
      fireEvent.change(code, { target: { value: '123456' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
      expect(
        await screen.findByText('Your WhatsApp number was verified and saved.'),
      ).toBeInTheDocument();
      expect(onVerified).toHaveBeenCalledWith(REPLACEMENT);
    },
  );

  it('cancels editing and restores the saved number without making a request', () => {
    const onVerified = vi.fn();
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: REPLACEMENT },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.getByText(ORIGINAL)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    expect(screen.getByRole('textbox', { name: 'WhatsApp number' })).toHaveValue(ORIGINAL);
    expect(onVerified).not.toHaveBeenCalled();
    expect(requestCode).not.toHaveBeenCalled();
  });

  it('blocks duplicate code requests and disables editing while the request is pending', async () => {
    const pending = deferred<typeof challenge>();
    requestCode.mockReturnValueOnce(pending.promise);
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    act(() => {
      submit();
      submit();
    });
    expect(requestCode).toHaveBeenCalledOnce();
    expect(screen.getByRole('textbox', { name: 'WhatsApp number' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await act(async () => {
      pending.resolve(challenge);
      await pending.promise;
    });
    expect(screen.getByRole('textbox', { name: 'Verification code' })).toBeInTheDocument();
  });

  it('only saves the replacement after successful OTP verification and supports form submission', async () => {
    const pending = deferred<{ verified: true; phone: string }>();
    verifyCode.mockReturnValueOnce(pending.promise);
    const onVerified = vi.fn();
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '12a3456' },
    });
    expect(screen.getByRole('textbox', { name: 'Verification code' })).toHaveValue('123456');
    act(() => {
      submit();
      submit();
    });
    expect(verifyCode).toHaveBeenCalledOnce();
    expect(verifyCode).toHaveBeenCalledWith('challenge-1', '123456');
    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByText(ORIGINAL)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verifying…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Resend code' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await act(async () => {
      pending.resolve({ verified: true, phone: REPLACEMENT });
      await pending.promise;
    });
    expect(onVerified).toHaveBeenCalledOnce();
    expect(onVerified).toHaveBeenCalledWith(REPLACEMENT);
    expect(screen.getByText(REPLACEMENT)).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('verified and saved');
  });

  it('keeps the saved number and form when the verification code is rejected', async () => {
    verifyCode.mockRejectedValueOnce(
      new ApiRequestError({ code: 'VALIDATION_ERROR', message: 'The code is invalid or expired.' }),
    );
    const onVerified = vi.fn();
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '123456' },
    });
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('The code is invalid or expired.');
    expect(screen.getByText(ORIGINAL)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify and save' })).toBeEnabled();
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('allows retry after a failed code request without claiming that a code was sent', async () => {
    requestCode.mockRejectedValueOnce(new Error('Network failed'));
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not send a verification code.',
    );
    expect(screen.queryByRole('textbox', { name: 'Verification code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send verification code' })).toBeEnabled();
  });

  it('invalidates the challenge and code after editing the requested number', async () => {
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={vi.fn()} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '123456' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: '+919876543212' },
    });
    expect(screen.queryByRole('textbox', { name: 'Verification code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify and save' })).not.toBeInTheDocument();
    submit();
    await screen.findByRole('textbox', { name: 'Verification code' });
    expect(requestCode).toHaveBeenLastCalledWith('+919876543212');
    expect(screen.getByRole('textbox', { name: 'Verification code' })).toHaveValue('');
    expect(verifyCode).not.toHaveBeenCalled();
  });

  it('uses a fresh challenge after resending and clears a previously entered code', async () => {
    const onVerified = vi.fn();
    render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '123456' },
    });
    requestCode.mockResolvedValueOnce({ ...challenge, challenge_id: 'challenge-2' });
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    await screen.findByText(`Enter the verification code sent to ${REPLACEMENT}.`);
    expect(screen.getByRole('textbox', { name: 'Verification code' })).toHaveValue('');
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '654321' },
    });
    submit();
    await screen.findByText('Your WhatsApp number was verified and saved.');
    expect(verifyCode).toHaveBeenCalledWith('challenge-2', '654321');
    expect(onVerified).toHaveBeenCalledWith(REPLACEMENT);
  });

  it('ignores verification completing after the component unmounts', async () => {
    const pending = deferred<{ verified: true; phone: string }>();
    const onVerified = vi.fn();
    verifyCode.mockReturnValueOnce(pending.promise);
    const view = render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '123456' },
    });
    submit();
    view.unmount();
    await act(async () => {
      pending.resolve({ verified: true, phone: REPLACEMENT });
      await pending.promise;
    });
    expect(onVerified).not.toHaveBeenCalled();
  });

  it('clears an old verification operation when the saved phone changes externally', async () => {
    const pending = deferred<{ verified: true; phone: string }>();
    const onVerified = vi.fn();
    verifyCode.mockReturnValueOnce(pending.promise);
    const view = render(<VerifyWhatsAppPhone phone={ORIGINAL} onVerified={onVerified} />);
    await changeNumber();
    fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), {
      target: { value: '123456' },
    });
    submit();
    view.rerender(<VerifyWhatsAppPhone phone="+919876543299" onVerified={onVerified} />);
    await act(async () => {
      pending.resolve({ verified: true, phone: REPLACEMENT });
      await pending.promise;
    });
    expect(screen.getByText('+919876543299')).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Your WhatsApp number was verified and saved.'),
    ).not.toBeInTheDocument();
    expect(onVerified).not.toHaveBeenCalled();
  });
});
