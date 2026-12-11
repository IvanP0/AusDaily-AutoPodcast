// AU Daily — your JavaScript goes here.
//
// The HTML already has every element you need, with ids.
// Work through the steps in order; each one works on its own,
// so reload the page after each and check it in the browser.
//
// Run it locally with a tiny server (fetch() doesn't work from file://):
//   cd au-daily-site && python3 -m http.server 8000
//   then open http://localhost:8000
const audio = document.getElementById("audio");
const player = document.getElementById("player");
const playBtn = document.getElementById("play-btn");

const timeCurrent = document.getElementById("time-current");
const timeTotal = document.getElementById("time-total");

const seek = document.getElementById("seek")
let isSeeking = false;
let seekTimer = null;

const skipBack = document.getElementById("skip-back");
const skipFwd = document.getElementById("skip-fwd");
const speedGroup = document.querySelector(".speed");

const emptyState = document.getElementById("empty-state");
const errorState = document.getElementById("error-state");
let episodes = [];

const latestTitle = document.getElementById("latest-title");
const latestDate = document.getElementById("latest-date");
const latestDuration = document.getElementById("latest-duration");
const latestHeadlines = document.getElementById("latest-headlines");
let currentEpisode = null;

const episodeList = document.getElementById("episode-list");
const episodeTemplate = document.getElementById("episode-template");
const episodeCount = document.getElementById("episode-count");

const transcript = document.getElementById("transcript");
const transcriptBody = document.getElementById("transcript-body");
let activeLine = null;
let transcriptFor = null;
let transcriptLines = []; 

const STORAGE_KEY = "audaily:position";
let lastSaved = 0;

const PROGRESS_KEY = "audaily:progress";
const DONE_MARGIN = 10;   // within 10 s of the end counts as finished

// ---------------------------------------------------------------
// STEP 1 — Play / pause
playBtn.addEventListener("click", () => {
    if (audio.paused) {
        audio.play().catch((err) => console.error("Couldn't play:", err));
    } else {
        audio.pause();
    }
});

audio.addEventListener("play", () => {
    player.dataset.state = "playing";
    playBtn.setAttribute("aria-label", "Pause");
});

audio.addEventListener("pause", () => {
    player.dataset.state = "paused";
    playBtn.setAttribute("aria-label", "Play");
});
//
// STEP 2 — Time display
function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "0:00";
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = Math.floor(total % 60);

    const ss = String(s).padStart(2, "0")

    if (h > 0) {
        const mm = String(m).padStart(2, "0");
        return `${h}:${mm}:${ss}`;
    }
    return `${m}:${ss}`;
}

audio.addEventListener("loadedmetadata", () => {
    timeTotal.textContent = formatTime(audio.duration);
});

audio.addEventListener("timeupdate", () => {
    if (isSeeking || seekTimer !== null) return;

    timeCurrent.textContent = formatTime(audio.currentTime);

    if (!Number.isFinite(audio.duration)) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    paintSeek(pct);
});

if (audio.readyState >= 1) {
    timeTotal.textContent = formatTime(audio.duration);
}
// STEP 3 — Seek bar
function paintSeek(pct) {
    seek.value = pct;
    seek.style.setProperty("--progress", pct + "%")
}

function commitSeek() {
    clearTimeout(seekTimer);   // in case one is still waiting
    seekTimer = null;
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = (Number(seek.value) / 100) * audio.duration;
}

seek.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration)) return;
    const pct = Number(seek.value);
    paintSeek(pct);
    timeCurrent.textContent = formatTime((pct / 100) * audio.duration);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(commitSeek, 300);
});

seek.addEventListener("pointerdown", () => {
    isSeeking = true;
});

seek.addEventListener("pointerup", () => {
    commitSeek();
    isSeeking = false;
});

seek.addEventListener("change", () => {
    commitSeek();
    isSeeking = false;
});
// STEP 4 — Skip buttons and speed
function skipBy(delta) {
    if (!Number.isFinite(audio.duration)) return;

    if (seekTimer !== null) commitSeek();

    const target = audio.currentTime + delta;
    audio.currentTime = Math.min(Math.max(target, 0), audio.duration);
}

skipBack.addEventListener("click", () => skipBy(-15));
skipFwd.addEventListener("click", () => skipBy(30));
speedGroup.addEventListener("click", (event) => {
    const btn = event.target.closest(".speed-btn");
    if (!btn) return;

    const rate = Number(btn.dataset.speed);   // data-speed="1.25" -> 1.25
    audio.playbackRate = rate;
    audio.defaultPlaybackRate = rate;         // keeps the speed when a new episode loads (step 8)

    speedGroup.querySelector(".is-active")?.classList.remove("is-active");
    btn.classList.add("is-active");
});
//
// STEP 5 — Load episodes.json
async function loadEpisodes() {
    try {
        const response = await fetch("episodes.json", { cache: "no-cache" });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();
        episodes = data.sort((a, b) => b.date.localeCompare(a.date));
        pruneProgress();

        if (episodes.length === 0) {
            emptyState.hidden = false;
            return;
        }

        showEpisode(episodes[0]);
        renderList();
        restorePosition();
    } catch (err) {
        console.error("Couldn't load episodes:", err);
        errorState.hidden = false;
    }
}

loadEpisodes();
// STEP 6 — Render the latest episode
function formatDate(isoDate) {
    const d = new Date(isoDate + "T00:00:00");
    return d.toLocaleDateString("en-AU", {
        weekday: "short", day: "numeric", month: "short", year: "numeric",
    });
}

function formatMinutes(seconds) {
    return `${Math.round(seconds / 60)} min`;
}

function showEpisode(ep) {
    currentEpisode = ep;

    latestTitle.textContent = ep.title;
    latestDate.textContent = formatDate(ep.date);
    latestDuration.textContent = formatMinutes(ep.durationSeconds);


    latestHeadlines.replaceChildren();          // jQuery: .empty()
    for (const headline of ep.headlines) {
        const li = document.createElement("li");
        li.textContent = headline;
        latestHeadlines.append(li);
    }

    if (audio.getAttribute("src") !== ep.audio) {

        clearTimeout(seekTimer);
        seekTimer = null;
        isSeeking = false;
        audio.src = ep.audio;
        paintSeek(0);
        timeCurrent.textContent = "0:00";
        timeTotal.textContent = "0:00";
    }
    if (transcript.open) loadTranscript();
}
//
// STEP 7 — Render the archive list
function renderList() {
    // Remove the hard-coded example row from the HTML
    episodeList.replaceChildren();
    const progress = readProgress();

    for (const ep of episodes) {
        const item = episodeTemplate.content.cloneNode(true);

        const d = new Date(ep.date + "T00:00:00");

        item.querySelector(".day").textContent = d.getDate();   // 11
        item.querySelector(".month").textContent =
            d.toLocaleDateString("en-AU", { month: "short" });  // "Dec"
        item.querySelector(".episode-title").textContent = ep.title;
        item.querySelector(".episode-sub").textContent = ep.summary;
        item.querySelector(".episode-duration").textContent =
            formatMinutes(ep.durationSeconds);

        item.querySelector(".episode-btn").dataset.date = ep.date;

        if (currentEpisode && ep.date === currentEpisode.date) {
            item.querySelector(".episode").classList.add("is-current");
        }
        paintProgress(item.querySelector(".episode"), ep, progress[ep.date]);
        episodeList.append(item);
    }

    // "1 episode" / "3 episodes"
    const n = episodes.length;
    episodeCount.textContent = `${n} ${n === 1 ? "episode" : "episodes"}`;
}
// STEP 8 — Switch episodes
episodeList.addEventListener("click", (event) => {
    const btn = event.target.closest(".episode-btn");
    if (!btn) return;

    const ep = episodes.find((e) => e.date === btn.dataset.date);
    if (!ep) return;

    saveProgress();
    showEpisode(ep);
    restorePosition();
    renderList();

    audio.play().catch((err) => console.error("Couldn't play:", err));

    document.getElementById("latest").scrollIntoView({ behavior: "smooth" });
});
//
// STEP 9 — Transcript
async function loadTranscript() {
    const ep = currentEpisode;
    if (!ep || transcriptFor === ep.date) return;


    transcriptBody.textContent = "Loading…";

    try {
        const response = await fetch(ep.script);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();


        if (ep !== currentEpisode) return;

        transcriptBody.replaceChildren();
        transcriptLines = [];

        const PAUSE = 2;
        const built = [];
        let totalWeight = 0;

        for (const raw of text.split("\n")) {
            const line = raw.trim();
            if (!line) continue;

            const match = line.match(/^(Sam|Riley):\s*(.*)$/);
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

            const weight = said.length + PAUSE;   // spoken words only, not the "Sam:" label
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

        transcriptFor = ep.date;
        syncTranscript();
    } catch (err) {
        console.error("Couldn't load script:", err);
        transcriptBody.textContent = "Couldn't load the script.";
    }
}

transcript.addEventListener("toggle", () => {
    if (transcript.open) loadTranscript();
});

function syncTranscript() {

    if (!transcript.open || transcriptLines.length === 0) return;
    if (!currentEpisode || transcriptFor !== currentEpisode.date) return;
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

    transcriptBody.scrollTo({
        top: current.el.offsetTop - transcriptBody.clientHeight / 3,
        behavior: "smooth",
    });
}


audio.addEventListener("timeupdate", syncTranscript);

transcriptBody.addEventListener("click", (event) => {
    const p = event.target.closest(".line");
    if (!p || !Number.isFinite(audio.duration)) return;

    const line = transcriptLines.find((l) => l.el === p);
    if (!line) return;

    if (seekTimer !== null) { clearTimeout(seekTimer); seekTimer = null; }
    audio.currentTime = line.start * audio.duration;
    if (audio.paused) audio.play().catch((err) => console.error("Couldn't play:", err));
});
// STEP 10 — Remember where you were (stretch)
function readProgress() {
    try {
        return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};   // {} if nothing saved
    } catch {
        return {};
    }
}

function writeProgress(progress) {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch {}
}

// Paints one list row from its progress entry
function paintProgress(li, ep, entry) {
    const time = entry?.time || 0;
    const done = Boolean(entry?.done);
    const started = !done && time > 0;

    // classList.toggle(name, true/false) adds or removes in one call
    li.classList.toggle("is-played", done);
    li.classList.toggle("is-started", started);

    const pct = started ? Math.min((time / ep.durationSeconds) * 100, 100) : 0;
    li.style.setProperty("--pct", pct + "%");

    const minsLeft = Math.max(1, Math.round((ep.durationSeconds - time) / 60));
    li.querySelector(".episode-duration").textContent =
        started ? `${minsLeft} min left` : formatMinutes(ep.durationSeconds);
}

// Repaint just one row, without rebuilding the whole list
function updateRow(ep, entry) {
    const li = episodeList
        .querySelector(`.episode-btn[data-date="${ep.date}"]`)
        ?.closest(".episode");
    if (li) paintProgress(li, ep, entry);
}

function saveProgress() {
    if (!currentEpisode || !Number.isFinite(audio.duration)) return;

    const progress = readProgress();
    const entry = progress[currentEpisode.date] || { time: 0, done: false };
    entry.time = audio.currentTime;
    // Once done, stays done, even if you replay it later
    if (audio.currentTime >= audio.duration - DONE_MARGIN) entry.done = true;

    progress[currentEpisode.date] = entry;
    writeProgress(progress);
    lastSaved = Date.now();
    updateRow(currentEpisode, entry);
}

function markDone() {
    if (!currentEpisode) return;
    const progress = readProgress();
    progress[currentEpisode.date] = { time: 0, done: true };   // next play starts from the top
    writeProgress(progress);
    updateRow(currentEpisode, progress[currentEpisode.date]);
}

// Drop entries for episodes no longer on the site, so storage doesn't grow forever
function pruneProgress() {
    const progress = readProgress();
    const onSite = new Set(episodes.map((e) => e.date));
    for (const date of Object.keys(progress)) {
        if (!onSite.has(date)) delete progress[date];
    }
    writeProgress(progress);
    try { localStorage.removeItem("audaily:position"); } catch {}   // old single-position key
}

// Resume the current episode where you left off (unless finished)
function restorePosition() {
    if (!currentEpisode) return;
    const entry = readProgress()[currentEpisode.date];
    if (!entry || entry.done) return;

    const apply = () => {
        if (entry.time > 0 && entry.time < audio.duration - DONE_MARGIN) {
            audio.currentTime = entry.time;
        }
    };

    if (audio.readyState >= 1) apply();
    else audio.addEventListener("loadedmetadata", apply, { once: true });
}

audio.addEventListener("timeupdate", () => {
    if (!audio.paused && Date.now() - lastSaved > 5000) saveProgress();
});
audio.addEventListener("pause", saveProgress);
audio.addEventListener("ended", markDone);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveProgress();
});