import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PatientHistoryPage from '@/app/patient-history/page';
import DoctorPatientHistoryPage from '@/app/doctor/patient-history/page';
import type { PatientHistoryLookup } from '@/lib/patient-history-navigation';

const { auth, renderedLookups } = vi.hoisted(() => ({
  auth: { effectiveRole: 'admin' },
  renderedLookups: vi.fn(),
}));
vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('@/components/layout/PortalLayout', () => ({
  PortalLayout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/doctor/DoctorLayout', () => ({
  useDoctorNav: () => ({ activeSection: 'today' }),
}));
vi.mock('@/components/doctor/DoctorPatientHistory', () => ({
  DoctorPatientHistory: ({ initialLookup }: { initialLookup?: PatientHistoryLookup }) => {
    renderedLookups(initialLookup);
    return <h1>Patient timeline</h1>;
  },
}));
vi.mock('@/components/doctor/TodayQueue', () => ({ TodayQueue: () => null }));
vi.mock('@/components/doctor/DoctorAnalytics', () => ({ DoctorAnalytics: () => null }));
vi.mock('@/components/doctor/DoctorSettings', () => ({ DoctorSettings: () => null }));
vi.mock('@/components/doctor/DoctorActivityLog', () => ({ DoctorActivityLog: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  auth.effectiveRole = 'admin';
});
afterEach(cleanup);

describe('patient history route lookups', () => {
  const query = {
    phone: ' 9876543210 ',
    appointment_id: ' appointment-1 ',
    clinic_id: ' clinic-1 ',
  };
  const lookup = { phone: '9876543210', appointmentId: 'appointment-1', clinicId: 'clinic-1' };

  it('forwards async admin route parameters through the permission wrapper', async () => {
    render(await PatientHistoryPage({ searchParams: Promise.resolve(query) }));
    expect(screen.getByRole('heading', { name: 'Patient timeline' })).toBeInTheDocument();
    expect(renderedLookups).toHaveBeenCalledWith(lookup);
  });

  it('forwards async doctor route parameters through the history section', async () => {
    auth.effectiveRole = 'doctor';
    render(await DoctorPatientHistoryPage({ searchParams: Promise.resolve(query) }));
    expect(screen.getByRole('heading', { name: 'Patient timeline' })).toBeInTheDocument();
    expect(renderedLookups).toHaveBeenCalledWith(lookup);
  });

  it('retains the admin permission check for a supplied lookup', async () => {
    auth.effectiveRole = 'doctor';
    render(await PatientHistoryPage({ searchParams: Promise.resolve(query) }));
    expect(screen.getByText('Access denied. Patient history is admin-only.')).toBeInTheDocument();
    expect(renderedLookups).not.toHaveBeenCalled();
  });

  it('supports direct navigation without lookup parameters', async () => {
    render(await PatientHistoryPage({}));
    expect(renderedLookups).toHaveBeenCalledWith(undefined);
  });
});
