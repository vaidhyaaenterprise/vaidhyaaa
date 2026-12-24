import Link from 'next/link';
import { MissedCallCalculator, SampleCall, WorkspacePreview } from './LandingTopicWidgets';
import type { LandingTopic } from './landing-content';
import landingStyles from './LandingPage.module.css';
import styles from './LandingTopicContent.module.css';

function DemoTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Interactive sample call'}</p>
          <h1 className={styles.pageTitle}>{'Hear Vaidhyaa handle the call.'}</h1>
          <p className={styles.pageLead}>
            {
              'Pick a scenario and a language. Each sample is a scripted simulation that shows how Vaidhyaa books, reschedules, answers clinic questions and responds to an emergency.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/login?mode=register'}>
              {'Register your clinic '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/booking-safety'}>
              {'See how bookings stay safe'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'demo-stage-heading'}>
        <div className={styles.pageSectionInner}>
          <h2 className={styles.srOnly} id={'demo-stage-heading'}>
            {'Interactive sample call'}
          </h2>
          <div className={styles.detailStage}>
            <SampleCall />
          </div>
          <p className={styles.detailNote}>
            {
              'These are simulated scripts, not recordings of live calls. A real call follows your clinic’s own doctors, hours, booking rules and knowledge base.'
            }
          </p>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/how-it-works'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z'
                    }
                  ></path>
                  <path d={'M5 3v4'}></path>
                  <path d={'M3 5h4'}></path>
                  <path d={'M19 17v4'}></path>
                  <path d={'M17 19h4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Journey & setup'}</span>
              <span className={styles.relatedTitle}>{'How it works'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/booking-safety'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Four promises'}</span>
              <span className={styles.relatedTitle}>{'Booking safety'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/workspace'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                  <path d={'m9 16 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'For admins, front desk & doctors'}</span>
              <span className={styles.relatedTitle}>{'Clinic workspace'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function HowItWorksTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'How it works'}</p>
          <h1 className={styles.pageTitle}>{'From “hello” to a confirmed visit.'}</h1>
          <p className={styles.pageLead}>
            {'See how one call becomes a booked visit, and how Vaidhyaa fits your clinic.'}
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/demo'}>
              {'See a sample call '}
              <span aria-hidden={'true'}>{'▷'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/booking-safety'}>
              {'Booking safety promises'}
            </Link>
          </div>
        </div>
      </section>
      <section
        className={[styles.pageSection, styles.hiwSection].join(' ')}
        aria-labelledby={'journey-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'One call, step by step'}</p>
            <h2 className={styles.pageHeading} id={'journey-heading'}>
              {'What happens on every booking call.'}
            </h2>
          </div>
          <div>
            <ol className={styles.journeyGrid}>
              <li className={styles.journeyStep}>
                <div className={styles.journeyTop}>
                  <span className={styles.journeyNumber}>
                    {'Step '}
                    {'1'}
                  </span>
                  <span className={styles.journeyIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path
                        d={
                          'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                        }
                      ></path>
                      <path d={'M16 2v6'}></path>
                      <path d={'m13 5 3 3 3-3'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'The phone rings'}</h3>
                <p>{'Vaidhyaa answers your clinic’s line, day or night.'}</p>
              </li>
              <li className={styles.journeyStep}>
                <div className={styles.journeyTop}>
                  <span className={styles.journeyNumber}>
                    {'Step '}
                    {'2'}
                  </span>
                  <span className={styles.journeyIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path
                        d={'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'}
                      ></path>
                    </svg>
                  </span>
                </div>
                <h3>{'It listens'}</h3>
                <p>{'It understands Tamil, Hindi or English, even when a caller mixes them.'}</p>
              </li>
              <li className={styles.journeyStep}>
                <div className={styles.journeyTop}>
                  <span className={styles.journeyNumber}>
                    {'Step '}
                    {'3'}
                  </span>
                  <span className={styles.journeyIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                      <path d={'M16 2v4'}></path>
                      <path d={'M8 2v4'}></path>
                      <path d={'M3 10h18'}></path>
                      <path d={'m9 16 2 2 4-4'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'It checks real slots'}</h3>
                <p>
                  {'It checks open slots for that doctor and day, then rechecks the chosen time.'}
                </p>
              </li>
              <li className={styles.journeyStep}>
                <div className={styles.journeyTop}>
                  <span className={styles.journeyNumber}>
                    {'Step '}
                    {'4'}
                  </span>
                  <span className={styles.journeyIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                      <path d={'m9 12 2 2 4-4'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'It confirms, then books'}</h3>
                <p>
                  {
                    'It reads back the doctor, date and time, then books after a clear yes. If your clinic approves bookings first, it waits in Pending confirmations.'
                  }
                </p>
              </li>
              <li className={styles.journeyStep}>
                <div className={styles.journeyTop}>
                  <span className={styles.journeyNumber}>
                    {'Step '}
                    {'5'}
                  </span>
                  <span className={styles.journeyIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9'}></path>
                      <path d={'M10.3 21a1.94 1.94 0 0 0 3.4 0'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Everyone gets updated'}</h3>
                <p>
                  {
                    'Patient, doctor and admins get WhatsApp confirmations. Patients get 1 day and 3 hr reminders; admins get a daily 08:00 summary.'
                  }
                </p>
              </li>
            </ol>
          </div>
        </div>
      </section>
      <section
        className={[styles.pageSectionSoft, styles.hiwSection].join(' ')}
        aria-labelledby={'updates-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Everyone stays in the loop'}</p>
            <h2 className={styles.pageHeading} id={'updates-heading'}>
              {'WhatsApp keeps everyone in sync.'}
            </h2>
          </div>
          <div className={styles.waGrid}>
            <article className={styles.waCard}>
              <div className={styles.waHead}>
                <span className={styles.waIcon} aria-hidden={'true'}>
                  <svg
                    aria-hidden={'true'}
                    focusable={'false'}
                    viewBox={'0 0 24 24'}
                    fill={'none'}
                    stroke={'currentColor'}
                    strokeWidth={'1.8'}
                    strokeLinecap={'round'}
                    strokeLinejoin={'round'}
                  >
                    <path d={'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2'}></path>
                    <circle cx={'12'} cy={'7'} r={'4'}></circle>
                  </svg>
                </span>
                <div>
                  <strong>{'Patient'}</strong>
                  <span>{'Just now'}</span>
                </div>
              </div>
              <ul className={styles.waMessages}>
                <li>{'Appointment confirmed'}</li>
                <li>{'Anitha · Dr. Prem'}</li>
                <li>{'Tomorrow, 10:30 AM'}</li>
                <li>{'Reminders: 1 day and 3 hr before the visit'}</li>
              </ul>
            </article>
            <article className={styles.waCard}>
              <div className={styles.waHead}>
                <span className={styles.waIcon} aria-hidden={'true'}>
                  <svg
                    aria-hidden={'true'}
                    focusable={'false'}
                    viewBox={'0 0 24 24'}
                    fill={'none'}
                    stroke={'currentColor'}
                    strokeWidth={'1.8'}
                    strokeLinecap={'round'}
                    strokeLinejoin={'round'}
                  >
                    <path
                      d={
                        'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                      }
                    ></path>
                    <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                    <circle cx={'20'} cy={'10'} r={'2'}></circle>
                  </svg>
                </span>
                <div>
                  <strong>{'Doctor'}</strong>
                  <span>{'Just now'}</span>
                </div>
              </div>
              <ul className={styles.waMessages}>
                <li>{'New appointment'}</li>
                <li>{'Anitha · Tomorrow, 10:30 AM'}</li>
              </ul>
            </article>
            <article className={styles.waCard}>
              <div className={styles.waHead}>
                <span className={styles.waIcon} aria-hidden={'true'}>
                  <svg
                    aria-hidden={'true'}
                    focusable={'false'}
                    viewBox={'0 0 24 24'}
                    fill={'none'}
                    stroke={'currentColor'}
                    strokeWidth={'1.8'}
                    strokeLinecap={'round'}
                    strokeLinejoin={'round'}
                  >
                    <path d={'M3 21h18'}></path>
                    <path d={'M5 21V7l7-4 7 4v14'}></path>
                    <path d={'M9 9h.01'}></path>
                    <path d={'M15 9h.01'}></path>
                    <path d={'M9 13h.01'}></path>
                    <path d={'M15 13h.01'}></path>
                    <path d={'M10 21v-4h4v4'}></path>
                  </svg>
                </span>
                <div>
                  <strong>{'Clinic admins'}</strong>
                  <span>{'Daily · 08:00 IST'}</span>
                </div>
              </div>
              <ul className={styles.waMessages}>
                <li>{'Daily summary'}</li>
                <li>{'Bookings, cancellations & pending approvals'}</li>
              </ul>
            </article>
          </div>
        </div>
      </section>
      <section
        className={[styles.pageSection, styles.hiwSection].join(' ')}
        aria-labelledby={'setup-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Set up around your clinic'}</p>
            <h2 className={styles.pageHeading} id={'setup-heading'}>
              {'Your number. Your team. Your rules. Your answers.'}
            </h2>
            <p className={styles.pageSub}>
              {'Vaidhyaa runs on your clinic’s details, not a generic script.'}
            </p>
          </div>
          <div className={styles.pillarGrid}>
            <article className={styles.pillarCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                </svg>
              </span>
              <h3>{'Your number'}</h3>
              <p>{'Patients keep calling the number they already know.'}</p>
            </article>
            <article className={styles.pillarCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                    }
                  ></path>
                  <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                  <circle cx={'20'} cy={'10'} r={'2'}></circle>
                </svg>
              </span>
              <h3>{'Your team'}</h3>
              <p>{'Doctors, services and fees are added once in Clinic setup.'}</p>
            </article>
            <article className={styles.pillarCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                  <path d={'m9 16 2 2 4-4'}></path>
                </svg>
              </span>
              <h3>{'Your rules'}</h3>
              <p>
                {'Clinic hours, schedules, holidays and booking rules decide what it can offer.'}
              </p>
            </article>
            <article className={styles.pillarCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z'}></path>
                  <path d={'M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z'}></path>
                </svg>
              </span>
              <h3>{'Your answers'}</h3>
              <p>
                {
                  'Fees, timings and policies live in your knowledge base. Anything else becomes a callback — never a guess.'
                }
              </p>
            </article>
          </div>
          <div>
            <ol className={styles.setupSteps} aria-label={'Clinic setup steps'}>
              <li>
                <span aria-hidden={'true'}>{'1'}</span>
                {'Add doctors & services'}
              </li>
              <li>
                <span aria-hidden={'true'}>{'2'}</span>
                {'Set clinic hours'}
              </li>
              <li>
                <span aria-hidden={'true'}>{'3'}</span>
                {'Set doctor schedules'}
              </li>
              <li>
                <span aria-hidden={'true'}>{'4'}</span>
                {'Set booking rules'}
              </li>
            </ol>
          </div>
        </div>
      </section>
      <section
        className={[styles.pageSectionSoft, styles.hiwSection].join(' ')}
        aria-labelledby={'admin-guide-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Clinic admin guide'}</p>
            <h2 className={styles.pageHeading} id={'admin-guide-heading'}>
              {'How clinic admins run the Vaidhyaa portal.'}
            </h2>
          </div>
          <div>
            <ol className={styles.adminGuideGrid}>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'1'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M3 21h18'}></path>
                      <path d={'M5 21V7l7-4 7 4v14'}></path>
                      <path d={'M9 9h.01'}></path>
                      <path d={'M15 9h.01'}></path>
                      <path d={'M9 13h.01'}></path>
                      <path d={'M15 13h.01'}></path>
                      <path d={'M10 21v-4h4v4'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Register and verify your email'}</h3>
                <p>{'Create your login, verify the 6-digit email code, then sign in.'}</p>
              </li>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'2'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path
                        d={
                          'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                        }
                      ></path>
                      <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                      <circle cx={'20'} cy={'10'} r={'2'}></circle>
                    </svg>
                  </span>
                </div>
                <h3>{'Complete clinic setup'}</h3>
                <p>
                  {
                    'In Clinic setup, add doctors, services, hours, holidays, schedules and booking rules.'
                  }
                </p>
              </li>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'3'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'}></path>
                      <circle cx={'9'} cy={'7'} r={'4'}></circle>
                      <path d={'M22 21v-2a4 4 0 0 0-3-3.87'}></path>
                      <path d={'M16 3.13a4 4 0 0 1 0 7.75'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Add your team'}</h3>
                <p>
                  {
                    'In User management, add logins for doctors and clinic admins. Doctors get their own portal.'
                  }
                </p>
              </li>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'4'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                      <path d={'m9 12 2 2 4-4'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Choose how bookings are approved'}</h3>
                <p>
                  {
                    'In Settings, open Agent settings to choose Pending confirmation or Auto confirmation. Switch on the AI Voice Agent once setup is complete.'
                  }
                </p>
              </li>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'5'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z'}></path>
                      <path d={'M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Add approved answers'}</h3>
                <p>
                  {
                    'In Knowledge base, add and approve answers about fees, timings and policies. Anything else becomes a callback.'
                  }
                </p>
              </li>
              <li className={styles.adminGuideStep}>
                <div className={styles.adminGuideTop}>
                  <span className={styles.adminGuideNumber}>
                    {'Step '}
                    {'6'}
                  </span>
                  <span className={styles.adminGuideIcon} aria-hidden={'true'}>
                    <svg
                      aria-hidden={'true'}
                      focusable={'false'}
                      viewBox={'0 0 24 24'}
                      fill={'none'}
                      stroke={'currentColor'}
                      strokeWidth={'1.8'}
                      strokeLinecap={'round'}
                      strokeLinejoin={'round'}
                    >
                      <path d={'m3 7 2 2 4-4'}></path>
                      <path d={'m3 17 2 2 4-4'}></path>
                      <path d={'M13 6h8'}></path>
                      <path d={'M13 12h8'}></path>
                      <path d={'M13 18h8'}></path>
                    </svg>
                  </span>
                </div>
                <h3>{'Handle requests and track calls'}</h3>
                <p>
                  {
                    'Home shows what needs action. In Appointments, approve reschedules or cancellations, add phone or walk-in bookings and mark visits. Call inbox shows call outcomes; Activity log records changes.'
                  }
                </p>
              </li>
            </ol>
          </div>
          <div>
            <div className={styles.adminGuideNote}>
              <span className={styles.adminGuideNoteIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <circle cx={'12'} cy={'12'} r={'10'}></circle>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <p>
                <strong>{'You stay in control.'}</strong>
                {
                  ' Pause or resume the AI Voice Agent any time from Home or Settings. Your doctors, schedules and answers stay saved, and Activity log records portal changes.'
                }
              </p>
            </div>
          </div>
        </div>
      </section>
      <section
        className={[styles.pageSection, styles.hiwSection].join(' ')}
        aria-labelledby={'problem-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Why clinics switch'}</p>
            <h2 className={styles.pageHeading} id={'problem-heading'}>
              {'Missed calls are often the ones a clinic needed most.'}
            </h2>
          </div>
          <div className={styles.pageCardGrid}>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                    }
                  ></path>
                  <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                  <circle cx={'20'} cy={'10'} r={'2'}></circle>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Missed while you are consulting'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Clinic admins and receptionists can’t leave the desk to answer every call. Callers don’t wait — they dial the next clinic.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <circle cx={'12'} cy={'12'} r={'9'}></circle>
                  <path d={'M12 7v5l3 2'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'After-hours calls go to voicemail'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Patients call at night, early morning and on holidays. Missed calls become bookings for another clinic.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'The front desk is always tied up'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Reception repeats timings, fees and directions while walk-ins wait — and reschedules get missed.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/booking-safety'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Four promises'}</span>
              <span className={styles.relatedTitle}>{'Booking safety'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/workspace'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                  <path d={'m9 16 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'For admins, front desk & doctors'}</span>
              <span className={styles.relatedTitle}>{'Clinic workspace'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/pricing'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M3 21h18'}></path>
                  <path d={'M5 21V7l7-4 7 4v14'}></path>
                  <path d={'M9 9h.01'}></path>
                  <path d={'M15 9h.01'}></path>
                  <path d={'M9 13h.01'}></path>
                  <path d={'M15 13h.01'}></path>
                  <path d={'M10 21v-4h4v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Plans'}</span>
              <span className={styles.relatedTitle}>{'Pricing'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function BookingSafetyTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Booking safety'}</p>
          <h1 className={styles.pageTitle}>{'It never guesses. It books only on a clear yes.'}</h1>
          <p className={styles.pageLead}>
            {
              'A booking is a promise between a patient and your clinic. These are the four rules Vaidhyaa follows on every call so that promise is kept.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/demo'}>
              {'See a sample call '}
              <span aria-hidden={'true'}>{'▷'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/security'}>
              {'Security & privacy'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'promises-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Four promises'}</p>
            <h2 className={styles.pageHeading} id={'promises-heading'}>
              {'The rules behind every call.'}
            </h2>
          </div>
          <div className={styles.pageCardGridTwo}>
            <article className={[styles.pageCard, styles.promiseCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                  <path d={'m9 16 2 2 4-4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Only slots that are actually free'}</h3>
              <p className={styles.pageCardBody}>
                {
                  "Vaidhyaa offers the day's real open slots from your clinic hours, doctor schedules, holidays and booking rules — then rechecks the exact time before saving. If it just filled, it offers nearby slots instead."
                }
              </p>
            </article>
            <article className={[styles.pageCard, styles.promiseCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Nothing booked without a clear yes'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Doctor, service, date, time and contact number are read back to the patient. The appointment is created only after an explicit confirmation — not a maybe.'
                }
              </p>
            </article>
            <article className={[styles.pageCard, styles.promiseCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z'}></path>
                  <path d={'M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'No made-up answers, ever'}</h3>
              <p className={styles.pageCardBody}>
                {
                  "Fees, timings, services, doctor schedules and directions come from your clinic's own settings. Other questions are answered only from your knowledge base — otherwise Vaidhyaa registers a callback for your team."
                }
              </p>
            </article>
            <article className={[styles.pageCard, styles.promiseCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'
                    }
                  ></path>
                  <path d={'M3.2 12h5l1.8-3.5 3.5 7 1.8-3.5h5.5'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Emergency-aware by design'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Red-flag symptoms skip routine booking. Vaidhyaa directs the caller to emergency care immediately and records an emergency alert for clinic staff — it never diagnoses or advises on medication.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'table-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Promise by promise'}</p>
            <h2 className={styles.pageHeading} id={'table-heading'}>
              {'What Vaidhyaa promises — and how it keeps it.'}
            </h2>
          </div>
          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th scope={'col'}>{'Promise'}</th>
                  <th scope={'col'}>{'How Vaidhyaa keeps it'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope={'row'}>{'Never book a taken slot'}</th>
                  <td>
                    {'Offers only live open slots and rechecks the chosen time before saving.'}
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Never confirm without consent'}</th>
                  <td>
                    {
                      'Reads back doctor, service, date, time and phone — books only on a clear yes.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Never invent clinic answers'}</th>
                  <td>
                    {
                      'Answers from your clinic settings and knowledge base; anything else becomes a callback.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Never delay emergency help'}</th>
                  <td>
                    {
                      'Apparent emergencies are directed to emergency care at once and logged as an alert for staff.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Keep patients informed'}</th>
                  <td>
                    {
                      'WhatsApp confirmations go to the patient, doctor and clinic admins after every confirmed booking.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Keep the front desk in control'}</th>
                  <td>
                    {
                      'Reschedule requests and bookings that need approval wait for your team in “Needs your action”.'
                    }
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'compare-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'How it compares'}</p>
            <h2 className={styles.pageHeading} id={'compare-heading'}>
              {'More than a phone menu or a generic script.'}
            </h2>
            <p className={styles.pageSub}>
              {
                'A general look at how different ways of answering a clinic phone tend to behave. It describes common approaches, not any specific product.'
              }
            </p>
          </div>
          <div className={styles.tableScroll}>
            <table className={styles.compareTable}>
              <caption className={styles.srOnly}>
                {'Comparison of phone menus, generic AI scripts and Vaidhyaa'}
              </caption>
              <thead>
                <tr>
                  <th scope={'col'}>{'Capability'}</th>
                  <th scope={'col'}>{'Phone menu (IVR)'}</th>
                  <th scope={'col'}>{'Generic AI script'}</th>
                  <th scope={'col'}>{'Vaidhyaa'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope={'row'}>{'Understands natural speech, even mixed Tamil & English'}</th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markPartial}>{'Partial'}</span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {'Offers only real open slots from your hours, schedules & holidays'}
                  </th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markPartial}>{'Partial'}</span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {
                      'Reads back doctor, service, date, time and number — books only on a clear yes'
                    }
                  </th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markPartial}>{'Partial'}</span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {"Answers fees, timings and policies only from your clinic's own details"}
                  </th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markPartial}>{'Partial'}</span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {'Recognises red-flag symptoms and directs callers to emergency care at once'}
                  </th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Keeps reschedules and approvals in one front-desk queue'}</th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {
                      'Sends WhatsApp confirmations, 1 day & 3 hr reminders and a daily 08:00 summary'
                    }
                  </th>
                  <td>
                    <span className={styles.markNo}>
                      <span aria-hidden={'true'}>{'—'}</span>
                      <span className={styles.srOnly}>{'No'}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.markPartial}>{'Partial'}</span>
                  </td>
                  <td>
                    <span className={styles.markYes}>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      <span className={styles.srOnly}>{'Yes'}</span>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/workspace'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                  <path d={'m9 16 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'For admins, front desk & doctors'}</span>
              <span className={styles.relatedTitle}>{'Clinic workspace'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/pricing'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M3 21h18'}></path>
                  <path d={'M5 21V7l7-4 7 4v14'}></path>
                  <path d={'M9 9h.01'}></path>
                  <path d={'M15 9h.01'}></path>
                  <path d={'M9 13h.01'}></path>
                  <path d={'M15 13h.01'}></path>
                  <path d={'M10 21v-4h4v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Plans'}</span>
              <span className={styles.relatedTitle}>{'Pricing'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/security'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'11'} width={'16'} height={'10'} rx={'2'}></rect>
                  <path d={'M8 11V7a4 4 0 0 1 8 0v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Trust & retention'}</span>
              <span className={styles.relatedTitle}>{'Security & privacy'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function WorkspaceTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Clinic workspace'}</p>
          <h1 className={styles.pageTitle}>{'The call ends. The clinic stays in flow.'}</h1>
          <p className={styles.pageLead}>
            {
              'Every call becomes organized work: pending items to approve, callbacks to return, appointments to track and context for the doctor — all in one workspace.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/login?mode=register'}>
              {'Register your clinic '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/how-it-works'}>
              {'See the call journey'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'preview-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'A guided look inside'}</p>
            <h2 className={styles.pageHeading} id={'preview-heading'}>
              {'Switch between the clinic dashboard, the action list and the doctor portal.'}
            </h2>
          </div>
          <h3 className={styles.srOnly}>{'Interactive workspace preview'}</h3>
          <div className={styles.detailStage}>
            <WorkspacePreview />
          </div>
          <p className={styles.detailNote}>
            {
              'An illustrative preview with sample names and numbers. Your workspace shows your own clinic’s real appointments, callbacks and doctors.'
            }
          </p>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'features-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Everything in one place'}</p>
            <h2 className={styles.pageHeading} id={'features-heading'}>
              {'Built for the work that happens between calls.'}
            </h2>
          </div>
          <div className={styles.pageCardGrid}>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'m3 7 2 2 4-4'}></path>
                  <path d={'m3 17 2 2 4-4'}></path>
                  <path d={'M13 6h8'}></path>
                  <path d={'M13 12h8'}></path>
                  <path d={'M13 18h8'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Needs your action'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Pending confirmations and callback requests in one list — confirm, cancel or call back in a tap.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'3'} y={'4'} width={'18'} height={'18'} rx={'2'}></rect>
                  <path d={'M16 2v4'}></path>
                  <path d={'M8 2v4'}></path>
                  <path d={'M3 10h18'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Appointments'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Confirmed, visited and no-show lists, manual bookings, reschedule and cancellation requests.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'8'} y={'2'} width={'8'} height={'4'} rx={'1'}></rect>
                  <path
                    d={'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2'}
                  ></path>
                  <path d={'M12 11h4'}></path>
                  <path d={'M12 16h4'}></path>
                  <path d={'M8 11h.01'}></path>
                  <path d={'M8 16h.01'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Clinic setup'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Doctors, services, clinic hours, holidays and booking rules such as slot duration and patient capacity.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z'}></path>
                  <path d={'M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Knowledge base'}</h3>
              <p className={styles.pageCardBody}>
                {
                  "The clinic's own answers — fees, timings, policies and more — that Vaidhyaa is allowed to give."
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M22 12h-4l-3 9L9 3l-3 9H2'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Analytics & activity log'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Confirmed and visited trends, new vs follow-up patients, and a clear record of changes made in the portal.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'}></path>
                  <circle cx={'9'} cy={'7'} r={'4'}></circle>
                  <path d={'M22 21v-2a4 4 0 0 0-3-3.87'}></path>
                  <path d={'M16 3.13a4 4 0 0 1 0 7.75'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Roles for admins & doctors'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Clinic admins run the clinic; each doctor gets their own portal for the day’s queue, patient history and schedule.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'roles-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'One workspace, every role'}</p>
            <h2 className={styles.pageHeading} id={'roles-heading'}>
              {'What each person in the clinic sees.'}
            </h2>
          </div>
          <div className={styles.pageCardGrid}>
            <article className={[styles.pageCard, styles.roleCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M3 21h18'}></path>
                  <path d={'M5 21V7l7-4 7 4v14'}></path>
                  <path d={'M9 9h.01'}></path>
                  <path d={'M15 9h.01'}></path>
                  <path d={'M9 13h.01'}></path>
                  <path d={'M15 13h.01'}></path>
                  <path d={'M10 21v-4h4v4'}></path>
                </svg>
              </span>
              <p className={styles.pageEyebrow}>{'Clinic owners & admins'}</p>
              <h3 className={styles.pageCardTitle}>{'See the whole clinic day at a glance.'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Start on one dashboard of pending confirmations, callbacks and missed actions'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Confirm, cancel or reschedule appointments and add manual bookings'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Set up doctors, services, schedules, holidays and booking rules'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Review patient analytics — confirmed, new, follow-up and visited trends'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Switch the AI Voice Agent on or off whenever your clinic needs'}
                </li>
              </ul>
            </article>
            <article className={[styles.pageCard, styles.roleCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'8'} y={'2'} width={'8'} height={'4'} rx={'1'}></rect>
                  <path
                    d={'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2'}
                  ></path>
                  <path d={'M12 11h4'}></path>
                  <path d={'M12 16h4'}></path>
                  <path d={'M8 11h.01'}></path>
                  <path d={'M8 16h.01'}></path>
                </svg>
              </span>
              <p className={styles.pageEyebrow}>{'Front desk team'}</p>
              <h3 className={styles.pageCardTitle}>{'A clear list of what needs a human.'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'One “Needs your action” list for today’s pending requests'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Confirm or cancel bookings waiting for approval in one click'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Call patients back from registered callback requests with name, number and reason'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Add phone or walk-in appointments without double-booking'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Missed actions from the previous day stay visible until handled'}
                </li>
              </ul>
            </article>
            <article className={[styles.pageCard, styles.roleCard].join(' ')}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                    }
                  ></path>
                  <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                  <circle cx={'20'} cy={'10'} r={'2'}></circle>
                </svg>
              </span>
              <p className={styles.pageEyebrow}>{'Doctors'}</p>
              <h3 className={styles.pageCardTitle}>
                {'A portal built around the consultation day.'}
              </h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Today’s queue of confirmed and visited appointments'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Patient history and previous visits in one place'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Personal analytics — confirmed, new, follow-up and visited trends'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Own weekly hours, slot duration, capacity and holidays'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Private activity log, scoped to their own account'}
                </li>
              </ul>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/pricing'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M3 21h18'}></path>
                  <path d={'M5 21V7l7-4 7 4v14'}></path>
                  <path d={'M9 9h.01'}></path>
                  <path d={'M15 9h.01'}></path>
                  <path d={'M9 13h.01'}></path>
                  <path d={'M15 13h.01'}></path>
                  <path d={'M10 21v-4h4v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Plans'}</span>
              <span className={styles.relatedTitle}>{'Pricing'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/security'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'11'} width={'16'} height={'10'} rx={'2'}></rect>
                  <path d={'M8 11V7a4 4 0 0 1 8 0v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Trust & retention'}</span>
              <span className={styles.relatedTitle}>{'Security & privacy'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/calculator'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'2'} width={'16'} height={'20'} rx={'2'}></rect>
                  <path d={'M8 6h8'}></path>
                  <path d={'M8 11h.01'}></path>
                  <path d={'M12 11h.01'}></path>
                  <path d={'M16 11h.01'}></path>
                  <path d={'M8 15h.01'}></path>
                  <path d={'M12 15h.01'}></path>
                  <path d={'M16 15h.01'}></path>
                  <path d={'M8 19h.01'}></path>
                  <path d={'M12 19h.01'}></path>
                  <path d={'M16 19h.01'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Ten-second estimate'}</span>
              <span className={styles.relatedTitle}>{'Missed-call calculator'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function PricingTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Pricing'}</p>
          <h1 className={styles.pageTitle}>
            {'Plans sized to your clinic, not a one-size-fits-all licence.'}
          </h1>
          <p className={styles.pageLead}>
            {
              'Every plan starts with a conversation about your doctors, schedules and call volume — so the quote fits your clinic. No public price list, no surprise add-ons: just a clear quote before you commit.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <a
              className={landingStyles.primary}
              href={
                'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20plan%20enquiry&body=Clinic%20name%3A%0D%0ACity%3A%0D%0ANumber%20of%20doctors%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A'
              }
            >
              {'Get a quote '}
              <span aria-hidden={'true'}>{'→'}</span>
            </a>
            <Link className={landingStyles.secondary} href={'/login?mode=register'}>
              {'Register your clinic'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'plans-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Plans'}</p>
            <h2 className={styles.pageHeading} id={'plans-heading'}>
              {'Pick the starting point closest to your clinic.'}
            </h2>
            <p className={styles.pageSub}>
              {
                'Not sure which fits? Tell us about your clinic and we’ll recommend one — or tailor something in between.'
              }
            </p>
          </div>
          <div className={styles.priceGrid}>
            <article className={styles.priceCard}>
              <p className={styles.priceAudience}>{'Solo practice'}</p>
              <h3 className={styles.priceName}>{'Single Doctor'}</h3>
              <p className={styles.priceDesc}>
                {"For solo doctors who can't afford to miss a call while consulting."}
              </p>
              <div className={styles.priceBox}>
                <strong>{'Monthly plan'}</strong>
                <span>{"A quote sized to your clinic's call volume."}</span>
              </div>
              <ul className={styles.priceFeatures}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'24/7 AI voice receptionist on your clinic number'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Tamil, Hindi and English conversations'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Live-availability booking, status checks, cancellations and reschedule requests'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Clinic info answers, knowledge base and callbacks'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'WhatsApp confirmations to patient and doctor'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'1 day and 3 hr appointment reminders'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Daily 08:00 WhatsApp summary'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Clinic admin portal with guided clinic setup'}
                </li>
              </ul>
              <a
                className={[landingStyles.secondary, styles.priceCta].join(' ')}
                href={
                  'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20quote%20%E2%80%94%20Single%20Doctor&body=Clinic%20name%3A%0D%0ACity%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A'
                }
              >
                {'Get a quote'} <span aria-hidden={'true'}>{'→'}</span>
              </a>
            </article>
            <article className={[styles.priceCard, styles.priceCardFeatured].join(' ')}>
              <span className={styles.priceBadge}>{'Most clinics start here'}</span>
              <p className={styles.priceAudience}>{'2 or more doctors'}</p>
              <h3 className={styles.priceName}>{'Multi-Doctor Clinic'}</h3>
              <p className={styles.priceDesc}>
                {'For busy clinics with several doctors, services and schedules.'}
              </p>
              <div className={styles.priceBox}>
                <strong>{'Monthly plan'}</strong>
                <span>{'A quote sized to your doctors, schedules and call volume.'}</span>
              </div>
              <ul className={styles.priceFeatures}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Everything in Single Doctor'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Multiple doctors, services and doctor–service mappings'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Booking rules per doctor: slot duration and patient capacity'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'WhatsApp confirmations to patient, doctor and all active clinic admins'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Pending confirmations and reschedule requests for front-desk approval'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Doctor portal: today’s queue, patient history, analytics and own settings'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Role-based access for clinic admins and doctors'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Patient history and clinic activity log'}
                </li>
              </ul>
              <a
                className={[landingStyles.primary, styles.priceCta].join(' ')}
                href={
                  'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20quote%20%E2%80%94%20Multi-Doctor%20Clinic&body=Clinic%20name%3A%0D%0ACity%3A%0D%0ANumber%20of%20doctors%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A'
                }
              >
                {'Get a quote'} <span aria-hidden={'true'}>{'→'}</span>
              </a>
            </article>
            <article className={styles.priceCard}>
              <p className={styles.priceAudience}>{'Hospitals & groups'}</p>
              <h3 className={styles.priceName}>{'Hospital & Multi-Branch'}</h3>
              <p className={styles.priceDesc}>
                {'For hospitals and multi-branch groups that need a tailored rollout.'}
              </p>
              <div className={styles.priceBox}>
                <strong>{'Custom plan'}</strong>
                <span>{'Scope and pricing built around your branches.'}</span>
              </div>
              <ul className={styles.priceFeatures}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Everything in Multi-Doctor Clinic'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Custom scope for multi-branch and hospital groups'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Rollout planning branch by branch'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'A direct line to the team that sets up your clinic'}
                </li>
              </ul>
              <a
                className={[landingStyles.secondary, styles.priceCta].join(' ')}
                href={
                  'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20%E2%80%94%20Hospital%20%2F%20Multi-Branch%20enquiry&body=Organisation%3A%0D%0ACity%3A%0D%0ABranches%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AContact%20number%3A%0D%0A'
                }
              >
                {'Talk to us'} <span aria-hidden={'true'}>{'→'}</span>
              </a>
            </article>
          </div>
          <p className={styles.priceFootnote}>
            {
              'Plans are quote-based while we onboard clinics closely. WhatsApp confirmations, 1 day and 3 hr reminders, and the daily 08:00 admin summary are part of the platform — never a separate add-on.'
            }
          </p>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'included-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Included'}</p>
            <h2 className={styles.pageHeading} id={'included-heading'}>
              {'Every plan includes the essentials.'}
            </h2>
          </div>
          <div className={styles.pageCardGridTwo}>
            <div className={styles.pageCard}>
              <h3 className={styles.pageCardTitle}>{'On every call'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'24/7 call answering, all seven days'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Tamil, Hindi & English — with Tanglish code-switching'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Only live free slots, confirmed with the patient before booking'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Emergency-aware conversations and staff alerts'}
                </li>
              </ul>
            </div>
            <div className={styles.pageCard}>
              <h3 className={styles.pageCardTitle}>{'Around every booking'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'WhatsApp confirmations, reminders and daily summary'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Guided clinic setup and knowledge base'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Clinic admin and doctor portals'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Clinic-scoped, role-based access'}
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'quote-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'How it works'}</p>
            <h2 className={styles.pageHeading} id={'quote-heading'}>
              {'From first email to switched on.'}
            </h2>
          </div>
          <div className={styles.pageCardGrid}>
            <article className={styles.pageCard}>
              <p className={styles.priceAudience}>
                {'Step '}
                {'01'}
              </p>
              <h3 className={styles.pageCardTitle}>{'Tell us about your clinic'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Share your clinic name, city, number of doctors and roughly how many calls come in each day. Multi-branch groups can tell us about each location.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <p className={styles.priceAudience}>
                {'Step '}
                {'02'}
              </p>
              <h3 className={styles.pageCardTitle}>{'Get a clear quote'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'We put together a plan and scope in writing before you commit to anything — sized to your doctors, schedules and call volume.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <p className={styles.priceAudience}>
                {'Step '}
                {'03'}
              </p>
              <h3 className={styles.pageCardTitle}>{'Set up and switch on'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Complete the guided clinic setup — doctors and services, clinic hours, doctor schedules, booking rules and your knowledge base — then switch the AI Voice Agent on.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section
        className={styles.pageSectionSoft}
        id={'pricing-faq'}
        aria-labelledby={'pricing-faq-heading'}
      >
        <div className={styles.pageSectionInner}>
          <div className={styles.pageProse}>
            <p className={styles.pageEyebrow}>{'Pricing FAQ'}</p>
            <h2 className={styles.pageHeading} id={'pricing-faq-heading'}>
              {'Common pricing questions'}
            </h2>
            <div>
              <div className={styles.faqList}>
                <details className={styles.faqItem} name="pricing-faq" open>
                  <summary
                    className={styles.faqButton}
                    id="pricing--pricing-faq-button-0"
                    aria-controls="pricing--pricing-faq-panel-0"
                  >
                    <span>{'How is pricing decided?'}</span>
                    <span className={styles.faqIcon} aria-hidden={'true'}></span>
                  </summary>
                  <div className={styles.faqAnswer} id="pricing--pricing-faq-panel-0">
                    <p>
                      {
                        "Plans are sized around your clinic's call volume and setup — how many doctors you have, how many calls come in and which capabilities you need. Tell us about your clinic and we'll share a clear quote before you commit to anything."
                      }
                    </p>
                  </div>
                </details>
                <details className={styles.faqItem} name="pricing-faq">
                  <summary
                    className={styles.faqButton}
                    id="pricing--pricing-faq-button-1"
                    aria-controls="pricing--pricing-faq-panel-1"
                  >
                    <span>{'Are WhatsApp confirmations and reminders included?'}</span>
                    <span className={styles.faqIcon} aria-hidden={'true'}></span>
                  </summary>
                  <div className={styles.faqAnswer} id="pricing--pricing-faq-panel-1">
                    <p>
                      {
                        'Yes. WhatsApp confirmations, 1 day and 3 hr reminders, and the daily 08:00 admin summary are part of the Vaidhyaa platform — not a separate add-on.'
                      }
                    </p>
                  </div>
                </details>
                <details className={styles.faqItem} name="pricing-faq">
                  <summary
                    className={styles.faqButton}
                    id="pricing--pricing-faq-button-2"
                    aria-controls="pricing--pricing-faq-panel-2"
                  >
                    <span>{'What do we need to set up before going live?'}</span>
                    <span className={styles.faqIcon} aria-hidden={'true'}></span>
                  </summary>
                  <div className={styles.faqAnswer} id="pricing--pricing-faq-panel-2">
                    <p>
                      {
                        'A guided clinic setup walks you through adding doctors and services, clinic hours, doctor schedules and booking rules. You then add your fees, timings and policies to the knowledge base and switch the AI Voice Agent on from Settings.'
                      }
                    </p>
                  </div>
                </details>
                <details className={styles.faqItem} name="pricing-faq">
                  <summary
                    className={styles.faqButton}
                    id="pricing--pricing-faq-button-3"
                    aria-controls="pricing--pricing-faq-panel-3"
                  >
                    <span>{'How do I get a quote or a walkthrough?'}</span>
                    <span className={styles.faqIcon} aria-hidden={'true'}></span>
                  </summary>
                  <div className={styles.faqAnswer} id="pricing--pricing-faq-panel-3">
                    <p>
                      {
                        'Email vaidhyaaenterprises@gmail.com with your clinic name, city, number of doctors and approximate calls per day. We will get back to you with next steps and a plan that fits.'
                      }
                    </p>
                  </div>
                </details>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/security'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'11'} width={'16'} height={'10'} rx={'2'}></rect>
                  <path d={'M8 11V7a4 4 0 0 1 8 0v4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Trust & retention'}</span>
              <span className={styles.relatedTitle}>{'Security & privacy'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/calculator'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'2'} width={'16'} height={'20'} rx={'2'}></rect>
                  <path d={'M8 6h8'}></path>
                  <path d={'M8 11h.01'}></path>
                  <path d={'M12 11h.01'}></path>
                  <path d={'M16 11h.01'}></path>
                  <path d={'M8 15h.01'}></path>
                  <path d={'M12 15h.01'}></path>
                  <path d={'M16 15h.01'}></path>
                  <path d={'M8 19h.01'}></path>
                  <path d={'M12 19h.01'}></path>
                  <path d={'M16 19h.01'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Ten-second estimate'}</span>
              <span className={styles.relatedTitle}>{'Missed-call calculator'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/faq'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Questions clinics ask'}</span>
              <span className={styles.relatedTitle}>{'FAQ'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function SecurityTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Security & privacy'}</p>
          <h1 className={styles.pageTitle}>{'Built to be trusted with your clinic’s calls.'}</h1>
          <p className={styles.pageLead}>
            {
              'A voice agent hears patient names, phone numbers and health concerns. Vaidhyaa is designed so that information is handled carefully, kept inside your clinic’s workspace and not kept longer than it should be.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/login?mode=register'}>
              {'Register your clinic '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/privacy'}>
              {'Read the privacy policy'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'safeguards-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Safeguards'}</p>
            <h2 className={styles.pageHeading} id={'safeguards-heading'}>
              {'Four safeguards on every call and every login.'}
            </h2>
          </div>
          <div className={styles.pageCardGridTwo}>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'11'} width={'16'} height={'10'} rx={'2'}></rect>
                  <path d={'M8 11V7a4 4 0 0 1 8 0v4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Role-based, clinic-scoped access'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Clinic admins manage their own clinic. Doctors see their own queue, patient history, schedule and activity log. Every request is revalidated with the server.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Designed to say “I don’t know”'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Vaidhyaa never diagnoses, never advises on medication and never invents fees or timings. Unknown questions become callback requests for your team.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'
                    }
                  ></path>
                  <path d={'M3.2 12h5l1.8-3.5 3.5 7 1.8-3.5h5.5'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Emergencies are never queued'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Apparent emergency calls stop routine booking, direct the caller to emergency care and record an emergency alert for clinic staff.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <circle cx={'12'} cy={'12'} r={'9'}></circle>
                  <path d={'M12 7v5l3 2'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Data does not sit around forever'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Call logs and transcripts are permanently deleted after 45 days by a daily cleanup job, and portal activity entries are kept for three calendar months.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'retention-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Data retention'}</p>
            <h2 className={styles.pageHeading} id={'retention-heading'}>
              {'Data does not sit around forever.'}
            </h2>
            <p className={styles.pageSub}>
              {
                'Retention is built into the platform so patient call data is cleaned up automatically while your clinic’s appointment records stay intact.'
              }
            </p>
          </div>
          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th scope={'col'}>{'What'}</th>
                  <th scope={'col'}>{'How long it is kept'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope={'row'}>{'Call logs and transcripts'}</th>
                  <td>
                    {
                      'Kept while linked records need them, then permanently deleted once older than 45 days by a daily cleanup job.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>
                    {'Appointments, patient records, callbacks and emergency records'}
                  </th>
                  <td>
                    {
                      'Preserved as part of the clinic’s records even after call logs are cleaned up.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'Portal activity log'}</th>
                  <td>
                    {
                      'Administrator and doctor activity entries are kept for three calendar months.'
                    }
                  </td>
                </tr>
                <tr>
                  <th scope={'row'}>{'WhatsApp one-time codes'}</th>
                  <td>
                    {
                      'Generated in memory and stored only as hashes — never in the notification outbox.'
                    }
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'never-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSplit}>
            <div>
              <p className={styles.pageEyebrow}>{'Boundaries'}</p>
              <h2 className={styles.pageHeading} id={'never-heading'}>
                {'What Vaidhyaa will never do.'}
              </h2>
              <p className={styles.pageSub}>
                {
                  'Trust is built as much by what an AI receptionist refuses to do as by what it can do. These boundaries are part of how the receptionist is designed.'
                }
              </p>
            </div>
            <div>
              <div className={styles.pageCard}>
                <ul className={styles.pageCheckList}>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    {'Diagnose a condition, recommend treatment or advise on medication.'}
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    {'Invent clinic details such as fees, timings, doctors or directions.'}
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    {
                      'Confirm an appointment without reading back the details and getting a clear yes.'
                    }
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    {'Put an apparent emergency through a routine booking flow.'}
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    {'Show one clinic’s data to another clinic or to a patient portal.'}
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'providers-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSplit}>
            <div>
              <p className={styles.pageEyebrow}>{'Service providers'}</p>
              <h2 className={styles.pageHeading} id={'providers-heading'}>
                {'The specialists behind the scenes.'}
              </h2>
              <p className={styles.pageSub}>
                {
                  'To answer a phone call and send WhatsApp updates, Vaidhyaa relies on established communication and speech technology providers who process data on our behalf.'
                }
              </p>
            </div>
            <div>
              <div className={styles.pageCard}>
                <ul className={styles.pageCheckList}>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    <span>
                      <strong>{'Speech & language AI:'}</strong>
                      {' Sarvam powers speech recognition and voice conversations.'}
                    </span>
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    <span>
                      <strong>{'Telephony:'}</strong>
                      {' Twilio routes inbound calls to your clinic’s voice agent.'}
                    </span>
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    <span>
                      <strong>{'WhatsApp messaging:'}</strong>
                      {
                        ' messaging providers deliver appointment confirmations, reminders and daily summaries.'
                      }
                    </span>
                  </li>
                  <li>
                    <span aria-hidden={'true'}>{'✓'}</span>
                    <span>
                      <strong>{'Hosting & database:'}</strong>
                      {
                        ' infrastructure providers host the Vaidhyaa platform and store clinic records.'
                      }
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'report-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageProse}>
            <h2 id={'report-heading'}>{'Questions or a security concern?'}</h2>
            <p>
              {
                'If you have a question about how your clinic’s data is handled, or you believe an account has been accessed without permission, email us at'
              }{' '}
              <a href={'mailto:vaidhyaaenterprises@gmail.com'}>{'vaidhyaaenterprises@gmail.com'}</a>
              {
                ' with your clinic name and a short description. Please do not include patient medical details in the email.'
              }
            </p>
            <p>
              {
                'For more detail on what is collected, how it is used and how to request changes, read our '
              }
              <Link href={'/privacy'}>{'Privacy policy'}</Link>
              {' and'} <Link href={'/terms'}>{'Terms of service'}</Link>
              {'.'}
            </p>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/calculator'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <rect x={'4'} y={'2'} width={'16'} height={'20'} rx={'2'}></rect>
                  <path d={'M8 6h8'}></path>
                  <path d={'M8 11h.01'}></path>
                  <path d={'M12 11h.01'}></path>
                  <path d={'M16 11h.01'}></path>
                  <path d={'M8 15h.01'}></path>
                  <path d={'M12 15h.01'}></path>
                  <path d={'M16 15h.01'}></path>
                  <path d={'M8 19h.01'}></path>
                  <path d={'M12 19h.01'}></path>
                  <path d={'M16 19h.01'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Ten-second estimate'}</span>
              <span className={styles.relatedTitle}>{'Missed-call calculator'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/faq'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Questions clinics ask'}</span>
              <span className={styles.relatedTitle}>{'FAQ'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/demo'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                  <path d={'M16 2v6'}></path>
                  <path d={'m13 5 3 3 3-3'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Interactive demo'}</span>
              <span className={styles.relatedTitle}>{'See a sample call'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function CalculatorTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Ten-second estimate'}</p>
          <h1 className={styles.pageTitle}>{'What could missed calls mean for your clinic?'}</h1>
          <p className={styles.pageLead}>
            {
              'Move three sliders to see an illustration of the consultations that could go unanswered each month — and across a year.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/pricing'}>
              {'See plans & pricing '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/demo'}>
              {'See a sample call'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'calculator-heading'}>
        <div className={styles.pageSectionInner}>
          <h2 className={styles.srOnly} id={'calculator-heading'}>
            {'Missed-call estimate calculator'}
          </h2>
          <div className={styles.detailStageNarrow}>
            <MissedCallCalculator />
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'guide-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'How to read it'}</p>
            <h2 className={styles.pageHeading} id={'guide-heading'}>
              {'A sensible estimate, not a promise.'}
            </h2>
            <p className={styles.pageSub}>
              {
                'The calculator only multiplies the numbers you choose. It does not assume every missed call becomes a booking — it simply shows the size of the opportunity your phone line already represents.'
              }
            </p>
          </div>
          <div className={styles.pageCardGrid}>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                  <path d={'M16 2v6'}></path>
                  <path d={'m13 5 3 3 3-3'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Start with the calls you miss'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Count the calls that ring out during consultations, at lunch, after closing or on holidays. Even a small number adds up across a month.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 12 0V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3'
                    }
                  ></path>
                  <path d={'M8 15v1a6 6 0 0 0 12 0v-4'}></path>
                  <circle cx={'20'} cy={'10'} r={'2'}></circle>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Use your real consultation value'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Set the average value of one visit at your clinic — not the highest package, just a typical consultation.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M3 21h18'}></path>
                  <path d={'M5 21V7l7-4 7 4v14'}></path>
                  <path d={'M9 9h.01'}></path>
                  <path d={'M15 9h.01'}></path>
                  <path d={'M9 13h.01'}></path>
                  <path d={'M15 13h.01'}></path>
                  <path d={'M10 21v-4h4v4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Compare with your plans'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Bring the monthly figure to a conversation about plans. We’ll size a quote to your doctors and call volume.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/faq'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Questions clinics ask'}</span>
              <span className={styles.relatedTitle}>{'FAQ'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/demo'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                  <path d={'M16 2v6'}></path>
                  <path d={'m13 5 3 3 3-3'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Interactive demo'}</span>
              <span className={styles.relatedTitle}>{'See a sample call'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/how-it-works'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z'
                    }
                  ></path>
                  <path d={'M5 3v4'}></path>
                  <path d={'M3 5h4'}></path>
                  <path d={'M19 17v4'}></path>
                  <path d={'M17 19h4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Journey & setup'}</span>
              <span className={styles.relatedTitle}>{'How it works'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function FaqTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Questions clinics ask'}</p>
          <h1 className={styles.pageTitle}>
            {'Straight answers before you bring Vaidhyaa into your clinic.'}
          </h1>
          <p className={styles.pageLead}>
            {
              'Languages, bookings, emergencies, WhatsApp updates, data and getting started — here is what clinic teams ask us most.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/login?mode=register'}>
              {'Register your clinic '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <Link className={landingStyles.secondary} href={'/contact'}>
              {'Ask us something else'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'faq-heading'}>
        <div className={styles.pageSectionInner}>
          <h2 className={styles.srOnly} id={'faq-heading'}>
            {'Frequently asked questions'}
          </h2>
          <div className={styles.faqWrap}>
            <div className={styles.faqList}>
              <details className={styles.faqItem} name="faq-faq" open>
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-0"
                  aria-controls="faq--faq-panel-0"
                >
                  <span>{'What exactly does Vaidhyaa do?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-0">
                  <p>
                    {
                      "Vaidhyaa is an AI voice receptionist for your clinic. It answers calls day and night in Tamil, Hindi or English, books appointments from doctors' live availability, checks appointment status, takes cancellation and reschedule requests, answers questions from your clinic's own details, and registers callbacks for your staff."
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-1"
                  aria-controls="faq--faq-panel-1"
                >
                  <span>{'Will patients know they are talking to an AI?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-1">
                  <p>
                    {
                      "Vaidhyaa speaks naturally in the caller's language and is upfront about what it is: if a patient asks, it tells them they are speaking with the clinic's virtual assistant."
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-2"
                  aria-controls="faq--faq-panel-2"
                >
                  <span>{'What if a patient describes an emergency or severe pain?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-2">
                  <p>
                    {
                      'Emergencies come first. Vaidhyaa stops routine booking and directs the caller to local emergency services or the nearest emergency department straight away, and records an emergency alert for the clinic team. It never diagnoses, recommends treatment or advises on medication.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-3"
                  aria-controls="faq--faq-panel-3"
                >
                  <span>{'Does Vaidhyaa replace my receptionist?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-3">
                  <p>
                    {
                      'No — it works alongside your front desk. Vaidhyaa answers every call, including after hours and busy periods, while your team stays focused on patients. Anything that needs a human — pending confirmations, callback requests or missed actions — shows up in one “Needs your action” list in the clinic dashboard.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-4"
                  aria-controls="faq--faq-panel-4"
                >
                  <span>{'Which languages does Vaidhyaa speak?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-4">
                  <p>
                    {
                      'Tamil, Hindi and English — including natural code-switching like Tanglish, so patients can speak the way they actually do.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-5"
                  aria-controls="faq--faq-panel-5"
                >
                  <span>{'Could Vaidhyaa book a slot that is already taken?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-5">
                  <p>
                    {
                      'No. Vaidhyaa offers only slots generated from your clinic hours, doctor schedules, holidays and booking rules. It rechecks the exact time before booking and reads back the doctor, service, date, time and contact number for an explicit yes before anything is saved.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-6"
                  aria-controls="faq--faq-panel-6"
                >
                  <span>{"What happens if a patient asks something Vaidhyaa doesn't know?"}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-6">
                  <p>
                    {
                      "It doesn't guess. Fees, timings, services, doctor schedules and directions come from your clinic's own settings, and other questions are answered from your knowledge base only when it is confident. Otherwise Vaidhyaa offers a callback and registers the request with the patient's name, number and reason for your team."
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-7"
                  aria-controls="faq--faq-panel-7"
                >
                  <span>{'Will patients and doctors get confirmations and reminders?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-7">
                  <p>
                    {
                      'Yes. When an appointment is booked, WhatsApp confirmations go to the patient, the assigned doctor and active clinic admins. Patients receive reminders 1 day and 3 hr before a confirmed appointment, and admins get a daily summary at 08:00 IST.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-8"
                  aria-controls="faq--faq-panel-8"
                >
                  <span>{"Do I need to change my clinic's phone number or software?"}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-8">
                  <p>
                    {
                      "Vaidhyaa is configured with your clinic's own phone number, so there's no new number for patients to learn. Your team works from one web workspace for clinic admins and doctors — no new hardware, and no separate app for patients."
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-9"
                  aria-controls="faq--faq-panel-9"
                >
                  <span>{'How do I know what Vaidhyaa did on a call?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-9">
                  <p>
                    {
                      'Every call is logged with an outcome and a short summary, and appointment, cancellation, reschedule and callback actions land in the clinic workspace. Your Home dashboard shows pending confirmations, callbacks, missed actions and the day’s bookings, while analytics show confirmed and visited trends.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-10"
                  aria-controls="faq--faq-panel-10"
                >
                  <span>{"Who can see our clinic's data?"}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-10">
                  <p>
                    {
                      'Access is role-based and clinic-scoped. Clinic admins manage their own clinic; doctors get their own portal, queue, settings and activity log. Call logs and transcripts are permanently deleted after 45 days, and sessions are revalidated with the server. You can read more on the Security & privacy page.'
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-11"
                  aria-controls="faq--faq-panel-11"
                >
                  <span>{'Can I switch Vaidhyaa off?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-11">
                  <p>
                    {
                      "Yes. The AI Voice Agent has an on/off switch in your dashboard and Settings. Turning it off pauses your clinic's voice agent; turning it back on resumes it with the same setup."
                    }
                  </p>
                </div>
              </details>
              <details className={styles.faqItem} name="faq-faq">
                <summary
                  className={styles.faqButton}
                  id="faq--faq-button-12"
                  aria-controls="faq--faq-panel-12"
                >
                  <span>{'How do I get started?'}</span>
                  <span className={styles.faqIcon} aria-hidden={'true'}></span>
                </summary>
                <div className={styles.faqAnswer} id="faq--faq-panel-12">
                  <p>
                    {
                      'Register your clinic and complete the guided clinic setup: add doctors and services, set clinic hours and doctor schedules, define booking rules, then build your knowledge base. When your clinic is ready, switch on the AI Voice Agent from your dashboard or Settings. Questions? Email vaidhyaaenterprises@gmail.com.'
                    }
                  </p>
                </div>
              </details>
            </div>
            <div>
              <div className={styles.faqHelp}>
                <div>
                  <h2>{'Still have a question?'}</h2>
                  <p>
                    {
                      'Ask about your clinic’s doctors, schedules or call volume — or request a walkthrough and we’ll show you how Vaidhyaa would fit.'
                    }
                  </p>
                  <p>
                    {'Planning a budget?'}{' '}
                    <Link href={'/pricing#pricing-faq'}>{'See pricing questions'}</Link>
                    {'.'}
                  </p>
                </div>
                <div className={styles.faqHelpActions}>
                  <a
                    className={landingStyles.primary}
                    href={
                      'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20walkthrough%20request&body=Clinic%20name%3A%0D%0ACity%3A%0D%0APhone%3A%0D%0A'
                    }
                  >
                    {'Request a walkthrough'}
                  </a>
                  <a
                    className={landingStyles.secondary}
                    href={'mailto:vaidhyaaenterprises@gmail.com'}
                  >
                    {'Email us'}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'explore-next-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Keep exploring'}</p>
            <h2 className={styles.pageHeading} id={'explore-next-heading'}>
              {'Want the detail on something else?'}
            </h2>
          </div>
          <div className={styles.relatedGrid}>
            <Link className={styles.relatedCard} href={'/demo'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
                    }
                  ></path>
                  <path d={'M16 2v6'}></path>
                  <path d={'m13 5 3 3 3-3'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Interactive demo'}</span>
              <span className={styles.relatedTitle}>{'See a sample call'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/how-it-works'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z'
                    }
                  ></path>
                  <path d={'M5 3v4'}></path>
                  <path d={'M3 5h4'}></path>
                  <path d={'M19 17v4'}></path>
                  <path d={'M17 19h4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Journey & setup'}</span>
              <span className={styles.relatedTitle}>{'How it works'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
            <Link className={styles.relatedCard} href={'/booking-safety'}>
              <span className={styles.relatedIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <span className={styles.relatedEyebrow}>{'Four promises'}</span>
              <span className={styles.relatedTitle}>{'Booking safety'}</span>
              <span className={styles.relatedLink}>
                {'Open '}
                <span aria-hidden={'true'}>{'→'}</span>
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

function AboutTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'About Vaidhyaa'}</p>
          <h1 className={styles.pageTitle}>
            {'We’re building the front desk every Indian clinic deserves.'}
          </h1>
          <p className={styles.pageLead}>
            {
              'Vaidhyaa is an AI voice receptionist made for Indian clinics — one that speaks Tamil, Hindi and English, knows your doctors and schedules, and makes sure a patient call never goes unanswered.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <Link className={landingStyles.primary} href={'/login?mode=register'}>
              {'Register your clinic '}
              <span aria-hidden={'true'}>{'→'}</span>
            </Link>
            <a
              className={landingStyles.secondary}
              href={
                'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20walkthrough%20request&body=Clinic%20name%3A%0D%0ACity%3A%0D%0APhone%3A%0D%0A'
              }
            >
              {'Talk to us'}
            </a>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'why-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSplit}>
            <div>
              <p className={styles.pageEyebrow}>{'Why Vaidhyaa exists'}</p>
              <h2 className={styles.pageHeading} id={'why-heading'}>
                {
                  'Clinics shouldn’t have to choose between caring for patients and answering the phone.'
                }
              </h2>
            </div>
            <div>
              <p className={styles.pageSub}>
                {
                  'In a busy Indian clinic, the phone rings while the doctor is mid-consultation, while the front desk is handling walk-ins, during lunch, and long after the shutter is down. Callers rarely leave a voicemail — they simply call the next clinic.'
                }
              </p>
              <p className={styles.pageSub}>
                {
                  'The people who lose out are both the patients, who wanted a clear answer in the language they think in, and the clinic team, who spend their day repeating timings and fees instead of focusing on the person in front of them.'
                }
              </p>
              <p className={styles.pageSub}>
                {
                  'Vaidhyaa was built to close that gap: an AI receptionist that answers every call, understands Tamil, Hindi and English, works from your clinic’s real schedule, and turns each conversation into organised work for your team.'
                }
              </p>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'principles-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'What we believe'}</p>
            <h2 className={styles.pageHeading} id={'principles-heading'}>
              {'Four principles behind every call.'}
            </h2>
          </div>
          <div className={styles.pageCardGridTwo}>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Speak the patient’s language'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Healthcare in India happens in Tamil, Hindi, English — often all three in one sentence. Vaidhyaa is built to follow the way people actually speak.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'}></path>
                  <path d={'m9 12 2 2 4-4'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Earn trust call by call'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'A booking is a promise. Vaidhyaa checks availability, confirms every detail aloud and never guesses an answer about your clinic.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path
                    d={
                      'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'
                    }
                  ></path>
                  <path d={'M3.2 12h5l1.8-3.5 3.5 7 1.8-3.5h5.5'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Put safety before automation'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Some calls are not appointments. Red-flag symptoms go straight to emergency guidance and a staff alert, with no routine booking flow in the way.'
                }
              </p>
            </article>
            <article className={styles.pageCard}>
              <span className={styles.pageCardIcon} aria-hidden={'true'}>
                <svg
                  aria-hidden={'true'}
                  focusable={'false'}
                  viewBox={'0 0 24 24'}
                  fill={'none'}
                  stroke={'currentColor'}
                  strokeWidth={'1.8'}
                  strokeLinecap={'round'}
                  strokeLinejoin={'round'}
                >
                  <path d={'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'}></path>
                  <circle cx={'9'} cy={'7'} r={'4'}></circle>
                  <path d={'M22 21v-2a4 4 0 0 0-3-3.87'}></path>
                  <path d={'M16 3.13a4 4 0 0 1 0 7.75'}></path>
                </svg>
              </span>
              <h3 className={styles.pageCardTitle}>{'Work alongside the front desk'}</h3>
              <p className={styles.pageCardBody}>
                {
                  'Vaidhyaa handles the repetitive calls and hands the human decisions — approvals, callbacks, exceptions — to your team in one clear list.'
                }
              </p>
            </article>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'is-isnt-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'Clarity'}</p>
            <h2 className={styles.pageHeading} id={'is-isnt-heading'}>
              {'What Vaidhyaa is — and what it isn’t.'}
            </h2>
            <p className={styles.pageSub}>
              {
                'We would rather be clear about the boundaries than overpromise. Knowing what Vaidhyaa does not do is part of trusting what it does.'
              }
            </p>
          </div>
          <div className={styles.pageCardGridTwo}>
            <div className={styles.pageCard}>
              <h3 className={styles.pageCardTitle}>{'What Vaidhyaa is'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'A 24/7 AI voice receptionist on your clinic’s phone number.'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Fluent in Tamil, Hindi and English, including natural code-switching like Tanglish.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {'Books only from live availability, and only after the caller clearly confirms.'}
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Sends WhatsApp confirmations, 1 day and 3 hr reminders, and a daily 08:00 admin summary.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Gives clinic admins and doctors one calm workspace for appointments, callbacks and patient history.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'✓'}</span>
                  {
                    'Recognises apparent emergencies and points callers to emergency care straight away.'
                  }
                </li>
              </ul>
            </div>
            <div className={styles.pageCardSoft}>
              <h3 className={styles.pageCardTitle}>{'What it isn’t'}</h3>
              <ul className={styles.pageCheckList}>
                <li>
                  <span aria-hidden={'true'}>{'—'}</span>
                  {
                    'Not a doctor — it never diagnoses, recommends treatment or advises on medication.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'—'}</span>
                  {
                    'Not an emergency service — it helps callers get emergency care and alerts your staff.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'—'}</span>
                  {
                    'Not a billing or payment ledger — Vaidhyaa handles bookings and communication, not payments.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'—'}</span>
                  {
                    'Not a generic script — it answers from your clinic’s own details or offers a callback.'
                  }
                </li>
                <li>
                  <span aria-hidden={'true'}>{'—'}</span>
                  {
                    'Not a replacement for your front desk — it hands human decisions to your team in one clear list.'
                  }
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'contact-about-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageProse}>
            <h2 id={'contact-about-heading'}>{'Built by Vaidhyaa Enterprises'}</h2>
            <p>
              {
                'Vaidhyaa is designed, built and supported by the team at Vaidhyaa Enterprises. We work closely with clinics during setup so the voice agent reflects how each clinic actually runs — its doctors, services, schedules and rules.'
              }
            </p>
            <p>
              {'Want to see how it would work for your clinic? Write to us at'}{' '}
              <a href={'mailto:vaidhyaaenterprises@gmail.com'}>{'vaidhyaaenterprises@gmail.com'}</a>
              {' or'} <Link href={'/contact'}>{'see all the ways to reach us'}</Link>
              {'.'}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

function ContactTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Contact'}</p>
          <h1 className={styles.pageTitle}>{'Talk to us about your clinic.'}</h1>
          <p className={styles.pageLead}>
            {
              'Questions about plans, setup or a walkthrough? Email us with a few details about your clinic and we’ll get back to you with clear next steps.'
            }
          </p>
          <div className={styles.pageHeroActions}>
            <a
              className={landingStyles.primary}
              href={
                'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20plan%20enquiry&body=Clinic%20name%3A%0D%0ACity%3A%0D%0ANumber%20of%20doctors%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A'
              }
            >
              {'Get a quote '}
              <span aria-hidden={'true'}>{'→'}</span>
            </a>
            <Link className={landingStyles.secondary} href={'/pricing'}>
              {'See plans'}
            </Link>
          </div>
        </div>
      </section>
      <section className={styles.pageSection} aria-labelledby={'contact-options-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSectionHead}>
            <p className={styles.pageEyebrow}>{'How can we help?'}</p>
            <h2 className={styles.pageHeading} id={'contact-options-heading'}>
              {'Pick the option that suits you best.'}
            </h2>
            <p className={styles.pageSub}>
              {'Everything starts with an email to'}{' '}
              <a className={styles.contactEmail} href={'mailto:vaidhyaaenterprises@gmail.com'}>
                {'vaidhyaaenterprises@gmail.com'}
              </a>
              {
                '. Use one of the pre-filled options below and we’ll have the right context from the first reply.'
              }
            </p>
          </div>
          <div>
            <div className={styles.contactGrid}>
              <article className={styles.contactCard}>
                <h2>{'Get a quote'}</h2>
                <p>
                  {
                    'Tell us your clinic’s name, city, number of doctors and approximate calls per day. We’ll put together a plan and quote that fits your clinic.'
                  }
                </p>
                <a
                  className={landingStyles.primary}
                  href={
                    'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20plan%20enquiry&body=Clinic%20name%3A%0D%0ACity%3A%0D%0ANumber%20of%20doctors%3A%0D%0AApproximate%20calls%20per%20day%3A%0D%0AAnything%20else%20we%20should%20know%3A%0D%0A'
                  }
                >
                  {'Email for a quote '}
                  <span aria-hidden={'true'}>{'→'}</span>
                </a>
              </article>
              <article className={styles.contactCard}>
                <h2>{'Request a walkthrough'}</h2>
                <p>
                  {
                    'See how a call becomes a booking and how the clinic workspace fits your team. Share your clinic name, city and the best number to reach you.'
                  }
                </p>
                <a
                  className={landingStyles.secondary}
                  href={
                    'mailto:vaidhyaaenterprises@gmail.com?subject=Vaidhyaa%20walkthrough%20request&body=Clinic%20name%3A%0D%0ACity%3A%0D%0APhone%3A%0D%0A'
                  }
                >
                  {'Request a walkthrough'}
                </a>
              </article>
              <article className={styles.contactCard}>
                <h2>{'General enquiries'}</h2>
                <p>
                  {
                    'Already using Vaidhyaa, or just have a question that doesn’t fit above? Write to us directly and we’ll point you in the right direction.'
                  }
                </p>
                <a className={styles.contactEmail} href={'mailto:vaidhyaaenterprises@gmail.com'}>
                  {'vaidhyaaenterprises@gmail.com'}
                </a>
              </article>
            </div>
          </div>
        </div>
      </section>
      <section className={styles.pageSectionSoft} aria-labelledby={'include-heading'}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageSplit}>
            <div>
              <p className={styles.pageEyebrow}>{'Help us help you'}</p>
              <h2 className={styles.pageHeading} id={'include-heading'}>
                {'What to include in your email.'}
              </h2>
              <p className={styles.pageSub}>
                {
                  'A few details up front mean we can answer with something useful instead of asking you to repeat yourself.'
                }
              </p>
              <div>
                <Link className={landingStyles.primary} href={'/login?mode=register'}>
                  {'Or register your clinic now '}
                  <span aria-hidden={'true'}>{'→'}</span>
                </Link>
              </div>
            </div>
            <div>
              <div className={styles.pageCardGridTwo}>
                <div className={styles.pageCard}>
                  <ul className={styles.pageCheckList}>
                    <li>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      {'Your clinic’s name and city'}
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      {'Number of doctors and branches (if more than one)'}
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      {'Approximate number of calls your clinic receives each day'}
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      {'Languages your patients usually speak'}
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'✓'}</span>
                      {
                        'Anything specific you want to solve — after-hours calls, missed bookings, reminders or reschedules'
                      }
                    </li>
                  </ul>
                </div>
                <div className={styles.pageCardSoft}>
                  <h3 className={styles.pageCardTitle}>{'Prefer to explore on your own?'}</h3>
                  <ul className={styles.pageCheckList}>
                    <li>
                      <span aria-hidden={'true'}>{'→'}</span>
                      <Link href={'/demo'}>{'See a sample call in three languages'}</Link>
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'→'}</span>
                      <Link href={'/pricing'}>{'Explore plans and pricing'}</Link>
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'→'}</span>
                      <Link href={'/booking-safety'}>{'Read the booking-safety promises'}</Link>
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'→'}</span>
                      <Link href={'/security'}>{'Security, privacy and data retention'}</Link>
                    </li>
                    <li>
                      <span aria-hidden={'true'}>{'→'}</span>
                      <Link href={'/faq'}>{'Frequently asked questions'}</Link>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function PrivacyTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Legal'}</p>
          <h1 className={styles.pageTitle}>{'Privacy policy'}</h1>
          <p className={styles.pageLead}>
            {
              'This policy explains what information Vaidhyaa collects when a clinic uses our AI voice receptionist and workspace, how that information is used, and how long it is kept.'
            }
          </p>
          <div className={styles.legalMeta}>
            <span>{'Last updated: 18 December 2026'}</span>
            <span>{'Applies to: vaidhyaa.vercel.app and the Vaidhyaa platform'}</span>
          </div>
        </div>
      </section>
      <section className={styles.pageSection}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageProse}>
            <div>
              <nav className={styles.tocCard} aria-label={'On this page'}>
                <p className={styles.tocTitle}>{'On this page'}</p>
                <ul className={styles.tocList}>
                  <li>
                    <a href={'#information-we-collect'}>{'Information we collect'}</a>
                  </li>
                  <li>
                    <a href={'#how-we-use-information'}>{'How we use information'}</a>
                  </li>
                  <li>
                    <a href={'#clinic-control'}>{'Your clinic’s control'}</a>
                  </li>
                  <li>
                    <a href={'#sharing'}>{'When information is shared'}</a>
                  </li>
                  <li>
                    <a href={'#retention'}>{'How long information is kept'}</a>
                  </li>
                  <li>
                    <a href={'#security'}>{'Security'}</a>
                  </li>
                  <li>
                    <a href={'#your-choices'}>{'Your choices'}</a>
                  </li>
                  <li>
                    <a href={'#changes'}>{'Changes to this policy'}</a>
                  </li>
                  <li>
                    <a href={'#contact'}>{'Contact us'}</a>
                  </li>
                </ul>
              </nav>
            </div>
            <p>
              {
                'Vaidhyaa is an AI voice receptionist and clinic workspace operated by Vaidhyaa Enterprises (“Vaidhyaa”, “we”, “us”). Clinics and their authorised staff use Vaidhyaa to answer patient calls, manage appointments and keep their teams informed. In this policy, “clinic” means the healthcare provider that has registered to use Vaidhyaa, and “you” means a visitor to this website, a clinic user, or a person whose information is handled through the service.'
              }
            </p>
            <p>
              {
                'If you are a patient, your clinic is responsible for your medical records and for deciding how your health information is used. Requests about medical records or treatment should be made to your clinic directly.'
              }
            </p>
            <section id={'information-we-collect'}>
              <h2>{'1. Information we collect'}</h2>
              <h3>{'Clinic and staff account information'}</h3>
              <p>
                {
                  'When a clinic registers, we collect details such as the clinic’s name, contact information, the names and roles of its administrators and doctors, login credentials (including one-time WhatsApp verification codes), and notification preferences.'
                }
              </p>
              <h3>{'Clinic configuration and knowledge base'}</h3>
              <p>
                {
                  'To answer calls accurately, the clinic provides information such as doctors, services, consultation fees, clinic hours, doctor schedules, holidays, booking rules, contact details and knowledge-base entries (for example timings, policies and directions).'
                }
              </p>
              <h3>{'Patient call and appointment information'}</h3>
              <p>
                {
                  'When a patient calls a clinic’s Vaidhyaa number, the service handles the information the caller shares — such as name, phone number, the reason for the call, preferred doctor or time, and appointment history. Calls produce records such as a call outcome, a short summary, a transcript, appointments, callback requests and, where relevant, emergency alerts. Vaidhyaa offers a callback when a question falls outside the clinic’s configured information.'
                }
              </p>
              <h3>{'Portal activity and usage information'}</h3>
              <p>
                {
                  'Actions taken inside the Vaidhyaa workspace — such as confirming or cancelling an appointment, changing settings or updating clinic information — are recorded in an activity log along with the account that made the change.'
                }
              </p>
              <h2 id={'how-we-use-information'}>{'2. How we use information'}</h2>
              <ul>
                <li>
                  {
                    'To answer inbound calls and hold natural conversations in Tamil, Hindi or English.'
                  }
                </li>
                <li>
                  {
                    'To check live availability, create or request appointments, check appointment status, and register cancellations, reschedules and callbacks.'
                  }
                </li>
                <li>
                  {
                    'To send WhatsApp confirmations to patients, doctors and clinic admins, appointment reminders 1 day and 3 hr before a visit, and a daily admin summary at 08:00 IST.'
                  }
                </li>
                <li>
                  {
                    'To show clinic teams their dashboard, patient history, analytics and activity log.'
                  }
                </li>
                <li>
                  {
                    'To direct apparent emergency calls to emergency care and record an emergency alert for clinic staff.'
                  }
                </li>
                <li>{'To operate, secure, troubleshoot and improve the Vaidhyaa service.'}</li>
                <li>{'To respond to enquiries sent to us by email.'}</li>
              </ul>
              <h2 id={'clinic-control'}>{'3. Your clinic’s control over information'}</h2>
              <p>
                {
                  'Each clinic decides what information Vaidhyaa may use when answering its calls — its doctors, services, fees, schedules, booking rules and knowledge-base entries. Access to the workspace is role-based and clinic-scoped: clinic admins manage their own clinic, and doctors see their own queue, patient history, analytics, schedule and activity log. We do not use one clinic’s patient data to answer another clinic’s calls.'
                }
              </p>
              <h2 id={'sharing'}>{'4. When information is shared'}</h2>
              <p>{'Information is shared only as needed to run the service:'}</p>
              <ul>
                <li>
                  <strong>{'With the clinic and its authorised staff'}</strong>
                  {
                    ' — through the clinic workspace and WhatsApp notifications sent to the patient, the assigned doctor and active clinic admins.'
                  }
                </li>
                <li>
                  <strong>{'With service providers'}</strong>
                  {
                    ' — speech and language AI (Sarvam), telephony (Twilio), WhatsApp messaging providers, and hosting and database providers that process information on our behalf to deliver the service.'
                  }
                </li>
                <li>
                  <strong>{'For legal reasons'}</strong>
                  {' — where required by applicable law, regulation or valid legal process.'}
                </li>
              </ul>
              <p>
                {
                  'We do not sell clinic or patient information, and we do not use it for third-party advertising.'
                }
              </p>
              <h2 id={'retention'}>{'5. How long information is kept'}</h2>
              <p>
                {
                  'Retention periods are built into the platform. When call logs are cleaned up, the clinic’s appointment and patient records are preserved as part of the clinic’s records.'
                }
              </p>
              <div className={styles.tableScroll}>
                <table className={styles.dataTable}>
                  <thead>
                    <tr>
                      <th scope={'col'}>{'Type of information'}</th>
                      <th scope={'col'}>{'Retention'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope={'row'}>{'Call logs and transcripts'}</th>
                      <td>
                        {
                          'Kept while linked records need them, then permanently deleted once older than 45 days by a daily cleanup job.'
                        }
                      </td>
                    </tr>
                    <tr>
                      <th scope={'row'}>
                        {'Appointments, patient records, callbacks and emergency records'}
                      </th>
                      <td>
                        {
                          'Preserved as part of the clinic’s records even after call logs are cleaned up.'
                        }
                      </td>
                    </tr>
                    <tr>
                      <th scope={'row'}>{'Portal activity log'}</th>
                      <td>
                        {
                          'Administrator and doctor activity entries are kept for three calendar months.'
                        }
                      </td>
                    </tr>
                    <tr>
                      <th scope={'row'}>{'WhatsApp one-time codes'}</th>
                      <td>
                        {
                          'Generated in memory and stored only as hashes — never in the notification outbox.'
                        }
                      </td>
                    </tr>
                    <tr>
                      <th scope={'row'}>{'Call inbox view'}</th>
                      <td>
                        {
                          'Calls can be viewed in the clinic workspace for a rolling 30-day window. Call logs and transcripts are still permanently deleted once older than 45 days by the daily cleanup job.'
                        }
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <h2 id={'security'}>{'6. Security'}</h2>
              <p>
                {
                  'We use role-based, clinic-scoped access, server-side session validation and time-limited WhatsApp verification codes stored only as hashes. Access to production systems is limited to team members who need it to operate and support the service. You can read more on our '
                }
                <Link href={'/security'}>{'Security & privacy'}</Link>{' '}
                {
                  'page. No method of transmission or storage is completely secure, so please avoid sharing information that is not needed for your enquiry.'
                }
              </p>
              <h2 id={'your-choices'}>{'7. Your choices and requests'}</h2>
              <p>
                {
                  'Clinic administrators can review and update clinic information, knowledge-base entries and staff accounts inside the workspace. If you would like to access, correct or delete information handled through a clinic, please contact your clinic first, as the clinic controls its records. You can also email us at'
                }{' '}
                <a href={'mailto:vaidhyaaenterprises@gmail.com'}>
                  {'vaidhyaaenterprises@gmail.com'}
                </a>
                {
                  ' and we will help where appropriate. You can opt out of non-essential email communication at any time; service and appointment notifications sent on behalf of a clinic are part of the service.'
                }
              </p>
              <h2 id={'changes'}>{'8. Changes to this policy'}</h2>
              <p>
                {
                  'We may update this policy as the service changes. When we do, we will revise the “Last updated” date at the top of this page. Clinics are encouraged to review this page periodically.'
                }
              </p>
              <h2 id={'contact'}>{'9. Contact us'}</h2>
              <p>
                {'For privacy questions or requests, email'}{' '}
                <a href={'mailto:vaidhyaaenterprises@gmail.com'}>
                  {'vaidhyaaenterprises@gmail.com'}
                </a>
                {
                  ' with your clinic name (if applicable) and a clear description of your request. Please do not include patient medical details in your email.'
                }
              </p>
            </section>
          </div>
        </div>
      </section>
    </>
  );
}

function TermsTopic() {
  return (
    <>
      <section className={styles.pageHero}>
        <div className={styles.pageHeroInner}>
          <p className={styles.pageEyebrow}>{'Legal'}</p>
          <h1 className={styles.pageTitle}>{'Terms of service'}</h1>
          <p className={styles.pageLead}>
            {
              'These Terms govern use of the Vaidhyaa AI voice receptionist platform and this website by clinics, doctors and their authorised staff.'
            }
          </p>
          <div className={styles.legalMeta}>
            <span>{'Last updated: 18 December 2026'}</span>
            <span>{'Applies to: vaidhyaa.vercel.app and the Vaidhyaa platform'}</span>
          </div>
        </div>
      </section>
      <section className={styles.pageSection}>
        <div className={styles.pageSectionInner}>
          <div className={styles.pageProse}>
            <div>
              <nav className={styles.tocCard} aria-label={'On this page'}>
                <p className={styles.tocTitle}>{'On this page'}</p>
                <ul className={styles.tocList}>
                  <li>
                    <a href={'#the-service'}>{'The service'}</a>
                  </li>
                  <li>
                    <a href={'#clinic-responsibilities'}>{'Clinic responsibilities'}</a>
                  </li>
                  <li>
                    <a href={'#emergencies'}>{'Emergencies & medical information'}</a>
                  </li>
                  <li>
                    <a href={'#third-party-services'}>{'Messaging & third-party services'}</a>
                  </li>
                  <li>
                    <a href={'#accounts'}>{'Accounts & access'}</a>
                  </li>
                  <li>
                    <a href={'#acceptable-use'}>{'Acceptable use'}</a>
                  </li>
                  <li>
                    <a href={'#fees'}>{'Fees & plans'}</a>
                  </li>
                  <li>
                    <a href={'#data'}>{'Data & privacy'}</a>
                  </li>
                  <li>
                    <a href={'#availability'}>{'Availability & changes'}</a>
                  </li>
                  <li>
                    <a href={'#liability'}>{'Limitation of liability'}</a>
                  </li>
                  <li>
                    <a href={'#termination'}>{'Suspension & termination'}</a>
                  </li>
                  <li>
                    <a href={'#governing-law'}>{'Governing law'}</a>
                  </li>
                  <li>
                    <a href={'#contact'}>{'Contact us'}</a>
                  </li>
                </ul>
              </nav>
            </div>
            <p>
              {
                'These Terms of service (“Terms”) are an agreement between Vaidhyaa Enterprises (“Vaidhyaa”, “we”, “us”) and the clinic or healthcare organisation that registers to use Vaidhyaa, together with its authorised administrators, doctors and staff (collectively, “you” or the “clinic”). By registering, accessing or using Vaidhyaa, you agree to these Terms. If you use Vaidhyaa on behalf of a clinic, you confirm that you are authorised to accept these Terms for that clinic.'
              }
            </p>
            <section id={'the-service'}>
              <h2>{'1. The service'}</h2>
              <p>
                {
                  'Vaidhyaa provides an AI voice receptionist and web workspace for clinics. Using the clinic’s own configuration — doctors, services, fees, clinic hours, doctor schedules, holidays, booking rules and knowledge base — the voice agent answers inbound calls in Tamil, Hindi and English, offers available appointment slots, confirms details with the caller before booking, checks appointment status, registers cancellation, reschedule and callback requests, answers questions from clinic information, and records calls with an outcome and summary. The workspace lets clinic admins and doctors manage appointments, callbacks, patient history, analytics, schedules and settings, and sends WhatsApp confirmations, reminders and daily summaries.'
                }
              </p>
              <p>
                {
                  'Vaidhyaa is an administrative and communication tool. It is not a medical provider and does not provide medical advice, diagnosis, treatment or emergency services.'
                }
              </p>
              <h2 id={'clinic-responsibilities'}>{'2. Clinic responsibilities'}</h2>
              <ul>
                <li>
                  {
                    'Provide accurate, complete and up-to-date clinic information, including doctors, services, fees, timings, schedules, holidays, booking rules and knowledge-base entries, and review them regularly.'
                  }
                </li>
                <li>
                  {
                    'Keep appointment schedules and availability current so Vaidhyaa does not offer slots that are not genuinely available.'
                  }
                </li>
                <li>
                  {
                    'Ensure only authorised people hold administrator, front-desk and doctor accounts, keep login credentials and verification codes secure, and remove access when roles change.'
                  }
                </li>
                <li>
                  {
                    'Obtain any consents required by applicable law for communicating with patients — including WhatsApp confirmations, reminders and summaries — and for recording and transcribing calls.'
                  }
                </li>
                <li>
                  {
                    'Respond to callback requests, pending confirmations, emergency alerts and other items that need a human decision, and comply with all applicable laws and professional obligations in your jurisdiction.'
                  }
                </li>
              </ul>
              <h2 id={'emergencies'}>{'3. Emergencies and medical information'}</h2>
              <p>
                {
                  'Vaidhyaa is designed to recognise apparent emergency situations, avoid routine booking, direct callers to emergency care or local emergency services, and record an emergency alert for clinic staff. Vaidhyaa is not an emergency service, and alerts are not monitored by Vaidhyaa. Your clinic remains responsible for clinical decisions, for following up alerts in the workspace, and for the medical care it provides. Vaidhyaa does not diagnose, recommend treatment or advise on medication.'
                }
              </p>
              <h2 id={'third-party-services'}>
                {'4. WhatsApp notifications and third-party services'}
              </h2>
              <p>
                {
                  'Calls, speech processing and WhatsApp notifications depend on third-party providers, including speech and language AI, telephony, WhatsApp messaging and hosting providers. Those services are subject to their own terms and policies, and delivery of calls or messages can be affected by network, provider or device issues beyond our control. Vaidhyaa does not guarantee delivery of every message or uninterrupted availability of third-party networks.'
                }
              </p>
              <h2 id={'accounts'}>{'5. Accounts and access'}</h2>
              <p>
                {
                  'Clinic administrators control who is added to their clinic’s workspace and what role they have. Access is clinic-scoped and role-based. You are responsible for activity carried out through your clinic’s accounts. Notify us promptly at'
                }{' '}
                <a href={'mailto:vaidhyaaenterprises@gmail.com'}>
                  {'vaidhyaaenterprises@gmail.com'}
                </a>
                {' if you believe an account has been compromised or misused.'}
              </p>
              <h2 id={'acceptable-use'}>{'6. Acceptable use'}</h2>
              <p>{'You agree not to:'}</p>
              <ul>
                <li>{'Use Vaidhyaa for any unlawful, harmful or fraudulent purpose.'}</li>
                <li>
                  {
                    'Provide false or misleading clinic information, or use the service to impersonate another clinic or person.'
                  }
                </li>
                <li>
                  {
                    'Attempt to bypass access controls, probe or disrupt the service, or access data belonging to another clinic.'
                  }
                </li>
                <li>
                  {
                    'Use the service to give medical advice, diagnosis or treatment, or in any way that does not comply with applicable healthcare regulations.'
                  }
                </li>
              </ul>
              <h2 id={'fees'}>{'7. Fees and plans'}</h2>
              <p>
                {
                  'Vaidhyaa plans are quote-based. The plan, scope and fees agreed with your clinic in writing apply to your use of the service. Unless your agreed plan states otherwise, fees are exclusive of applicable taxes. WhatsApp confirmations, reminders and the daily admin summary are part of the platform as described in your plan.'
                }
              </p>
              <h2 id={'data'}>{'8. Data and privacy'}</h2>
              <p>
                {'Our '}
                <Link href={'/privacy'}>{'Privacy policy'}</Link>
                {
                  ' explains what information Vaidhyaa handles, how it is used, who it is shared with and how long it is kept. Our'
                }{' '}
                <Link href={'/security'}>{'Security & privacy'}</Link>
                {
                  ' page summarises access and retention practices. Your clinic is responsible for the accuracy of its clinic records and for responding to patient requests about medical records. Call logs and transcripts are permanently deleted after 45 days by a daily cleanup job, while appointments, patient records, callbacks and emergency records are preserved as part of the clinic’s records.'
                }
              </p>
              <h2 id={'availability'}>{'9. Availability and changes'}</h2>
              <p>
                {
                  'We work to keep Vaidhyaa available and reliable, but the service is provided on an “as available” basis and may occasionally be unavailable for maintenance, updates or reasons beyond our control. We may improve, modify or discontinue features of the service over time. Where a change materially affects your plan, we will make reasonable efforts to notify your clinic.'
                }
              </p>
              <h2 id={'liability'}>{'10. Limitation of liability'}</h2>
              <p>
                {
                  'To the maximum extent permitted by applicable law, Vaidhyaa is not liable for indirect, incidental, special or consequential losses, or for loss of profits, revenue, goodwill or data, arising out of or related to use of the service. Vaidhyaa is not liable for clinical outcomes, decisions made by clinic staff, or the availability or performance of third-party telephony, speech or messaging services. Nothing in these Terms limits liability that cannot be limited under applicable law.'
                }
              </p>
              <h2 id={'termination'}>{'11. Suspension and termination'}</h2>
              <p>
                {
                  'We may suspend or terminate access to the service if these Terms are breached, if required by law, or if an account is misused. Your clinic may stop using the service by contacting us. On termination, we will handle clinic and call data in line with our Privacy policy and any agreed plan terms.'
                }
              </p>
              <h2 id={'governing-law'}>{'12. Governing law'}</h2>
              <p>
                {
                  'These Terms are governed by the laws of India. Subject to applicable law, the courts in India have exclusive jurisdiction over disputes arising out of or in connection with these Terms or the service.'
                }
              </p>
              <h2 id={'contact'}>{'13. Contact us'}</h2>
              <p>
                {'Questions about these Terms? Email'}{' '}
                <a href={'mailto:vaidhyaaenterprises@gmail.com'}>
                  {'vaidhyaaenterprises@gmail.com'}
                </a>
                {' with your clinic name and question. You can also read our '}
                <Link href={'/privacy'}>{'Privacy policy'}</Link>
                {' and'} <Link href={'/security'}>{'Security & privacy'}</Link>
                {' pages.'}
              </p>
            </section>
          </div>
        </div>
      </section>
    </>
  );
}

const pages = {
  demo: DemoTopic,
  'how-it-works': HowItWorksTopic,
  'booking-safety': BookingSafetyTopic,
  workspace: WorkspaceTopic,
  pricing: PricingTopic,
  security: SecurityTopic,
  calculator: CalculatorTopic,
  faq: FaqTopic,
  about: AboutTopic,
  contact: ContactTopic,
  privacy: PrivacyTopic,
  terms: TermsTopic,
};

export function LandingTopicPage({ topic }: { topic: LandingTopic }) {
  const Page = pages[topic];
  return (
    <main className={styles.pageMain}>
      <Page />
    </main>
  );
}
