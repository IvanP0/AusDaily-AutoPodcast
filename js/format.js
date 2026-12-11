// Pure formatting helpers: no DOM, no state.

// 75 -> "1:15", 3725 -> "1:02:05"
export function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "0:00";
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = Math.floor(total % 60);

    const ss = String(s).padStart(2, "0");

    if (h > 0) {
        const mm = String(m).padStart(2, "0");
        return `${h}:${mm}:${ss}`;
    }
    return `${m}:${ss}`;
}

// "2026-12-11" -> "Fri 11 Dec 2026"
export function formatDate(isoDate) {
    return parseDate(isoDate).toLocaleDateString("en-AU", {
        weekday: "short", day: "numeric", month: "short", year: "numeric",
    });
}

// 1577 -> "26 min"
export function formatMinutes(seconds) {
    return `${Math.round(seconds / 60)} min`;
}

// "2026-12-11" -> a Date at local midnight (plain new Date("2026-12-11") would be UTC)
export function parseDate(isoDate) {
    return new Date(isoDate + "T00:00:00");
}
