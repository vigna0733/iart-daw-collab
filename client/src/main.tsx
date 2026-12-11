import { createRoot } from 'react-dom/client';
import { createAudioEngine } from './audio/engine';
import { createDemoRoom } from './demo/room';
import { ArrangementPage } from './features/arrangement/ArrangementPage';
import { createArrangementAudio } from './features/arrangement/audio-adapter';
import { PianoRollView } from './features/pianoroll/PianoRollView';

const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');

const engine = createAudioEngine();

if (import.meta.env.DEV) {
  (window as typeof window & { __audioEngine?: typeof engine }).__audioEngine = engine;
}

createRoot(root).render(
  <ArrangementPage
    room={createDemoRoom()}
    audio={createArrangementAudio(engine)}
    PianoRoll={PianoRollView}
  />
);
