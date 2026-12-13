// AU Daily — entry point.
//
// Each module sets up its own event listeners when it's imported:
//   player.js         steps 1–4   play/pause, time, seek, skip, speed
//   episodes.js       steps 5–8   episodes.json, current episode, archive list
//   transcript.js     step 9      the "Read the script" panel
//   progress.js       step 10     remembering where you were
//   media-session.js              lock-screen and headphone controls
//   mini-player.js                bar pinned to the bottom while scrolling
//   shortcuts.js                  keyboard shortcuts
//   share.js                      share button and #date links
//   week.js                       "This week on AU Daily" card
//   subscribe.js                  "Listen in your podcast app" card
//   chapters.js                   chapter list, seek bar ticks, current chapter
//   layout.js                     three-column layout on wide screens
// Shared pieces: dom.js (elements), state.js (shared data + the episode-change
// event), format.js (helpers), themes.js (the weekly formats).
//
// Run it locally with a tiny server (modules and fetch() don't work from file://):
//   python3 -m http.server 8000
//   then open http://localhost:8000

import "./media-session.js";
import "./mini-player.js";
import "./shortcuts.js";
import "./share.js";
import "./week.js";
import "./subscribe.js";
import "./chapters.js";
import "./layout.js";
import { loadEpisodes } from "./episodes.js";

loadEpisodes();
