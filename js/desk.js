// Discussion: written posts by Sam and Riley.
//   discussion.html             the list, from posts.json
//   discussion.html#2026-12-16  one post, from posts/2026-12-16.json
// Post text is always set with textContent, never as HTML.

import { formatDate } from "./format.js";

const byId = (id) => document.getElementById(id);
const listView = byId("list-view");
const postView = byId("post-view");
const list = byId("post-list");

let index = null;

function el(tag, className, textValue) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textValue) node.textContent = textValue;
    return node;
}

function authorClass(author) {
    return author === "Riley" ? "by-riley" : "by-sam";
}

function readingTime(words) {
    return `${Math.max(1, Math.round((words || 0) / 220))} min read`;
}

function safeLink(url) {
    try {
        const u = new URL(url);
        return u.protocol === "https:" ? u.href : null;
    } catch { return null; }
}

// Only images the site itself hosts
function localImage(src) {
    return typeof src === "string" && /^posts\/img\/[\w.-]+\.(png|jpg)$/.test(src) ? src : null;
}

async function loadIndex() {
    if (index) return index;
    const res = await fetch("posts.json", { cache: "no-cache" });
    if (res.status === 404) return (index = []);
    if (!res.ok) throw new Error(res.status);
    return (index = await res.json());
}

function renderList(posts) {
    list.replaceChildren();
    byId("desk-empty").hidden = posts.length > 0;
    for (const p of posts) {
        const li = el("li", `post-card ${authorClass(p.author)}`);
        const a = el("a", "post-card-link");
        a.href = `discussion.html#${p.date}`;

        const img = localImage(p.image);
        if (img) {
            const thumb = el("img", "post-card-img");
            if (img.includes("-chart-")) thumb.classList.add("is-chart");
            thumb.src = img;
            thumb.alt = "";
            thumb.loading = "lazy";
            a.append(thumb);
        }
        const body = el("span", "post-card-body");
        body.append(
            el("span", "post-card-meta", `${p.author} · ${formatDate(p.date)} · ${readingTime(p.words)}`),
            el("span", "post-card-title", p.title),
        );
        if (p.dek) body.append(el("span", "post-card-dek", p.dek));
        a.append(body);
        li.append(a);
        list.append(li);
    }
}

function figure(block) {
    const src = localImage(block.src);
    if (!src) return null;
    const fig = el("figure", `post-figure post-${block.type}`);
    const img = el("img");
    img.src = src;
    img.alt = block.alt || "";
    img.loading = "lazy";
    if (block.width && block.height) { img.width = block.width; img.height = block.height; }
    fig.append(img);

    const cap = el("figcaption");
    if (block.caption) cap.append(el("span", "cap-text", block.caption));
    if (block.type === "chart" && block.dataSource) {
        cap.append(el("span", "cap-credit", `Source: ${block.dataSource}`));
    }
    if (block.type === "photo" && block.credit) {
        const c = block.credit;
        const credit = el("span", "cap-credit");
        credit.append(`Photo: ${c.author}, `);
        const lic = safeLink(c.licenceUrl);
        if (lic) {
            const la = el("a", null, c.licence);
            la.href = lic; la.rel = "noopener license"; la.target = "_blank";
            credit.append(la);
        } else {
            credit.append(c.licence);
        }
        const srcLink = safeLink(c.source);
        if (srcLink) {
            credit.append(", via ");
            const sa = el("a", null, "Wikimedia Commons");
            sa.href = srcLink; sa.rel = "noopener"; sa.target = "_blank";
            credit.append(sa);
        }
        cap.append(credit);
    }
    if (cap.childNodes.length) fig.append(cap);
    return fig;
}

function renderBlock(block) {
    switch (block.type) {
        case "p": return el("p", null, block.text);
        case "h": return el("h2", null, block.text);
        case "quote": {
            const q = el("blockquote");
            q.append(el("p", null, block.text));
            if (block.cite) q.append(el("cite", null, block.cite));
            return q;
        }
        case "list": {
            const ul = el("ul");
            for (const item of block.items || []) ul.append(el("li", null, item));
            return ul;
        }
        case "chart":
        case "photo": return figure(block);
        default: return null;
    }
}

async function showPost(date) {
    const res = await fetch(`posts/${date}.json`, { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    const post = await res.json();

    postView.className = `post ${authorClass(post.author)}`;
    const byline = byId("post-byline");
    byline.replaceChildren(
        el("span", "post-author", post.author),
        ` · ${formatDate(post.date)} · ${readingTime(post.words)}`,
    );
    byId("post-title").textContent = post.title;
    byId("post-dek").textContent = post.dek || "";
    byId("post-dek").hidden = !post.dek;

    const body = byId("post-body");
    body.replaceChildren(...(post.blocks || []).map(renderBlock).filter(Boolean));

    const srcList = byId("post-source-list");
    srcList.replaceChildren();
    for (const s of post.sources || []) {
        const url = safeLink(s.url);
        if (!url) continue;
        const li = el("li");
        const a = el("a", null, s.title || url);
        a.href = url; a.rel = "noopener"; a.target = "_blank";
        li.append(a);
        srcList.append(li);
    }
    byId("post-sources").hidden = srcList.childElementCount === 0;

    byId("post-episode").hidden = !post.episode;
    byId("post-episode-link").href = `./#${post.date}`;

    document.title = `${post.title} · Discussion · AU Daily`;
    listView.hidden = true;
    postView.hidden = false;
    window.scrollTo(0, 0);
}

async function route() {
    const date = location.hash.slice(1);
    byId("desk-error").hidden = true;
    try {
        if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            await showPost(date);
            return;
        }
        document.title = "Discussion · AU Daily";
        postView.hidden = true;
        listView.hidden = false;
        renderList(await loadIndex());
    } catch {
        postView.hidden = true;
        listView.hidden = false;
        byId("desk-error").hidden = false;
        try { renderList(await loadIndex()); } catch { /* error already shown */ }
    }
}

window.addEventListener("hashchange", route);
route();
