#!/usr/bin/env python3
"""Turn a podcast script into one MP3 with Gemini TTS.

Script lines start with a speaker label:
    Sam: ...      host
    Riley: ...    host
    Caller: ...   a made-up listener on the phone (third voice, phone-line sound)

Optional chapter markers, on their own line, start a new chapter:
    Chapter: Woolworths hack
They aren't spoken. Each chapter starts a fresh TTS request, so its start time
is exact. The chapters are written next to the MP3 as <name>.chapters.json
([{"start": seconds, "title": ...}]) and embedded in the MP3 itself as ID3
chapters, which Apple Podcasts and other apps show.

Gemini's multi-speaker mode takes at most two voices per request, so the hosts
are generated together and each run of caller lines is generated on its own,
then filtered to sound like a phone call.

Used by the AU Daily scheduled task each morning:
    GEMINI_API_KEY=... python3 scripts/tts.py script.txt "AU Daily YYYY-MM-DD.mp3"
Needs ffmpeg. The API key comes from the environment; never commit it.
"""
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error

MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
HOSTS = {"Sam": "Puck", "Riley": "Zephyr"}
CALLER = ("Caller", "Charon")
SPEAKERS = [*HOSTS, CALLER[0]]
MAX_CHARS = 2500
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"

LINE_RE = re.compile(r"^(" + "|".join(SPEAKERS) + r"):\s*(.+)$")
CHAPTER_RE = re.compile(r"^Chapter:\s*(.+)$", re.IGNORECASE)
# Narrow band, a little grit: sounds like a phone line
PHONE_FILTER = "highpass=f=300,lowpass=f=3400,acompressor=threshold=-18dB:ratio=3,volume=1.1"


def speaker(line):
    return line.split(":", 1)[0]


def segments(items):
    """Split the script into runs of host lines and runs of caller lines, each under
    MAX_CHARS. A chapter marker always starts a new run; the run carries its title."""
    buf, size, kind, chapter, pending = [], 0, None, None, None
    for item in items:
        if isinstance(item, tuple):          # ("chapter", title)
            if buf:
                yield kind, "\n".join(buf), chapter
                buf, size, chapter = [], 0, None
            pending = item[1]
            continue
        ln = item
        k = "caller" if speaker(ln) == CALLER[0] else "hosts"
        if buf and (k != kind or size + len(ln) > MAX_CHARS):
            yield kind, "\n".join(buf), chapter
            buf, size, chapter = [], 0, None
        if not buf and pending:
            chapter, pending = pending, None
        kind = k
        buf.append(ln)
        size += len(ln) + 1
    if buf:
        yield kind, "\n".join(buf), chapter


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "csv=p=0", path], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def ffmeta_escape(text):
    return re.sub(r"([=;#\\\n])", r"\\\1", text)


def request(body, key):
    req = urllib.request.Request(URL, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = json.load(r)
            part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
            return base64.b64decode(part["data"]), part.get("mimeType", "")
        except (urllib.error.HTTPError, urllib.error.URLError, KeyError, TimeoutError) as e:
            if isinstance(e, urllib.error.HTTPError) and 400 <= e.code < 500 and e.code != 429:
                raise RuntimeError(e.read().decode()[:500])
            detail = e.read().decode()[:300] if isinstance(e, urllib.error.HTTPError) else str(e)
            print(f"  attempt {attempt+1} failed: {detail}", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError("TTS failed after retries")


def synth_hosts(text, key):
    parts = []
    for ln in text.split("\n"):
        spk, said = ln.split(":", 1)
        parts.append({"text": said.strip(), "speechMetadata": {"speaker": spk.strip()}})
    return request({
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"multiSpeakerVoiceConfig": {"speakerVoiceConfigs": [
                {"speaker": s, "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": v}}}
                for s, v in HOSTS.items()]}},
        },
    }, key)


def synth_caller(text, key):
    said = " ".join(ln.split(":", 1)[1].strip() for ln in text.split("\n"))
    return request({
        "contents": [{"role": "user", "parts": [{"text": said}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": CALLER[1]}}},
        },
    }, key)


def main(script_path, out_mp3):
    key = os.environ["GEMINI_API_KEY"]
    lines = []
    for raw in open(script_path, encoding="utf-8"):
        m = LINE_RE.match(raw.strip())
        if m:
            lines.append(f"{m.group(1)}: {m.group(2)}")
            continue
        c = CHAPTER_RE.match(raw.strip())
        if c:
            lines.append(("chapter", c.group(1).strip()[:80]))
    if not any(isinstance(ln, str) for ln in lines):
        sys.exit("no speaker lines found (expected " + ", ".join(f"'{s}:'" for s in SPEAKERS) + ")")

    tmp = tempfile.mkdtemp()
    wavs, chapters, elapsed = [], [], 0.0
    for i, (kind, text, chapter) in enumerate(segments(lines), 1):
        if chapter:
            chapters.append({"start": round(elapsed, 1), "title": chapter})
        print(f"segment {i} ({kind}): {len(text)} chars", file=sys.stderr)
        audio, mime = (synth_caller if kind == "caller" else synth_hosts)(text, key)
        raw = os.path.join(tmp, f"s{i:03d}.bin")
        open(raw, "wb").write(audio)
        wav = os.path.join(tmp, f"s{i:03d}.wav")
        src = ["-i", raw] if "wav" in mime else ["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", raw]
        filters = (PHONE_FILTER + ",") if kind == "caller" else ""
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *src, "-af", filters + "apad=pad_dur=0.4",
                        "-ar", "44100", "-ac", "1", wav], check=True)
        wavs.append(wav)
        elapsed += duration(wav)
    lst = os.path.join(tmp, "list.txt")
    open(lst, "w").write("".join(f"file '{w}'\n" for w in wavs))

    # Lines before the first marker get an "Intro" chapter, so chapters cover the whole episode
    if chapters and chapters[0]["start"] > 0:
        chapters.insert(0, {"start": 0.0, "title": "Intro"})
    meta = []
    if chapters:
        meta_path = os.path.join(tmp, "chapters.txt")
        body = [";FFMETADATA1"]
        for n, ch in enumerate(chapters):
            end = chapters[n + 1]["start"] if n + 1 < len(chapters) else elapsed
            body += ["[CHAPTER]", "TIMEBASE=1/1000", f"START={int(ch['start'] * 1000)}",
                     f"END={int(end * 1000)}", f"title={ffmeta_escape(ch['title'])}"]
        open(meta_path, "w", encoding="utf-8").write("\n".join(body) + "\n")
        meta = ["-i", meta_path, "-map", "0:a", "-map_chapters", "1", "-id3v2_version", "3"]

    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst,
                    *meta, "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "44100",
                    "-codec:a", "libmp3lame", "-b:a", "96k", out_mp3], check=True)
    print(f"wrote {out_mp3}", file=sys.stderr)
    if chapters:
        chapters_path = os.path.splitext(out_mp3)[0] + ".chapters.json"
        json.dump(chapters, open(chapters_path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        print(f"wrote {chapters_path} ({len(chapters)} chapters)", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
