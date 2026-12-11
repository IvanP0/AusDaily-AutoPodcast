// "This week on AU Daily": the five daily formats, with today highlighted
// (by Melbourne time, since that's when episodes come out).

import { dom } from "./dom.js";
import { THEMES, melbourneWeekday } from "./themes.js";

const { weekList, weekNote } = dom;
const today = melbourneWeekday();   // 0 = Sunday ... 6 = Saturday

for (const [num, theme] of Object.entries(THEMES)) {
    const li = document.createElement("li");
    li.classList.toggle("is-today", Number(num) === today);

    const day = document.createElement("span");
    day.className = "week-day";
    day.textContent = theme.day;

    const text = document.createElement("span");
    text.className = "week-theme";
    text.textContent = theme.name;

    // Today's row also says what's in it
    if (Number(num) === today) {
        const detail = document.createElement("span");
        detail.className = "week-detail";
        detail.textContent = theme.detail;
        text.append(detail);
    }

    li.append(day, text);
    weekList.append(li);
}

weekNote.textContent = (today === 0 || today === 6)
    ? "Back Monday morning with the weekend catch-up."
    : "New episodes every weekday morning.";
