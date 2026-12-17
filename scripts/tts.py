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

Optional music, when MUSIC_DIR points at a folder of MP3s (fetched from the
private R2 music bucket; the files are licensed for use in the show, never
published on their own):
    Music: break
on its own line plays one full song there, with its own chapter
("Music: Artist - Title"). Songs rotate by episode date. The theme track named
in scripts/music.json opens the show under the first lines and closes it after
the last. Without MUSIC_DIR (or with no songs in it), "Music:" lines are
skipped and there's no intro or outro, so an episode always gets made.

The hosts can announce the songs, which are only picked here at voicing time:
    Riley: Quick song, then it's tech. Here's {song}.
    Music: break
    Sam: That was {last_song}. And we're back.
{song} is the next break's song and {last_song} the previous one's, both read
as "Title by Artist". A sentence whose song can't be filled in (no music today)
is dropped, and the line too if nothing is left. The filled-in script is
written next to the MP3 as <name>.script.txt, for the site's transcript.

New songs: when "generate" is enabled in scripts/music.json, each break gets a
brand-new instrumental made with Google's Lyria model (same Gemini key), in a
style that rotates by date. Each one is saved in an "originals" folder next to
the MP3 (the workflow keeps them in the music bucket) and is named
"AU Daily Originals - <Title>". If generating fails, the break falls back to a
saved original, then to the other songs in MUSIC_DIR (minus the "skip" list).

Gemini's multi-speaker mode takes at most two voices per request, so the hosts
are generated together and each run of caller lines is generated on its own,
then filtered to sound like a phone call.

Used by the AU Daily scheduled task each morning:
    GEMINI_API_KEY=... python3 scripts/tts.py script.txt "AU Daily YYYY-MM-DD.mp3"
Needs ffmpeg. The API key comes from the environment; never commit it.
"""
import base64, datetime, glob, json, os, random, re, subprocess, sys, tempfile, time, urllib.request, urllib.error

MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
HOSTS = {"Sam": "Puck", "Riley": "Zephyr"}
CALLER = ("Caller", "Charon")
SPEAKERS = [*HOSTS, CALLER[0]]
MAX_CHARS = 2500
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
MUSIC_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
MUSIC_BUDGET = 900    # seconds: stop making new songs after this and use backups

LINE_RE = re.compile(r"^(" + "|".join(SPEAKERS) + r"):\s*(.+)$")
CHAPTER_RE = re.compile(r"^Chapter:\s*(.+)$", re.IGNORECASE)
MUSIC_RE = re.compile(r"^Music:", re.IGNORECASE)
SONG_RE = re.compile(r"\{(song|last_song)\}")
MUSIC_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "music.json")
VOICE_LUFS = -18      # each speech run, before the final loudnorm
MUSIC_LUFS = -21      # songs and theme sit a little under the voices
# Narrow band, a little grit: sounds like a phone line
PHONE_FILTER = "highpass=f=300,lowpass=f=3400,acompressor=threshold=-18dB:ratio=3,volume=1.1"


def speaker(line):
    return line.split(":", 1)[0]


def segments(items):
    """Split the script into runs of host lines and runs of caller lines, each under
    MAX_CHARS. A chapter marker always starts a new run; the run carries its title.
    A music marker ends the current run and yields ("music", None, None)."""
    buf, size, kind, chapter, pending = [], 0, None, None, None
    for item in items:
        if isinstance(item, tuple):          # ("chapter", title) or ("music",)
            if buf:
                yield kind, "\n".join(buf), chapter
                buf, size, chapter = [], 0, None
            if item[0] == "music":
                yield "music", None, None
            else:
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


def ff(*args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args], check=True)


def song_title(path):
    """'Wheres_LuLu_-_Make_It_Sound_Cool.mp3' -> 'Wheres LuLu - Make It Sound Cool';
    'osynthw-80s-vice-synthwave-647709.mp3' -> 'osynthw - 80s Vice Synthwave'."""
    name = os.path.splitext(os.path.basename(path))[0]
    name = re.sub(r"__\d{8}-\d+$", "", name)   # date tag on generated songs
    if "_-_" in name:
        artist, title = name.split("_-_", 1)
        return f"{artist.replace('_', ' ')} - {title.replace('_', ' ')}"
    name = re.sub(r"-\d+$", "", name)
    artist, _, title = name.partition("-")
    title = " ".join(w if w[:1].isdigit() else w.capitalize() for w in title.split("-"))
    artist = artist.replace("_", " ")
    return f"{artist} - {title}" if title else artist


def spoken_song(path):
    """How a host says it: 'Make It Sound Cool by Wheres LuLu'."""
    artist, _, title = song_title(path).partition(" - ")
    return f"{title} by {artist}" if title else artist


def fill_songs(raw_lines, songs):
    """Replace {song} / {last_song} in speaker lines with the songs picked for the
    breaks around them. Sentences that can't be filled are dropped."""
    out, breaks = [], 0
    for raw in raw_lines:
        line = raw.rstrip("\n")
        if MUSIC_RE.match(line.strip()):
            breaks += 1
        m = LINE_RE.match(line.strip())
        if not m or not SONG_RE.search(line):
            out.append(line)
            continue
        def pick(name):
            i = breaks if name == "song" else breaks - 1
            return spoken_song(songs[i]) if 0 <= i < len(songs) and songs[i] else None
        kept = []
        for sentence in re.split(r"(?<=[.!?])\s+", m.group(2)):
            names = SONG_RE.findall(sentence)
            if names and any(pick(n) is None for n in names):
                continue
            kept.append(SONG_RE.sub(lambda t: pick(t.group(1)), sentence))
        said = " ".join(kept).strip()
        if re.sub(r"\[[a-z ]+\]", "", said).strip():
            out.append(f"{m.group(1)}: {said}")
    return out


def music_config():
    return json.load(open(MUSIC_CONFIG)) if os.path.exists(MUSIC_CONFIG) else {}


def load_music(n_breaks, episode_date):
    """Theme path and backup songs for this episode (one per break, or None).
    Saved originals come first; the other songs (minus "skip") after."""
    folder = os.environ.get("MUSIC_DIR", "")
    cfg = music_config()
    theme = os.path.join(folder, cfg.get("theme", "")) if folder else ""
    theme = theme if folder and cfg.get("theme") and os.path.exists(theme) else None
    if folder and not theme:
        print("theme track not found: no intro or outro", file=sys.stderr)
    skip = set(cfg.get("skip") or [])
    originals = sorted(glob.glob(os.path.join(folder, "originals", "*.mp3"))) if folder else []
    others = [f for f in sorted(glob.glob(os.path.join(folder, "*.mp3"))) if folder
              and f != theme and os.path.basename(f) not in skip] if folder else []
    start = episode_date.toordinal() * 3   # consecutive days use consecutive songs
    picks = []
    for pool in (originals, others):
        pool = list(pool)
        random.Random(2026).shuffle(pool)   # a fixed order, so the rotation is stable
        picks += [pool[(start + j) % len(pool)] for j in range(min(n_breaks, len(pool)))]
    picks = list(dict.fromkeys(picks))[:n_breaks]
    if n_breaks and not picks:
        print("no backup songs available", file=sys.stderr)
    return theme, picks + [None] * (n_breaks - len(picks))


def find_audio(obj, key=None, audio=None, texts=None):
    """Pull base64 audio and any text out of an Interactions API response,
    whatever its exact shape (output_audio, steps[].content[], ...)."""
    audio = [] if audio is None else audio
    texts = [] if texts is None else texts
    if isinstance(obj, dict):
        mime = str(obj.get("mime_type") or obj.get("mimeType") or "")
        if isinstance(obj.get("data"), str) and (
                obj.get("type") == "audio" or mime.startswith("audio") or key == "output_audio"):
            audio.append((obj["data"], mime))
        for k, v in obj.items():
            find_audio(v, k, audio, texts)
    elif isinstance(obj, list):
        for v in obj:
            find_audio(v, key, audio, texts)
    elif isinstance(obj, str) and key in ("text", "output_text"):
        texts.append(obj)
    return audio, texts


def song_name(texts, fallback):
    """'Title: Ashes of the Furnace' from the model's text, cleaned for a file name."""
    for t in texts:
        m = re.search(r"(?im)^\W*title\W*[:\-]\s*(.+)$", t)
        if m:
            words = re.sub(r"[^A-Za-z0-9 ]", "", m.group(1)).split()[:5]
            if words:
                return " ".join(w[:1].upper() + w[1:] for w in words)
    return fallback


def generate_song(style, gen, key, out_dir, tag):
    """One new instrumental from Lyria; returns its MP3 path."""
    prompt = (f"{style['prompt']} Instrumental only: no vocals, no singing, no choir "
              f"with words, no spoken words or voice samples. Length: {gen.get('length', 'about 2 minutes 30 seconds')}, "
              "with a proper intro, a build and a clean, finished ending. Polished, modern "
              "video game soundtrack production. In your text reply, first give the track "
              "a short original title (2 to 4 words) on its own line, as: Title: <title>")
    body = json.dumps({"model": gen.get("model", "lyria-4"), "input": prompt}).encode()
    req = urllib.request.Request(MUSIC_URL, data=body, headers={
        "Content-Type": "application/json", "x-goog-api-key": key})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = json.load(r)
            break
        except urllib.error.HTTPError as e:
            detail = e.read().decode()[:300]
            if attempt or (400 <= e.code < 500 and e.code != 429):
                raise RuntimeError(f"HTTP {e.code}: {detail}")
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt:
                raise RuntimeError(str(e))
        time.sleep(10)
    audio, texts = find_audio(data)
    if not audio:
        raise RuntimeError("no audio in the response")
    b64, mime = audio[0]
    title = song_name(texts, "")
    if not title:   # no "Title:" line: show what came back, to improve the prompt
        snippet = " | ".join(t.strip().replace("\n", " / ") for t in texts)[:300]
        print(f"  no title in Lyria's reply; its text was: {snippet or '(none)'}", file=sys.stderr)
        title = re.sub(r"[^A-Za-z0-9 ]", "", style["name"]) or "Untitled"
    artist = gen.get("artist", "AU Daily Originals")
    os.makedirs(out_dir, exist_ok=True)
    base = f"{artist}_-_{title}".replace(" ", "_") + f"__{tag}"
    raw = os.path.join(out_dir, base + (".wav" if "wav" in mime else ".bin"))
    open(raw, "wb").write(base64.b64decode(b64))
    mp3 = os.path.join(out_dir, base + ".mp3")
    ff("-i", raw, "-codec:a", "libmp3lame", "-b:a", "192k", mp3)
    os.remove(raw)
    if duration(mp3) < 30:
        os.remove(mp3)
        raise RuntimeError("the song came back shorter than 30 seconds")
    return mp3


def make_new_songs(backups, episode_date, key, out_dir):
    """A new song per break when generating is on; backups where it fails."""
    gen = music_config().get("generate") or {}
    styles = gen.get("styles") or []
    if not backups or not gen.get("enabled") or not styles:
        return backups
    songs, began = list(backups), time.time()
    for j in range(len(songs)):
        if time.time() - began > MUSIC_BUDGET:
            print("song generation is taking too long: using backups for the rest", file=sys.stderr)
            break
        style = styles[(episode_date.toordinal() * 3 + j) % len(styles)]
        try:
            songs[j] = generate_song(style, gen, key, out_dir, f"{episode_date:%Y%m%d}-{j + 1}")
            print(f"new song {j + 1}: {song_title(songs[j])} ({style['name']})", file=sys.stderr)
        except Exception as e:   # never lose the episode over a song
            print(f"new song {j + 1} failed ({e}); using a backup", file=sys.stderr)
    return songs


def make_song(src, wav):
    d = duration(src)
    ff("-i", src, "-af", f"loudnorm=I={MUSIC_LUFS}:TP=-2,afade=t=in:d=1,"
       f"afade=t=out:st={max(d - 3, 0):.2f}:d=3,apad=pad_dur=0.6", "-ar", "44100", "-ac", "1", wav)


def add_intro(theme, first_wav, out_wav, lead=8.0):
    """Theme opens the show; the first lines start over it as it fades away."""
    ff("-t", f"{lead + 6:.1f}", "-i", theme, "-i", first_wav, "-filter_complex",
       f"[0]loudnorm=I={MUSIC_LUFS}:TP=-2,afade=t=out:st={lead - 1:.1f}:d=6,aresample=44100,"
       f"aformat=channel_layouts=mono[m];[1]adelay={int(lead * 1000)}:all=1[v];"
       "[m][v]amix=inputs=2:duration=longest:normalize=0",
       "-ar", "44100", "-ac", "1", out_wav)


def make_outro(theme, wav, length=20.0):
    """The end of the theme, after the sign-off."""
    d = duration(theme)
    ss = max(d - length, 0)
    ff("-ss", f"{ss:.2f}", "-i", theme, "-af", f"loudnorm=I={MUSIC_LUFS}:TP=-2,afade=t=in:d=2,"
       f"afade=t=out:st={max(d - ss - 4, 0):.2f}:d=4", "-ar", "44100", "-ac", "1", wav)


def episode_date(script_path):
    m = re.search(r"\d{4}-\d{2}-\d{2}", os.environ.get("EPISODE_DATE", "") or os.path.basename(script_path))
    return datetime.date.fromisoformat(m.group(0)) if m else datetime.date.today()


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
    raw_lines = open(script_path, encoding="utf-8").read().splitlines()
    n_breaks = sum(1 for r in raw_lines if MUSIC_RE.match(r.strip()))
    theme, songs = load_music(n_breaks, episode_date(script_path))
    originals_dir = os.path.join(os.path.dirname(os.path.abspath(out_mp3)), "originals")
    songs = make_new_songs(songs, episode_date(script_path), key, originals_dir)
    raw_lines = fill_songs(raw_lines, songs)
    script_out = os.path.splitext(out_mp3)[0] + ".script.txt"
    open(script_out, "w", encoding="utf-8").write("\n".join(raw_lines) + "\n")
    lines = []
    for raw in raw_lines:
        m = LINE_RE.match(raw.strip())
        if m:
            lines.append(f"{m.group(1)}: {m.group(2)}")
            continue
        c = CHAPTER_RE.match(raw.strip())
        if c:
            lines.append(("chapter", c.group(1).strip()[:80]))
            continue
        if MUSIC_RE.match(raw.strip()):
            lines.append(("music",))
    if not any(isinstance(ln, str) for ln in lines):
        sys.exit("no speaker lines found (expected " + ", ".join(f"'{s}:'" for s in SPEAKERS) + ")")

    runs = list(segments(lines))
    songs = iter(songs)

    tmp = tempfile.mkdtemp()
    wavs, chapters, elapsed = [], [], 0.0
    for i, (kind, text, chapter) in enumerate(runs, 1):
        wav = os.path.join(tmp, f"s{i:03d}.wav")
        if kind == "music":
            song = next(songs, None)
            if not song:
                continue
            print(f"segment {i} (music): {os.path.basename(song)}", file=sys.stderr)
            make_song(song, wav)
            chapters.append({"start": round(elapsed, 1), "title": "Music: " + song_title(song)})
            wavs.append(wav)
            elapsed += duration(wav)
            continue
        if chapter:
            chapters.append({"start": round(elapsed, 1), "title": chapter})
        print(f"segment {i} ({kind}): {len(text)} chars", file=sys.stderr)
        audio, mime = (synth_caller if kind == "caller" else synth_hosts)(text, key)
        raw = os.path.join(tmp, f"s{i:03d}.bin")
        open(raw, "wb").write(audio)
        src = ["-i", raw] if "wav" in mime else ["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", raw]
        filters = (PHONE_FILTER + ",") if kind == "caller" else ""
        if theme:   # level speech against the music
            filters += f"loudnorm=I={VOICE_LUFS}:TP=-2,"
        ff(*src, "-af", filters + "apad=pad_dur=0.4", "-ar", "44100", "-ac", "1", wav)
        if theme and not wavs:   # the very first speech run: start it over the intro
            intro = os.path.join(tmp, "intro.wav")
            add_intro(theme, wav, intro)
            wav = intro
        wavs.append(wav)
        elapsed += duration(wav)
    if theme:
        outro = os.path.join(tmp, "outro.wav")
        make_outro(theme, outro)
        chapters.append({"start": round(elapsed, 1), "title": "Outro"})
        wavs.append(outro)
        elapsed += duration(outro)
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
