/* Text-to-speech helper using the browser's built-in voices.
   - speak(text): read any text
   - speakEl(el): read an element whose words are wrapped in <span class="w">, highlighting each word
   - Works with or without "boundary" events (falls back to estimated timing). */
const Speech = (() => {
  const synth = window.speechSynthesis;
  const supported = !!synth && typeof SpeechSynthesisUtterance !== "undefined";
  let voice = null;
  let slow = localStorage.getItem("tms.slow") === "1";
  let timers = [];
  let token = 0;
  let activeBtn = null;

  const PREFERRED = [/Google UK English Female/i, /Libby|Sonia|Maisie/i, /Natural/i, /Samantha/i, /Karen|Moira|Serena|Kate/i, /Google US English/i];

  function pickVoice() {
    if (!supported) return;
    const vs = synth.getVoices().filter(v => /^en/i.test(v.lang));
    if (!vs.length) return;
    for (const re of PREFERRED) {
      const v = vs.find(v => re.test(v.name));
      if (v) { voice = v; return; }
    }
    voice = vs.find(v => /en-GB/i.test(v.lang)) || vs.find(v => /en-US/i.test(v.lang)) || vs[0];
  }
  if (supported) {
    pickVoice();
    synth.addEventListener?.("voiceschanged", pickVoice);
  }

  function clean(t) {
    return String(t)
      .replace(/_{2,}/g, " blank ")
      .replace(/\{([^}]*)\}/g, (_, g) => g.replace(/\*/g, "").split("|").join(", or "))
      .replace(/[“”]/g, '"').replace(/[’]/g, "'")
      .replace(/\s+/g, " ").trim();
  }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function clearHighlights() {
    document.querySelectorAll(".w.hl").forEach(e => e.classList.remove("hl"));
    if (activeBtn) { activeBtn.classList.remove("playing"); activeBtn = null; }
  }

  function stop() {
    token++;
    clearTimers();
    if (supported) synth.cancel();
    clearHighlights();
  }

  function rate() { return slow ? 0.62 : 0.88; }

  /* opts: { words: [span...], btn, onEnd } */
  function speak(text, opts = {}) {
    stop();
    const my = ++token;
    const said = clean(text);
    if (opts.btn) { activeBtn = opts.btn; activeBtn.classList.add("playing"); }
    return new Promise(resolve => {
      const done = () => {
        if (my !== token) return resolve(false);
        clearTimers(); clearHighlights();
        opts.onEnd && opts.onEnd();
        resolve(true);
      };
      if (!supported || !said) { setTimeout(done, 300); return; }

      const u = new SpeechSynthesisUtterance(said);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "en-GB";
      u.rate = rate();
      u.pitch = 1.05;

      const words = opts.words || [];
      let gotBoundary = false;
      // map character offsets of the spoken text to word spans
      const offsets = [];
      if (words.length) {
        let pos = 0;
        words.forEach((w, i) => {
          const t = clean(w.textContent);
          const at = said.indexOf(t, pos);
          offsets.push(at < 0 ? pos : at);
          pos = (at < 0 ? pos : at) + t.length;
        });
      }
      const mark = i => {
        words.forEach(w => w.classList.remove("hl"));
        if (words[i]) words[i].classList.add("hl");
      };
      u.onboundary = e => {
        if (my !== token || !words.length) return;
        if (e.name && e.name !== "word") return;
        gotBoundary = true;
        let idx = 0;
        for (let i = 0; i < offsets.length; i++) if (offsets[i] <= e.charIndex) idx = i;
        mark(idx);
      };
      u.onstart = () => {
        if (!words.length) return;
        // Fallback: estimate timing if the voice doesn't report word boundaries.
        timers.push(setTimeout(() => {
          if (gotBoundary || my !== token) return;
          const msPerChar = 68 / rate();
          let t = 0;
          words.forEach((w, i) => {
            if (i === 0) { mark(0); }
            else timers.push(setTimeout(() => my === token && mark(i), t));
            t += (w.textContent.length + 1) * msPerChar + (/[.!?]["”]?$/.test(w.textContent) ? 260 : /[,]$/.test(w.textContent) ? 120 : 0);
          });
        }, 350));
      };
      u.onend = done;
      u.onerror = done;
      // Safety net: some browsers never fire "end"
      timers.push(setTimeout(done, 2500 + said.length * (90 / rate())));
      synth.speak(u);
      if (synth.paused) synth.resume();
    });
  }

  function speakEl(el, btn) {
    const words = [...el.querySelectorAll(".w")];
    const text = words.length ? words.map(w => w.textContent).join(" ") : el.textContent;
    return speak(text, { words, btn });
  }

  /* Wrap words of plain text in spans for highlighting */
  function wrap(text) {
    return String(text).split(/(\s+)/).map(p => /^\s+$/.test(p) || !p ? p : `<span class="w">${esc(p)}</span>`).join("");
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  return {
    supported, speak, speakEl, stop, wrap, clean,
    get slow() { return slow; },
    setSlow(v) { slow = !!v; localStorage.setItem("tms.slow", slow ? "1" : "0"); },
    get speaking() { return supported && synth.speaking; }
  };
})();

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
