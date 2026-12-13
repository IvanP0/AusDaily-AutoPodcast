// "In this episode": the story chapters, when an episode has them.
//
// Tapping a chapter jumps there and plays. The chapter being played is
// highlighted as the audio moves along. Episodes without chapters hide the list.

import { dom } from "./dom.js";
import { EPISODE_CHANGE } from "./state.js";
import { formatTime } from "./format.js";
import { play, seekTo } from "./player.js";

const { audio } = dom;
const section = document.getElementById("chapters");
const list = document.getElementById("chapter-list");

let chapters = [];
let items = [];
let current = -1;

document.addEventListener(EPISODE_CHANGE, ({ detail: ep }) => {
    chapters = Array.isArray(ep.chapters) ? ep.chapters : [];
    items = [];
    current = -1;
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
    highlight();
});

function highlight() {
    let now = -1;
    for (let i = 0; i < chapters.length; i++) {
        if (chapters[i].start <= audio.currentTime + 0.25) now = i;
        else break;
    }
    if (now === current) return;
    items[current]?.classList.remove("is-current");
    items[current]?.querySelector("button").removeAttribute("aria-current");
    items[now]?.classList.add("is-current");
    items[now]?.querySelector("button").setAttribute("aria-current", "true");
    current = now;
}

audio.addEventListener("timeupdate", highlight);
audio.addEventListener("seeked", highlight);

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
