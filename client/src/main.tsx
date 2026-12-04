import { createRoot } from 'react-dom/client';
import { createAudioEngine } from './audio/engine';
import { ArrangementPage } from './features/arrangement/ArrangementPage';
import { createArrangementAudio } from './features/arrangement/audio-adapter';
import { DemoPianoRoll } from './demo/PianoRoll';
import { createDemoRoom } from './demo/room';

const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');

createRoot(root).render(
  <ArrangementPage room={createDemoRoom()} audio={createArrangementAudio(createAudioEngine())} PianoRoll={DemoPianoRoll} />,
);
