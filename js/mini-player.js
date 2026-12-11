// Mini player: a slim bar pinned to the bottom of the screen.
//
// Appears once you've started listening and the main player has scrolled out
// of view (e.g. while reading the script or browsing past episodes).
// Tapping the title scrolls back up to the full player.

import { dom } from "./dom.js";
import { EPISODE_CHANGE } from "./state.js";
import { formatTime } from "./format.js";
import { togglePlay } from "./player.js";

const { audio, player, miniPlayer, miniPlay, miniInfo, miniTitle, miniTime,
        miniProgressFill } = dom;

let hasPlayed = false;          // don't show it before anything has been played
let playerOnScreen = true;

function updateVisibility() {
    miniPlayer.hidden = !hasPlayed || playerOnScreen;
}

// Watch how much of the main player is on screen; under half counts as gone
new IntersectionObserver(([entry]) => {
    playerOnScreen = entry.intersectionRatio >= 0.5;
    updateVisibility();
}, { threshold: [0, 0.25, 0.5, 0.75, 1] }).observe(player);

document.addEventListener(EPISODE_CHANGE, ({ detail: ep }) => {
    miniTitle.textContent = ep.title;
});

audio.addEventListener("play", () => {
    hasPlayed = true;
    miniPlayer.dataset.state = "playing";
    miniPlay.setAttribute("aria-label", "Pause");
    updateVisibility();
});

function showPaused() {
    miniPlayer.dataset.state = "paused";
    miniPlay.setAttribute("aria-label", "Play");
}

audio.addEventListener("pause", showPaused);
audio.addEventListener("emptied", showPaused);   // new episode loaded

audio.addEventListener("timeupdate", () => {
    if (miniPlayer.hidden || !Number.isFinite(audio.duration)) return;
    miniTime.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
    miniProgressFill.style.setProperty("--pct", (audio.currentTime / audio.duration) * 100 + "%");
});

miniPlay.addEventListener("click", togglePlay);

miniInfo.addEventListener("click", () => {
    player.scrollIntoView({ behavior: "smooth", block: "center" });
});
