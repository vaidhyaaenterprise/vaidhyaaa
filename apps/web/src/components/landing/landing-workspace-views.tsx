import styles from './LandingTopicContent.module.css';

export const workspaceViews = {
  home: {
    main: (
      <>
        <header className={styles.wpHeader}>
          <div>
            <p className={styles.wpKicker}>{'Home'}</p>
            <h3>{'Your clinic day at a glance'}</h3>
          </div>
          <span className={styles.wpAgentToggle}>
            <span className={styles.wpToggleDot} aria-hidden={'true'}></span>
            {'AI Voice Agent '}
            <b>{'On'}</b>
          </span>
        </header>
        <div className={styles.wpBanner}>
          <div>
            <p className={styles.wpBannerKicker}>{'Good morning'}</p>
            <p className={styles.wpBannerTitle}>
              {'Vaidhyaa answered every call while your team cared for patients.'}
            </p>
          </div>
          <span className={styles.wpBannerChip}>{'24/7 · Tamil · Hindi · English'}</span>
        </div>
        <div className={styles.wpCardGrid3}>
          <div className={[styles.wpCard, styles.wpCardAction].join(' ')}>
            <span className={styles.wpCardLabel}>{'Pending confirmations'}</span>
            <strong>{'2'}</strong>
            <span>{'Reschedule requests waiting'}</span>
          </div>
          <div className={styles.wpCard}>
            <span className={styles.wpCardLabel}>{'Callbacks needed'}</span>
            <strong>{'1'}</strong>
            <span>{'Patient asked for a callback'}</span>
          </div>
          <div className={styles.wpCard}>
            <span className={styles.wpCardLabel}>{'Emergency alerts'}</span>
            <strong>{'0'}</strong>
            <span>{'No emergency alerts today'}</span>
          </div>
        </div>
        <div className={styles.wpGrid2}>
          <div className={styles.wpCard}>
            <div className={styles.wpCardHead}>
              <h4>{'Today’s summary'}</h4>
              <span>{'Sample data'}</span>
            </div>
            <dl className={styles.wpSummaryList}>
              <div>
                <dt>{'Confirmed appointments'}</dt>
                <dd>{'8'}</dd>
              </div>
              <div>
                <dt>{'Visited'}</dt>
                <dd>{'3'}</dd>
              </div>
              <div>
                <dt>{'Pending confirmations'}</dt>
                <dd>{'2'}</dd>
              </div>
              <div>
                <dt>{'Callback requests'}</dt>
                <dd>{'1'}</dd>
              </div>
            </dl>
          </div>
          <div className={styles.wpCard}>
            <div className={styles.wpCardHead}>
              <h4>{'Next appointments'}</h4>
              <span>{'Today'}</span>
            </div>
            <ul className={styles.wpApptList}>
              <li>
                <time>{'10:30 AM'}</time>
                <div>
                  <strong>{'Anitha'}</strong>
                  <span>{'Dr. Prem · Cardiology'}</span>
                </div>
                <em className={styles.wpBadgeConfirmed}>{'Confirmed'}</em>
              </li>
              <li>
                <time>{'11:15 AM'}</time>
                <div>
                  <strong>{'Ramesh'}</strong>
                  <span>{'Dr. Prem · Cardiology'}</span>
                </div>
                <em className={styles.wpBadgePending}>{'Reschedule requested'}</em>
              </li>
              <li>
                <time>{'12:00 PM'}</time>
                <div>
                  <strong>{'Meena'}</strong>
                  <span>{'Dr. Prem · Cardiology'}</span>
                </div>
                <em className={styles.wpBadgeConfirmed}>{'Confirmed'}</em>
              </li>
            </ul>
          </div>
        </div>
        <div className={styles.wpRecentCall}>
          <span className={styles.wpRecentIcon} aria-hidden={'true'}>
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
          <div>
            <strong>{'Latest call'}</strong>
            <span>
              {
                'Book an appointment → Appointment created · Anitha with Dr. Prem, tomorrow at 10:30 AM'
              }
            </span>
          </div>
          <em className={styles.wpBadgeConfirmed}>{'Handled by Vaidhyaa'}</em>
        </div>
      </>
    ),
    nav: (
      <>
        <div className={styles.wpNavActive}>
          <svg
            className={styles.wpNavIcon}
            aria-hidden={'true'}
            focusable={'false'}
            viewBox={'0 0 24 24'}
            fill={'none'}
            stroke={'currentColor'}
            strokeWidth={'1.8'}
            strokeLinecap={'round'}
            strokeLinejoin={'round'}
          >
            <path d={'M3 10.5 12 3l9 7.5'}></path>
            <path d={'M5 9.5V21h14V9.5'}></path>
            <path d={'M9.5 21v-6h5v6'}></path>
          </svg>
          <span>{'Home'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Appointments'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Call inbox'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Patient history'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Analytics'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Activity log'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Knowledge base'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Clinic setup'}</span>
        </div>
      </>
    ),
    user: (
      <>
        <span className={styles.wpAvatar} aria-hidden={'true'}>
          {'CA'}
        </span>
        <div>
          <strong>{'Clinic admin'}</strong>
          <span>{'Sample clinic'}</span>
        </div>
      </>
    ),
  },
  actions: {
    main: (
      <>
        <header className={styles.wpHeader}>
          <div>
            <p className={styles.wpKicker}>{'Home · Needs your action'}</p>
            <h3>{'What needs a human, in one list'}</h3>
          </div>
          <span className={styles.wpCountBadge}>{'3 open'}</span>
        </header>
        <section className={styles.wpSection} aria-label={'Pending confirmations preview'}>
          <h4 className={styles.wpSectionTitle}>
            {'Pending confirmations '}
            <span>{'2'}</span>
          </h4>
          <div className={styles.wpActionCard}>
            <div className={styles.wpActionText}>
              <strong>{'Ramesh'}</strong>
              <span>{'Dr. Prem · Cardiology — move tomorrow 11:15 AM → Friday 11:00 AM'}</span>
              <small>{'From a phone call · 12 min ago'}</small>
            </div>
            <div className={styles.wpButtons} aria-hidden={'true'}>
              <span className={styles.wpBtnPrimary}>{'Confirm'}</span>
              <span className={styles.wpBtnGhost}>{'Cancel'}</span>
            </div>
          </div>
          <div className={styles.wpActionCard}>
            <div className={styles.wpActionText}>
              <strong>{'Suresh'}</strong>
              <span>{'Dr. Prem · Cardiology — new booking, tomorrow 4:30 PM'}</span>
              <small>{'From a phone call · 26 min ago'}</small>
            </div>
            <div className={styles.wpButtons} aria-hidden={'true'}>
              <span className={styles.wpBtnPrimary}>{'Confirm'}</span>
              <span className={styles.wpBtnGhost}>{'Cancel'}</span>
            </div>
          </div>
        </section>
        <section className={styles.wpSection} aria-label={'Callback requests preview'}>
          <h4 className={styles.wpSectionTitle}>
            {'Callback requests '}
            <span>{'1'}</span>
          </h4>
          <div className={styles.wpActionCard}>
            <div className={styles.wpActionText}>
              <strong>{'Lakshmi'}</strong>
              <span>
                {'Asked whether the clinic accepts her insurance for an upcoming consultation.'}
              </span>
              <small>{'Name, number and reason saved with the request'}</small>
            </div>
            <div className={styles.wpButtons} aria-hidden={'true'}>
              <span className={styles.wpBtnPrimary}>{'Call back'}</span>
              <span className={styles.wpBtnGhost}>{'Done'}</span>
            </div>
          </div>
        </section>
        <p className={styles.wpFootnote}>
          <svg
            className={styles.inlineIcon}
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
          {'Missed actions stay visible until someone on your team handles them.'}
        </p>
      </>
    ),
    nav: (
      <>
        <div className={styles.wpNavActive}>
          <svg
            className={styles.wpNavIcon}
            aria-hidden={'true'}
            focusable={'false'}
            viewBox={'0 0 24 24'}
            fill={'none'}
            stroke={'currentColor'}
            strokeWidth={'1.8'}
            strokeLinecap={'round'}
            strokeLinejoin={'round'}
          >
            <path d={'M3 10.5 12 3l9 7.5'}></path>
            <path d={'M5 9.5V21h14V9.5'}></path>
            <path d={'M9.5 21v-6h5v6'}></path>
          </svg>
          <span>{'Home'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Appointments'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Call inbox'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Patient history'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Analytics'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Activity log'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Knowledge base'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Clinic setup'}</span>
        </div>
      </>
    ),
    user: (
      <>
        <span className={styles.wpAvatar} aria-hidden={'true'}>
          {'CA'}
        </span>
        <div>
          <strong>{'Clinic admin'}</strong>
          <span>{'Sample clinic'}</span>
        </div>
      </>
    ),
  },
  doctor: {
    main: (
      <>
        <header className={styles.wpHeader}>
          <div>
            <p className={styles.wpKicker}>{'Doctor portal'}</p>
            <h3>{'Today’s queue'}</h3>
          </div>
          <span className={styles.wpCountBadge}>{'Dr. Prem · Cardiology'}</span>
        </header>
        <div className={styles.wpCardGrid3}>
          <div className={styles.wpCard}>
            <span className={styles.wpCardLabel}>{'Today’s appointments'}</span>
            <strong>{'8'}</strong>
            <span>{'Confirmed & visited'}</span>
          </div>
          <div className={styles.wpCard}>
            <span className={styles.wpCardLabel}>{'Visited'}</span>
            <strong>{'3'}</strong>
            <span>{'Queue moving smoothly'}</span>
          </div>
          <div className={styles.wpCard}>
            <span className={styles.wpCardLabel}>{'Next patient'}</span>
            <strong>{'10:30'}</strong>
            <span>{'Anitha · Follow-up'}</span>
          </div>
        </div>
        <div className={styles.wpGrid2}>
          <div className={styles.wpCard}>
            <div className={styles.wpCardHead}>
              <h4>{'Queue'}</h4>
              <span>{'Today'}</span>
            </div>
            <ul className={styles.wpApptList}>
              <li>
                <time>{'09:45 AM'}</time>
                <div>
                  <strong>{'Kavitha'}</strong>
                  <span>{'New patient'}</span>
                </div>
                <em className={styles.wpBadgeVisited}>{'Visited'}</em>
              </li>
              <li>
                <time>{'10:30 AM'}</time>
                <div>
                  <strong>{'Anitha'}</strong>
                  <span>{'Follow-up'}</span>
                </div>
                <em className={styles.wpBadgeConfirmed}>{'Confirmed'}</em>
              </li>
              <li>
                <time>{'11:15 AM'}</time>
                <div>
                  <strong>{'Ramesh'}</strong>
                  <span>{'Follow-up'}</span>
                </div>
                <em className={styles.wpBadgePending}>{'Pending'}</em>
              </li>
            </ul>
          </div>
          <div className={styles.wpCard}>
            <div className={styles.wpCardHead}>
              <h4>{'Last 30 days'}</h4>
              <span>{'Your patients'}</span>
            </div>
            <div
              className={styles.wpBars}
              role={'img'}
              aria-label={
                'Illustrative analytics: 62 confirmed, 55 visited, 41 follow-ups and 21 new patients.'
              }
            >
              <div className={styles.wpBarRow}>
                <span className={styles.wpBarLabel}>{'Confirmed'}</span>
                <span className={styles.wpBarTrack}>
                  <span className={styles.wpBarFill}></span>
                </span>
                <span className={styles.wpBarValue}>{'62'}</span>
              </div>
              <div className={styles.wpBarRow}>
                <span className={styles.wpBarLabel}>{'Visited'}</span>
                <span className={styles.wpBarTrack}>
                  <span className={styles.wpBarFill}></span>
                </span>
                <span className={styles.wpBarValue}>{'55'}</span>
              </div>
              <div className={styles.wpBarRow}>
                <span className={styles.wpBarLabel}>{'Follow-ups'}</span>
                <span className={styles.wpBarTrack}>
                  <span className={styles.wpBarFill}></span>
                </span>
                <span className={styles.wpBarValue}>{'41'}</span>
              </div>
              <div className={styles.wpBarRow}>
                <span className={styles.wpBarLabel}>{'New patients'}</span>
                <span className={styles.wpBarTrack}>
                  <span className={styles.wpBarFill}></span>
                </span>
                <span className={styles.wpBarValue}>{'21'}</span>
              </div>
            </div>
          </div>
        </div>
        <p className={styles.wpFootnote}>
          <svg
            className={styles.inlineIcon}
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
          {'Each doctor gets their own queue, patient history, analytics, hours and activity log.'}
        </p>
      </>
    ),
    nav: (
      <>
        <div className={styles.wpNavActive}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Today'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Patient history'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Analytics'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Activity log'}</span>
        </div>
        <div className={styles.wpNavItem}>
          <svg
            className={styles.wpNavIcon}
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
          <span>{'Settings'}</span>
        </div>
      </>
    ),
    user: (
      <>
        <span className={styles.wpAvatar} aria-hidden={'true'}>
          {'DP'}
        </span>
        <div>
          <strong>{'Dr. Prem'}</strong>
          <span>{'Cardiology'}</span>
        </div>
      </>
    ),
  },
};
