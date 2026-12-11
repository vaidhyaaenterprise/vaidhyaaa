import Image from 'next/image';
import Link from 'next/link';

import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';

import styles from './LandingPage.module.css';

const transcript = [
  { speaker: 'Patient', text: 'Hi, I’m Anitha. Can I see Dr. Prem tomorrow?' },
  { speaker: 'Vaidhyaa', text: 'Tomorrow at 10:30 AM is available. Shall I book it?' },
  { speaker: 'Patient', text: 'Yes, please book it.' },
  { speaker: 'Vaidhyaa', text: 'You’re booked with Dr. Prem tomorrow at 10:30 AM.' },
] as const;

const appointment = [
  ['Patient', 'Anitha'],
  ['Doctor', 'Dr. Prem · Cardiology'],
  ['Appointment', 'Tomorrow · 10:30 AM'],
  ['Notification', 'Patient + clinic + doctor'],
] as const;

const registerHref = '/login?mode=register';

export function LandingPage() {
  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/" aria-label="Vaidhyaa home">
            <picture>
              <source
                media="(prefers-reduced-motion: no-preference)"
                srcSet="/brand/vaidhyaa-wordmark.gif"
              />
              <Image
                src="/brand/vaidhyaa-wordmark.png"
                width={860}
                height={260}
                alt=""
                unoptimized
                loading="eager"
                className={styles.headerLogo}
              />
            </picture>
          </Link>
          <div className={styles.actions}>
            <Link href="/login" className={styles.signIn}>
              Sign in
            </Link>
            <Link href={registerHref} className={styles.primary}>
              Register clinic <span aria-hidden="true">→</span>
            </Link>
          </div>
        </nav>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="landing-title">
          <div className={styles.heroBrand}>
            <VaidhyaaMark className={styles.heroMark} />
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
          <div className={`${styles.actions} ${styles.heroActions}`}>
            <a href="#voice-agent-demo" className={styles.primary}>
              See Vaidhyaa in action <span aria-hidden="true">▷</span>
            </a>
            <Link href={registerHref} className={styles.secondary}>
              Register your clinic
            </Link>
          </div>
        </section>

        <section
          id="voice-agent-demo"
          className={styles.demo}
          aria-label="Vaidhyaa voice agent demonstration"
          tabIndex={-1}
        >
          <div className={styles.demoStage}>
            <header className={styles.demoHeader}>
              <div className={styles.demoBrand}>
                <VaidhyaaMark className={styles.demoMark} />
                <span>Vaidhyaa</span>
              </div>
              <div className={styles.demoStatus}>
                <span className={styles.sampleCall}>Sample patient call</span>
                <span>English</span>
              </div>
            </header>
            <div className={styles.demoBody}>
              <article className={styles.voicePanel}>
                <p>AI VOICE AGENT</p>
                <h2>Every word becomes a clinic action.</h2>
                <div className={styles.wave} aria-hidden="true">
                  {Array.from({ length: 9 }, (_, index) => (
                    <span key={index} />
                  ))}
                </div>
                <ul className={styles.languages} aria-label="Supported languages">
                  <li lang="ta">தமிழ்</li>
                  <li lang="hi">हिन्दी</li>
                  <li>English</li>
                </ul>
                <ol
                  className={styles.transcript}
                  lang="en"
                  aria-label="Sample patient call in English"
                >
                  {transcript.map(({ speaker, text }) => (
                    <li
                      key={text}
                      className={speaker === 'Vaidhyaa' ? styles.agentTurn : undefined}
                    >
                      <strong>{speaker}</strong>
                      <p>{text}</p>
                    </li>
                  ))}
                </ol>
              </article>
              <aside className={styles.outcome} aria-label="Call outcome">
                <header>
                  <h3>Appointment created</h3>
                  <span>Booked</span>
                </header>
                <dl>
                  {appointment.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  <span aria-hidden="true">✓</span> Completed without front-desk intervention
                </p>
              </aside>
            </div>
          </div>
        </section>

        <section className={styles.proof} aria-label="Clinic coverage">
          <h2>Designed for the rhythm of an Indian clinic.</h2>
          <dl>
            <div>
              <dt>Patient access</dt>
              <dd>24/7</dd>
            </div>
            <div>
              <dt>Languages</dt>
              <dd>3</dd>
            </div>
            <div>
              <dt>Continuous workflow</dt>
              <dd>1</dd>
            </div>
          </dl>
        </section>

        <section className={styles.story} aria-labelledby="landing-story">
          <header>
            <h2 id="landing-story">A better experience on both sides of the call.</h2>
            <p>Patients feel heard. Clinic teams see clean, actionable outcomes.</p>
          </header>
          <div className={styles.storyGrid}>
            <article>
              <p>For patients</p>
              <h3>
                Speak naturally.
                <br />
                Get a clear answer.
              </h3>
              <p>No menus to navigate and no need to repeat information.</p>
              <blockquote>
                “Can I see the doctor tomorrow?”
                <small>Answered in English, booked in real time.</small>
              </blockquote>
            </article>
            <article>
              <p>For clinics</p>
              <h3>
                Every call arrives
                <br />
                as organized work.
              </h3>
              <p>Appointments, callbacks and patient context appear where teams already work.</p>
              <ul>
                {['Appointment confirmed', 'Callback requested', 'Doctor notified'].map((item) => (
                  <li key={item}>
                    <span aria-hidden="true">✓</span>
                    {item}
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="landing-register">
          <div>
            <p>Tamil · Hindi · English</p>
            <h2 id="landing-register">Give your clinic a voice that never drops the context.</h2>
          </div>
          <Link href={registerHref} className={styles.secondary}>
            Bring Vaidhyaa to your clinic <span aria-hidden="true">→</span>
          </Link>
        </section>
      </main>
    </div>
  );
}
