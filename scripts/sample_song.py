#!/usr/bin/env python3
"""Make sample songs with Lyria, to hear a style before switching it on.

Used by the "Make a sample song" workflow:
    GEMINI_API_KEY=... python3 scripts/sample_song.py "Frozen City" 1 samples/
STYLE is a style name from scripts/music.json ("generate.styles"), or "random".
COUNT is 1-3 songs. The MP3s go in OUT_DIR. Works whether or not
"generate.enabled" is on, so styles can be tried first.
"""
import datetime, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tts


def main(style_name, count, out_dir):
    key = os.environ["GEMINI_API_KEY"]
    gen = tts.music_config().get("generate") or {}
    styles = gen.get("styles") or []
    if not styles:
        sys.exit("no styles in scripts/music.json")
    names = [s["name"] for s in styles]
    if style_name.strip().lower() in ("", "random"):
        picks = random.sample(styles, min(count, len(styles)))
    else:
        match = [s for s in styles if s["name"].lower() == style_name.strip().lower()]
        if not match:
            sys.exit(f"unknown style {style_name!r}; pick one of: {', '.join(names)}")
        picks = match * count
    tag = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d")
    made = 0
    for i, style in enumerate(picks, 1):
        try:
            path = tts.generate_song(style, gen, key, out_dir, f"{tag}-{i}")
            print(f"{style['name']}: {tts.song_title(path)} ({tts.duration(path):.0f}s) -> {os.path.basename(path)}")
            made += 1
        except Exception as e:
            print(f"{style['name']}: failed ({e})", file=sys.stderr)
    if not made:
        sys.exit("no songs were made")


if __name__ == "__main__":
    count = max(1, min(3, int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 1))
    main(sys.argv[1] if len(sys.argv) > 1 else "random", count, sys.argv[3] if len(sys.argv) > 3 else "samples")
