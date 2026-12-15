// STEP 9 — Transcript.
//
// Loads the episode's script when the "Read the script" panel is open,
// highlights the line being spoken, and jumps the audio when a line is clicked.
// Lines have no timestamps, so each line's start is estimated from its length.
// When the episode has chapters ("Chapter: ..." lines with exact start times),
// the estimate is made within each chapter, which keeps it much closer.
// Songs ("Music: break") and the outro are their own chapters in the episode:
// the script's sections are matched to the story chapters, each section ends
// where the next chapter (story or song) starts, and each song shows as its own
// "♪" line, highlighted while it plays.
// "Follow along" (remembered between visits) decides whether it auto-scrolls.

import { dom } from "./dom.js";
import { state } from "./state.js";
import { play, seekTo } from "./player.js";

const { audio, transcript, transcriptBody, followToggle } = dom;

const PAUSE_WEIGHT = 2;   // extra "characters" per line for the gap between speakers
const CUE_WEIGHT = 12;    // a [laughing] or [sighs] cue takes about this long to perform

// Delivery cues like "[sighs]" or "[deadpan]" are for the voices, not the reader
const CUE_RE = /\[[^\]]*\]\s*/g;
const CHAPTER_RE = /^Chapter:\s*(.+)$/i;
const MUSIC_RE = /^Music:/i;      // music markers in the script
const MUSIC_CHAPTER_RE = /^Music:\s*/i;   // "Music: Artist - Title" chapters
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

        renderLines(text, ep);
        transcriptFor = ep.date;
        syncTranscript();
    } catch (err) {
        console.error("Couldn't load script:", err);
        transcriptBody.textContent = "Couldn't load the script.";
    }
}

function renderLines(text, ep) {
    transcriptBody.replaceChildren();
    transcriptLines = [];
    activeLine = null;

    // Lines grouped by chapter; anything before the first marker is its own group
    const sections = [{ lines: [], weight: 0, marked: false }];
    const songs = [];   // one placeholder line per "Music: break", filled in below

    for (const raw of text.split("\n")) {
        const cues = (raw.match(CUE_RE) || []).length;
        const line = raw.replace(CUE_RE, "").trim();
        if (!line) continue;
        if (MUSIC_RE.test(line)) {
            const p = document.createElement("p");
            p.className = "line transcript-music";
            songs.push(p);
            transcriptBody.append(p);
            continue;
        }

        const chapter = line.match(CHAPTER_RE);
        if (chapter) {
            const h = document.createElement("p");
            h.className = "transcript-chapter";
            h.textContent = chapter[1];
            transcriptBody.append(h);
            sections.push({ lines: [], weight: 0, marked: true });
            continue;
        }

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
        const section = sections[sections.length - 1];
        section.lines.push({ el: p, weight });
        section.weight += weight;
        transcriptBody.append(p);
    }

    const used = sections.filter((s) => s.lines.length > 0 || s.marked);
    const chapters = ep?.chapters ?? [];
    const total = ep?.durationSeconds;

    // The episode's chapters, split into songs, the outro and the story chapters
    // that match the script's sections. "next" is when that chapter ends.
    const timed = chapters.map((ch, i) => ({
        ...ch,
        next: i + 1 < chapters.length ? chapters[i + 1].start : total,
        song: MUSIC_CHAPTER_RE.test(ch.title),
        outro: ch.title === "Outro" && i === chapters.length - 1,
    }));
    const story = timed.filter((ch) => !ch.song && !ch.outro);
    const songChapters = timed.filter((ch) => ch.song);

    // Songs: named and timed when the audio has them, otherwise not shown
    songs.forEach((el, i) => {
        const ch = songChapters[i];
        if (ch && total > 0 && songs.length === songChapters.length) {
            el.textContent = "♪ " + ch.title.replace(MUSIC_CHAPTER_RE, "");
            transcriptLines.push({ el, start: ch.start / total });
        } else {
            el.remove();
        }
    });

    // Second pass: give every line a 0-1 start position
    if (story.length > 0 && story.length === used.length && total > 0) {
        // Exact chapter times, estimated position within each chapter
        used.forEach((section, i) => {
            const from = story[i].start;
            const to = story[i].next;
            let soFar = 0;
            for (const { el, weight } of section.lines) {
                const at = from + (section.weight ? soFar / section.weight : 0) * (to - from);
                transcriptLines.push({ el, start: at / total });
                soFar += weight;
            }
        });
        transcriptLines.sort((a, b) => a.start - b.start);
    } else {
        transcriptLines.length = 0;   // songs can't be placed without chapter times either
        transcriptBody.querySelectorAll(".transcript-music").forEach((el) => el.remove());
        // No usable chapters: spread the whole script over the episode
        const all = sections.flatMap((s) => s.lines);
        const totalWeight = all.reduce((sum, l) => sum + l.weight, 0) || 1;
        let soFar = 0;
        for (const { el, weight } of all) {
            transcriptLines.push({ el, start: soFar / totalWeight });
            soFar += weight;
        }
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
