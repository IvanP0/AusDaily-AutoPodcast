// Share links: audaily.site/#2026-12-10 opens that episode.
//
// The address bar follows the episode you're on (the latest one has no #date),
// and the Share button uses the phone's share sheet, or copies the link on desktop.
// Opening an episode from a #date link is handled in episodes.js.

import { dom } from "./dom.js";
import { state, EPISODE_CHANGE } from "./state.js";

const { shareBtn, shareStatus } = dom;
let statusTimer = null;

function linkTo(ep) {
    return `${location.origin}${location.pathname}#${ep.date}`;
}

// Keep the URL in step with the episode shown, without adding history entries
document.addEventListener(EPISODE_CHANGE, ({ detail: ep }) => {
    const isLatest = ep === state.episodes[0];
    const hash = isLatest ? "" : `#${ep.date}`;
    if (location.hash !== hash) {
        history.replaceState(null, "", location.pathname + location.search + hash);
    }
});

function showStatus(text) {
    shareStatus.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { shareStatus.textContent = ""; }, 2500);
}

shareBtn.addEventListener("click", async () => {
    const ep = state.currentEpisode;
    if (!ep) return;
    const url = linkTo(ep);

    // Phones: the system share sheet
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.share) {
        try {
            await navigator.share({ title: `AU Daily: ${ep.title}`, text: ep.summary, url });
        } catch (err) {
            if (err.name !== "AbortError") console.error("Share failed:", err);
        }
        return;
    }

    // Desktop: copy the link
    try {
        await navigator.clipboard.writeText(url);
        showStatus("Link copied");
    } catch {
        showStatus(url);   // clipboard blocked: show it so it can be copied by hand
    }
});
