/* Audio for the Winter Imagination Project
   - Narrator: plays recorded narration clips by id (assets/audio/manifest.json).
     Works silently too: if sound is off or blocked, it waits the clip's length so text timing stays the same.
   - Sfx: every effect is generated in the browser with Web Audio (no music files, nothing copyrighted).
   - Browsers block sound until the first tap; we "unlock" on the first gesture and tell the page. */
const WinterAudio = (() => {
  const KEY = "winter.sound";
  let enabled = localStorage.getItem(KEY) !== "off";
  let ctx = null, master = null, ambient = null;
  let manifest = {};
  let unlocked = false;
  const el = new Audio();
  el.preload = "auto";
  let token = 0;
  const listeners = new Set();

  fetch("assets/audio/manifest.json").then(r => r.ok ? r.json() : {}).then(m => { manifest = m || {}; }).catch(() => {});

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 1 : 0;
    master.connect(ctx.destination);
    return ctx;
  }

  /* Called on any user gesture */
  function unlock() {
    ensureCtx();
    if (ctx && ctx.state === "suspended") ctx.resume();
    if (!unlocked) {
      unlocked = true;
      // prime the narration element inside the gesture (iOS)
      try { el.muted = true; el.src = "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAACAAABhgC7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7u7//////////////////////////////////////////////////////////////////8AAAAATGF2YzU4LjEzAAAAAAAAAAAAAAAAJAAAAAAAAAAAAYYoRBqpAAAAAAAAAAAAAAAAAAAA"; el.play().catch(() => {}).finally(() => { el.muted = false; }); } catch (e) { /* ignore */ }
      listeners.forEach(f => f("unlocked"));
    }
    if (enabled) startAmbient();
  }
  ["pointerdown", "keydown", "touchstart"].forEach(t => window.addEventListener(t, unlock, { capture: true, passive: true }));

  function setEnabled(v) {
    enabled = !!v;
    localStorage.setItem(KEY, enabled ? "on" : "off");
    if (master) master.gain.setTargetAtTime(enabled ? 1 : 0, ctx.currentTime, 0.1);
    el.muted = !enabled;
    if (enabled) { unlock(); startAmbient(); }
    listeners.forEach(f => f(enabled ? "on" : "off"));
  }

  /* ---------- Narration ---------- */
  function clipDur(id, text) {
    const m = manifest[id];
    if (m) return m.dur;
    return Math.max(1.2, (text || "").split(/\s+/).length * 0.42);
  }
  function stop() { token++; try { el.pause(); } catch (e) { /* ignore */ } }

  /* Play one clip. Resolves { ok, dur } when finished (or after the clip's length if silent). onStart(dur) fires as it begins. */
  function say(id, { text = "", onStart } = {}) {
    stop();
    const my = token;
    const dur = clipDur(id, text);
    return new Promise(resolve => {
      const silent = () => {
        onStart && onStart(dur);
        setTimeout(() => resolve({ ok: my === token, dur, silent: true }), dur * 1000);
      };
      const m = manifest[id];
      if (!enabled || !m || !unlocked) return silent();
      let started = false, done = false;
      const finish = ok => { if (done) return; done = true; el.onended = el.onerror = null; resolve({ ok: ok && my === token, dur }); };
      el.onended = () => finish(true);
      el.onerror = () => { if (!started) silent(); else finish(true); };
      el.src = "assets/audio/" + m.file;
      el.muted = false;
      el.volume = 1;
      el.play().then(() => {
        started = true;
        if (my !== token) return;
        onStart && onStart(el.duration || dur);
        setTimeout(() => finish(true), ((el.duration || dur) + 1.5) * 1000); // safety net
      }).catch(() => { if (!started && !done) { done = true; silent(); } });
    });
  }
  const has = id => !!manifest[id];

  /* ---------- Procedural sound effects ---------- */
  function noiseBuffer(sec = 1) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function out(gain) { const g = ctx.createGain(); g.gain.value = gain; g.connect(master); return g; }
  const ready = () => enabled && unlocked && ensureCtx() && ctx.state !== "closed";

  function chime(base = 880, n = 4, vol = 0.08) {
    if (!ready()) return;
    const t0 = ctx.currentTime;
    const notes = [1, 1.25, 1.5, 2, 2.5, 3];
    for (let i = 0; i < n; i++) {
      const f = base * notes[i % notes.length];
      [1, 2.76].forEach((h, k) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.value = f * h;
        const t = t0 + i * 0.09;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol / (k + 1.5), t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
        o.connect(g).connect(master); o.start(t); o.stop(t + 1.7);
      });
    }
  }
  function sparkle() { chime(1320 + Math.random() * 300, 3, 0.05); }
  function crack() {
    if (!ready()) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuffer(0.4);
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1800; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(f).connect(g).connect(master); s.start(t);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.25);
    og.gain.setValueAtTime(0.35, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(og).connect(master); o.start(t); o.stop(t + 0.32);
  }
  function rustle(dur = 0.9, vol = 0.12) {
    if (!ready()) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuffer(dur + 0.1);
    const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 2200;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    for (let i = 0; i < 6; i++) { const ti = t + (i / 6) * dur; g.gain.linearRampToValueAtTime(vol * (0.4 + Math.random() * 0.6), ti + 0.03); g.gain.linearRampToValueAtTime(vol * 0.15, ti + 0.12); }
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f).connect(g).connect(master); s.start(t);
  }
  function whoosh(vol = 0.25) {
    if (!ready()) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuffer(1.4);
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.7); f.frequency.exponentialRampToValueAtTime(600, t + 1.3);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.5); g.gain.linearRampToValueAtTime(0, t + 1.3);
    s.connect(f).connect(g).connect(master); s.start(t);
  }
  let fire = null;
  function burn(on) {
    if (!ready()) return;
    if (on && !fire) {
      const s = ctx.createBufferSource(); s.buffer = noiseBuffer(2); s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900;
      const g = ctx.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.6);
      s.connect(f).connect(g).connect(master); s.start();
      const crackle = setInterval(() => {
        if (!ready()) return;
        const t = ctx.currentTime, b = ctx.createBufferSource(); b.buffer = noiseBuffer(0.03);
        const gg = ctx.createGain(); gg.gain.setValueAtTime(0.25 * Math.random(), t); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
        const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 3000;
        b.connect(hp).connect(gg).connect(master); b.start(t);
      }, 70);
      fire = { s, g, crackle };
    } else if (!on && fire) {
      const f = fire; fire = null; clearInterval(f.crackle);
      f.g.gain.setTargetAtTime(0, ctx.currentTime, 0.3); setTimeout(() => { try { f.s.stop(); } catch (e) { /* ignore */ } }, 1500);
    }
  }
  function tick() { if (!ready()) return; const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 660; g.gain.setValueAtTime(0.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(g).connect(master); o.start(t); o.stop(t + 0.26); }

  /* Gentle winter wind, very quiet, under everything */
  function startAmbient() {
    if (ambient || !ready()) return;
    const s = ctx.createBufferSource(); s.buffer = noiseBuffer(4); s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 500; f.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.035, ctx.currentTime + 3);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 260; lfo.connect(lg).connect(f.frequency); lfo.start();
    s.connect(f).connect(g).connect(master); s.start();
    ambient = { s, g };
  }

  return {
    say, stop, has, unlock, setEnabled,
    get enabled() { return enabled; },
    get unlocked() { return unlocked; },
    on(f) { listeners.add(f); },
    sfx: { chime, sparkle, crack, rustle, whoosh, burn, tick }
  };
})();
