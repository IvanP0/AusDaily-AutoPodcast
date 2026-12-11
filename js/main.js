// AU Daily — entry point.
//
// Each module sets up its own event listeners when it's imported:
//   player.js      steps 1–4   play/pause, time, seek, skip, speed
//   episodes.js    steps 5–8   episodes.json, current episode, archive list
//   transcript.js  step 9      the "Read the script" panel
//   progress.js    step 10     remembering where you were
// Shared pieces: dom.js (elements), state.js (shared data), format.js (helpers).
//
// Run it locally with a tiny server (modules and fetch() don't work from file://):
//   python3 -m http.server 8000
//   then open http://localhost:8000

import { loadEpisodes } from "./episodes.js";

loadEpisodes();
