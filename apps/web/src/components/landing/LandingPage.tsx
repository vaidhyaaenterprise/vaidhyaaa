'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';

import { AcousticRibbons } from './AcousticRibbons';
import { LandingFooter, LandingHeader } from './LandingChrome';
import { LandingIcon } from './LandingIcon';
import {
  benefits,
  homeCopy,
  pricingHref,
  registerHref,
  sampleBooking,
  topicCards,
} from './landing-content';
import styles from './LandingPage.module.css';

const waveHeights = [7, 12, 19, 26, 32, 38, 32, 26, 19, 12, 7];

export function LandingPage() {
  const router = useRouter();

  useEffect(() => {
    function visitSampleCall() {
      if (window.location.hash === '#voice-agent-demo') router.replace('/demo');
    }

    visitSampleCall();
    window.addEventListener('hashchange', visitSampleCall);
    return () => window.removeEventListener('hashchange', visitSampleCall);
  }, [router]);

  return (
    <div className={styles.landing}>
      <LandingHeader />

      <main>
        <section className={styles.opening} aria-labelledby="landing-title">
          <div className={styles.heroArtwork} aria-hidden="true">
            <div className={styles.acousticRings} />
            <div className={styles.heroGlow} />
            {[styles.waveLeft, styles.waveRight].map((side) => (
              <div key={side} className={[styles.heroWave, side].join(' ')}>
                {waveHeights.map((height, index) => (
                  <span key={index} style={{ height, animationDelay: '-' + index * 120 + 'ms' }} />
                ))}
              </div>
            ))}
            <AcousticRibbons />
          </div>

          <div className={styles.hero}>
            <div className={styles.heroBrand}>
              <span className={styles.heroMarkTile}>
                <VaidhyaaMark className={styles.heroMark} />
              </span>
              <span>Vaidhyaa</span>
            </div>
            <div className={styles.labels}>
              <span>AI voice receptionist</span>
              <p>Tamil · Hindi · English</p>
            </div>
            <h1 id="landing-title">
              The patient calls.
              <span>Vaidhyaa moves the clinic.</span>
            </h1>
            <p className={styles.heroDescription}>
              A multilingual AI voice agent that answers with empathy, books with live availability
              and keeps every doctor and administrator in the loop.
            </p>
            <div className={styles.heroActions}>
              <Link href="/demo" className={styles.primary}>
                See Vaidhyaa in action <span aria-hidden="true">▷</span>
              </Link>
              <Link href={registerHref} className={styles.secondary}>
                Register your clinic
              </Link>
            </div>
          </div>

          <Link href="/demo" className={styles.callStrip}>
            <span className={styles.callGroup}>
              <strong className={styles.callBadge}>
                <span>
                  <LandingIcon name="phone" />
                </span>{' '}
                Sample patient call <span aria-hidden="true">→</span>
              </strong>
              <span>{sampleBooking.doctor}</span>
            </span>
            <span className={styles.callGroup}>
              <strong>Appointment: {sampleBooking.schedule}</strong>
              <em>“{sampleBooking.confirmation}”</em>
            </span>
          </Link>
        </section>

        <section className={styles.why} aria-labelledby="landing-why">
          <div className={styles.sectionInner}>
            <header className={styles.whyHead}>
              <div>
                <p className={styles.eyebrow}>Why clinics choose Vaidhyaa</p>
                <h2 id="landing-why">Designed for the rhythm of an Indian clinic.</h2>
              </div>
              <p>{homeCopy.whyLead}</p>
            </header>
            <ul className={styles.benefitGrid}>
              {benefits.map(({ icon, title, detail }) => (
                <li className={styles.benefitCard} key={title}>
                  <span className={styles.iconTile}>
                    <LandingIcon name={icon} />
                  </span>
                  <div>
                    <strong>{title}</strong>
                    <p>{detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={styles.explore} aria-labelledby="landing-explore">
          <div className={styles.sectionInner}>
            <header className={styles.sectionHead}>
              <p className={styles.eyebrow}>Explore Vaidhyaa</p>
              <h2 id="landing-explore">Want the full detail? Pick a topic.</h2>
              <p className={styles.sectionLead}>{homeCopy.exploreLead}</p>
            </header>
            <ul className={styles.optionGrid}>
              {topicCards.map(({ id, icon, label, title, description }) => (
                <li key={id}>
                  <Link href={'/' + id} className={styles.optionCard} aria-label={title}>
                    <span className={styles.iconTile}>
                      <LandingIcon name={icon} />
                    </span>
                    <span className={styles.optionEyebrow}>{label}</span>
                    <strong className={styles.optionTitle}>{title}</strong>
                    <span className={styles.optionDescription}>{description}</span>
                    <span className={styles.optionAction} aria-hidden="true">
                      Open →
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="landing-register">
          <div className={styles.closingInner}>
            <div>
              <p>Tamil · Hindi · English</p>
              <h2 id="landing-register">Give your clinic a voice that never drops the context.</h2>
            </div>
            <div className={styles.closingActions}>
              <Link href={registerHref} className={styles.closingPrimary}>
                Bring Vaidhyaa to your clinic <span aria-hidden="true">→</span>
              </Link>
              <a href={pricingHref} className={styles.closingSecondary}>
                Talk to us about pricing
              </a>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
