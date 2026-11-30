/* Read-aloud helper.
   1) Plays pre-recorded natural-voice clips (audio/*.json manifests map text -> mp3).
   2) Falls back to the device's built-in voice for anything not recorded (e.g. a typed name).
   - speak(textOrSegments, { words, btn }): read one text or a list of texts in order
   - speakEl(el, btn): read an element whose words are <span class="w">, highlighting each word */
const Speech = (() => {
  const synth = window.speechSynthesis;
  const ttsOK = !!synth && typeof SpeechSynthesisUtterance !== "undefined";
  const audio = new Audio();
  audio.preload = "auto";
  const clips = {};          // key -> url
  const loaded = new Set();  // manifest urls already loaded
  let voice = null;
  let slow = localStorage.getItem("tms.slow") === "1";
  let timers = [];
  let token = 0;
  let activeBtn = null;
  let raf = 0;
  let autoplay = true;  // false = only speak when the student taps a speaker (Grades 4-9)

  /* ---------- text helpers ---------- */
  function clean(t) {
    return String(t)
      .replace(/_{2,}/g, " blank ")
      .replace(/\{([^}]*)\}/g, (_, g) => g.replace(/\*/g, "").split("|").join(", or "))
      .replace(/[“”]/g, '"').replace(/[’‘]/g, "'")
      .replace(/\s+/g, " ").trim();
  }
  // Must match tools/make-audio.py key()
  function key(t) {
    return clean(t).toLowerCase().replace(/["]/g, "").replace(/[^a-z0-9' ,.?!:;-]/g, "").replace(/\s+/g, " ").replace(/^[\s,.;:-]+|[\s,;:-]+$/g, "").trim();
  }

  async function loadManifest(url) {
    if (loaded.has(url)) return;
    loaded.add(url);
    try {
      const r = await fetch(url);
      if (!r.ok) return;
      const m = await r.json();
      const base = url.replace(/[^/]+$/, "");
      for (const [k, f] of Object.entries(m.clips || {})) clips[k] = base + f;
    } catch (e) { /* offline or missing: device voice will be used */ }
  }

  /* ---------- device voice (fallback) ---------- */
  const PREFERRED = [/Google US English/i, /Samantha/i, /Natural/i, /Aria|Jenny|Ava|Allison/i, /Google UK English Female/i];
  function pickVoice() {
    if (!ttsOK) return;
    const vs = synth.getVoices().filter(v => /^en/i.test(v.lang));
    if (!vs.length) return;
    for (const re of PREFERRED) { const v = vs.find(v => re.test(v.name)); if (v) { voice = v; return; } }
    voice = vs.find(v => /en-US/i.test(v.lang)) || vs[0];
  }
  if (ttsOK) { pickVoice(); synth.addEventListener?.("voiceschanged", pickVoice); }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); }
  function clearHighlights() {
    document.querySelectorAll(".w.hl").forEach(e => e.classList.remove("hl"));
    if (activeBtn) { activeBtn.classList.remove("playing"); activeBtn = null; }
  }
  function stop() {
    token++;
    clearTimers();
    try { audio.pause(); } catch (e) { /* ignore */ }
    if (ttsOK) synth.cancel();
    clearHighlights();
  }

  /* character offsets of each highlighted word inside the spoken text */
  function wordOffsets(said, words) {
    const offsets = []; let pos = 0;
    words.forEach(w => {
      const t = clean(w.textContent);
      const at = said.indexOf(t, pos);
      offsets.push(at < 0 ? pos : at);
      pos = (at < 0 ? pos : at) + t.length;
    });
    return offsets;
  }
  function markFn(words) {
    let last = -1;
    return i => {
      if (i === last) return; last = i;
      words.forEach(w => w.classList.remove("hl"));
      if (words[i]) words[i].classList.add("hl");
    };
  }

  /* play one recorded clip; resolves true when finished, false if it failed */
  function playClip(url, said, words, my) {
    return new Promise(resolve => {
      let settled = false;
      const end = ok => { if (settled) return; settled = true; cancelAnimationFrame(raf); audio.onended = audio.onerror = null; resolve(ok); };
      audio.onended = () => end(true);
      audio.onerror = () => end(false);
      audio.src = url;
      audio.playbackRate = slow ? 0.75 : 1;
      try { audio.preservesPitch = true; audio.webkitPreservesPitch = true; } catch (e) { /* old browsers */ }
      const p = audio.play();
      if (p && p.catch) p.catch(() => end(false));
      if (words && words.length) {
        const offsets = wordOffsets(said, words);
        const mark = markFn(words);
        const tick = () => {
          if (my !== token || settled) return;
          if (audio.duration) {
            // leave a little silence at the start/end of the clip out of the estimate
            const lead = 0.15, d = Math.max(0.3, audio.duration - 0.35);
            const frac = Math.min(1, Math.max(0, (audio.currentTime - lead) / d));
            const ch = frac * said.length;
            let idx = 0;
            for (let i = 0; i < offsets.length; i++) if (offsets[i] <= ch) idx = i;
            mark(idx);
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }
    });
  }

  /* device voice for one segment */
  function playTTS(said, words, my) {
    return new Promise(resolve => {
      if (!ttsOK || !said) { setTimeout(() => resolve(true), 200); return; }
      let done = false;
      const fin = () => { if (done) return; done = true; resolve(true); };
      const u = new SpeechSynthesisUtterance(said);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "en-US";
      u.rate = slow ? 0.62 : 0.9;
      u.pitch = 1.05;
      let gotBoundary = false;
      const offsets = words.length ? wordOffsets(said, words) : [];
      const mark = markFn(words);
      u.onboundary = e => {
        if (my !== token || !words.length || (e.name && e.name !== "word")) return;
        gotBoundary = true;
        let idx = 0; for (let i = 0; i < offsets.length; i++) if (offsets[i] <= e.charIndex) idx = i;
        mark(idx);
      };
      u.onstart = () => {
        if (!words.length) return;
        timers.push(setTimeout(() => {
          if (gotBoundary || my !== token) return;
          const msPerChar = 68 / u.rate; let t = 0;
          words.forEach((w, i) => {
            timers.push(setTimeout(() => my === token && mark(i), t));
            t += (w.textContent.length + 1) * msPerChar + (/[.!?]["”]?$/.test(w.textContent) ? 260 : /,$/.test(w.textContent) ? 120 : 0);
          });
        }, 350));
      };
      u.onend = fin; u.onerror = fin;
      timers.push(setTimeout(fin, 2500 + said.length * (90 / u.rate)));
      synth.speak(u);
    });
  }

  /* text: string or array of strings. opts: { words, btn, onEnd } */
  function speak(text, opts = {}) {
    if (!autoplay && !opts.manual) return Promise.resolve(false);
    stop();
    const my = ++token;
    const segs = (Array.isArray(text) ? text : [text]).map(clean).filter(Boolean);
    if (opts.btn) { activeBtn = opts.btn; activeBtn.classList.add("playing"); }
    const words = opts.words || [];
    return (async () => {
      for (const said of segs) {
        if (my !== token) return false;
        const url = clips[key(said)];
        const w = segs.length === 1 ? words : [];
        let ok = false;
        if (url) ok = await playClip(url, said, w, my);
        if (my !== token) return false;
        if (!ok) await playTTS(said, w, my);
      }
      if (my !== token) return false;
      clearTimers(); clearHighlights();
      opts.onEnd && opts.onEnd();
      return true;
    })();
  }

  function speakEl(el, btn, manual) {
    const words = [...el.querySelectorAll(".w")];
    const text = words.length ? words.map(w => w.textContent).join(" ") : el.textContent;
    return speak(text, { words, btn, manual });
  }

  function wrap(text) {
    return String(text).split(/(\s+)/).map(p => /^\s+$/.test(p) || !p ? p : `<span class="w">${esc(p)}</span>`).join("");
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // Log texts with no recording (used when preparing new audio)
  function missing(texts) { return texts.map(clean).filter(t => t && !clips[key(t)]); }

  return {
    speak, speakEl, stop, wrap, clean, key, loadManifest, missing,
    get slow() { return slow; },
    get autoplay() { return autoplay; },
    setAutoplay(v) { autoplay = !!v; },
    setSlow(v) { slow = !!v; localStorage.setItem("tms.slow", slow ? "1" : "0"); },
    get clipCount() { return Object.keys(clips).length; }
  };
})();
Speech.loadManifest("audio/common.json");

/* Small sound effects made with Web Audio (no files needed) */
const Sfx = (() => {
  let ctx;
  function tone(freqs, dur = 0.12, type = "sine", vol = 0.12) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      let t = ctx.currentTime;
      freqs.forEach(f => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur);
        t += dur * 0.8;
      });
    } catch (e) { /* ignore */ }
  }
  return {
    good: () => tone([660, 880, 1175], 0.11, "triangle"),
    bad: () => tone([220, 180], 0.16, "sine", 0.1),
    tap: () => tone([520], 0.05, "triangle", 0.06),
    win: () => tone([523, 659, 784, 1047, 1319], 0.13, "triangle")
  };
})();
