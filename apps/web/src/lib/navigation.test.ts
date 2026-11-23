import { describe, expect, it } from 'vitest';

import {
  canAccessRoute,
  canToggleAgent,
  resolveEffectiveRole,
  visibleNavItems,
} from '@/lib/navigation';

describe('portal navigation RBAC', () => {
  it('admin sees all P00 tabs', () => {
    const items = visibleNavItems('admin');
    expect(items.map((item) => item.label)).toEqual(
      expect.arrayContaining([
        'Home',
        'Call inbox',
        'Appointments',
        'Patient History',
        'Clinic setup',
        'Analytics',
        'Knowledge base',
      ]),
    );
  });

  it('doctor hides Call inbox and Knowledge base', () => {
    const items = visibleNavItems('doctor');
    const labels = items.map((item) => item.label);
    expect(labels).toEqual(expect.arrayContaining(['Home', 'Appointments', 'Clinic setup']));
    expect(labels).not.toContain('Call inbox');
    expect(labels).not.toContain('Analytics');
    expect(labels).not.toContain('Knowledge base');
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

  it('places Activity Log immediately after Settings for clinic admins only', () => {
    const adminItems = visibleNavItems('admin');
    const settingsIndex = adminItems.findIndex((item) => item.id === 'settings');
    expect(adminItems[settingsIndex + 1]).toMatchObject({
      label: 'Activity Log',
      href: '/activity-log',
    });
    expect(visibleNavItems('doctor').some((item) => item.id === 'activity-log')).toBe(false);
  });

  it('places admin Analytics immediately after Clinic setup', () => {
    const adminItems = visibleNavItems('admin');
    const clinicSetupIndex = adminItems.findIndex((item) => item.id === 'clinic-setup');
    expect(adminItems[clinicSetupIndex + 1]).toMatchObject({
      id: 'analytics',
      label: 'Analytics',
      href: '/analytics',
      adminOnly: true,
    });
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
