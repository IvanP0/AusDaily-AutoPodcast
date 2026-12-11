// STEPS 5–8 — Episodes: load episodes.json, show the current one,
// render the archive list, and switch episodes from the list.

import { dom } from "./dom.js";
import { state } from "./state.js";
import { formatDate, formatMinutes, parseDate } from "./format.js";
import { loadAudio, play } from "./player.js";
import { loadTranscript } from "./transcript.js";
import { readProgress, paintProgress, pruneProgress,
         saveProgress, restorePosition } from "./progress.js";

const { emptyState, errorState, latest, latestTitle, latestDate,
        latestDuration, latestHeadlines, episodeList, episodeTemplate,
        episodeCount, transcript } = dom;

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

        showEpisode(state.episodes[0]);
        renderList();
        restorePosition();
    } catch (err) {
        console.error("Couldn't load episodes:", err);
        errorState.hidden = false;
    }
}

// ---------------------------------------------------------------
// STEP 6 — Show one episode in the player card

function showEpisode(ep) {
    state.currentEpisode = ep;

    latestTitle.textContent = ep.title;
    latestDate.textContent = formatDate(ep.date);
    latestDuration.textContent = formatMinutes(ep.durationSeconds);

    latestHeadlines.replaceChildren();          // jQuery: .empty()
    for (const headline of ep.headlines) {
        const li = document.createElement("li");
        li.textContent = headline;
        latestHeadlines.append(li);
    }

    loadAudio(ep.audio);
    if (transcript.open) loadTranscript();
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
        item.querySelector(".episode-title").textContent = ep.title;
        item.querySelector(".episode-sub").textContent = ep.summary;
        item.querySelector(".episode-duration").textContent =
            formatMinutes(ep.durationSeconds);
        item.querySelector(".episode-btn").dataset.date = ep.date;

        const li = item.querySelector(".episode");
        if (ep.date === state.currentEpisode?.date) li.classList.add("is-current");
        paintProgress(li, ep, progress[ep.date]);

        episodeList.append(item);
    }

    // "1 episode" / "3 episodes"
    const n = state.episodes.length;
    episodeCount.textContent = `${n} ${n === 1 ? "episode" : "episodes"}`;
}

// ---------------------------------------------------------------
// STEP 8 — Switch episodes

episodeList.addEventListener("click", (event) => {
    const btn = event.target.closest(".episode-btn");
    if (!btn) return;

    const ep = state.episodes.find((e) => e.date === btn.dataset.date);
    if (!ep) return;

    saveProgress();     // remember where we were in the old one
    showEpisode(ep);
    restorePosition();
    renderList();
    play();

    latest.scrollIntoView({ behavior: "smooth" });
});
