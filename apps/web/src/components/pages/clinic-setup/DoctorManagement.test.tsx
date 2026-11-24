import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DoctorManagement } from '@/components/pages/clinic-setup/DoctorManagement';
import {
  createDoctor,
  createDoctorService,
  createService,
  deleteDoctor,
  fetchDoctorServices,
  fetchDoctors,
  fetchServices,
  patchDoctor,
  patchDoctorService,
  patchService,
} from '@/lib/api/clinic-clinical';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const DOCTOR_ID = '00000000-0000-0000-0000-000000000201';
const GENERAL_SERVICE_ID = '00000000-0000-0000-0000-000000000301';
const DERMATOLOGY_SERVICE_ID = '00000000-0000-0000-0000-000000000302';
const MAPPING_ID = '00000000-0000-0000-0000-000000000401';

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: 'admin' }),
}));

vi.mock('@/hooks/useActiveClinicId', () => ({
  useActiveClinicId: () => CLINIC_ID,
}));

vi.mock('@/lib/api/clinic-clinical', () => ({
  createDoctor: vi.fn(),
  createDoctorService: vi.fn(),
  createService: vi.fn(),
  deleteDoctor: vi.fn(),
  fetchDoctorServices: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchServices: vi.fn(),
  patchDoctor: vi.fn(),
  patchDoctorService: vi.fn(),
  patchService: vi.fn(),
}));

const mockedCreateDoctor = vi.mocked(createDoctor);
const mockedCreateDoctorService = vi.mocked(createDoctorService);
const mockedCreateService = vi.mocked(createService);
const mockedDeleteDoctor = vi.mocked(deleteDoctor);
const mockedFetchDoctorServices = vi.mocked(fetchDoctorServices);
const mockedFetchDoctors = vi.mocked(fetchDoctors);
const mockedFetchServices = vi.mocked(fetchServices);
const mockedPatchDoctor = vi.mocked(patchDoctor);
const mockedPatchDoctorService = vi.mocked(patchDoctorService);
const mockedPatchService = vi.mocked(patchService);

const predefinedLabels = [
  'Orthopaedic Consultation',
  'Paediatric Consultation',
  'General Consultation',
  'Dermatology Consultation',
  'ENT Consultation',
  'Dental Consultation',
  'Cardiology Consultation',
  'Ophthalmology Consultation',
  'Gynaecology Consultation',
  'Neurology Consultation',
  'Gastroenterology Consultation',
];

beforeEach(() => {
  mockedFetchDoctors.mockReset().mockResolvedValue([
    {
      id: DOCTOR_ID,
      name: 'Dr. Merp',
      qualification: 'MD',
      user_id: null,
      active: true,
    },
  ]);
  mockedFetchServices.mockReset().mockResolvedValue([
    {
      id: GENERAL_SERVICE_ID,
      service_key: 'general_consultation',
      service_name: 'General Consultation',
      active: true,
    },
  ]);
  mockedFetchDoctorServices.mockReset().mockResolvedValue([
    {
      id: MAPPING_ID,
      doctor_id: DOCTOR_ID,
      clinic_service_id: GENERAL_SERVICE_ID,
      consultation_fee_amount: '500.00',
      active: true,
    },
  ]);
  mockedCreateDoctor.mockReset().mockResolvedValue({
    id: '00000000-0000-0000-0000-000000000202',
    name: 'Dr. New',
    qualification: 'MD',
    user_id: null,
    active: true,
  });
  mockedCreateService.mockReset().mockResolvedValue({
    id: DERMATOLOGY_SERVICE_ID,
    service_key: 'dermatology_consultation',
    service_name: 'Dermatology Consultation',
    active: true,
  });
  mockedCreateDoctorService.mockReset().mockResolvedValue({
    id: '00000000-0000-0000-0000-000000000402',
    doctor_id: DOCTOR_ID,
    clinic_service_id: DERMATOLOGY_SERVICE_ID,
    consultation_fee_amount: '500.00',
    active: true,
  });
  mockedDeleteDoctor.mockReset().mockResolvedValue(undefined);
  mockedPatchDoctor.mockReset().mockResolvedValue({
    id: DOCTOR_ID,
    name: 'Dr. Merp',
    qualification: 'MD',
    user_id: null,
    active: true,
  });
  mockedPatchDoctorService.mockReset().mockResolvedValue({
    id: MAPPING_ID,
    doctor_id: DOCTOR_ID,
    clinic_service_id: GENERAL_SERVICE_ID,
    consultation_fee_amount: '500.00',
    active: false,
  });
  mockedPatchService.mockReset().mockResolvedValue({
    id: GENERAL_SERVICE_ID,
    service_key: 'general_consultation',
    service_name: 'General Consultation',
    active: true,
  });
});

afterEach(() => {
  cleanup();
});

describe('DoctorManagement predefined services', () => {
  it('formats raw names for display without changing saved names, and explains the name input', async () => {
    mockedFetchDoctors.mockResolvedValue([
      { id: DOCTOR_ID, name: 'Merp', qualification: 'MD', user_id: null, active: true },
    ]);
    render(<DoctorManagement />);
    expect(await screen.findByText('Dr. Merp')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('textbox', { name: 'Doctor name' })).toHaveValue('Merp');
    expect(
      screen.getByText('Enter the name without the Dr. prefix. It is added automatically.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument());
    expect(mockedPatchDoctor).not.toHaveBeenCalled();
  });

  it('rejects a prefix without a doctor name before sending any changes', async () => {
    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Doctor name' }), {
      target: { value: 'Dr.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Doctor name cannot be empty.')).toBeInTheDocument();
    expect(mockedPatchDoctor).not.toHaveBeenCalled();
    expect(mockedCreateDoctor).not.toHaveBeenCalled();
    expect(mockedCreateDoctorService).not.toHaveBeenCalled();
  });

  it('keeps a cleared fee blank, validates it, and saves a fresh numeric fee', async () => {
    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const fee = screen.getByRole('textbox', { name: 'Fee for Dr. Merp' });
    fireEvent.change(fee, { target: { value: '' } });
    expect(fee).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Enter a valid consultation fee for Dr. Merp.'),
    ).toBeInTheDocument();
    expect(mockedPatchDoctorService).not.toHaveBeenCalled();
    expect(mockedPatchService).not.toHaveBeenCalled();
    fireEvent.change(fee, { target: { value: '750' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockedPatchDoctorService).toHaveBeenCalledWith(
        CLINIC_ID,
        MAPPING_ID,
        expect.objectContaining({ consultation_fee_amount: 750 }),
      ),
    );
  });

  it('uses the full setup-grid width while the doctor editor is open', async () => {
    render(<DoctorManagement />);

    const card = await screen.findByTestId('doctor-management-card');
    expect(card).not.toHaveClass('col-span-full');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(card).toHaveClass('col-span-full');
    expect(card).not.toHaveClass('xl:col-span-2');
  });

  it('shows the service with each doctor and removes the separate Services section', async () => {
    render(<DoctorManagement />);

    expect(await screen.findByText('Dr. Merp')).toBeInTheDocument();
    expect(screen.getByText('Service: General Consultation')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Services' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add service' })).not.toBeInTheDocument();
  });

  it('offers exactly the predefined readable values in the doctor service dropdown', async () => {
    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));

    const serviceSelect = screen.getByRole('combobox', { name: 'Service for Dr. Merp' });
    const options = within(serviceSelect).getAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual([
      'Select service',
      ...predefinedLabels,
    ]);
    expect(options.every((option) => !option.textContent?.includes('_'))).toBe(true);
    expect(screen.queryByPlaceholderText('Service name')).not.toBeInTheDocument();
  });

  it('persists an updated doctor qualification', async () => {
    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));

    fireEvent.change(screen.getByLabelText('Qualification for Dr. Merp'), {
      target: { value: 'DM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedPatchDoctor).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_ID, {
        name: 'Merp',
        qualification: 'DM',
      });
    });
  });

  it('creates a selected missing service with its exact key and name before mapping a doctor', async () => {
    mockedFetchDoctors.mockReset().mockResolvedValue([]);
    mockedFetchServices.mockReset().mockResolvedValue([]);
    mockedFetchDoctorServices.mockReset().mockResolvedValue([]);

    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add doctor' }));

    fireEvent.change(screen.getByLabelText('Doctor name'), { target: { value: 'Dr. New' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Service for Dr. New' }), {
      target: { value: 'dermatology_consultation' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Fee for Dr. New' }), {
      target: { value: '750' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedCreateService).toHaveBeenCalledWith(CLINIC_ID, {
        service_key: 'dermatology_consultation',
        service_name: 'Dermatology Consultation',
        active: true,
      });
    });
    expect(mockedCreateDoctor).toHaveBeenCalledWith(CLINIC_ID, { name: 'New' });
    expect(mockedCreateDoctorService).toHaveBeenCalledWith(CLINIC_ID, {
      doctor_id: '00000000-0000-0000-0000-000000000202',
      clinic_service_id: DERMATOLOGY_SERVICE_ID,
      consultation_fee_amount: 750,
      active: true,
    });
  });

  it('creates one clinic service when two doctors select the same missing predefined key', async () => {
    mockedFetchDoctors.mockReset().mockResolvedValue([]);
    mockedFetchServices.mockReset().mockResolvedValue([]);
    mockedFetchDoctorServices.mockReset().mockResolvedValue([]);
    mockedCreateDoctor
      .mockReset()
      .mockResolvedValueOnce({
        id: '00000000-0000-0000-0000-000000000202',
        name: 'Dr. One',
        qualification: null,
        user_id: null,
        active: true,
      })
      .mockResolvedValueOnce({
        id: '00000000-0000-0000-0000-000000000203',
        name: 'Dr. Two',
        qualification: null,
        user_id: null,
        active: true,
      });

    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add doctor' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add doctor' }));

    const nameInputs = screen.getAllByLabelText('Doctor name');
    fireEvent.change(nameInputs[0]!, { target: { value: 'Dr. One' } });
    fireEvent.change(nameInputs[1]!, { target: { value: 'Dr. Two' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Service for Dr. One' }), {
      target: { value: 'dermatology_consultation' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Service for Dr. Two' }), {
      target: { value: 'dermatology_consultation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedCreateDoctorService).toHaveBeenCalledTimes(2);
    });
    expect(mockedCreateService).toHaveBeenCalledTimes(1);
    expect(mockedCreateService).toHaveBeenCalledWith(CLINIC_ID, {
      service_key: 'dermatology_consultation',
      service_name: 'Dermatology Consultation',
      active: true,
    });
  });

  it('reuses an existing service key and disables the doctor previous active mapping', async () => {
    mockedFetchServices.mockReset().mockResolvedValue([
      {
        id: GENERAL_SERVICE_ID,
        service_key: 'general_consultation',
        service_name: 'General Consultation',
        active: true,
      },
      {
        id: DERMATOLOGY_SERVICE_ID,
        service_key: 'dermatology_consultation',
        service_name: 'Dermatology Consultation',
        active: true,
      },
    ]);

    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Service for Dr. Merp' }), {
      target: { value: 'dermatology_consultation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedCreateDoctorService).toHaveBeenCalledWith(CLINIC_ID, {
        doctor_id: DOCTOR_ID,
        clinic_service_id: DERMATOLOGY_SERVICE_ID,
        consultation_fee_amount: 500,
        active: true,
      });
    });
    expect(mockedCreateService).not.toHaveBeenCalled();
    expect(mockedPatchDoctorService).toHaveBeenCalledWith(CLINIC_ID, MAPPING_ID, {
      active: false,
    });
    expect(mockedPatchService).toHaveBeenCalledWith(CLINIC_ID, GENERAL_SERVICE_ID, {
      active: false,
    });
  });

  it('saves a replacement doctor before archiving the removed doctor', async () => {
    render(<DoctorManagement />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dr. Merp' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add doctor' }));

    fireEvent.change(screen.getByLabelText('Doctor name'), {
      target: { value: 'Dr. Replacement' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Service for Dr. Replacement' }), {
      target: { value: 'general_consultation' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Fee for Dr. Replacement' }), {
      target: { value: '900' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedCreateDoctorService).toHaveBeenCalledWith(CLINIC_ID, {
        doctor_id: '00000000-0000-0000-0000-000000000202',
        clinic_service_id: GENERAL_SERVICE_ID,
        consultation_fee_amount: 900,
        active: true,
      });
      expect(mockedDeleteDoctor).toHaveBeenCalledWith(CLINIC_ID, DOCTOR_ID);
    });

    expect(mockedCreateDoctorService.mock.invocationCallOrder[0]).toBeLessThan(
      mockedDeleteDoctor.mock.invocationCallOrder[0]!,
    );
  });
});
