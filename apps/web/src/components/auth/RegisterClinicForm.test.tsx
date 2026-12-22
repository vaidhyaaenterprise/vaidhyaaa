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

async function fillVerifiedRegistrationForm(phone = '9876543210') {
  fill('Hospital / Clinic Name', 'Vaidhyaa Health Centre');
  fill('Hospital Phone Number', phone);
  fill('Hospital Address', '1 Clinic Street');
  fill('City', 'Chennai');
  fill('State', 'Tamil Nadu');
  fill('ZIP / Postal Code', '600001');
  fill('Full Name', 'Clinic Admin');
  fill('Email', 'admin@example.test');
  fill('WhatsApp Number', phone);
  fill('Password', 'secret123');
  fill('Confirm Password', 'secret123');

  fireEvent.click(screen.getByRole('button', { name: 'Send Code' }));
  await waitFor(() => expect(sendVerificationCode).toHaveBeenCalledWith('admin@example.test'));
  fireEvent.change(await screen.findByPlaceholderText('6-digit code'), {
    target: { value: '123456' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(verifyEmail).toHaveBeenCalledWith('admin@example.test', '123456'));
  expect(await screen.findByRole('button', { name: 'Verified' })).toBeDisabled();
}

describe('RegisterClinicForm phone number validation', () => {
  it.each(['Hospital Phone Number', 'WhatsApp Number'])(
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

  it('requires a valid clinic name, address length, and phone numbers', async () => {
    render(<RegisterClinicForm onRegistered={vi.fn()} />);
    await fillVerifiedRegistrationForm('987654321');

    const submit = screen.getByRole('button', { name: 'Register clinic' });
    expect(submit).toBeDisabled();

    fill('Hospital Phone Number', '9876543210');
    expect(submit).toBeDisabled();

    fill('WhatsApp Number', '9876543210');
    expect(submit).toBeEnabled();

    fill('Hospital / Clinic Name', 'Vaidhyaa HoSpItAl');
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText('Hospital / Clinic Name')).toHaveAccessibleDescription(
      'Remove "clinic" or "hospital" from the name.',
    );

    fill('Hospital / Clinic Name', 'Vaidhyaa Health Centre');
    expect(submit).toBeEnabled();

    const addressInput = screen.getByLabelText('Hospital Address');
    expect(addressInput).toHaveAttribute('maxlength', '200');
    expect(addressInput).toHaveAccessibleDescription('Up to 200 characters.');
    fill('Hospital Address', 'a'.repeat(201));
    expect(submit).toBeDisabled();
    fill('Hospital Address', 'a'.repeat(200));
    expect(submit).toBeEnabled();
  });

  it('shows a duplicate WhatsApp number beside the field and accepts a corrected number', async () => {
    const message = 'This WhatsApp number is already registered. Enter a different number.';
    vi.mocked(registerClinicAdmin).mockRejectedValueOnce(
      new ApiRequestError({ code: 'CONFLICT', message, details: { field: 'admin_phone' } }),
    );
    render(<RegisterClinicForm onRegistered={vi.fn()} />);
    await fillVerifiedRegistrationForm();

    const number = screen.getByLabelText('WhatsApp Number');
    const submit = screen.getByRole('button', { name: 'Register clinic' });
    fireEvent.click(submit);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(number).toHaveAccessibleDescription(message);
    expect(number).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();

    fill('WhatsApp Number', '9000000001');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    expect(await screen.findByText('Clinic registered!')).toBeInTheDocument();
    expect(registerClinicAdmin).toHaveBeenLastCalledWith(
      expect.objectContaining({ admin_phone: '9000000001', admin_email: 'admin@example.test' }),
    );
    expect(verifyEmail).toHaveBeenCalledTimes(1);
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
