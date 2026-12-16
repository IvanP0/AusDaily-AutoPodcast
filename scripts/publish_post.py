#!/usr/bin/env python3
"""Publish a written post for Discussion (discussion.html).

Usage: publish_post.py INCOMING_DIR SITE_DIR DATE

Reads INCOMING_DIR/post.json (and any chart images it names), checks everything,
and writes:
  SITE_DIR/posts/DATE.json        the post itself
  SITE_DIR/posts/img/DATE-*.png|jpg   its images
  SITE_DIR/posts.json             the list of posts, newest first

Everything in post.json is treated as untrusted data: only known block types,
plain text with length limits, https links only. The site renders it with
textContent, never as HTML.

Images:
  - "chart": a PNG made by the morning run, shipped in incoming/ as post-chart-N.png
  - "photo": a Wikimedia Commons file name. This script asks the Commons API for
    its licence and only accepts public domain, CC0, CC BY and CC BY-SA. It then
    downloads a 1200px copy and records the author, licence and source page, so
    the credit always comes from Commons itself, never from the post.
A photo that can't be used (bad licence, not found, network trouble) is dropped
with a warning; the rest of the post still goes up.
"""

import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request

MAX_BLOCKS = 40
MAX_IMAGES = 4
MAX_PNG_BYTES = 1_500_000
MAX_PHOTO_BYTES = 3_000_000
AUTHORS = {"Sam", "Riley"}
UA = "AUDailyBot/1.0 (https://audaily.site; posts for the Discussion page)"
OK_LICENCE = re.compile(r"^(public domain|pd\b|cc0|cc[ -]by(-sa)?[ -]\d)", re.I)


def warn(msg):
    print(f"::warning::{msg}")


def fail(msg):
    print(f"::error::{msg}")
    sys.exit(1)


def text(value, limit):
    """Plain text: printable characters only, whitespace collapsed, capped."""
    value = value if isinstance(value, str) else ""
    value = "".join(ch for ch in value if ch.isprintable() or ch == " ")
    return " ".join(value.split())[:limit]


def https_url(value):
    value = text(value, 500)
    parts = urllib.parse.urlsplit(value)
    return value if parts.scheme == "https" and parts.netloc else ""


def png_size(path):
    """(width, height) of a PNG, or None if it isn't one."""
    with open(path, "rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def strip_tags(value):
    return text(html.unescape(re.sub(r"<[^>]+>", " ", value or "")), 200)


def commons_photo(name, dest_base):
    """Fetch a freely licensed photo from Wikimedia Commons. Returns image info or None."""
    name = text(name, 240)
    if not name.lower().startswith("file:"):
        name = "File:" + name
    if not re.search(r"\.(jpe?g|png)$", name, re.I):
        warn(f"Photo {name!r} isn't a JPEG or PNG; skipped.")
        return None
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "titles": name, "prop": "imageinfo",
        "iiprop": "url|mime|size|extmetadata", "iiurlwidth": "1200",
    })
    try:
        req = urllib.request.Request("https://commons.wikimedia.org/w/api.php?" + query,
                                     headers={"User-Agent": UA})
        data = json.load(urllib.request.urlopen(req, timeout=30))
        page = next(iter(data["query"]["pages"].values()))
        info = page["imageinfo"][0]
    except Exception as e:  # not found, network, odd reply
        warn(f"Couldn't look up {name!r} on Commons ({type(e).__name__}); skipped.")
        return None

    meta = info.get("extmetadata", {})
    licence = text(meta.get("LicenseShortName", {}).get("value"), 80)
    if not OK_LICENCE.match(licence):
        warn(f"{name!r} has licence {licence!r}, which isn't free enough; skipped.")
        return None
    if meta.get("Restrictions", {}).get("value"):
        warn(f"{name!r} has extra restrictions on Commons; skipped.")
        return None

    url = info.get("thumburl") or info.get("url")
    if not url or urllib.parse.urlsplit(url).netloc != "upload.wikimedia.org":
        warn(f"{name!r} has an unexpected image URL; skipped.")
        return None
    ext = ".png" if info.get("mime") == "image/png" else ".jpg"
    path = dest_base + ext
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        body = urllib.request.urlopen(req, timeout=60).read(MAX_PHOTO_BYTES + 1)
    except Exception as e:
        warn(f"Couldn't download {name!r} ({type(e).__name__}); skipped.")
        return None
    if len(body) > MAX_PHOTO_BYTES:
        warn(f"{name!r} is too big; skipped.")
        return None
    if not (body[:3] == b"\xff\xd8\xff" or body[:8] == b"\x89PNG\r\n\x1a\n"):
        warn(f"{name!r} didn't download as an image; skipped.")
        return None
    with open(path, "wb") as f:
        f.write(body)

    return {
        "path": path,
        "credit": {
            "author": strip_tags(meta.get("Artist", {}).get("value")) or "Unknown author",
            "licence": licence,
            "licenceUrl": https_url(meta.get("LicenseUrl", {}).get("value")),
            "source": https_url(info.get("descriptionurl")) or "https://commons.wikimedia.org/wiki/"
                      + urllib.parse.quote(name.replace(" ", "_")),
        },
        "width": info.get("thumbwidth") or info.get("width"),
        "height": info.get("thumbheight") or info.get("height"),
    }


def main():
    if len(sys.argv) != 4:
        fail("usage: publish_post.py INCOMING_DIR SITE_DIR DATE")
    incoming, site, date = sys.argv[1:]
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        fail(f"Bad date {date!r}")

    raw = json.load(open(os.path.join(incoming, "post.json"), encoding="utf-8"))
    if not isinstance(raw, dict):
        fail("post.json must be an object")

    author = raw.get("author")
    if author not in AUTHORS:
        fail(f"author must be one of {sorted(AUTHORS)}")
    title = text(raw.get("title"), 120)
    if not title:
        fail("post.json needs a title")

    img_dir = os.path.join(site, "posts", "img")
    os.makedirs(img_dir, exist_ok=True)
    # A re-run replaces this date's images
    for f in os.listdir(img_dir):
        if f.startswith(date + "-"):
            os.remove(os.path.join(img_dir, f))

    blocks, images, words = [], 0, 0
    for b in (raw.get("blocks") or [])[:MAX_BLOCKS]:
        if not isinstance(b, dict):
            continue
        kind = b.get("type")
        if kind in ("p", "h"):
            t = text(b.get("text"), 2000 if kind == "p" else 120)
            if t:
                blocks.append({"type": kind, "text": t})
                words += len(t.split())
        elif kind == "quote":
            t = text(b.get("text"), 400)
            if t:
                blocks.append({"type": "quote", "text": t, "cite": text(b.get("cite"), 120)})
                words += len(t.split())
        elif kind == "list":
            items = [i for i in (text(x, 400) for x in (b.get("items") or [])[:12]) if i]
            if items:
                blocks.append({"type": "list", "items": items})
                words += sum(len(i.split()) for i in items)
        elif kind == "chart":
            if images >= MAX_IMAGES:
                warn("Too many images; chart skipped.")
                continue
            name = text(b.get("file"), 60)
            if not re.fullmatch(r"post-chart-\d\.png", name):
                warn(f"Chart file {name!r} isn't named post-chart-N.png; skipped.")
                continue
            src = os.path.join(incoming, name)
            if not os.path.isfile(src) or os.path.getsize(src) > MAX_PNG_BYTES:
                warn(f"Chart {name} is missing or too big; skipped.")
                continue
            size = png_size(src)
            if not size or not (200 <= size[0] <= 2400 and 150 <= size[1] <= 2400):
                warn(f"Chart {name} isn't a sensible PNG; skipped.")
                continue
            images += 1
            out = f"{date}-chart-{images}.png"
            with open(src, "rb") as fi, open(os.path.join(img_dir, out), "wb") as fo:
                fo.write(fi.read())
            blocks.append({
                "type": "chart", "src": f"posts/img/{out}", "width": size[0], "height": size[1],
                "alt": text(b.get("alt"), 300) or "Chart",
                "caption": text(b.get("caption"), 240),
                "dataSource": text(b.get("source"), 160),
            })
        elif kind == "photo":
            if images >= MAX_IMAGES:
                warn("Too many images; photo skipped.")
                continue
            got = commons_photo(b.get("commons"), os.path.join(img_dir, f"{date}-photo-{images + 1}"))
            if not got:
                continue
            images += 1
            blocks.append({
                "type": "photo", "src": "posts/img/" + os.path.basename(got["path"]),
                "width": got["width"], "height": got["height"],
                "alt": text(b.get("alt"), 300) or "Photo",
                "caption": text(b.get("caption"), 240),
                "credit": got["credit"],
            })

    if words < 150:
        fail(f"The post has only {words} words of text; not publishing.")

    sources = []
    for s in (raw.get("sources") or [])[:12]:
        if isinstance(s, dict) and https_url(s.get("url")):
            sources.append({"title": text(s.get("title"), 160) or https_url(s.get("url")),
                            "url": https_url(s.get("url"))})

    post = {
        "date": date,
        "author": author,
        "title": title,
        "dek": text(raw.get("dek"), 240),
        # The short social-style comment shown on the feed card
        "comment": text(raw.get("comment"), 280),
        "tags": [t for t in (text(x, 30) for x in (raw.get("tags") or [])[:5]) if t],
        "episode": bool(raw.get("episode")),   # true when it follows up that day's episode
        "words": words,
        "blocks": blocks,
        "sources": sources,
    }
    os.makedirs(os.path.join(site, "posts"), exist_ok=True)
    json.dump(post, open(os.path.join(site, "posts", f"{date}.json"), "w", encoding="utf-8"),
              indent=2, ensure_ascii=False)

    index_path = os.path.join(site, "posts.json")
    try:
        index = json.load(open(index_path, encoding="utf-8"))
    except FileNotFoundError:
        index = []
    entry = {k: post[k] for k in ("date", "author", "title", "dek", "comment", "tags", "words")}
    cover_block = next((b for b in blocks if b["type"] in ("photo", "chart")), None)
    if cover_block:
        entry["image"] = cover_block["src"]
        entry["imageType"] = cover_block["type"]
    index = [p for p in index if p.get("date") != date] + [entry]
    index.sort(key=lambda p: p["date"], reverse=True)
    json.dump(index, open(index_path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(f"Post published: {title} by {author}, {words} words, {images} image(s).")


if __name__ == "__main__":
    main()
