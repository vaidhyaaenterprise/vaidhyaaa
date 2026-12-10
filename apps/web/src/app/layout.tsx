import type { Metadata, Viewport } from 'next';

import { AuthProvider } from '@/components/auth/AuthProvider';
import { ClinicProfileProvider } from '@/components/clinic/ClinicProfileProvider';
import { BrowserErrorMonitor } from '@/components/observability/BrowserErrorMonitor';

import './globals.css';

export const metadata: Metadata = {
  title: 'Vaidhyaa',
  description: 'AI receptionist platform for clinics',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full font-sans">
        <BrowserErrorMonitor />
        <AuthProvider>
          <ClinicProfileProvider>{children}</ClinicProfileProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
