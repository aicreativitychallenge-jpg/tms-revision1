"""Record narration for the Winter Imagination Project with Kokoro TTS.

Usage: python3 tools/make-narration.py --models /path/to/kokoro-models
Reads site/winter/data/invitation.json and site/winter/data/grade-*.json.
Writes site/winter/assets/audio/<id>.mp3 and site/winter/assets/audio/manifest.json
({ id: { "file": ..., "dur": seconds } }). Existing clips are reused.
"""
import argparse, glob, json, os, subprocess

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "winter")
OUT = os.path.join(ROOT, "assets", "audio")
SPEED = {"af_heart": 0.86, "af_bella": 0.9}


def lines_of(node, out):
    """Collect every {id, text[, say]} object found anywhere in the JSON."""
    if isinstance(node, dict):
        if "id" in node and "text" in node and isinstance(node["text"], str):
            out.append(node)
        for v in node.values():
            lines_of(v, out)
    elif isinstance(node, list):
        for v in node:
            lines_of(v, out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", required=True)
    a = ap.parse_args()
    from kokoro_onnx import Kokoro
    import soundfile as sf
    k = Kokoro(os.path.join(a.models, "kokoro-v1.0.onnx"), os.path.join(a.models, "voices-v1.0.bin"))
    os.makedirs(OUT, exist_ok=True)
    manifest = {}
    files = [os.path.join(ROOT, "data", "invitation.json")] + sorted(glob.glob(os.path.join(ROOT, "data", "grade-*.json")))
    for f in files:
        data = json.load(open(f))
        if data.get("narration") is False:      # Grades 4-9 are text only: never record them
            continue
        voice = data.get("voice", "af_bella")
        items = []
        lines_of(data, items)
        # the welcome title is plain text; give it an id
        if isinstance(data.get("welcome", {}).get("title"), str):
            items.insert(0, {"id": f"g{data['grade']}-w0", "text": data["welcome"]["title"]})
        for it in items:
            path = os.path.join(OUT, it["id"] + ".mp3")
            if not os.path.exists(path):
                text = it.get("say") or it["text"]
                samples, sr = k.create(text, voice=voice, speed=SPEED.get(voice, 0.9), lang="en-us")
                sf.write("/tmp/_n.wav", samples, sr)
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "/tmp/_n.wav", "-af",
                                "apad=pad_dur=0.15", "-ac", "1", "-ar", "24000", "-b:a", "48k", path], check=True)
                print("recorded", it["id"], flush=True)
            dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                       capture_output=True, text=True).stdout)
            manifest[it["id"]] = {"file": it["id"] + ".mp3", "dur": round(dur, 2)}
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)
    print("done", len(manifest), "clips")


if __name__ == "__main__":
    main()
