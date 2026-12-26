'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';

import { LandingIcon } from './LandingIcon';
import { pricingHref } from './landing-content';
import { demoScripts } from './landing-demo-scripts';
import { workspaceViews } from './landing-workspace-views';
import { useSampleRecording } from './useSampleRecording';
import styles from './LandingTopicContent.module.css';

type DemoLanguage = keyof typeof demoScripts.languageNames;

const scenarioIcons = ['calendar', 'clock', 'message', 'bell'] as const;
const outcomeTones = {
  booked: styles.toneBooked,
  pending: styles.tonePending,
  resolved: styles.toneResolved,
  urgent: styles.toneUrgent,
};

function formatAudioTime(seconds: number) {
  const wholeSeconds = Math.floor(seconds);
  return Math.floor(wholeSeconds / 60) + ':' + String(wholeSeconds % 60).padStart(2, '0');
}

export function SampleCall() {
  const [selected, setSelected] = useState(0);
  const [preferredLanguage, setPreferredLanguage] = useState<DemoLanguage | null>(null);
  const [playback, setPlayback] = useState({ playing: false, turns: null as number | null });
  const transcript = useRef<HTMLOListElement>(null);
  const scenario = demoScripts.scenarios[selected] ?? demoScripts.scenarios[0];
  const recording = 'recording' in scenario ? scenario.recording : undefined;
  const audio = useSampleRecording(recording?.src);
  const { phase, time, duration } = audio.playback;
  const language = preferredLanguage ?? recording?.language ?? 'en';
  const turns =
    'recording' in scenario
      ? scenario.recording.cues.map(({ speaker, text }) => ({ speaker, text: text[language] }))
      : scenario.scripts[language];
  const speakers = demoScripts.speakers[language];
  const recordingStarted = recording && phase !== 'idle' && phase !== 'error';
  const count = recordingStarted
    ? recording.cues.filter((cue) => cue.start <= time).length
    : (playback.turns ?? turns.length);
  const nextTurn = turns[count];
  const pausedAtEnd = count >= turns.length;
  const currentCue = recordingStarted ? recording.cues[count - 1] : undefined;
  const activeCue = currentCue && time < currentCue.end ? currentCue : undefined;
  const isPlaying = recording ? phase === 'playing' : playback.playing;
  const canPause = isPlaying || phase === 'loading';
  const canResume = recording ? phase === 'paused' : !pausedAtEnd;
  const playLabel = canPause ? 'Pause' : canResume ? 'Resume' : 'Play sample call';
  const speaking = recording ? activeCue?.speaker : nextTurn?.speaker;
  const recordingDuration = duration || recording?.duration || 0;
  const bookingInProgress = recordingStarted && time < recording.confirmedAt;

  useEffect(() => {
    if (recording || !playback.playing) return;
    const timer = window.setTimeout(
      () =>
        setPlayback(
          pausedAtEnd ? { playing: false, turns: null } : { playing: true, turns: count + 1 },
        ),
      pausedAtEnd ? 0 : nextTurn?.speaker === 'agent' ? 2300 : 1500,
    );
    return () => window.clearTimeout(timer);
  }, [count, nextTurn, pausedAtEnd, playback.playing, recording]);

  useEffect(() => {
    if ((recordingStarted || playback.turns !== null) && transcript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [count, playback.turns, recordingStarted]);

  function resetPlayback() {
    audio.reset();
    setPlayback({ playing: false, turns: null });
    if (transcript.current) transcript.current.scrollTop = 0;
  }

  function togglePlayback() {
    if (recording) {
      void audio.toggle();
    } else {
      setPlayback({ playing: !playback.playing, turns: pausedAtEnd ? 0 : count });
    }
  }

  let callStatus = recording ? 'Recorded sample call' : 'Simulated sample call';
  if (phase === 'loading') {
    callStatus = 'Loading recording…';
  } else if (isPlaying) {
    const speakerStatus = {
      agent: speakers.agent + ' is responding…',
      patient: 'Listening to the ' + speakers.patient.toLowerCase() + '…',
    };
    callStatus = speaking
      ? speakerStatus[speaking]
      : recording
        ? 'Playing sample call…'
        : 'Wrapping up the call…';
  }

  return (
    <div className={styles.demoStage}>
      <header className={styles.demoHeader}>
        <div className={styles.demoBrand}>
          <VaidhyaaMark className={styles.demoMark} />
          <span>Vaidhyaa</span>
        </div>
        <div className={styles.demoStatus}>
          <span className={styles.sampleCall} data-playing={isPlaying}>
            {callStatus}
          </span>
          <span className={styles.demoLanguageBadge}>
            {recording
              ? demoScripts.languageNames[recording.language] + ' audio'
              : demoScripts.languageNames[language]}
          </span>
        </div>
      </header>

      <div className={styles.demoToolbar}>
        <div
          className={styles.scenarioTabs}
          role="group"
          aria-label="Choose a sample call scenario"
        >
          {demoScripts.scenarios.map(({ id, chip }, index) => (
            <button
              key={id}
              type="button"
              className={styles.scenarioTab}
              aria-pressed={index === selected}
              onClick={() => {
                if (index === selected) return;
                setSelected(index);
                resetPlayback();
              }}
            >
              <span className={styles.scenarioTabIcon}>
                <LandingIcon name={scenarioIcons[index] ?? 'phone'} />
              </span>
              <span>{chip}</span>
            </button>
          ))}
        </div>
        <div
          className={styles.languageTabs}
          role="group"
          aria-label={recording ? 'Transcript language' : 'Choose a language'}
        >
          {demoScripts.languages.map(({ id, label, name }) => (
            <button
              key={id}
              type="button"
              className={styles.languageTab}
              lang={id}
              aria-label={recording ? name + ' transcript' : 'Play the sample call in ' + name}
              aria-pressed={id === language}
              onClick={() => {
                setPreferredLanguage(id);
                if (!recording) resetPlayback();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.demoBody}>
        <article className={styles.voicePanel} data-recorded={Boolean(recording)}>
          <p className={styles.demoKicker}>AI VOICE AGENT</p>
          <h2>Every word becomes a clinic action.</h2>
          <p className={styles.demoScenarioEyebrow}>{scenario.eyebrow}</p>
          {recording && (
            <audio
              ref={audio.playerRef}
              src={recording.src}
              preload="metadata"
              onLoadedMetadata={({ currentTarget }) => audio.sync(currentTarget)}
              onTimeUpdate={({ currentTarget }) => audio.sync(currentTarget)}
              onSeeking={({ currentTarget }) => audio.sync(currentTarget)}
              onSeeked={({ currentTarget }) => audio.sync(currentTarget)}
              onPlaying={({ currentTarget }) => audio.sync(currentTarget, 'playing')}
              onWaiting={({ currentTarget }) => {
                if (!currentTarget.paused) audio.sync(currentTarget, 'loading');
              }}
              onPause={({ currentTarget }) =>
                audio.sync(currentTarget, currentTarget.ended ? 'ended' : 'paused')
              }
              onEnded={({ currentTarget }) => audio.sync(currentTarget, 'ended')}
              onError={({ currentTarget }) => audio.sync(currentTarget, 'error')}
            />
          )}
          <div className={styles.demoAudioRow}>
            <div className={styles.wave} data-playing={isPlaying} aria-hidden="true">
              {Array.from({ length: 11 }, (_, index) => (
                <span key={index} />
              ))}
            </div>
            <div className={styles.demoControls}>
              <button
                type="button"
                className={styles.playButton}
                aria-label={
                  recording
                    ? playLabel
                    : canPause
                      ? 'Pause simulated call'
                      : canResume
                        ? 'Resume simulated call'
                        : 'Play simulated sample call'
                }
                onClick={togglePlayback}
              >
                <svg className={styles.playButtonIcon} viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d={canPause ? 'M7 5h4v14H7zm6 0h4v14h-4z' : 'M7 4.5v15l12-7.5z'}
                  />
                </svg>
                {playLabel}
              </button>
              {!recording && (
                <span className={styles.demoStep}>
                  {count === 0 && playback.playing
                    ? 'Connecting'
                    : 'Turn ' + count + ' / ' + turns.length}
                </span>
              )}
            </div>
            {recording && (
              <div className={styles.recordingTimeline}>
                <span aria-hidden="true">{formatAudioTime(time)}</span>
                <input
                  type="range"
                  min={0}
                  max={recordingDuration}
                  step="any"
                  value={Math.min(time, recordingDuration)}
                  disabled={!duration || phase === 'error'}
                  aria-label="Recording position"
                  aria-valuetext={
                    formatAudioTime(time) + ' of ' + formatAudioTime(recordingDuration)
                  }
                  onChange={(event) => audio.seek(Number(event.currentTarget.value))}
                />
                <span aria-hidden="true">{formatAudioTime(recordingDuration)}</span>
              </div>
            )}
          </div>
          {phase === 'error' && (
            <p className={styles.transcriptPlaceholder} role="status">
              The recording couldn’t play. Try again or read the transcript below.
            </p>
          )}
          {count === 0 && (canPause || recordingStarted) && (
            <p className={styles.transcriptPlaceholder}>
              {recording
                ? 'The transcript appears as the conversation starts.'
                : 'Call connecting — the sample conversation will appear here line by line.'}
            </p>
          )}
          <ol
            ref={transcript}
            className={styles.transcript}
            lang={language}
            aria-label={demoScripts.languageNames[language] + ' transcript of ' + scenario.chip}
            aria-live={isPlaying ? 'polite' : 'off'}
            tabIndex={0}
          >
            {turns.slice(0, count).map(({ speaker, text }, index) => (
              <li
                key={index}
                aria-current={activeCue && index === count - 1 ? true : undefined}
                className={[
                  styles.transcriptTurn,
                  speaker === 'agent' ? styles.agentTurn : '',
                ].join(' ')}
              >
                <strong>{speakers[speaker]}</strong>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </article>

        <aside className={styles.outcome} aria-label="Sample call outcome">
          <header>
            <div>
              <p className={styles.outcomeKicker}>Call outcome</p>
              <h3>{bookingInProgress ? 'Booking in progress' : scenario.outcomeTitle}</h3>
            </div>
            <span
              className={[
                styles.outcomeBadge,
                outcomeTones[bookingInProgress ? 'pending' : scenario.tone],
              ].join(' ')}
            >
              {bookingInProgress ? 'In progress' : scenario.outcomeBadge}
            </span>
          </header>
          {bookingInProgress ? (
            <p className={styles.outcomePending}>
              The appointment details appear when the agent confirms the booking.
            </p>
          ) : (
            <>
              <dl>
                {scenario.rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className={styles.outcomeNote}>
                <span aria-hidden="true">✓</span> {scenario.note}
              </p>
              <div className={styles.followUp}>
                <span className={styles.followUpIcon}>
                  <LandingIcon name="message" />
                </span>
                <div>
                  <strong>Then, in your clinic</strong>
                  <span>{scenario.followUp}</span>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>
      <p className={styles.demoDisclaimer}>
        Live calls follow your clinic’s own doctors, schedules and booking rules.
      </p>
    </div>
  );
}

const workspaceTabs = [
  { id: 'home', label: 'Home dashboard', icon: 'clinic' },
  { id: 'actions', label: 'Needs your action', icon: 'bell' },
  { id: 'doctor', label: 'Doctor portal', icon: 'calendar' },
] as const;

export function WorkspacePreview() {
  const [view, setView] = useState<keyof typeof workspaceViews>('home');
  const { main, nav, user } = workspaceViews[view];

  return (
    <div className={styles.wpWrap}>
      <div className={styles.wpTabs} role="group" aria-label="Choose a workspace view">
        {workspaceTabs.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            className={view === id ? [styles.wpTab, styles.wpTabActive].join(' ') : styles.wpTab}
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            <span className={styles.wpTabIcon}>
              <LandingIcon name={icon} />
            </span>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className={styles.wpFrame}>
        <div className={styles.wpChrome}>
          <span className={styles.wpDots} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className={styles.wpChromeTitle}>Vaidhyaa workspace</span>
          <span className={styles.wpSampleBadge}>Illustrative preview · sample data</span>
        </div>
        <div className={styles.wpBody}>
          <div className={styles.wpSidebar}>
            <div className={styles.wpBrand}>
              <span className={styles.wpBrandTile} aria-hidden="true">
                <VaidhyaaMark className={styles.wpBrandMark} />
              </span>
              <span>Vaidhyaa</span>
            </div>
            <div className={styles.wpNavList}>{nav}</div>
            <div className={styles.wpUser}>{user}</div>
          </div>
          <div className={styles.wpMain}>{main}</div>
        </div>
      </div>
      <p className={styles.wpCaption}>
        A preview of the Vaidhyaa workspace with sample data. Live screens fill with your clinic’s
        own doctors, schedules and calls.
      </p>
    </div>
  );
}

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const rupees = (value: number) => '₹' + number.format(value);

const estimateFields = [
  {
    key: 'calls',
    label: 'Calls your clinic misses on a typical day',
    min: 1,
    max: 30,
    step: 1,
    format: (value: number) => value + ' calls',
  },
  {
    key: 'fee',
    label: 'Average value of one consultation',
    min: 100,
    max: 3000,
    step: 50,
    format: rupees,
  },
  {
    key: 'days',
    label: 'Days the clinic is open each month',
    min: 15,
    max: 31,
    step: 1,
    format: (value: number) => value + ' days',
  },
] as const;

export function MissedCallCalculator() {
  const id = useId();
  const [estimate, setEstimate] = useState({ calls: 5, fee: 600, days: 26 });
  const missedCalls = estimate.calls * estimate.days;
  const monthlyValue = missedCalls * estimate.fee;

  return (
    <div className={styles.calcCard}>
      <div className={styles.calcInputs}>
        {estimateFields.map(({ key, label, min, max, step, format }) => (
          <div key={key} className={styles.calcField}>
            <label htmlFor={id + key}>
              <span>{label}</span>
              <strong>{format(estimate[key])}</strong>
            </label>
            <input
              id={id + key}
              type="range"
              min={min}
              max={max}
              step={step}
              value={estimate[key]}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                setEstimate((previous) => ({ ...previous, [key]: value }));
              }}
            />
            <div className={styles.calcRangeEnds}>
              <span>{key === 'fee' ? rupees(min) : min}</span>
              <span>{key === 'fee' ? rupees(max) : max}</span>
            </div>
          </div>
        ))}
      </div>
      <div className={styles.calcResult}>
        <p className={styles.calcKicker}>Your estimate</p>
        <p className={styles.calcHeadline}>
          Up to <strong>{rupees(monthlyValue)}</strong> in consultations could go unanswered every
          month.
        </p>
        <dl className={styles.calcStats}>
          <div>
            <dt>Unanswered calls a month</dt>
            <dd>{number.format(missedCalls)}</dd>
          </div>
          <div>
            <dt>Value of those visits a month</dt>
            <dd>{rupees(monthlyValue)}</dd>
          </div>
          <div>
            <dt>Across a year</dt>
            <dd>{rupees(monthlyValue * 12)}</dd>
          </div>
        </dl>
        <p className={styles.calcCaveat}>
          An illustration, not a guarantee — not every missed call becomes a booking, and Vaidhyaa
          does not create demand. What it does is make sure the calls you already get are answered,
          in the caller’s language, at any hour.
        </p>
        <a className={styles.calcCta} href={pricingHref}>
          Get a quote for your clinic
          <svg
            className={styles.inlineIcon}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </a>
      </div>
    </div>
  );
}
