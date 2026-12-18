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
 * v2 injects the draw board as the default editor. `?editor=pianoroll` keeps the
 * v1 piano roll reachable for regression checks; the switch is read once at boot
 * so it never disturbs the room state or a draft (FR-1).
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
