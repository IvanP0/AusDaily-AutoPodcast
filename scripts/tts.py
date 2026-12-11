#!/usr/bin/env python3
"""Turn a podcast script into one MP3 with Gemini TTS.

Script lines start with a speaker label:
    Sam: ...      host
    Riley: ...    host
    Caller: ...   a made-up listener on the phone (third voice, phone-line sound)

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
# Narrow band, a little grit: sounds like a phone line
PHONE_FILTER = "highpass=f=300,lowpass=f=3400,acompressor=threshold=-18dB:ratio=3,volume=1.1"


def speaker(line):
    return line.split(":", 1)[0]


def segments(lines):
    """Split the script into runs of host lines and runs of caller lines, each under MAX_CHARS."""
    buf, size, kind = [], 0, None
    for ln in lines:
        k = "caller" if speaker(ln) == CALLER[0] else "hosts"
        if buf and (k != kind or size + len(ln) > MAX_CHARS):
            yield kind, "\n".join(buf)
            buf, size = [], 0
        kind = k
        buf.append(ln)
        size += len(ln) + 1
    if buf:
        yield kind, "\n".join(buf)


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
    if not lines:
        sys.exit("no speaker lines found (expected " + ", ".join(f"'{s}:'" for s in SPEAKERS) + ")")

    tmp = tempfile.mkdtemp()
    wavs = []
    for i, (kind, text) in enumerate(segments(lines), 1):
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
    lst = os.path.join(tmp, "list.txt")
    open(lst, "w").write("".join(f"file '{w}'\n" for w in wavs))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst,
                    "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "44100",
                    "-codec:a", "libmp3lame", "-b:a", "96k", out_mp3], check=True)
    print(f"wrote {out_mp3}", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
