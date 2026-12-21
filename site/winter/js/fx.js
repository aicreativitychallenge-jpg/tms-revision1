/* Visual effects, all procedural (Canvas + CSS):
   Snow       – gentle full-screen snowfall
   Particles  – golden embers, sparkle bursts, floating motes around magical objects
   Burn       – dissolves an element from its edges inward with a glowing burning rim */
const Motion = {
  get reduced() { return document.documentElement.classList.contains("reduce"); }
};

const Snow = (() => {
  const cv = document.getElementById("snow");
  const g = cv.getContext("2d");
  let flakes = [], w = 0, h = 0, dpr = 1, raf = 0, wind = 0, t = 0;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(220, (w * h) / 7000));
    flakes = Array.from({ length: n }, () => make(true));
  }
  function make(any) {
    const z = Math.random();               // depth: 0 far, 1 near
    return { x: Math.random() * w, y: any ? Math.random() * h : -10, r: 0.6 + z * 2.4, z, vy: 12 + z * 38, ph: Math.random() * 6.28, a: 0.35 + z * 0.55 };
  }
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    wind = Math.sin(t * 0.15) * 14;
    g.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.y += f.vy * dt; f.x += (wind * f.z + Math.sin(t * 0.8 + f.ph) * 8) * dt;
      if (f.y > h + 8) Object.assign(f, make(false));
      if (f.x > w + 8) f.x = -8; if (f.x < -8) f.x = w + 8;
      g.globalAlpha = f.a; g.fillStyle = "#fff";
      g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() {
    cancelAnimationFrame(raf); resize();
    if (Motion.reduced) { g.clearRect(0, 0, w, h); return; }   // no falling snow in reduced motion
    last = performance.now(); raf = requestAnimationFrame(frame);
  }
  addEventListener("resize", () => { if (!Motion.reduced) resize(); });
  return { start, stop() { cancelAnimationFrame(raf); g.clearRect(0, 0, w, h); } };
})();

const Particles = (() => {
  const cv = document.getElementById("fx");
  const g = cv.getContext("2d");
  let ps = [], w = 0, h = 0, raf = 0, running = false, motes = [];
  function resize() { const d = Math.min(2, devicePixelRatio || 1); w = innerWidth; h = innerHeight; cv.width = w * d; cv.height = h * d; g.setTransform(d, 0, 0, d, 0, 0); }
  resize(); addEventListener("resize", resize);
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    // floating motes around registered elements
    for (const m of motes) {
      if (Math.random() < m.rate * dt && m.el.isConnected) {
        const r = m.el.getBoundingClientRect();
        if (r.width) ps.push({ kind: "mote", x: r.left + r.width * (0.15 + Math.random() * 0.7), y: r.top + r.height * (0.25 + Math.random() * 0.6), vx: (Math.random() - 0.5) * 8, vy: -8 - Math.random() * 14, life: 0, max: 2.5 + Math.random() * 2, s: 1 + Math.random() * 1.8, hue: m.hue });
      }
    }
    motes = motes.filter(m => m.el.isConnected);
    for (const p of ps) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === "ember") { p.vx += (Math.random() - 0.5) * 30 * dt; p.vy -= 6 * dt; }
      if (p.kind === "spark") { p.vx *= 0.96; p.vy = p.vy * 0.96 + 30 * dt; }
      const k = 1 - p.life / p.max;
      if (k <= 0) continue;
      const a = p.kind === "mote" ? Math.sin(Math.PI * (p.life / p.max)) * 0.8 : k;
      const rad = p.s * (p.kind === "ember" ? 2.6 : 3.2);
      const grd = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
      const c = p.hue === "blue" ? "170,200,255" : p.kind === "ember" ? (p.hot ? "255,170,70" : "255,214,120") : "255,225,150";
      grd.addColorStop(0, `rgba(255,250,230,${a})`); grd.addColorStop(0.35, `rgba(${c},${a * 0.8})`); grd.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = grd; g.beginPath(); g.arc(p.x, p.y, rad, 0, 6.283); g.fill();
    }
    ps = ps.filter(p => p.life < p.max);
    g.globalCompositeOperation = "source-over";
    if (ps.length || motes.length) raf = requestAnimationFrame(frame); else { running = false; g.clearRect(0, 0, w, h); }
  }
  function kick() { if (!running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); } }
  return {
    ember(x, y, hot) { if (Motion.reduced) return; ps.push({ kind: "ember", hot, x, y, vx: (Math.random() - 0.5) * 30, vy: -30 - Math.random() * 60, life: 0, max: 1.2 + Math.random() * 1.6, s: 0.8 + Math.random() * 1.6 }); kick(); },
    burst(x, y, n = 26, hue) {
      if (Motion.reduced) return;
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 200; ps.push({ kind: "spark", hue, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0, max: 0.6 + Math.random() * 0.8, s: 0.8 + Math.random() * 1.4 }); }
      kick();
    },
    addMotes(el, rate = 1.2, hue) { if (Motion.reduced) return; motes.push({ el, rate, hue }); kick(); },
    clearMotes() { motes = []; },
    clear() { ps = []; motes = []; }
  };
})();

/* Burn: dissolve `target` from the edges inward. Uses a small "burn order" map as a CSS mask,
   draws a glowing rim on `fxCanvas`, and releases embers. */
function burnAway(target, fxCanvas, { duration = 3200 } = {}) {
  return new Promise(resolve => {
    const r = target.getBoundingClientRect();
    if (Motion.reduced || !r.width) {
      target.style.transition = "opacity 1.2s"; target.style.opacity = "0";
      setTimeout(resolve, 1250); return;
    }
    const MW = 96, MH = Math.round(96 * r.height / r.width);
    // value noise
    const rnd = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
    const smooth = (x, y, f) => {
      const X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j;
      const a = rnd(i, j), b = rnd(i + 1, j), c = rnd(i, j + 1), d = rnd(i + 1, j + 1);
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
    };
    const map = new Float32Array(MW * MH);
    let lo = 9, hi = -9;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const nx = x / (MW - 1), ny = y / (MH - 1);
      const edge = Math.min(nx, 1 - nx, ny, 1 - ny) * 2;             // 0 at the edges, 1 in the centre
      const n = smooth(nx, ny, 4) * 0.6 + smooth(nx, ny, 9) * 0.3 + smooth(nx, ny, 20) * 0.1;
      const v = edge * 0.72 + n * 0.45;
      map[y * MW + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    for (let i = 0; i < map.length; i++) map[i] = (map[i] - lo) / (hi - lo);

    const mask = document.createElement("canvas"); mask.width = MW; mask.height = MH;
    const mg = mask.getContext("2d"); const img = mg.createImageData(MW, MH);
    const d = Math.min(2, devicePixelRatio || 1);
    fxCanvas.width = r.width * d; fxCanvas.height = r.height * d;
    const fg = fxCanvas.getContext("2d"); fg.setTransform(d, 0, 0, d, 0, 0);
    const cw = r.width / MW, ch = r.height / MH;
    const BAND = 0.055;
    const t0 = performance.now();
    function frame(now) {
      const t = ((now - t0) / duration) * 1.12 - 0.04;
      for (let i = 0; i < map.length; i++) {
        const v = map[i];
        const a = v <= t ? 0 : v < t + 0.025 ? (v - t) / 0.025 : 1;
        img.data[i * 4 + 3] = a * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
      }
      mg.putImageData(img, 0, 0);
      const url = mask.toDataURL();
      target.style.webkitMaskImage = target.style.maskImage = `url(${url})`;
      target.style.webkitMaskSize = target.style.maskSize = "100% 100%";
      // glowing rim + scorch
      fg.clearRect(0, 0, r.width, r.height);
      fg.globalCompositeOperation = "lighter";
      const box = target.getBoundingClientRect();
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        const v = map[y * MW + x];
        if (v > t - BAND * 0.4 && v < t + BAND) {
          const k = 1 - Math.abs(v - t) / BAND;
          const px = (x + 0.5) * cw, py = (y + 0.5) * ch, rad = cw * 1.9;
          const gr = fg.createRadialGradient(px, py, 0, px, py, rad);
          gr.addColorStop(0, `rgba(255,${200 + 40 * k},${120 * k},${0.55 * k})`);
          gr.addColorStop(1, "rgba(255,120,20,0)");
          fg.fillStyle = gr; fg.fillRect(px - rad, py - rad, rad * 2, rad * 2);
          if (Math.random() < 0.012) Particles.ember(box.left + px, box.top + py, Math.random() < 0.5);
        }
      }
      fg.globalCompositeOperation = "source-over";
      if (t < 1.08) requestAnimationFrame(frame);
      else { target.style.opacity = "0"; fg.clearRect(0, 0, r.width, r.height); resolve(); }
    }
    requestAnimationFrame(frame);
  });
}
