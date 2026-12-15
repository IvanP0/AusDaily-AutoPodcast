// STEPS 5–8 — Episodes: load episodes.json, show the current one,
// render the archive list, and switch episodes from the list.
//
// Whenever a different episode is shown, this fires EPISODE_CHANGE on document
// (see state.js) so the mini player, lock-screen controls and share link can update.

import { dom } from "./dom.js";
import { state, EPISODE_CHANGE } from "./state.js";
import { formatDate, formatMinutes, parseDate } from "./format.js";
import { themeFor } from "./themes.js";
import { loadAudio, play } from "./player.js";
import { loadTranscript } from "./transcript.js";
import { readProgress, paintProgress, pruneProgress,
         saveProgress, restorePosition } from "./progress.js";

const { emptyState, errorState, latest, latestEyebrow, eyebrowText,
        latestTitle, latestDate, latestDuration, latestBadges, latestHeadlines,
        episodeList, episodeTemplate, episodeCount, transcript } = dom;

// ---------------------------------------------------------------
// STEP 5 — Load episodes.json

export async function loadEpisodes() {
    try {
        const response = await fetch("episodes.json", { cache: "no-cache" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        state.episodes = data.sort((a, b) => b.date.localeCompare(a.date));
        pruneProgress();

        if (state.episodes.length === 0) {
            emptyState.hidden = false;
            return;
        }

        // A shared link like audaily.site/#2026-12-10 opens that episode
        showEpisode(episodeFromHash() ?? state.episodes[0]);
        renderList();
        restorePosition();
    } catch (err) {
        console.error("Couldn't load episodes:", err);
        errorState.hidden = false;
    }
}

// "#2026-12-10" -> that episode, or null
function episodeFromHash() {
    const date = decodeURIComponent(location.hash.slice(1));
    return state.episodes.find((e) => e.date === date) ?? null;
}

// ---------------------------------------------------------------
// STEP 6 — Show one episode in the player card

function showEpisode(ep) {
    state.currentEpisode = ep;
    const isLatest = ep === state.episodes[0];

    eyebrowText.textContent = isLatest ? "Latest episode" : "From the archive";
    latestEyebrow.classList.toggle("is-archive", !isLatest);

    renderTitle(latestTitle, ep.title);
    document.title = `AU Daily | ${ep.title}`;
    latestDate.textContent = formatDate(ep.date);
    latestDuration.textContent = formatMinutes(ep.durationSeconds);

    renderBadges(ep);

    latestHeadlines.replaceChildren();          // jQuery: .empty()
    for (const headline of ep.headlines) {
        const li = document.createElement("li");
        li.textContent = headline;
        latestHeadlines.append(li);
    }

    loadAudio(ep.audio);
    if (transcript.open) loadTranscript();

    document.dispatchEvent(new CustomEvent(EPISODE_CHANGE, { detail: ep }));
}

// "Woolworths Hacked | RBA Holds | Stage Tour": each topic wraps as a whole
// (see .title-topic), with a styled separator between them. Older date titles have no "|" and
// just come out as one topic.
function renderTitle(el, title) {
    el.replaceChildren();
    title.split("|").map((t) => t.trim()).filter(Boolean).forEach((topic, i) => {
        const span = document.createElement("span");
        span.className = "title-topic";
        if (i > 0) {
            // The separator starts the next topic ("| RBA Holds"), so it never
            // ends up alone on a line. The space before it is where lines break.
            el.append(" ");
            const sep = document.createElement("span");
            sep.className = "title-sep";
            sep.textContent = "| ";
            span.append(sep);
        }
        span.append(topic);
        el.append(span);
    });
}

// "Pop Culture Thursday", "Retro Review: Crash Bandicoot (1996)"
function renderBadges(ep) {
    latestBadges.replaceChildren();

    const theme = themeFor(ep);
    if (theme) latestBadges.append(badge(theme));
    if (ep.retro) latestBadges.append(badge(`Retro Review: ${ep.retro}`, "badge-retro"));

    latestBadges.hidden = latestBadges.children.length === 0;
}

function badge(text, extraClass) {
    const span = document.createElement("span");
    span.className = extraClass ? `badge ${extraClass}` : "badge";
    span.textContent = text;
    return span;
}

// ---------------------------------------------------------------
// STEP 7 — Render the archive list

function renderList() {
    episodeList.replaceChildren();   // also removes the example row from the HTML
    const progress = readProgress();

    for (const ep of state.episodes) {
        const item = episodeTemplate.content.cloneNode(true);
        const d = parseDate(ep.date);

        item.querySelector(".day").textContent = d.getDate();   // 11
        item.querySelector(".month").textContent =
            d.toLocaleDateString("en-AU", { month: "short" });  // "Dec"
        item.querySelector(".episode-theme").textContent = themeFor(ep) ?? "";
        // In the list, topics read as one line of text: "A · B · C"
        item.querySelector(".episode-title").textContent =
            ep.title.split("|").map((t) => t.trim()).filter(Boolean).join(" · ");
        item.querySelector(".episode-sub").textContent = ep.summary;
        item.querySelector(".episode-duration").textContent =
            formatMinutes(ep.durationSeconds);
        item.querySelector(".episode-btn").dataset.date = ep.date;

        // Headlines drawer, opened with the arrow button
        const headlines = item.querySelector(".episode-headlines");
        for (const h of ep.headlines) {
            const hl = document.createElement("li");
            hl.textContent = h;
            headlines.append(hl);
        }

        const li = item.querySelector(".episode");
        li.dataset.date = ep.date;
        setOpen(li, openRows.has(ep.date));
        if (ep.date === state.currentEpisode?.date) li.classList.add("is-current");
        paintProgress(li, ep, progress[ep.date]);

        episodeList.append(item);
    }

    // "1 episode" / "3 episodes"
    const n = state.episodes.length;
    episodeCount.textContent = `${n} ${n === 1 ? "episode" : "episodes"}`;
}

// Open/close a row's headlines drawer (and remember it while the list re-renders)
const openRows = new Set();

function setOpen(li, open) {
    li.classList.toggle("is-open", open);
    const more = li.querySelector(".episode-more");
    more.setAttribute("aria-expanded", String(open));
    more.setAttribute("aria-label", open ? "Hide headlines" : "Show headlines");
    li.querySelector(".episode-drawer").inert = !open;   // hidden text isn't read or focusable
}

episodeList.addEventListener("click", (event) => {
    const more = event.target.closest(".episode-more");
    if (!more) return;
    const li = more.closest(".episode");
    const open = !li.classList.contains("is-open");
    if (open) openRows.add(li.dataset.date);
    else openRows.delete(li.dataset.date);
    setOpen(li, open);
});

// ---------------------------------------------------------------
// STEP 8 — Switch episodes

function switchTo(ep, { autoplay }) {
    if (ep === state.currentEpisode) {   // clicking the one already loaded just plays it
        if (autoplay) play();
        return;
    }
    saveProgress();     // remember where we were in the old one
    showEpisode(ep);
    restorePosition();
    renderList();
    if (autoplay) play();
}

episodeList.addEventListener("click", (event) => {
    const btn = event.target.closest(".episode-btn");
    if (!btn) return;

    const ep = state.episodes.find((e) => e.date === btn.dataset.date);
    if (!ep) return;

    switchTo(ep, { autoplay: true });
    latest.scrollIntoView({ behavior: "smooth" });
});

// Someone edits the #date in the address bar, or uses back/forward
window.addEventListener("hashchange", () => {
    const ep = episodeFromHash();
    if (ep) switchTo(ep, { autoplay: false });
});
