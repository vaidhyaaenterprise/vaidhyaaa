import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UserManagement } from '@/components/pages/clinic-setup/UserManagement';
import { CLINIC_DOCTOR_DETAILS_UPDATED_EVENT } from '@/components/pages/clinic-setup/clinicSetupEvents';
import { fetchDoctors } from '@/lib/api/clinic-clinical';
import {
  createClinicUserLogin,
  deleteClinicUserLogin,
  disableClinicUser,
  enableClinicUser,
  fetchClinicUsers,
  updateClinicUserLogin,
  type ClinicUserRow,
} from '@/lib/api/clinic-users';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const ADMIN_USER_ID = '00000000-0000-0000-0000-000000000101';
const ADMIN_MEMBERSHIP_ID = '00000000-0000-0000-0000-000000000111';
const DOCTOR_USER_ID = '00000000-0000-0000-0000-000000000102';
const DOCTOR_MEMBERSHIP_ID = '00000000-0000-0000-0000-000000000112';
const DOCTOR_ID = '00000000-0000-0000-0000-000000000201';
const UNLINKED_DOCTOR_ID = '00000000-0000-0000-0000-000000000202';
const NEW_DOCTOR_ID = '00000000-0000-0000-0000-000000000203';
const NEW_DOCTOR_USER_ID = '00000000-0000-0000-0000-000000000104';
const NEW_DOCTOR_MEMBERSHIP_ID = '00000000-0000-0000-0000-000000000114';
const NEW_ADMIN_USER_ID = '00000000-0000-0000-0000-000000000105';
const NEW_ADMIN_MEMBERSHIP_ID = '00000000-0000-0000-0000-000000000115';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({
    effectiveRole: 'admin',
    me: {
      user: { id: ADMIN_USER_ID },
      clinics: [],
    },
  }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => CLINIC_ID,
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  fetchDoctors: vi.fn(),
}));

vi.mock('@/lib/api/clinic-users', () => ({
  createClinicUserLogin: vi.fn(),
  deleteClinicUserLogin: vi.fn(),
  disableClinicUser: vi.fn(),
  enableClinicUser: vi.fn(),
  fetchClinicUsers: vi.fn(),
  updateClinicUserLogin: vi.fn(),
}));

const mockedFetchDoctors = vi.mocked(fetchDoctors);
const mockedFetchClinicUsers = vi.mocked(fetchClinicUsers);
const mockedCreateClinicUserLogin = vi.mocked(createClinicUserLogin);
const mockedUpdateClinicUserLogin = vi.mocked(updateClinicUserLogin);
const mockedDeleteClinicUserLogin = vi.mocked(deleteClinicUserLogin);
const mockedDisableClinicUser = vi.mocked(disableClinicUser);
const mockedEnableClinicUser = vi.mocked(enableClinicUser);

function clinicUsersResponse(): { clinic_login_number: string; users: ClinicUserRow[] } {
  return {
    clinic_login_number: '1003',
    users: [
      {
        id: ADMIN_MEMBERSHIP_ID,
        clinic_id: CLINIC_ID,
        user_id: ADMIN_USER_ID,
        role: 'clinic_admin' as const,
        doctor_id: null,
        notification_phone: null,
        active: true,
        user: {
          id: ADMIN_USER_ID,
          name: 'Merp Admin',
          email: 'merp@example.com',
          phone: null,
          username: 'merp.1003',
          active: true,
        },
      },
      {
        id: DOCTOR_MEMBERSHIP_ID,
        clinic_id: CLINIC_ID,
        user_id: DOCTOR_USER_ID,
        role: 'doctor' as const,
        doctor_id: DOCTOR_ID,
        notification_phone: '8778758463',
        active: true,
        doctor: {
          qualification: 'MD',
          service_name: 'General Consultation',
        },
        user: {
          id: DOCTOR_USER_ID,
          name: 'Dr Existing',
          email: null,
          phone: '9999999999',
          username: 'existing.1003',
          active: true,
        },
      },
    ],
  };
}

function clinicUsersWithDoctorLoginResponse({
  doctorId = UNLINKED_DOCTOR_ID,
  name = 'Dr Priya Kumar',
  username = 'priya.login.1003',
}: {
  doctorId?: string;
  name?: string;
  username?: string;
} = {}) {
  const response = clinicUsersResponse();
  return {
    ...response,
    users: [
      ...response.users,
      {
        id: NEW_DOCTOR_MEMBERSHIP_ID,
        clinic_id: CLINIC_ID,
        user_id: NEW_DOCTOR_USER_ID,
        role: 'doctor' as const,
        doctor_id: doctorId,
        notification_phone: '9876543210',
        active: true,
        user: {
          id: NEW_DOCTOR_USER_ID,
          name,
          email: null,
          phone: null,
          username,
          active: true,
        },
      },
    ],
  };
}

function clinicUsersWithAdminLoginResponse() {
  const response = clinicUsersResponse();
  return {
    ...response,
    users: [
      ...response.users,
      {
        id: NEW_ADMIN_MEMBERSHIP_ID,
        clinic_id: CLINIC_ID,
        user_id: NEW_ADMIN_USER_ID,
        role: 'clinic_admin' as const,
        doctor_id: null,
        notification_phone: null,
        active: true,
        user: {
          id: NEW_ADMIN_USER_ID,
          name: 'Front Desk Admin',
          email: null,
          phone: null,
          username: 'front.desk.admin.1003',
          active: true,
        },
      },
    ],
  };
}

beforeEach(() => {
  mockedFetchClinicUsers.mockReset().mockImplementation(async () => clinicUsersResponse());
  mockedFetchDoctors.mockReset().mockResolvedValue([
    {
      id: DOCTOR_ID,
      name: 'Dr Existing',
      qualification: 'MD',
      user_id: DOCTOR_USER_ID,
      active: true,
    },
    {
      id: UNLINKED_DOCTOR_ID,
      name: 'Dr Priya Kumar',
      qualification: 'MBBS',
      user_id: null,
      active: true,
    },
  ]);
  mockedCreateClinicUserLogin.mockReset().mockResolvedValue({
    notification_phone: '9876543210',
    user: {
      id: 'new-user',
      name: 'Dr Priya Kumar',
      username: 'priya.login.1003',
      active: true,
    },
    membership: {},
  });
  mockedUpdateClinicUserLogin.mockReset().mockResolvedValue({
    notification_phone: '8778758463',
    user: {
      id: DOCTOR_USER_ID,
      name: 'Dr Existing',
      username: 'updated.1003',
      active: true,
    },
    membership: {},
  });
  mockedDeleteClinicUserLogin.mockReset().mockResolvedValue({
    revoked: true,
    clinic_user_id: DOCTOR_MEMBERSHIP_ID,
    credentials_revoked: true,
  });
  mockedDisableClinicUser.mockReset().mockResolvedValue({ membership: {} });
  mockedEnableClinicUser.mockReset().mockResolvedValue({ membership: {} });
});

afterEach(() => cleanup());

describe('UserManagement', () => {
  it('lists existing doctor and admin logins in the management card', async () => {
    render(<UserManagement />);

    expect(await screen.findByText('Merp Admin')).toBeInTheDocument();
    expect(screen.getByText('Dr. Existing')).toBeInTheDocument();
    expect(screen.getByText('merp.1003')).toBeInTheDocument();
    expect(screen.getByText('existing.1003')).toBeInTheDocument();
    expect(screen.getByText('MD')).toBeInTheDocument();
    expect(screen.getByText('General Consultation')).toBeInTheDocument();
    expect(screen.getByText('#1003')).toBeInTheDocument();
    expect(mockedFetchClinicUsers).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal));
    expect(mockedFetchDoctors).toHaveBeenCalledWith(CLINIC_ID, expect.any(AbortSignal));
  });

  it('refreshes qualification and service when doctor setup changes', async () => {
    const updatedResponse = clinicUsersResponse();
    const doctorUser = updatedResponse.users.find((user) => user.role === 'doctor');
    if (!doctorUser) {
      throw new Error('Expected the clinic user fixture to include a doctor.');
    }
    doctorUser.doctor = {
      qualification: 'DM Cardiology',
      service_name: 'Cardiology Consultation',
    };
    mockedFetchClinicUsers
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValue(updatedResponse);

    render(<UserManagement />);
    expect(await screen.findByText('MD')).toBeInTheDocument();
    expect(screen.getByText('General Consultation')).toBeInTheDocument();

    window.dispatchEvent(
      new CustomEvent(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, {
        detail: { clinicId: CLINIC_ID },
      }),
    );

    expect(await screen.findByText('DM Cardiology')).toBeInTheDocument();
    expect(screen.getByText('Cardiology Consultation')).toBeInTheDocument();
  });

  it('refreshes and provisions a newly added doctor using the authoritative doctor id', async () => {
    mockedFetchClinicUsers
      .mockReset()
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValue(
        clinicUsersWithDoctorLoginResponse({
          doctorId: NEW_DOCTOR_ID,
          name: 'Dr Newly Added',
          username: 'newly.added.1003',
        }),
      );
    mockedFetchDoctors
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: DOCTOR_ID,
          name: 'Dr Existing',
          qualification: 'MD',
          user_id: DOCTOR_USER_ID,
          active: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: DOCTOR_ID,
          name: 'Dr Existing',
          qualification: 'MD',
          user_id: DOCTOR_USER_ID,
          active: true,
        },
        {
          id: NEW_DOCTOR_ID,
          name: 'Dr Newly Added',
          qualification: 'MBBS',
          user_id: null,
          active: true,
        },
      ])
      .mockResolvedValue([
        {
          id: DOCTOR_ID,
          name: 'Dr Existing',
          qualification: 'MD',
          user_id: DOCTOR_USER_ID,
          active: true,
        },
        {
          id: NEW_DOCTOR_ID,
          name: 'Dr Newly Added',
          qualification: 'MBBS',
          user_id: NEW_DOCTOR_USER_ID,
          active: true,
        },
      ]);
    mockedCreateClinicUserLogin.mockResolvedValueOnce({
      notification_phone: '9876543210',
      user: {
        id: NEW_DOCTOR_USER_ID,
        name: 'Dr Newly Added',
        username: 'newly.added.1003',
        active: true,
      },
      membership: {},
    });

    render(<UserManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add login' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    expect(mockedFetchClinicUsers).toHaveBeenCalledTimes(2);
    expect(mockedFetchDoctors).toHaveBeenCalledTimes(2);

    const doctorSelect = within(dialog).getByLabelText('Doctor');
    expect(within(doctorSelect).getByRole('option', { name: 'Dr. Newly Added' })).toHaveAttribute(
      'value',
      NEW_DOCTOR_ID,
    );
    expect(within(doctorSelect).queryByRole('option', { name: 'Dr. Existing' })).toBeNull();

    fireEvent.change(doctorSelect, { target: { value: NEW_DOCTOR_ID } });
    fireEvent.change(within(dialog).getByLabelText('Username'), {
      target: { value: 'Newly Added' },
    });
    fireEvent.change(within(dialog).getByLabelText('Doctor WhatsApp number'), {
      target: { value: '9876543210' },
    });
    fireEvent.change(within(dialog).getByLabelText('Password'), {
      target: { value: 'secure123' },
    });
    fireEvent.change(within(dialog).getByLabelText('Confirm password'), {
      target: { value: 'secure123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create login' }));

    await waitFor(() => {
      expect(mockedCreateClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, {
        role: 'doctor',
        login_name: 'newly.added',
        password: 'secure123',
        doctor_id: NEW_DOCTOR_ID,
        phone: '9876543210',
      });
    });
    expect(
      await screen.findByRole('dialog', { name: 'Login created successfully' }),
    ).toHaveTextContent('newly.added.1003');
    expect(
      screen.getByRole('button', { name: 'Edit credentials for newly.added.1003' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add login' }));
    const reopenedDialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    expect(
      within(within(reopenedDialog).getByLabelText('Doctor')).queryByRole('option', {
        name: 'Dr Newly Added',
      }),
    ).toBeNull();
  });

  it('keeps Add login recoverable when the authoritative refresh fails', async () => {
    mockedFetchDoctors
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: DOCTOR_ID,
          name: 'Dr Existing',
          qualification: 'MD',
          user_id: DOCTOR_USER_ID,
          active: true,
        },
      ])
      .mockRejectedValueOnce(new Error('Doctor directory unavailable'))
      .mockResolvedValue([
        {
          id: NEW_DOCTOR_ID,
          name: 'Dr Newly Added',
          qualification: 'MBBS',
          user_id: null,
          active: true,
        },
      ]);

    render(<UserManagement />);
    const addLogin = await screen.findByRole('button', { name: 'Add login' });
    fireEvent.click(addLogin);

    expect(await screen.findByRole('alert')).toHaveTextContent('Doctor directory unavailable');
    expect(screen.queryByRole('dialog', { name: 'Add a new login' })).not.toBeInTheDocument();
    expect(addLogin).toBeEnabled();
    expect(addLogin).toHaveTextContent('Add login');

    fireEvent.click(addLogin);
    const dialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    expect(within(dialog).getByRole('option', { name: 'Dr. Newly Added' })).toBeInTheDocument();
  });

  it('lets the admin cancel a pending pause without changing clinic access', async () => {
    render(<UserManagement />);
    const pauseAccess = await screen.findByRole('button', {
      name: 'Pause access for existing.1003',
    });
    pauseAccess.focus();
    fireEvent.click(pauseAccess);

    const confirmation = screen.getByRole('alertdialog', { name: 'Pause access?' });
    const cancel = within(confirmation).getByRole('button', { name: 'Cancel' });
    expect(confirmation).toHaveTextContent('existing.1003');
    expect(cancel).toHaveFocus();
    expect(mockedDisableClinicUser).not.toHaveBeenCalled();

    fireEvent.click(cancel);
    expect(screen.queryByRole('alertdialog', { name: 'Pause access?' })).not.toBeInTheDocument();
    expect(mockedDisableClinicUser).not.toHaveBeenCalled();
    expect(pauseAccess).toHaveFocus();
  });

  it('pauses access after confirmation and blocks Add login while the update is pending', async () => {
    let resolveDisable!: (value: { membership: unknown }) => void;
    const disableRequest = new Promise<{ membership: unknown }>((resolve) => {
      resolveDisable = resolve;
    });
    mockedDisableClinicUser.mockReturnValueOnce(disableRequest);

    render(<UserManagement />);
    const addLogin = await screen.findByRole('button', { name: 'Add login' });
    fireEvent.click(screen.getByRole('button', { name: 'Pause access for existing.1003' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Pause access?' });
    expect(mockedDisableClinicUser).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Pause access' }));
    expect(mockedDisableClinicUser).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_MEMBERSHIP_ID);
    expect(mockedDisableClinicUser).toHaveBeenCalledTimes(1);
    expect(within(confirmation).getByRole('button', { name: 'Pausing…' })).toBeDisabled();

    await waitFor(() => expect(addLogin).toBeDisabled());
    fireEvent.click(addLogin);
    expect(screen.queryByRole('dialog', { name: 'Add a new login' })).not.toBeInTheDocument();

    await act(async () => {
      resolveDisable({ membership: {} });
      await disableRequest;
    });
    await waitFor(() => expect(addLogin).toBeEnabled());
    expect(screen.queryByRole('alertdialog', { name: 'Pause access?' })).not.toBeInTheDocument();

    fireEvent.click(addLogin);
    expect(await screen.findByRole('dialog', { name: 'Add a new login' })).toBeInTheDocument();
  });

  it('shows a failed pause inside the confirmation and allows a retry', async () => {
    mockedDisableClinicUser.mockRejectedValueOnce(new Error('Unable to pause access'));
    render(<UserManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pause access for existing.1003' }));

    const confirmation = screen.getByRole('alertdialog', { name: 'Pause access?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Pause access' }));
    expect(await within(confirmation).findByRole('alert')).toHaveTextContent('Unable to pause access');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Pause access' }));

    await waitFor(() => expect(confirmation).not.toBeInTheDocument());
    expect(mockedDisableClinicUser).toHaveBeenCalledTimes(2);
  });

  it('prevents row access changes while Add login is refreshing', async () => {
    let resolveDoctorRefresh!: (value: Awaited<ReturnType<typeof fetchDoctors>>) => void;
    const doctorRefresh = new Promise<Awaited<ReturnType<typeof fetchDoctors>>>((resolve) => {
      resolveDoctorRefresh = resolve;
    });
    mockedFetchDoctors.mockReset().mockResolvedValueOnce([
      {
        id: DOCTOR_ID,
        name: 'Dr Existing',
        qualification: 'MD',
        user_id: DOCTOR_USER_ID,
        active: true,
      },
      {
        id: UNLINKED_DOCTOR_ID,
        name: 'Dr Priya Kumar',
        qualification: 'MBBS',
        user_id: null,
        active: true,
      },
    ]);
    mockedFetchDoctors.mockReturnValueOnce(doctorRefresh);

    render(<UserManagement />);
    const addLogin = await screen.findByRole('button', { name: 'Add login' });
    const pauseAccess = screen.getByRole('button', { name: 'Pause access for existing.1003' });
    const editCredentials = screen.getByRole('button', {
      name: 'Edit credentials for existing.1003',
    });
    const deleteLogin = screen.getByRole('button', { name: 'Delete login for existing.1003' });
    fireEvent.click(addLogin);

    await waitFor(() => expect(addLogin).toHaveTextContent('Refreshing…'));
    expect(addLogin).toBeDisabled();
    expect(pauseAccess).toBeDisabled();
    expect(editCredentials).toBeDisabled();
    expect(deleteLogin).toBeDisabled();
    fireEvent.click(pauseAccess);
    expect(mockedDisableClinicUser).not.toHaveBeenCalled();

    await act(async () => {
      resolveDoctorRefresh([
        {
          id: UNLINKED_DOCTOR_ID,
          name: 'Dr Priya Kumar',
          qualification: 'MBBS',
          user_id: null,
          active: true,
        },
      ]);
      await doctorRefresh;
    });

    expect(await screen.findByRole('dialog', { name: 'Add a new login' })).toBeInTheDocument();
  });

  it('creates a doctor login with an editable prefix, locked clinic suffix, and confirmation', async () => {
    mockedFetchClinicUsers
      .mockReset()
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValue(clinicUsersWithDoctorLoginResponse());

    render(<UserManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add login' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    expect(within(dialog).getByRole('button', { name: 'Doctor' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.change(within(dialog).getByLabelText('Doctor'), {
      target: { value: UNLINKED_DOCTOR_ID },
    });
    expect(within(dialog).getByLabelText('Username')).toHaveValue('dr.priya.kumar');
    expect(within(dialog).getByText('.1003')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Doctor WhatsApp number'), {
      target: { value: '9876543210' },
    });

    fireEvent.change(within(dialog).getByLabelText('Username'), {
      target: { value: 'Priya Login' },
    });
    fireEvent.change(within(dialog).getByLabelText('Password'), {
      target: { value: 'secure123' },
    });
    fireEvent.change(within(dialog).getByLabelText('Confirm password'), {
      target: { value: 'secure123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create login' }));

    await waitFor(() => {
      expect(mockedCreateClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, {
        role: 'doctor',
        login_name: 'priya.login',
        password: 'secure123',
        doctor_id: UNLINKED_DOCTOR_ID,
        phone: '9876543210',
      });
    });
    expect(
      await screen.findByRole('dialog', { name: 'Login created successfully' }),
    ).toHaveTextContent('priya.login.1003');
    expect(screen.getByRole('dialog')).toHaveTextContent('secure123');
    expect(screen.getByRole('dialog')).toHaveTextContent('choose a new password on first sign-in');
    expect(
      screen.getByRole('button', { name: 'Edit credentials for priya.login.1003' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add login' }));
    const reopenedDialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    expect(
      within(within(reopenedDialog).getByLabelText('Doctor')).queryByRole('option', {
        name: 'Dr Priya Kumar',
      }),
    ).toBeNull();
  });

  it('creates a clinic-admin login without a doctor association', async () => {
    mockedFetchClinicUsers
      .mockReset()
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValueOnce(clinicUsersResponse())
      .mockResolvedValue(clinicUsersWithAdminLoginResponse());
    mockedCreateClinicUserLogin.mockResolvedValueOnce({
      notification_phone: null,
      user: {
        id: NEW_ADMIN_USER_ID,
        name: 'Front Desk Admin',
        username: 'front.desk.admin.1003',
        active: true,
      },
      membership: {},
    });

    render(<UserManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add login' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clinic admin' }));
    expect(within(dialog).queryByLabelText('Doctor WhatsApp number')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Username'), {
      target: { value: 'Front Desk Admin' },
    });
    fireEvent.change(within(dialog).getByLabelText('Password'), {
      target: { value: 'secure123' },
    });
    fireEvent.change(within(dialog).getByLabelText('Confirm password'), {
      target: { value: 'secure123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create login' }));

    await waitFor(() => {
      expect(mockedCreateClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, {
        role: 'clinic_admin',
        login_name: 'front.desk.admin',
        password: 'secure123',
      });
    });
    expect(
      await screen.findByRole('dialog', { name: 'Login created successfully' }),
    ).toHaveTextContent('front.desk.admin.1003');
    expect(
      screen.getByRole('button', { name: 'Edit credentials for front.desk.admin.1003' }),
    ).toBeInTheDocument();
  });

  it('traps dialog focus and restores it to Add login when closed', async () => {
    render(<UserManagement />);
    const addButton = await screen.findByRole('button', { name: 'Add login' });
    addButton.focus();
    fireEvent.click(addButton);

    const dialog = await screen.findByRole('dialog', { name: 'Add a new login' });
    // The dialog opens after a reference-data refresh. Wait for its focus effect,
    // which also installs the keyboard trap, before simulating keyboard navigation.
    await waitFor(() => expect(within(dialog).getByLabelText('Username')).toHaveFocus());
    const closeButton = within(dialog).getByRole('button', { name: 'Close login dialog' });
    const cancelButton = within(dialog).getByRole('button', { name: 'Cancel' });

    cancelButton.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addButton).toHaveFocus();
  });

  it('edits only changed credential fields and keeps the clinic suffix server-controlled', async () => {
    render(<UserManagement />);
    await screen.findByText('Dr. Existing');
    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials for existing.1003' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit login credentials' });
    const usernameInput = within(dialog).getByLabelText('Username');
    expect(usernameInput).toHaveValue('existing');
    expect(within(dialog).getByText('.1003')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Doctor WhatsApp number')).toHaveValue('8778758463');

    fireEvent.change(usernameInput, { target: { value: 'Doctor Updated' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(mockedUpdateClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_MEMBERSHIP_ID, {
        login_name: 'doctor.updated',
      });
    });
  });

  it('requires a 10-digit doctor mobile number and allows updating it independently', async () => {
    render(<UserManagement />);
    await screen.findByText('Dr. Existing');
    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials for existing.1003' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit login credentials' });
    const phoneInput = within(dialog).getByLabelText('Doctor WhatsApp number');
    fireEvent.change(phoneInput, { target: { value: '12345' } });
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.submit(phoneInput.closest('form')!);
    expect(within(dialog).getByText('Enter a valid 10-digit WhatsApp number.')).toBeVisible();

    fireEvent.change(phoneInput, { target: { value: '9988776655' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(mockedUpdateClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_MEMBERSHIP_ID, {
        phone: '9988776655',
      });
    });
  });

  it('requires confirmation before revoking a doctor login', async () => {
    render(<UserManagement />);
    await screen.findByText('Dr. Existing');
    fireEvent.click(screen.getByRole('button', { name: 'Delete login for existing.1003' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Delete this login?' });
    expect(dialog).toHaveTextContent('doctor profile, appointments, and clinical history');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete login' }));

    await waitFor(() => {
      expect(mockedDeleteClinicUserLogin).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_MEMBERSHIP_ID);
    });
  });
});
