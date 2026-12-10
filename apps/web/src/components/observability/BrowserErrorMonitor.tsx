'use client';

import { useEffect } from 'react';
import { installBrowserErrorMonitoring } from '@/lib/observability/browser-errors';

export function BrowserErrorMonitor() {
  useEffect(installBrowserErrorMonitoring, []);
  return null;
}
