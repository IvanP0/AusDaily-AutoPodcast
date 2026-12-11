// STEP 9 — Transcript.
//
// Loads the episode's script when the "Read the script" panel is open,
// highlights the line being spoken, and jumps the audio when a line is clicked.
// There are no timestamps, so each line's start is estimated from its length.
// "Follow along" (remembered between visits) decides whether it auto-scrolls.

import { dom } from "./dom.js";
import { state } from "./state.js";
import { play, seekTo } from "./player.js";

const { audio, transcript, transcriptBody, followToggle } = dom;

const PAUSE_WEIGHT = 2;   // extra "characters" per line for the gap between speakers
const CUE_WEIGHT = 12;    // a [laughing] or [sighs] cue takes about this long to perform

// Delivery cues like "[sighs]" or "[deadpan]" are for the voices, not the reader
const CUE_RE = /\[[^\]]*\]\s*/g;
const FOLLOW_KEY = "audaily:follow";

let transcriptFor = null;   // date of the episode whose script is showing
let transcriptLines = [];   // [{ el, start }] with start from 0 to 1
let activeLine = null;

// Called when the panel opens or the episode changes
export async function loadTranscript() {
    const ep = state.currentEpisode;
    if (!ep || transcriptFor === ep.date) return;

    transcriptBody.textContent = "Loading…";

    try {
        const response = await fetch(ep.script);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();

        if (ep !== state.currentEpisode) return;   // user switched episode while loading

        renderLines(text);
        transcriptFor = ep.date;
        syncTranscript();
    } catch (err) {
        console.error("Couldn't load script:", err);
        transcriptBody.textContent = "Couldn't load the script.";
    }
}

function renderLines(text) {
    transcriptBody.replaceChildren();
    transcriptLines = [];
    activeLine = null;

    const built = [];
    let totalWeight = 0;

    for (const raw of text.split("\n")) {
        const cues = (raw.match(CUE_RE) || []).length;
        const line = raw.replace(CUE_RE, "").trim();
        if (!line) continue;

        const match = line.match(/^(Sam|Riley|Caller):\s*(.*)$/);
        const p = document.createElement("p");
        p.className = "line";
        let said = line;

        if (match) {
            const [, speaker, words] = match;
            said = words;
            const span = document.createElement("span");
            span.className = `speaker speaker-${speaker.toLowerCase()}`;
            span.textContent = speaker;
            p.append(span, words);
        } else {
            p.textContent = line;
        }

        // spoken words only (not the "Sam:" label), plus time for any laughs or sighs
        const weight = said.length + PAUSE_WEIGHT + cues * CUE_WEIGHT;
        built.push({ el: p, weight });
        totalWeight += weight;
        transcriptBody.append(p);
    }

    // Second pass: turn the running total into a 0-1 start position
    let soFar = 0;
    for (const { el, weight } of built) {
        transcriptLines.push({ el, start: soFar / totalWeight });
        soFar += weight;
    }
}

function syncTranscript() {
    if (!transcript.open || transcriptLines.length === 0) return;
    if (!state.currentEpisode || transcriptFor !== state.currentEpisode.date) return;
    if (!Number.isFinite(audio.duration)) return;

    const pos = audio.currentTime / audio.duration;

    let current = transcriptLines[0];
    for (const line of transcriptLines) {
        if (line.start <= pos) current = line;
        else break;
    }

    if (current.el === activeLine) return;

    activeLine?.classList.remove("is-speaking");
    current.el.classList.add("is-speaking");
    activeLine = current.el;

    if (followToggle.checked) scrollToActive();
}

function scrollToActive() {
    if (!activeLine) return;
    transcriptBody.scrollTo({
        top: activeLine.offsetTop - transcriptBody.clientHeight / 3,
        behavior: "smooth",
    });
}

// ---------------------------------------------------------------
// Follow along on/off, remembered in localStorage

try { followToggle.checked = localStorage.getItem(FOLLOW_KEY) !== "off"; } catch {}

followToggle.addEventListener("change", () => {
    try { localStorage.setItem(FOLLOW_KEY, followToggle.checked ? "on" : "off"); } catch {}
    if (followToggle.checked) scrollToActive();   // jump back to where we are
});

transcript.addEventListener("toggle", () => {
    if (transcript.open) loadTranscript();
});

audio.addEventListener("timeupdate", syncTranscript);

transcriptBody.addEventListener("click", (event) => {
    const p = event.target.closest(".line");
    if (!p || !Number.isFinite(audio.duration)) return;

    const line = transcriptLines.find((l) => l.el === p);
    if (!line) return;

    seekTo(line.start * audio.duration);
    if (audio.paused) play();
});
