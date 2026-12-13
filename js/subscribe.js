// "Listen in your podcast app" card.
//
// Pocket Casts is a plain pktc:// link that opens its subscribe screen.
// Apple Podcasts only auto-follows shows listed in Apple's directory, and AU Daily
// is a private feed, so its button copies the feed link first, explains where to
// paste it, then opens the app. "Copy feed link" covers every other app.

const FEED = "https://audaily.site/feed.xml";
const copyBtn = document.getElementById("copy-feed");
const appleBtn = document.getElementById("apple-podcasts");
const status = document.getElementById("subscribe-status");
let timer = null;

function show(text, ms = 3000) {
    status.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { status.textContent = ""; }, ms);
}

async function copyFeed() {
    try {
        await navigator.clipboard.writeText(FEED);
        return true;
    } catch {
        return false;
    }
}

copyBtn?.addEventListener("click", async () => {
    if (await copyFeed()) {
        show("Copied. Paste it into your podcast app's \"Add by URL\".");
    } else {
        show(FEED, 8000);   // clipboard blocked: show it so it can be copied by hand
    }
});

appleBtn?.addEventListener("click", async (event) => {
    event.preventDefault();
    const copied = await copyFeed();
    show(copied
        ? "Feed link copied. In Apple Podcasts: Library → ⋯ (top right) → Follow a Show by URL → paste."
        : `In Apple Podcasts: Library → ⋯ → Follow a Show by URL, and paste ${FEED}`, 15000);
    // Give the message a moment to appear before the app takes over
    setTimeout(() => { location.href = appleBtn.href; }, 600);
});
