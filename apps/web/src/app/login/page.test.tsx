import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoginPage from './page';

import {
  changeDoctorTemporaryPassword,
  forgotPassword,
  loginWithUsernamePassword,
  requestDoctorPasswordReset,
  resetDoctorPassword,
  verifyDoctorPasswordResetCode,
} from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  establishSession: vi.fn(),
  status: 'unauthenticated',
  effectiveRole: 'admin',
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks }));
vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    status: mocks.status,
    effectiveRole: mocks.effectiveRole,
    establishSession: mocks.establishSession,
  }),
}));
vi.mock('@/components/auth/RegisterClinicForm', () => ({
  RegisterClinicForm: () => <form aria-label="Register your clinic" />,
}));
vi.mock('@/lib/api/auth', () => ({
  changeDoctorTemporaryPassword: vi.fn(),
  forgotPassword: vi.fn(),
  loginWithUsernamePassword: vi.fn(),
  requestDoctorPasswordReset: vi.fn(),
  resendPasswordResetCode: vi.fn(),
  resetDoctorPassword: vi.fn(),
  resetPassword: vi.fn(),
  verifyDoctorPasswordResetCode: vi.fn(),
  verifyPasswordResetCode: vi.fn(),
}));

const admin = {
  clinic_id: '00000000-0000-4000-8000-000000000301',
  role: 'clinic_admin' as const,
  doctor_id: null,
  active: true,
};
const doctor = {
  ...admin,
  role: 'doctor' as const,
  doctor_id: '00000000-0000-4000-8000-000000000401',
};
const user = {
  id: '00000000-0000-4000-8000-000000000101',
  name: 'Shared Login',
  email: 'shared@example.test',
  phone: null,
  platform_role: null,
  active: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.status = 'unauthenticated';
  mocks.effectiveRole = 'admin';
  window.history.replaceState({}, '', '/login');
  vi.mocked(loginWithUsernamePassword).mockResolvedValue({
    session_id: 'test-session',
    user,
    clinics: [admin, doctor],
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function enterCredentials(submitWith: 'button' | 'form' = 'button') {
  fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: user.email } });
  fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'test-password' } });
  if (submitWith === 'form') {
    // Browsers submit this same form when Enter is pressed in either credential field.
    fireEvent.submit(screen.getByRole('form', { name: 'Sign in' }));
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  }
}

describe('role-specific sign-in', () => {
  it('opens the sign-in form with a link back to the public landing page', () => {
    render(<LoginPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('opens the existing registration form from the landing page registration URL', () => {
    window.history.replaceState({}, '', '/login?mode=register');
    render(<LoginPage />);

    expect(screen.getByRole('form', { name: 'Register your clinic' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register clinic' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it.each([
    ['doctor', 'button'],
    ['clinic_admin', 'button'],
    ['doctor', 'form'],
    ['clinic_admin', 'form'],
  ] as const)(
    'sends the selected %s role using %s submission and hydrates only the matching membership',
    async (role, submitWith) => {
      render(<LoginPage />);
      fireEvent.click(
        screen.getByRole('button', {
          name: role === 'doctor' ? 'Doctor' : 'Clinic Admin',
        }),
      );
      enterCredentials(submitWith);

      await waitFor(() =>
        expect(mocks.establishSession).toHaveBeenCalledWith({
          user,
          session_id: 'test-session',
          session_clinic: { clinic_id: admin.clinic_id, role },
          clinics: [role === 'doctor' ? doctor : admin],
        }),
      );
      expect(loginWithUsernamePassword).toHaveBeenCalledWith(user.email, 'test-password', role);
      expect(sessionStorage.length).toBe(0);
      expect(localStorage.length).toBe(0);
      expect(mocks.replace).toHaveBeenCalledWith(role === 'doctor' ? '/doctor' : '/');
    },
  );

  it('returns a doctor to the requested doctor Settings page after sign in', async () => {
    window.history.replaceState({}, '', '/login?next=%2Fdoctor%2Fsettings');
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Doctor' }));
    enterCredentials();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/doctor/settings'));
  });

  it('sends a clinic admin home instead of entering a requested doctor page', async () => {
    window.history.replaceState({}, '', '/login?next=%2Fdoctor%2Fsettings');
    render(<LoginPage />);
    enterCredentials();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/'));
  });

  it.each(['https://example.com', '//example.com', '/\\example.com'])(
    'rejects the unsafe return destination %s',
    async (next) => {
      window.history.replaceState({}, '', `/login?${new URLSearchParams({ next })}`);
      render(<LoginPage />);
      fireEvent.click(screen.getByRole('button', { name: 'Doctor' }));
      enterCredentials();
      await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/doctor'));
    },
  );

  it('restores a safe deep link for an already authenticated doctor', async () => {
    mocks.status = 'authenticated';
    mocks.effectiveRole = 'doctor';
    window.history.replaceState({}, '', '/login?next=%2Fdoctor%2Fanalytics');
    render(<LoginPage />);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/doctor/analytics'));
  });

  it('does not establish an admin session if doctor login returns only admin access', async () => {
    vi.mocked(loginWithUsernamePassword).mockResolvedValue({
      session_id: 'admin-session',
      user,
      clinics: [admin],
    });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Doctor' }));
    enterCredentials();

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('no active doctor access'),
    );
    expect(mocks.establishSession).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('asks a doctor to replace the temporary password before establishing a session', async () => {
    vi.mocked(loginWithUsernamePassword).mockRejectedValueOnce(
      new ApiRequestError({
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Set a new password to finish signing in.',
      }),
    );
    vi.mocked(changeDoctorTemporaryPassword).mockResolvedValue({
      session_id: 'changed-session',
      user,
      clinics: [doctor],
    });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Doctor' }));
    enterCredentials();

    expect(await screen.findByRole('heading', { name: 'Set your new password' })).toBeVisible();
    expect(mocks.establishSession).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Set password and sign in' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'private-password' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'private-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set password and sign in' }));

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/doctor'));
    expect(changeDoctorTemporaryPassword).toHaveBeenCalledWith(
      user.email,
      'test-password',
      'private-password',
      'private-password',
    );
    expect(mocks.establishSession).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: 'changed-session',
        clinics: [doctor],
      }),
    );
  });

  it('lets a doctor request a WhatsApp code by username, verify it, and reset the password', async () => {
    vi.mocked(requestDoctorPasswordReset).mockResolvedValue({
      challenge_id: 'doctor-reset-challenge',
    });
    vi.mocked(verifyDoctorPasswordResetCode).mockResolvedValue({ ok: true });
    vi.mocked(resetDoctorPassword).mockResolvedValue({ ok: true });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Doctor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    fireEvent.change(screen.getByLabelText('Username or email'), {
      target: { value: 'doctor.kumar.1000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send WhatsApp code' }));

    const codeInput = await screen.findByLabelText('Verification Code');
    expect(requestDoctorPasswordReset).toHaveBeenCalledWith('doctor.kumar.1000');
    expect(forgotPassword).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Resend Code available/ })).toBeDisabled();
    fireEvent.change(codeInput, { target: { value: '482913' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));

    const passwordInput = await screen.findByLabelText('New Password');
    expect(verifyDoctorPasswordResetCode).toHaveBeenCalledWith('doctor-reset-challenge', '482913');
    fireEvent.change(passwordInput, { target: { value: 'recovered-password' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), {
      target: { value: 'recovered-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));

    expect(await screen.findByRole('heading', { name: 'Password reset complete' })).toBeVisible();
    expect(resetDoctorPassword).toHaveBeenCalledWith(
      'doctor-reset-challenge',
      '482913',
      'recovered-password',
      'recovered-password',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to Login' }));
    expect(screen.getByRole('button', { name: 'Doctor' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('continues to send an email recovery code for clinic admins', async () => {
    vi.mocked(forgotPassword).mockResolvedValue({ ok: true });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: user.email } });
    fireEvent.click(screen.getByRole('button', { name: 'Send Code' }));
    expect(await screen.findByLabelText('Verification Code')).toBeVisible();
    expect(forgotPassword).toHaveBeenCalledWith(user.email);
    expect(requestDoctorPasswordReset).not.toHaveBeenCalled();
  });
});
