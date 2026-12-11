#!/usr/bin/env python3
"""Turn a two-host script (lines "Sam: ..." / "Riley: ...") into one MP3 with Gemini TTS.

Used by the AU Daily scheduled task each morning:
    GEMINI_API_KEY=... python3 scripts/tts.py script.txt "AU Daily YYYY-MM-DD.mp3"
Needs ffmpeg. The API key comes from the environment; never commit it.
"""
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error

MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
VOICES = {"Sam": "Puck", "Riley": "Zephyr"}
MAX_CHARS = 2500
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"


def chunks(lines):
    buf, size = [], 0
    for ln in lines:
        if buf and size + len(ln) > MAX_CHARS:
            yield "\n".join(buf); buf, size = [], 0
        buf.append(ln); size += len(ln) + 1
    if buf:
        yield "\n".join(buf)


def synth(text, key):
    parts = []
    for ln in text.split("\n"):
        spk, said = ln.split(":", 1)
        parts.append({"text": said.strip(), "speechMetadata": {"speaker": spk.strip()}})
    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"multiSpeakerVoiceConfig": {"speakerVoiceConfigs": [
                {"speaker": s, "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": v}}}
                for s, v in VOICES.items()]}},
        },
    }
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


def main(script_path, out_mp3):
    key = os.environ["GEMINI_API_KEY"]
    lines = [l.strip() for l in open(script_path, encoding="utf-8") if re.match(r"^(Sam|Riley):", l.strip())]
    if not lines:
        sys.exit("no 'Sam:'/'Riley:' lines found")
    tmp = tempfile.mkdtemp()
    wavs = []
    for i, c in enumerate(chunks(lines), 1):
        print(f"chunk {i}: {len(c)} chars", file=sys.stderr)
        audio, mime = synth(c, key)
        raw = os.path.join(tmp, f"c{i:03d}.bin")
        open(raw, "wb").write(audio)
        wav = os.path.join(tmp, f"c{i:03d}.wav")
        src = ["-i", raw] if "wav" in mime else ["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", raw]
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *src, "-af", "apad=pad_dur=0.4",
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
