'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef } from 'react';

import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';

import {
  homeCopy,
  mainLinks,
  mobileLinks,
  registerHref,
  supportEmail,
  type LandingTopic,
} from './landing-content';
import styles from './LandingPage.module.css';

const productLinks = [
  { id: 'demo', label: 'See a sample call' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'booking-safety', label: 'Booking safety' },
  { id: 'workspace', label: 'Clinic workspace' },
  { id: 'calculator', label: 'Missed-call calculator' },
  { id: 'faq', label: 'FAQ' },
] as const;

export function LandingHeader({ activeTopic }: { activeTopic?: LandingTopic }) {
  const mobileMenu = useRef<HTMLDetailsElement>(null);

  function closeMenu() {
    if (!mobileMenu.current?.open) return;
    mobileMenu.current.open = false;
    mobileMenu.current.querySelector('summary')?.focus();
  }

  return (
    <>
      <div className={styles.announcement}>
        <p>
          <span>New</span>
          {homeCopy.announcement}
        </p>
        <Link href="/how-it-works">
          See how it works <span aria-hidden="true">→</span>
        </Link>
      </div>

      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/" className={styles.logoLink} aria-label="Vaidhyaa home">
            <picture>
              <source
                media="(prefers-reduced-motion: no-preference)"
                srcSet="/brand/vaidhyaa-wordmark.gif"
              />
              <Image
                src="/brand/vaidhyaa-wordmark.png"
                width={860}
                height={260}
                alt="Vaidhyaa"
                className={styles.headerLogo}
                priority
              />
            </picture>
          </Link>
          <ul className={styles.navLinks}>
            {mainLinks.map(({ id, label }) => (
              <li key={id}>
                <Link
                  href={'/' + id}
                  className={styles.navLink}
                  aria-current={activeTopic === id ? 'page' : undefined}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <div className={styles.navActions}>
            <Link href="/login" className={styles.signIn}>
              Sign in
            </Link>
            <Link href={registerHref} className={styles.primary}>
              Register clinic <span aria-hidden="true">→</span>
            </Link>
            <details
              ref={mobileMenu}
              className={styles.mobileMenu}
              onKeyDown={(event) => {
                if (event.key === 'Escape') closeMenu();
              }}
            >
              <summary aria-label="Menu" className={styles.menuButton}>
                <span className={styles.menuBars} aria-hidden="true" />
              </summary>
              <div className={styles.menuPanel}>
                <ul>
                  {mobileLinks.map(({ id, label }) => (
                    <li key={id}>
                      <Link
                        href={'/' + id}
                        aria-current={activeTopic === id ? 'page' : undefined}
                        onClick={closeMenu}
                      >
                        {label} <span aria-hidden="true">→</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className={styles.menuActions}>
                  <Link href="/login" className={styles.secondary}>
                    Sign in
                  </Link>
                  <Link href={registerHref} className={styles.primary}>
                    Register clinic <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </div>
            </details>
          </div>
        </nav>
        <nav aria-label="Quick navigation" className={styles.navStrip}>
          <ul>
            {mainLinks.map(({ id, label }) => (
              <li key={id}>
                <Link
                  href={'/' + id}
                  className={styles.stripLink}
                  aria-current={activeTopic === id ? 'page' : undefined}
                  onClick={closeMenu}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
    </>
  );
}

export function LandingFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <Link href="/" className={styles.footerLogo}>
            <span className={styles.footerTile}>
              <VaidhyaaMark className={styles.footerMark} />
            </span>
            Vaidhyaa
          </Link>
          <p>{homeCopy.footerDescription}</p>
          <ul className={styles.languagePills} aria-label="Supported languages">
            <li lang="ta">தமிழ்</li>
            <li lang="hi">हिन्दी</li>
            <li>English</li>
          </ul>
          <a className={styles.footerMail} href={'mailto:' + supportEmail}>
            {supportEmail}
          </a>
        </div>

        <nav className={styles.footerColumn} aria-label="Product">
          <h2>Product</h2>
          <ul>
            {productLinks.map(({ id, label }) => (
              <li key={id}>
                <Link href={'/' + id}>{label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav className={styles.footerColumn} aria-label="Clinic and company">
          <h2>Clinic &amp; company</h2>
          <ul>
            <li>
              <Link href={registerHref}>Register your clinic</Link>
            </li>
            <li>
              <Link href="/login">Sign in</Link>
            </li>
            <li>
              <Link href="/pricing">Pricing</Link>
            </li>
            <li>
              <Link href="/about">About</Link>
            </li>
            <li>
              <Link href="/contact">Contact</Link>
            </li>
          </ul>
        </nav>

        <nav className={styles.footerColumn} aria-label="Trust and legal">
          <h2>Trust &amp; legal</h2>
          <ul>
            <li>
              <Link href="/security">Security &amp; privacy</Link>
            </li>
            <li>
              <Link href="/privacy">Privacy policy</Link>
            </li>
            <li>
              <Link href="/terms">Terms of service</Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className={styles.footerBottom}>
        <p>{homeCopy.copyright}</p>
        <p>Built for the rhythm of an Indian clinic · Tamil · Hindi · English</p>
      </div>
    </footer>
  );
}
