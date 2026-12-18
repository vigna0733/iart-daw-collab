import { createRoot } from 'react-dom/client';
import { createAudioEngine } from './audio/engine';
import { createDemoRoom } from './demo/room';
import { RoomWorkbench } from './features/arrangement/RoomWorkbench';
import { createArrangementAudio } from './features/arrangement/audio-adapter';
import { DrawBoardView } from './features/drawboard/DrawBoardView';
import { PianoRollView } from './features/pianoroll/PianoRollView';
import { applyShareLink } from './features/share/apply';

const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');

/**
 * v2 DAW workbench (now served at /daw.html). The default landing page is the
 * v3 live jam sequencer; this page keeps the draw board, timeline, share links
 * and collaboration rooms available unchanged.
 */
const editor = new URLSearchParams(window.location.search).get('editor');
const PianoRoll = editor === 'pianoroll' ? PianoRollView : DrawBoardView;

const engine = createAudioEngine();
const sharedSong = applyShareLink(new URL(window.location.href), window.history);

if (import.meta.env.DEV) {
  (window as typeof window & { __audioEngine?: typeof engine }).__audioEngine = engine;
}

createRoot(root).render(
  <RoomWorkbench
    demoRoom={createDemoRoom(sharedSong.state)}
    openLocal={sharedSong.state !== undefined}
    importError={sharedSong.notice}
    audio={createArrangementAudio(engine)}
    PianoRoll={PianoRoll}
  />
);
