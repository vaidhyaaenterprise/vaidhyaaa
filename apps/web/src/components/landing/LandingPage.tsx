import Link from 'next/link';

import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';

import { AcousticRibbons } from './AcousticRibbons';
import styles from './LandingPage.module.css';

const sampleBooking = {
  doctor: 'Dr. Prem · Cardiology',
  schedule: 'Tomorrow · 10:30 AM',
  confirmation: 'Yes, please book it.',
};

const transcript = [
  { speaker: 'Patient', text: 'Hi, I’m Anitha. Can I see Dr. Prem tomorrow?' },
  { speaker: 'Vaidhyaa', text: 'Tomorrow at 10:30 AM is available. Shall I book it?' },
  { speaker: 'Patient', text: sampleBooking.confirmation },
  { speaker: 'Vaidhyaa', text: 'You’re booked with Dr. Prem tomorrow at 10:30 AM.' },
] as const;

const appointment = [
  ['Patient', 'Anitha'],
  ['Doctor', sampleBooking.doctor],
  ['Appointment', sampleBooking.schedule],
  ['Notification', 'Patient + clinic + doctor'],
] as const;

const registerHref = '/login?mode=register';
const waveHeights = [
  [8, 22, 38, 49, 43, 29, 17, 8, 5],
  [7, 14, 24, 30, 26, 18, 22, 15, 7],
] as const;

export function LandingPage() {
  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/" aria-label="Vaidhyaa home" className={styles.headerBrand}>
            <VaidhyaaMark className={styles.headerMark} />
            <span>Vaidhyaa</span>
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
        <div className={styles.opening}>
          <section className={styles.hero} aria-labelledby="landing-title">
            <div className={styles.heroArtwork} aria-hidden="true">
              <div className={styles.acousticRings} />
              {waveHeights.map((heights, index) => (
                <div
                  key={index}
                  className={`${styles.heroWave} ${index === 0 ? styles.waveLeft : styles.waveRight}`}
                >
                  {heights.map((height, bar) => (
                    <span
                      key={bar}
                      style={{ height, animationDelay: `-${(bar + index) * 120}ms` }}
                    />
                  ))}
                </div>
              ))}
              <AcousticRibbons />
            </div>
            <div className={styles.heroContent}>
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
              <div className={styles.heroCopy}>
                <h1 id="landing-title">
                  The patient calls.
                  <span>Vaidhyaa moves the clinic.</span>
                </h1>
                <p className={styles.heroDescription}>
                  A multilingual AI voice agent that answers with empathy, books with live
                  availability and keeps every doctor and administrator in the loop.
                </p>
              </div>
              <div className={`${styles.actions} ${styles.heroActions}`}>
                <a href="#voice-agent-demo" className={styles.primary}>
                  See Vaidhyaa in action <span aria-hidden="true">↓</span>
                </a>
                <Link href={registerHref} className={styles.secondary}>
                  Register your clinic
                </Link>
              </div>
            </div>
          </section>
          <aside className={styles.callSummary} aria-label="Sample call summary">
            <div className={styles.callSummaryInner}>
              <div className={styles.callSummaryGroup}>
                <a href="#voice-agent-demo">Sample patient call</a>
                <span>{sampleBooking.doctor}</span>
              </div>
              <div className={styles.callSummaryGroup}>
                <span>Appointment · {sampleBooking.schedule}</span>
                <q>{sampleBooking.confirmation}</q>
              </div>
            </div>
          </aside>
        </div>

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
