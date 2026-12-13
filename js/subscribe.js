// "Listen in your podcast app" card.
//
// The Apple Podcasts and Pocket Casts buttons are plain links (podcast:// and
// pktc://) that open the app's subscribe screen. This file only handles
// "Copy feed link", for every other podcast app.

const btn = document.getElementById("copy-feed");
const status = document.getElementById("subscribe-status");
let timer = null;

function show(text) {
    status.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { status.textContent = ""; }, 3000);
}

btn?.addEventListener("click", async () => {
    const url = btn.dataset.feed;
    try {
        await navigator.clipboard.writeText(url);
        show("Copied. Paste it into your podcast app's \"Add by URL\".");
    } catch {
        show(url);   // clipboard blocked: show it so it can be copied by hand
    }
});
