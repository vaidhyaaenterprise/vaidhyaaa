import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';

import { AuthProvider } from '@/components/auth/AuthProvider';
import { ClinicProfileProvider } from '@/components/clinic/ClinicProfileProvider';
import { BrowserErrorMonitor } from '@/components/observability/BrowserErrorMonitor';

import './globals.css';

export const dynamic = 'force-dynamic';

const inter = localFont({
  src: './fonts/inter.woff2',
  variable: '--font-inter',
  weight: '400 900',
  display: 'swap',
});

const figtree = localFont({
  src: './fonts/figtree.woff2',
  variable: '--font-figtree',
  weight: '400 800',
  display: 'swap',
  preload: false,
});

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
    <html lang="en" className={`h-full ${inter.variable} ${figtree.variable}`}>
      <body className="h-full font-sans">
        <BrowserErrorMonitor />
        <AuthProvider>
          <ClinicProfileProvider>{children}</ClinicProfileProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
