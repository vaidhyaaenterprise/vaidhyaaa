import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  registerClinicAdmin,
  resendVerificationCode,
  sendVerificationCode,
  verifyEmail,
} from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';
import { RegisterClinicForm } from './RegisterClinicForm';

vi.mock('@/lib/api/auth', () => ({
  registerClinicAdmin: vi.fn(),
  resendVerificationCode: vi.fn(),
  sendVerificationCode: vi.fn(),
  verifyEmail: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(registerClinicAdmin).mockResolvedValue({
    email: 'admin@example.test',
    clinic_unique_number: 1003,
  });
  vi.mocked(resendVerificationCode).mockResolvedValue({ ok: true });
  vi.mocked(sendVerificationCode).mockResolvedValue({ ok: true });
  vi.mocked(verifyEmail).mockResolvedValue({ ok: true });
});

afterEach(cleanup);

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('RegisterClinicForm phone number validation', () => {
  it.each(['Hospital Phone Number', 'Mobile Number'])(
    '%s accepts digits only and never allows more than ten digits',
    (label) => {
      render(<RegisterClinicForm onRegistered={vi.fn()} />);
      const input = screen.getByLabelText(label);

      expect(input).toHaveAttribute('type', 'text');
      expect(input).toHaveAttribute('inputmode', 'numeric');
      expect(input).toHaveAttribute('minlength', '10');
      expect(input).toHaveAttribute('maxlength', '10');
      expect(input).toBeRequired();

      fireEvent.change(input, { target: { value: '98ab123' } });
      expect(input).toHaveValue('');

      fireEvent.change(input, { target: { value: '98765432101' } });
      expect(input).toHaveValue('');

      fireEvent.change(input, { target: { value: '9876543210' } });
      expect(input).toHaveValue('9876543210');
      expect(input).toHaveAttribute('aria-invalid', 'false');
    },
  );

  it('requires an allowed clinic name and two ten-digit phone numbers', async () => {
    render(<RegisterClinicForm onRegistered={vi.fn()} />);

    fill('Hospital / Clinic Name', 'Vaidhyaa Health Centre');
    fill('Hospital Phone Number', '987654321');
    fill('Hospital Address', '1 Clinic Street');
    fill('City', 'Chennai');
    fill('State', 'Tamil Nadu');
    fill('ZIP / Postal Code', '600001');
    fill('Full Name', 'Clinic Admin');
    fill('Email', 'admin@example.test');
    fill('Mobile Number', '987654321');
    fill('Password', 'secret123');
    fill('Confirm Password', 'secret123');

    fireEvent.click(screen.getByRole('button', { name: 'Send Code' }));
    await waitFor(() => expect(sendVerificationCode).toHaveBeenCalledWith('admin@example.test'));
    fireEvent.change(screen.getByPlaceholderText('6-digit code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(verifyEmail).toHaveBeenCalledWith('admin@example.test', '123456'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Verified' })).toBeDisabled());

    const submit = screen.getByRole('button', { name: 'Register clinic' });
    expect(submit).toBeDisabled();

    fill('Hospital Phone Number', '9876543210');
    expect(submit).toBeDisabled();

    fill('Mobile Number', '9876543210');
    expect(submit).toBeEnabled();

    fill('Hospital / Clinic Name', 'Vaidhyaa HoSpItAl');
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText('Hospital / Clinic Name')).toHaveAccessibleDescription(
      'Remove "clinic" or "hospital" from the name.',
    );

    fill('Hospital / Clinic Name', 'Vaidhyaa Health Centre');
    expect(submit).toBeEnabled();
  });
});

describe('RegisterClinicForm email verification', () => {
  it('shows the duplicate-email response beside the email field when no code is sent', async () => {
    vi.mocked(sendVerificationCode).mockRejectedValueOnce(
      new ApiRequestError({
        code: 'VALIDATION_ERROR',
        message: 'Email is already registered.',
      }),
    );
    render(<RegisterClinicForm onRegistered={vi.fn()} />);

    const email = screen.getByLabelText('Email');
    fireEvent.change(email, { target: { value: 'registered@example.test' } });
    const sendCode = screen.getByRole('button', { name: 'Send Code' });
    fireEvent.click(sendCode);

    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent('Email is already registered.');
    expect(error).toHaveAttribute('id', 'reg-admin-email-error');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAttribute('aria-describedby', 'reg-admin-email-error');
    expect(screen.queryByPlaceholderText('6-digit code')).not.toBeInTheDocument();
    expect(sendCode).toBeEnabled();

    fireEvent.change(email, { target: { value: 'new@example.test' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(email).not.toHaveAttribute('aria-describedby');
  });
});
