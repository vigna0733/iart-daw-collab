import type { AudioEngine } from '../../audio/types';
import type { AudioEnginePort, PlaybackPosition } from './contracts';
import { effectiveVolume } from './project-view';

const demoPresets = new Map([['drums', 'pluck'], ['bass', 'soft-triangle'], ['keys', 'basic-sine']]);

export function createArrangementAudio(engine: AudioEngine): AudioEnginePort {
  let position: PlaybackPosition = { tick: 0, state: 'stopped' };
  let releaseEngine: (() => void) | undefined;
  const listeners = new Set<(position: PlaybackPosition) => void>();

  function publish(tick: number, state: PlaybackPosition['state']) {
    const boundedTick = Math.max(0, Math.floor(tick));
    if (position.tick === boundedTick && position.state === state) return;
    position = { tick: boundedTick, state };
    listeners.forEach((listener) => listener(position));
  }

  return {
    unlock: () => engine.unlock(),
    loadSnapshot(snapshot) {
      const hasSolo = snapshot.tracks.some((track) => track.mixer.soloed);
      engine.loadSnapshot({ ...snapshot, tracks: snapshot.tracks.map((track) => ({
        ...track,
        instrument: track.instrument.kind === 'synth' ? { ...track.instrument, preset: demoPresets.get(track.instrument.preset) ?? track.instrument.preset } : track.instrument,
        // Map mutes to gain so live unmute and solo changes use the same faders.
        mixer: { ...track.mixer, muted: false, volume: effectiveVolume(track.mixer, hasSolo) },
      })) });
    },
    play: (tick) => engine.play(tick),
    pause() {
      engine.pause();
      if (position.state === 'playing') publish(engine.getPositionTick(), 'paused');
    },
    stop() {
      engine.stop();
      publish(0, 'stopped');
    },
    seek(tick) {
      if (position.state === 'stopped') {
        publish(tick, 'stopped');
        return;
      }
      engine.seek(tick);
      if (position.state === 'paused') publish(engine.getPositionTick(), 'paused');
    },
    onPosition(listener) {
      if (!releaseEngine) {
        const unlisten = engine.onPosition((tick) => { if (engine.isPlaying()) publish(tick, 'playing'); });
        const unlistenEnd = engine.onEnded(() => publish(0, 'stopped'));
        releaseEngine = () => { unlisten(); unlistenEnd(); };
      }
      listeners.add(listener);
      listener(position);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          releaseEngine?.();
          releaseEngine = undefined;
        }
      };
    },
    setTrackMix: (trackId, mix) => engine.setTrackMix(trackId, mix),
    previewNote: (trackId, pitch, velocity) => engine.previewNote(trackId, pitch, velocity),
  };
}
