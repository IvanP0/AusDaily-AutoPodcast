#!/usr/bin/env python3
"""Build feed.xml, the podcast RSS feed, from episodes.json.

Run from the site root:  python3 scripts/build_feed.py

Podcast apps need each MP3's size in bytes. Episodes published by the Action
carry a "bytes" field. For older entries without one, the script asks R2 for
the size when the R2 credentials are in the environment (R2_ENDPOINT, BUCKET
and the AWS_* variables, as in the publish workflow) and saves it back into
episodes.json, so this only happens once per episode. Without credentials it
writes length="0", which podcast apps accept.
"""
import json
import os
import subprocess
import sys
from datetime import datetime
from email.utils import format_datetime
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

SITE = "https://audaily.site"
FEED_URL = f"{SITE}/feed.xml"
ARTWORK = f"{SITE}/podcast-artwork.jpg"
MELBOURNE = ZoneInfo("Australia/Melbourne")
TITLE = "AU Daily"
DESCRIPTION = (
    "A daily news podcast for the walk to work: Australian news, tech and games, "
    "with two hosts who are completely confident they're experts on everything. "
    "New episodes every weekday morning. The hosts and callers are AI voices."
)


def r2_size(date):
    """Size in bytes of <date>.mp3 in R2, or None if we can't ask."""
    endpoint, bucket = os.environ.get("R2_ENDPOINT"), os.environ.get("BUCKET")
    if not (endpoint and bucket and os.environ.get("AWS_ACCESS_KEY_ID")):
        return None
    try:
        out = subprocess.run(
            ["aws", "s3api", "head-object", "--bucket", bucket, "--key", f"{date}.mp3",
             "--endpoint-url", endpoint, "--query", "ContentLength", "--output", "text"],
            capture_output=True, text=True, timeout=60, check=True,
        )
        return int(out.stdout.strip())
    except (subprocess.SubprocessError, ValueError, OSError) as err:
        print(f"Could not read the size of {date}.mp3 from R2: {err}", file=sys.stderr)
        return None


def pub_date(date):
    # Episodes are made around 9:20 am Melbourne time on their date.
    day = datetime.strptime(date, "%Y-%m-%d").replace(hour=9, minute=30, tzinfo=MELBOURNE)
    return format_datetime(day)


def clock(seconds):
    seconds = int(seconds)
    h, rest = divmod(seconds, 3600)
    m, s = divmod(rest, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def item(ep):
    date = ep["date"]
    chapters_tag = (f'\n      <podcast:chapters url="{SITE}/episodes/{date}.chapters.json" '
                    'type="application/json+chapters"/>') if ep.get("chapters") else ""
    weekday = datetime.strptime(date, "%Y-%m-%d").strftime("%a %-d %b")
    headlines = "".join(f"<li>{escape(h)}</li>" for h in ep.get("headlines", []))
    extra = f"<p>Retro Review: {escape(ep['retro'])}</p>" if ep.get("retro") else ""
    chapters = ep.get("chapters") or []
    if chapters:
        # Timestamps in show notes are tappable in most podcast apps
        extra += "<p>Chapters:<br>" + "<br>".join(
            f"{clock(c['start'])} {escape(c['title'])}" for c in chapters) + "</p>"
    html = (
        f"<p>{escape(ep.get('summary', ''))}</p>"
        + (f"<ul>{headlines}</ul>" if headlines else "")
        + extra
        + f'<p><a href="{SITE}/#{date}">Transcript and headlines on audaily.site</a></p>'
    )
    plain = ep.get("summary", "").rstrip(".")
    if ep.get("headlines"):
        plain += ". Headlines: " + "; ".join(ep["headlines"]) + "."
    return f"""    <item>
      <title>{escape(ep["title"])}</title>
      <itunes:title>{escape(ep["title"])}</itunes:title>
      <itunes:subtitle>{escape(weekday)}</itunes:subtitle>
      <guid isPermaLink="false">audaily-{date}</guid>
      <link>{SITE}/#{date}</link>
      <pubDate>{pub_date(date)}</pubDate>
      <description>{escape(plain)}</description>
      <content:encoded><![CDATA[{html.replace("]]>", "]]&gt;")}]]></content:encoded>
      <enclosure url="{escape(ep["audio"])}" length="{int(ep.get("bytes", 0))}" type="audio/mpeg"/>
      <itunes:duration>{int(ep.get("durationSeconds", 0))}</itunes:duration>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:explicit>false</itunes:explicit>
      <podcast:transcript url="{SITE}/{escape(ep["script"])}" type="text/plain"/>{chapters_tag}
    </item>"""


def main():
    episodes = json.load(open("episodes.json"))
    # Ignore test entries from before the show started.
    episodes = [e for e in episodes if e.get("date", "") >= "2026-01-01" and e.get("audio")]

    changed = False
    for ep in episodes:
        if not ep.get("bytes"):
            size = r2_size(ep["date"])
            if size:
                ep["bytes"] = size
                changed = True
    if changed:
        everything = json.load(open("episodes.json"))
        sizes = {e["date"]: e["bytes"] for e in episodes if e.get("bytes")}
        for e in everything:
            if e.get("date") in sizes:
                e["bytes"] = sizes[e["date"]]
        json.dump(everything, open("episodes.json", "w"), indent=2, ensure_ascii=False)
        print("Saved MP3 sizes into episodes.json")

    episodes.sort(key=lambda e: e["date"], reverse=True)
    latest = pub_date(episodes[0]["date"]) if episodes else format_datetime(datetime.now(MELBOURNE))
    items = "\n".join(item(ep) for ep in episodes)
    feed = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
     xmlns:content="http://purl.org/rss/1.0/modules/content/"
     xmlns:atom="http://www.w3.org/2005/Atom"
     xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>{TITLE}</title>
    <link>{SITE}/</link>
    <atom:link href="{FEED_URL}" rel="self" type="application/rss+xml"/>
    <language>en-au</language>
    <description>{escape(DESCRIPTION)}</description>
    <itunes:summary>{escape(DESCRIPTION)}</itunes:summary>
    <itunes:author>{TITLE}</itunes:author>
    <itunes:image href="{ARTWORK}"/>
    <image>
      <url>{ARTWORK}</url>
      <title>{TITLE}</title>
      <link>{SITE}/</link>
    </image>
    <itunes:category text="News">
      <itunes:category text="Daily News"/>
    </itunes:category>
    <itunes:explicit>false</itunes:explicit>
    <itunes:type>episodic</itunes:type>
    <lastBuildDate>{latest}</lastBuildDate>
{items}
  </channel>
</rss>
"""
    open("feed.xml", "w").write(feed)
    print(f"Wrote feed.xml with {len(episodes)} episodes")


if __name__ == "__main__":
    main()
