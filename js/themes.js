// The weekly show formats, in one place.
// Used for episode badges, the archive list and the "This week" card.

import { parseDate } from "./format.js";

// Episodes before this date were made before the weekly formats existed
export const FORMATS_START = "2026-12-14";

// Keyed by Date.getDay(): 1 = Monday ... 5 = Friday
export const THEMES = {
    1: { day: "Mon", name: "Weekend Catch-up", detail: "Weekend news + Retro Review" },
    2: { day: "Tue", name: "Cyber & Tech Tuesday", detail: "Breach of the week, explained" },
    3: { day: "Wed", name: "World Wednesday", detail: "The big stories from overseas" },
    4: { day: "Thu", name: "Pop Culture Thursday", detail: "Anime, music, film and TV" },
    5: { day: "Fri", name: "Games & Predictions", detail: "What to play + bold calls" },
};

// "Pop Culture Thursday" for an episode, or null for older/weekend episodes
export function themeFor(ep) {
    if (!ep || ep.date < FORMATS_START) return null;
    return THEMES[parseDate(ep.date).getDay()]?.name ?? null;
}

// Today's weekday number (0 = Sunday) in Melbourne, wherever the visitor is
export function melbourneWeekday() {
    const iso = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());                     // "2026-12-14"
    return parseDate(iso).getDay();
}
