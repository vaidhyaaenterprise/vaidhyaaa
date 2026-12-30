import { useCallback, useEffect, useRef, useState } from 'react';

type RecordingPhase = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

const initialPlayback = { phase: 'idle' as RecordingPhase, time: 0, duration: 0 };

export function useSampleRecording(source: string) {
  const playerRef = useRef<HTMLAudioElement>(null);
  const [playback, setPlayback] = useState(initialPlayback);

  const sync = useCallback((player: HTMLAudioElement, phase?: RecordingPhase) => {
    if (playerRef.current !== player) return;
    setPlayback((previous) => ({
      phase: phase ?? previous.phase,
      time: player.currentTime,
      duration: Number.isFinite(player.duration) ? player.duration : previous.duration,
    }));
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    // The browser can load metadata from the server-rendered element before hydration.
    if (player.error || Number.isFinite(player.duration)) {
      sync(player, player.error ? 'error' : undefined);
    }
    return () => player.pause();
  }, [source, sync]);

  function reset() {
    const player = playerRef.current;
    if (player) {
      player.pause();
      player.currentTime = 0;
    }
    setPlayback(initialPlayback);
  }

  async function toggle() {
    const player = playerRef.current;
    if (!player) return;
    if (!player.paused && !player.ended) {
      player.pause();
      return;
    }

    if (player.error) player.load();
    if (player.ended) player.currentTime = 0;
    sync(player, 'loading');
    try {
      await player.play();
    } catch (error) {
      if (
        playerRef.current !== player ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return;
      }
      sync(player, 'error');
    }
  }

  function seek(time: number) {
    const player = playerRef.current;
    if (!player || !Number.isFinite(player.duration)) return;
    player.currentTime = time;
    sync(player, player.paused ? 'paused' : undefined);
  }

  return { playerRef, playback, sync, reset, toggle, seek };
}
