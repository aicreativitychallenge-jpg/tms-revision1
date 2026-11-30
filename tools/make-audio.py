"""Record natural-voice audio for the site with Kokoro TTS (voice: af_bella).

Usage:
  python3 tools/make-audio.py --models /path/to/kokoro-models  [--list-only]

Creates:
  site/audio/common.json + site/audio/common/*.mp3            (app phrases, praise, hints)
  site/audio/<booklet-id>/manifest.json + *.mp3                (one folder per booklet)
Existing clips are reused, so re-running after adding a booklet only records new text.
"""
import argparse, hashlib, json, os, re, subprocess, sys, itertools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
VOICE, LANG, SPEED = "af_bella", "en-us", 0.9
AUDIO_GRADES = {1, 2, 3}   # natural recordings only for these grades; others use the device voice

# ---------- must match js/speech.js clean() and key() ----------
def clean(t):
    t = str(t)
    t = re.sub(r"_{2,}", " blank ", t)
    t = re.sub(r"\{([^}]*)\}", lambda m: ", or ".join(m.group(1).replace("*", "").split("|")), t)
    t = t.replace("“", '"').replace("”", '"').replace("’", "'").replace("‘", "'")
    return re.sub(r"\s+", " ", t).strip()

def key(t):
    k = clean(t).lower().replace('"', "")
    k = re.sub(r"[^a-z0-9' ,.?!:;-]", "", k)
    k = re.sub(r"\s+", " ", k)
    k = re.sub(r"^[\s,.;:-]+|[\s,;:-]+$", "", k)
    return k.strip()

# ---------- phrases used by the app itself ----------
PRAISE = ["Great job!", "Well done!", "You got it!", "Super!", "Excellent!", "Yes, that's right!", "Fantastic!", "Brilliant!"]
RETRY = ["Not quite. Try again!", "Almost! Try again.", "Oops! Have another go."]
COMMON = PRAISE + RETRY + [
    "Yes!", "Good!", "Right!", "Lovely!", "Great choice!", "Nice!", "All sorted!",
    "Here is the right answer.", "First tap a word.", "Build the sentence.",
    "Welcome to Revision Quest! What grade are you in?", "Which class are you in?",
    "Type your name. Then tap Start.", "Please type your name.", "Hello! Let's start.",
    "I will read slowly.", "I will read at normal speed.",
    "Amazing work!", "Good work! Try again for 3 stars.", "You finished! Practise again to get more stars.",
    "Tap the naming word.", "It names ...", "Tap the noun.", "Now tap the verb.",
    "A naming word names a person, an animal, a place, or a thing.",
    "The noun names a person, an animal, a place, or a thing.",
    "The verb tells what it does.",
    "Which word starts with a capital letter? Which word has the period?",
    "A noun names a person, an animal, a place, or a thing.",
]

def booklet_texts(b):
    T = []
    add = lambda *xs: T.extend(x for x in xs if x)
    for sec in b["sections"]:
        for p in sec["parts"]:
            t = p["type"]
            add(p.get("instruction"), p.get("hint"))
            if p.get("remember"):
                r = p["remember"]; add(" ".join([r["title"], *r["lines"]]))
            items = p.get("items", [])
            if t == "flashcards":
                for it in items: add(it.get("say") or it["word"])
            elif t == "pickPicture":
                for it in items:
                    add(it["q"], it.get("hint"), f"It is a {it['answer']}.", f"This one is the {it['answer']}.")
            elif t == "mcq":
                for it in items:
                    add(it["q"], it.get("hint"))
                    if it.get("learn"): add(it["learn"]["meaning"])
                    fill = lambda o: it["q"].replace("___", o) if "___" in it["q"] else o
                    for o in it["options"]: add(o, fill(o))
                    if "answer" in it:
                        add("The answer is: " + it["options"][it["answer"]])
                        for a in it.get("accept", []): add(fill(it["options"][a]))
                    if "answers" in it:
                        add("The answers are: " + " — ".join(it["options"][a] for a in it["answers"]))
            elif t == "inline":
                for it in items:
                    m = re.search(r"\{([^}]*)\}", it["text"])
                    correct = [c for c in m.group(1).split("|") if c.endswith("*")][0][:-1]
                    before, after = it["text"].split(m.group(0))
                    add(it.get("say") or it["text"], it.get("hint"), before + correct + after)
            elif t == "fill":
                for it in items:
                    before, after = it["text"].split("___")
                    add(it["text"], it.get("hint"), before + it["answer"] + after)
            elif t == "tapWords":
                label = p.get("word", "action word")
                for it in items:
                    tg = it["targets"]
                    if it.get("any") or len(tg) == 1:
                        w = " ".join(tg) if it.get("any") else tg[0]
                        add(it["text"], it.get("hint"), f"{w} is the {label}.", f"The {label} is: {w}")
                    else:
                        lst = " and ".join(tg)
                        add(it["text"], it.get("hint"), f"{lst} are the {label}s.", f"The {label}s are: {lst}")
            elif t == "write":
                for it in items: add(it["prompt"], it.get("hint"), it.get("model"))
            elif t == "picSelect":
                for it in items:
                    add(it["q"], it.get("hint"), "The answers are: " + ", ".join(it["answers"]), *[c["word"] for c in it["choices"]])
            elif t == "nounKind":
                for it in items:
                    n, k = it["noun"], it["kind"]
                    add(it["text"], n, f"{n} names {k}.", f"The naming word is {n}.", f"Is {n} a person, an animal, a place, or a thing?")
            elif t == "nounVerb":
                for it in items:
                    n, v = it["noun"], it["verb"]
                    add(it["text"], f"The noun is {n}.", f"{n} is the noun. {v} is the verb.")
            elif t == "builder":
                for it in items:
                    add(it["answer"], *it["tiles"])
                    if it.get("nouns"):
                        add(f"Now tap the {len(it['nouns'])} naming words (nouns).", "The nouns are " + ", ".join(it["nouns"]) + ".")
                        add(*it["answer"].split())
            elif t == "frame":
                for it in items:
                    slots = [f if isinstance(f, list) else [f] for f in it["frame"]]
                    for f in it["frame"]:
                        if isinstance(f, list): add(*f)
                    for combo in itertools.product(*slots): add(" ".join(combo))
            elif t == "order":
                add(*items)
                add(" ".join(f"{p['labels'][i]}, {c}" for i, c in enumerate(items)))
            elif t == "sort":
                gT = p.get("goodSay", "{w} is a {bin}."); bT = p.get("badSay", "Is {w} a {bin}? Try again!")
                low = (lambda x: x) if p.get("keepCase") else (lambda x: x.lower())
                f = lambda tpl, w, b: tpl.replace("{w}", w).replace("{bin}", b)
                for it in items:
                    add(it["w"], f(gT, it["w"], low(it["bin"])))
                    for bn in p["bins"]:
                        if bn != it["bin"]: add(f(bT, it["w"], low(bn)))
                add(*p["bins"])
            elif t == "story":
                add("Genre study. " + p["genre"], "Before you read. " + p["think"])
                for para in p["paragraphs"]:
                    add(para["text"])
                    for w in para["text"].split():
                        add(re.sub(r"[“”\".,!?]", "", w))
            elif t == "factcards":
                for c in p["cards"]:
                    add(c["title"] + ". " + " ".join(c["facts"]), *c["facts"])
            elif t == "choosePath":
                for o in p["options"]: add(f"You chose the {o['label']}.")
            elif t == "paragraph":
                add(*p["checklist"])
    # the finished paragraphs: every combination of the sentences a child can build
    parts = [p for sec in b["sections"] for p in sec["parts"]]
    path_part = next((p for p in parts if p["type"] == "choosePath"), None)
    paths = [o["id"] for o in path_part["options"]] if path_part else [None]
    order = {"opening": 0, "facts": 1, "closing": 2}
    for path in paths:
        slots = {"opening": [], "facts": [], "closing": []}
        for p in parts:
            for it in p.get("items", []):
                if not isinstance(it, dict): continue
                slot = it.get("write") or p.get("write")
                if slot not in ("opening", "facts", "closing") or (it.get("path") and it.get("path") != path): continue
                if p["type"] == "builder": alts = [it["answer"]]
                elif p["type"] == "mcq":
                    tpl = it.get("sentence") or it["q"]
                    fill = lambda o, q=tpl: q.replace("___", o) if "___" in q else o
                    if it.get("open"): alts = [fill(o) for o in it["options"]]
                    else: alts = [fill(it["options"][i]) for i in (it.get("accept") or [it["answer"]])]
                else: continue
                slots[slot].append(alts)
        seq = slots["opening"] + slots["facts"] + slots["closing"]
        if seq:
            for combo in itertools.product(*seq): add(" ".join(combo))
    return T

def build_list(texts):
    out = {}
    for t in texts:
        c = clean(t); k = key(c)
        if k and k not in out: out[k] = c
    return out

def record(items, folder, manifest_path, base_prefix, kokoro):
    os.makedirs(folder, exist_ok=True)
    old = {}
    if os.path.exists(manifest_path):
        old = json.load(open(manifest_path)).get("clips", {})
    clips = {}
    todo = [(k, t) for k, t in items.items()]
    for n, (k, t) in enumerate(todo, 1):
        name = hashlib.sha1(k.encode()).hexdigest()[:12] + ".mp3"
        path = os.path.join(folder, name)
        if not os.path.exists(path):
            samples, sr = kokoro.create(t, voice=VOICE, speed=SPEED, lang=LANG)
            import soundfile as sf
            wav = "/tmp/_clip.wav"; sf.write(wav, samples, sr)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-ac", "1", "-ar", "24000", "-b:a", "40k", path], check=True)
            print(f"[{n}/{len(todo)}] {t[:70]}", flush=True)
        clips[k] = base_prefix + name
    # remove clips no longer used
    used = {os.path.basename(v) for v in clips.values()}
    for f in os.listdir(folder):
        if f.endswith(".mp3") and f not in used: os.remove(os.path.join(folder, f))
    json.dump({"voice": VOICE, "clips": clips}, open(manifest_path, "w"), indent=0, ensure_ascii=False)
    return len(clips)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", required=False)
    ap.add_argument("--list-only", action="store_true")
    a = ap.parse_args()
    cat = json.load(open(os.path.join(SITE, "content", "catalog.json")))
    jobs = [("common", build_list(COMMON))]
    for g in cat["grades"]:
        if g["grade"] not in AUDIO_GRADES: continue
        for bk in g["booklets"]:
            b = json.load(open(os.path.join(SITE, bk["file"])))
            jobs.append((b["id"], build_list(booklet_texts(b))))
    for name, items in jobs:
        print(name, len(items), "clips", "~", sum(len(t) for t in items.values()), "chars")
    if a.list_only:
        json.dump({n: list(i.values()) for n, i in jobs}, open("/tmp/audio-texts.json", "w"), indent=1, ensure_ascii=False)
        return
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(a.models, "kokoro-v1.0.onnx"), os.path.join(a.models, "voices-v1.0.bin"))
    for name, items in jobs:
        if name == "common":
            n = record(items, os.path.join(SITE, "audio", "common"), os.path.join(SITE, "audio", "common.json"), "common/", k)
        else:
            n = record(items, os.path.join(SITE, "audio", name), os.path.join(SITE, "audio", name, "manifest.json"), "", k)
        print("done", name, n)

if __name__ == "__main__":
    main()
