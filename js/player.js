// STEPS 1–4 — The audio player: play/pause, time display, seek bar, skip and speed.
//
// The seek bar's in-between state (isSeeking, seekTimer) stays private to this file.
// Other modules move the playhead with seekTo() and change episodes with loadAudio().

import { dom } from "./dom.js";
import { formatTime } from "./format.js";

const { audio, player, playBtn, timeCurrent, timeTotal, seek,
        skipBack, skipFwd, speedGroup } = dom;

let isSeeking = false;   // finger/mouse is down on the seek bar
let seekTimer = null;    // a seek waiting to be applied (debounced while dragging)

// ---------------------------------------------------------------
// Used by other modules

export function play() {
    audio.play().catch((err) => console.error("Couldn't play:", err));
}

export function togglePlay() {
    if (audio.paused) play();
    else audio.pause();
}

// Jump to a time in seconds, dropping any seek still waiting to apply
export function seekTo(seconds) {
    cancelPendingSeek();
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(Math.max(seconds, 0), audio.duration);
}

// Point the player at a new episode's audio and reset the display
export function loadAudio(src) {
    if (audio.getAttribute("src") === src) return;

    cancelPendingSeek();
    isSeeking = false;
    audio.src = src;
    paintSeek(0);
    timeCurrent.textContent = "0:00";
    timeTotal.textContent = "0:00";
}

// ---------------------------------------------------------------
// STEP 1 — Play / pause

playBtn.addEventListener("click", togglePlay);

audio.addEventListener("play", () => {
    player.dataset.state = "playing";
    playBtn.setAttribute("aria-label", "Pause");
});

function showPaused() {
    player.dataset.state = "paused";
    playBtn.setAttribute("aria-label", "Play");
}

audio.addEventListener("pause", showPaused);
// Loading a new episode's audio stops playback without a "pause" event
audio.addEventListener("emptied", showPaused);

// ---------------------------------------------------------------
// STEP 2 — Time display

audio.addEventListener("loadedmetadata", () => {
    timeTotal.textContent = formatTime(audio.duration);
});

audio.addEventListener("timeupdate", () => {
    if (isSeeking || seekTimer !== null) return;   // don't fight the user's drag

    timeCurrent.textContent = formatTime(audio.currentTime);

    if (!Number.isFinite(audio.duration)) return;
    paintSeek((audio.currentTime / audio.duration) * 100);
});

if (audio.readyState >= 1) {
    timeTotal.textContent = formatTime(audio.duration);
}

// ---------------------------------------------------------------
// STEP 3 — Seek bar

function paintSeek(pct) {
    seek.value = pct;
    seek.style.setProperty("--progress", pct + "%");
}

function cancelPendingSeek() {
    clearTimeout(seekTimer);
    seekTimer = null;
}

function commitSeek() {
    cancelPendingSeek();
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = (Number(seek.value) / 100) * audio.duration;
}

seek.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration)) return;
    const pct = Number(seek.value);
    paintSeek(pct);
    timeCurrent.textContent = formatTime((pct / 100) * audio.duration);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(commitSeek, 300);
});

seek.addEventListener("pointerdown", () => {
    isSeeking = true;
});

seek.addEventListener("pointerup", () => {
    commitSeek();
    isSeeking = false;
});

seek.addEventListener("change", () => {
    commitSeek();
    isSeeking = false;
});

// ---------------------------------------------------------------
// STEP 4 — Skip buttons and speed

export function skipBy(delta) {
    if (seekTimer !== null) commitSeek();   // apply a half-finished drag first
    seekTo(audio.currentTime + delta);
}

skipBack.addEventListener("click", () => skipBy(-15));
skipFwd.addEventListener("click", () => skipBy(30));

// Set the speed from one of the speed buttons (also used by keyboard shortcuts)
export function setSpeed(btn) {
    const rate = Number(btn.dataset.speed);   // data-speed="1.25" -> 1.25
    audio.playbackRate = rate;
    audio.defaultPlaybackRate = rate;         // keeps the speed when a new episode loads

    speedGroup.querySelector(".is-active")?.classList.remove("is-active");
    btn.classList.add("is-active");
}

speedGroup.addEventListener("click", (event) => {
    const btn = event.target.closest(".speed-btn");
    if (btn) setSpeed(btn);
});
