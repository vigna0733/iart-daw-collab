import type { AudioEngine } from '../../audio/types';
import type { AudioEnginePort, PlaybackPosition } from './contracts';

/**
 * Adapts the E-stage `AudioEngine` (tick callbacks + transport state) to the
 * smaller port used by the arrangement workbench.
 *
 * The engine owns mute/solo audibility and per-track effects; the adapter must
 * not rewrite mixer or instrument state in the snapshot.
 */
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
    loadSnapshot: (snapshot) => engine.loadSnapshot(snapshot),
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
        const unlisten = engine.onPosition((tick) => {
          if (engine.isPlaying()) publish(tick, 'playing');
        });
        const unlistenEnd = engine.onEnded(() => publish(0, 'stopped'));
        releaseEngine = () => {
          unlisten();
          unlistenEnd();
        };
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
    setTrackInstrument: (trackId, instrument) => engine.setTrackInstrument(trackId, instrument),
    setTrackEffects: (trackId, effects) => engine.setTrackEffects(trackId, effects),
    previewNote: (trackId, pitch, velocity, instrument) => engine.previewNote(trackId, pitch, velocity, instrument)
  };
}
