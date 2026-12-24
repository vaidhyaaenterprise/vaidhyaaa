import { describe, expect, it } from 'vitest';

import {
  canAccessRoute,
  canToggleAgent,
  resolveEffectiveRole,
  visibleNavItems,
} from '@/lib/navigation';

describe('portal navigation RBAC', () => {
  it('shows clinic admin tabs in order', () => {
    const items = visibleNavItems('admin');
    expect(items.map((item) => item.label)).toEqual([
      'Home',
      'Appointments',
      'Call Inbox',
      'Clinic setup',
      'Settings',
      'Knowledge base',
      'Patient History',
      'Analytics',
      'Activity Log',
    ]);
  });

  it('shows only the tabs available to doctors', () => {
    expect(visibleNavItems('doctor').map((item) => item.label)).toEqual([
      'Home',
      'Appointments',
      'Clinic setup',
      'Settings',
    ]);
  });

  it('doctor cannot access admin-only routes by URL', () => {
    expect(canAccessRoute('/activity-log', 'doctor')).toBe(false);
    expect(canAccessRoute('/analytics', 'doctor')).toBe(false);
    expect(canAccessRoute('/call-inbox', 'doctor')).toBe(false);
    expect(canAccessRoute('/knowledge-base', 'doctor')).toBe(false);
    expect(canAccessRoute('/patient-history', 'doctor')).toBe(false);
    expect(canAccessRoute('/appointments', 'doctor')).toBe(true);
  });

  it('admin can access admin-only routes', () => {
    expect(canAccessRoute('/activity-log', 'admin')).toBe(true);
    expect(canAccessRoute('/analytics', 'admin')).toBe(true);
    expect(canAccessRoute('/call-inbox', 'admin')).toBe(true);
    expect(canAccessRoute('/knowledge-base', 'admin')).toBe(true);
    expect(canAccessRoute('/patient-history', 'admin')).toBe(true);
  });

  it('doctor cannot toggle agent', () => {
    expect(canToggleAgent('doctor')).toBe(false);
    expect(canToggleAgent('admin')).toBe(true);
  });

  it('resolveEffectiveRole maps clinic and platform roles', () => {
    expect(resolveEffectiveRole({ platformRole: 'platform_admin', clinicRole: null })).toBe(
      'admin',
    );
    expect(resolveEffectiveRole({ platformRole: null, clinicRole: 'clinic_admin' })).toBe('admin');
    expect(resolveEffectiveRole({ platformRole: null, clinicRole: 'doctor' })).toBe('doctor');
  });
});
