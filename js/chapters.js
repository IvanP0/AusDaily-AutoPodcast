// "In this episode": the story chapters, when an episode has them.
//
// - Tapping a chapter jumps there and plays.
// - The chapter being played is highlighted, and named under the seek bar
//   ("Chapter 6 of 12 · More New Releases").
// - Small gaps in the seek bar mark where each chapter starts.
// - Long lists (more than 6) show only the chapters around the current one,
//   with "Show all" to expand. On mid-size desktops the list is two columns
//   instead, and in the wide-screen side panel it's always shown in full (CSS).
// Episodes without chapters hide all of this.

import { dom } from "./dom.js";
import { EPISODE_CHANGE } from "./state.js";
import { formatTime } from "./format.js";
import { play, seekTo } from "./player.js";

const { audio, seek } = dom;
const section = document.getElementById("chapters");
const list = document.getElementById("chapter-list");
const toggle = document.getElementById("chapters-toggle");
const ticks = document.getElementById("seek-ticks");
const nowLabel = document.getElementById("now-chapter");

const COLLAPSE_OVER = 6;   // more chapters than this: show a window around the current one
const BEFORE = 1;          // chapters shown before the current one when collapsed
const WINDOW = 5;          // rows shown when collapsed

let chapters = [];
let items = [];
let current = -1;
let expanded = false;
let episodeLength = 0;

document.addEventListener(EPISODE_CHANGE, ({ detail: ep }) => {
    chapters = Array.isArray(ep.chapters) ? ep.chapters : [];
    episodeLength = ep.durationSeconds || 0;
    items = [];
    current = -1;
    expanded = false;
    list.replaceChildren();
    section.hidden = chapters.length === 0;

    chapters.forEach((ch, i) => {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chapter-btn";
        btn.dataset.index = i;

        const time = document.createElement("span");
        time.className = "chapter-time";
        time.textContent = formatTime(ch.start);

        const title = document.createElement("span");
        title.className = "chapter-name";
        title.textContent = ch.title;

        btn.append(time, title);
        li.append(btn);
        list.append(li);
        items.push(li);
    });

    const collapsible = chapters.length > COLLAPSE_OVER;
    section.classList.toggle("is-collapsible", collapsible);
    toggle.hidden = !collapsible;

    drawTicks();
    highlight();
    applyWindow();
});

// ---------------------------------------------------------------
// Seek bar ticks

function drawTicks() {
    ticks.replaceChildren();
    const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : episodeLength;
    if (!total) return;
    for (const ch of chapters.slice(1)) {   // no tick at 0:00
        const tick = document.createElement("span");
        tick.className = "seek-tick";
        tick.dataset.at = ch.start / total;
        tick.style.left = `${(ch.start / total) * 100}%`;
        ticks.append(tick);
    }
    hideUnderThumb();
}

audio.addEventListener("loadedmetadata", drawTicks);

// The ticks sit on top of the bar, so hide the one the round thumb is over
const THUMB_RADIUS = 9;   // px: half the 16px thumb, plus a pixel to spare

function hideUnderThumb() {
    const width = ticks.clientWidth;          // the span the thumb's centre travels
    if (!width) return;
    const at = (Number(seek.value) - Number(seek.min)) / ((Number(seek.max) - Number(seek.min)) || 1);
    for (const tick of ticks.children) {
        const gap = Math.abs(Number(tick.dataset.at) - at) * width;
        tick.classList.toggle("is-under-thumb", gap < THUMB_RADIUS);
    }
}

for (const type of ["timeupdate", "seeked", "loadedmetadata"]) {
    audio.addEventListener(type, hideUnderThumb);
}
seek.addEventListener("input", hideUnderThumb);     // while dragging
window.addEventListener("resize", hideUnderThumb);

// ---------------------------------------------------------------
// Current chapter

function highlight() {
    let now = chapters.length ? 0 : -1;
    for (let i = 0; i < chapters.length; i++) {
        if (chapters[i].start <= audio.currentTime + 0.25) now = i;
        else break;
    }

    nowLabel.hidden = now < 0;
    if (now >= 0) {
        nowLabel.textContent = `Chapter ${now + 1} of ${chapters.length} · ${chapters[now].title}`;
    }

    if (now === current) return;
    items[current]?.classList.remove("is-current");
    items[current]?.querySelector("button").removeAttribute("aria-current");
    items[now]?.classList.add("is-current");
    items[now]?.querySelector("button").setAttribute("aria-current", "true");
    current = now;
    applyWindow();
}

audio.addEventListener("timeupdate", highlight);
audio.addEventListener("seeked", highlight);

// ---------------------------------------------------------------
// Collapsed list: only the chapters around the current one

function applyWindow() {
    const collapsed = chapters.length > COLLAPSE_OVER && !expanded;
    section.classList.toggle("is-collapsed", collapsed);
    toggle.textContent = expanded ? "Show fewer" : `Show all ${chapters.length}`;
    toggle.setAttribute("aria-expanded", String(expanded));

    const from = Math.max(0, Math.min(Math.max(current, 0) - BEFORE, chapters.length - WINDOW));
    items.forEach((li, i) => li.classList.toggle("is-far", i < from || i >= from + WINDOW));
}

toggle.addEventListener("click", () => {
    expanded = !expanded;
    applyWindow();
});

// ---------------------------------------------------------------
// Jump to a chapter

list.addEventListener("click", (event) => {
    const btn = event.target.closest(".chapter-btn");
    if (!btn) return;
    const start = chapters[Number(btn.dataset.index)]?.start ?? 0;

    if (Number.isFinite(audio.duration)) {
        seekTo(start);
    } else {
        // Audio info not loaded yet: jump as soon as it is
        audio.addEventListener("loadedmetadata", () => seekTo(start), { once: true });
    }
    if (audio.paused) play();
});
