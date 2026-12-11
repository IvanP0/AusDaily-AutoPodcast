// STEP 10 — Remember where you were.
//
// localStorage keeps one entry per episode date: { time, done }.
// The archive list shows a progress bar for started episodes and greys out finished ones.

import { dom } from "./dom.js";
import { state } from "./state.js";
import { formatMinutes } from "./format.js";

const { audio, episodeList } = dom;

const PROGRESS_KEY = "audaily:progress";
const OLD_POSITION_KEY = "audaily:position";   // from before per-episode progress
const DONE_MARGIN = 10;                        // within 10 s of the end counts as finished
const SAVE_EVERY_MS = 5000;

let lastSaved = 0;

// ---------------------------------------------------------------
// Storage

export function readProgress() {
    try {
        return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};   // {} if nothing saved
    } catch {
        return {};
    }
}

function writeProgress(progress) {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch {}
}

// Drop entries for episodes no longer on the site, so storage doesn't grow forever
export function pruneProgress() {
    const progress = readProgress();
    const onSite = new Set(state.episodes.map((e) => e.date));
    for (const date of Object.keys(progress)) {
        if (!onSite.has(date)) delete progress[date];
    }
    writeProgress(progress);
    try { localStorage.removeItem(OLD_POSITION_KEY); } catch {}
}

// ---------------------------------------------------------------
// The archive list

// Paints one list row from its progress entry
export function paintProgress(li, ep, entry) {
    const time = entry?.time || 0;
    const done = Boolean(entry?.done);
    const started = !done && time > 0;

    // classList.toggle(name, true/false) adds or removes in one call
    li.classList.toggle("is-played", done);
    li.classList.toggle("is-started", started);

    const pct = started ? Math.min((time / ep.durationSeconds) * 100, 100) : 0;
    li.style.setProperty("--pct", pct + "%");

    const minsLeft = Math.max(1, Math.round((ep.durationSeconds - time) / 60));
    li.querySelector(".episode-duration").textContent =
        started ? `${minsLeft} min left` : formatMinutes(ep.durationSeconds);
}

// Repaint just one row, without rebuilding the whole list
function updateRow(ep, entry) {
    const li = episodeList
        .querySelector(`.episode-btn[data-date="${ep.date}"]`)
        ?.closest(".episode");
    if (li) paintProgress(li, ep, entry);
}

// ---------------------------------------------------------------
// Saving and restoring

export function saveProgress() {
    const ep = state.currentEpisode;
    if (!ep || !Number.isFinite(audio.duration)) return;

    const progress = readProgress();
    const entry = progress[ep.date] || { time: 0, done: false };
    entry.time = audio.currentTime;
    // Once done, stays done, even if you replay it later
    if (audio.currentTime >= audio.duration - DONE_MARGIN) entry.done = true;

    progress[ep.date] = entry;
    writeProgress(progress);
    lastSaved = Date.now();
    updateRow(ep, entry);
}

function markDone() {
    const ep = state.currentEpisode;
    if (!ep) return;
    const progress = readProgress();
    progress[ep.date] = { time: 0, done: true };   // next play starts from the top
    writeProgress(progress);
    updateRow(ep, progress[ep.date]);
}

// Resume the current episode where you left off (unless finished)
export function restorePosition() {
    const ep = state.currentEpisode;
    if (!ep) return;
    const entry = readProgress()[ep.date];
    if (!entry || entry.done) return;

    const apply = () => {
        if (entry.time > 0 && entry.time < audio.duration - DONE_MARGIN) {
            audio.currentTime = entry.time;
        }
    };

    if (audio.readyState >= 1) apply();
    else audio.addEventListener("loadedmetadata", apply, { once: true });
}

audio.addEventListener("timeupdate", () => {
    if (!audio.paused && Date.now() - lastSaved > SAVE_EVERY_MS) saveProgress();
});
audio.addEventListener("pause", saveProgress);
audio.addEventListener("ended", markDone);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveProgress();
});
