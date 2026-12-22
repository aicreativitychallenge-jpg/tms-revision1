/* The Village of Nine Doors */

/* Fit an image of W×H so it covers the screen; returns where it sits on screen */
function coverBox(W, H) {
  const vw = innerWidth, vh = innerHeight;
  const s = Math.max(vw / W, vh / H);
  return { s, w: W * s, h: H * s, left: (vw - W * s) / 2, top: (vh - H * s) / 2, vw, vh };
}
const isPortrait = () => innerWidth / innerHeight < 1.15;

const Village = (() => {
  let data = null, root = null, onOpen = null;

  /* Door spots on the plaza, as fractions of the artwork (x = centre, y = bottom of the door, w = width).
     Front row: Grades 1-5 (larger, closer). Back row by the bridge: Grades 6-9. */
  const LANDSCAPE = {
    1: { x: 0.215, y: 0.975, w: 0.112 }, 2: { x: 0.357, y: 0.975, w: 0.112 }, 3: { x: 0.5, y: 0.975, w: 0.112 },
    4: { x: 0.643, y: 0.975, w: 0.112 }, 5: { x: 0.785, y: 0.975, w: 0.112 },
    6: { x: 0.305, y: 0.70, w: 0.082 }, 7: { x: 0.435, y: 0.70, w: 0.082 }, 8: { x: 0.565, y: 0.70, w: 0.082 }, 9: { x: 0.695, y: 0.70, w: 0.082 }
  };

  async function load() {
    if (!data) data = await (await fetch("data/worlds.json")).json();
    return data;
  }

  function render(container, { doorsOn = true, open } = {}) {
    onOpen = open;
    const v = data.village;
    container.innerHTML = `
      <div class="stage village"><img class="bg" src="${v.image}" alt="A snowy village plaza at night with lanterns, a stone bridge, a castle on the hill, the TMS banner and a wooden sign: The Winter Imagination Project."><div class="scene-veil"></div></div>
      <header class="village-title">
        <h1>${v.title}</h1>
        <p class="tag-line">${v.tagline}</p>
        <p class="ask">${v.prompt}</p>
      </header>
      <div class="doors ${doorsOn ? "doors-on" : ""}" role="list" aria-label="Nine doors"></div>`;
    root = container;
    const doors = container.querySelector(".doors");
    doors.innerHTML = data.worlds.map(w => `
      <button class="door ${w.status !== "open" ? "preparing" : ""}" role="listitem" type="button" data-grade="${w.grade}"
        aria-label="Grade ${w.grade}: ${w.name}${w.status !== "open" ? " (being prepared)" : ""}">
        <span class="art"><span class="halo"></span><img src="${w.door}" alt="" draggable="false"></span>
        <span class="plate"><b>GRADE ${w.grade}</b><span>${w.name}</span></span>
      </button>`).join("");
    doors.querySelectorAll(".door").forEach(b => {
      b.addEventListener("click", () => select(+b.dataset.grade, b));
      b.addEventListener("pointerenter", () => { if (doors.classList.contains("doors-on")) WinterAudio.sfx.sparkle(); });
    });
    layout();
    if (doorsOn) reveal(true);
  }

  function layout() {
    if (!root) return;
    const v = data.village;
    const st = root.querySelector(".stage");
    const box = coverBox(v.width, v.height);
    Object.assign(st.style, { width: box.w + "px", height: box.h + "px", left: box.left + "px", top: box.top + "px" });
    const doors = [...root.querySelectorAll(".door")];
    const portrait = isPortrait();
    doors.forEach(b => {
      const g = +b.dataset.grade;
      let x, y, w;
      if (portrait) {
        // three rows of three across the plaza
        const col = (g - 1) % 3, row = Math.floor((g - 1) / 3);
        w = Math.min(box.vw * 0.27, box.vh * 0.16);
        x = box.vw * (0.2 + col * 0.3);
        y = box.vh * (0.5 + row * 0.215);
      } else {
        const p = LANDSCAPE[g];
        w = Math.min(Math.max(70, p.w * box.w), box.vh * (p.w > 0.1 ? 0.24 : 0.18));
        x = box.left + p.x * box.w;
        y = Math.min(box.vh - 6, box.top + p.y * box.h);
      }
      b.style.left = x + "px"; b.style.top = y + "px"; b.style.width = w + "px";
      const fs = Math.max(10.5, Math.min(15, w / 9));
      b.style.setProperty("--plate-g", fs + "px"); b.style.setProperty("--plate-n", (fs - 0.5) + "px");
    });
  }
  addEventListener("resize", layout);

  /* Light up the doors one after another */
  function reveal(instant) {
    if (!root || !root.querySelector(".village-title")) return;   // already left the village
    root.querySelector(".village-title").classList.add("show");
    const doors = root.querySelector(".doors");
    const list = [...doors.querySelectorAll(".door")];
    if (instant || Motion.reduced) { doors.classList.add("doors-on"); list.forEach(d => Particles.addMotes(d, 0.5)); return; }
    list.forEach((d, i) => { d.style.transitionDelay = (i * 0.16) + "s"; });
    doors.classList.add("doors-on");
    WinterAudio.sfx.chime(523, 6, 0.06);
    setTimeout(() => list.forEach(d => { d.style.transitionDelay = ""; Particles.addMotes(d, 0.5); }), 2200);
  }

  function select(grade, btn) {
    const w = data.worlds.find(x => x.grade === grade);
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.45;
    if (w.status === "open") {
      WinterAudio.sfx.whoosh(); WinterAudio.sfx.chime(784, 5, 0.07);
      Particles.burst(cx, cy, 40);
      btn.classList.add("opening");
      Portal.go(cx, cy, () => onOpen && onOpen(grade));
    } else {
      WinterAudio.sfx.sparkle();
      Particles.burst(cx, cy, 18, "blue");
      showPreparing(w);
    }
  }

  function showPreparing(w) {
    const msg = data.preparingMessages[(w.grade - 2) % data.preparingMessages.length];
    const wrap = document.createElement("div");
    wrap.className = "prep";
    wrap.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="Grade ${w.grade}: ${w.name}">
        <img src="${w.door}" alt="">
        <h2>Grade ${w.grade} · ${w.name}</h2>
        <p>${msg}</p>
        <button class="btn gold" type="button">Back to the village</button></div>`;
    const close = () => { wrap.remove(); document.removeEventListener("keydown", esc); };
    const esc = e => { if (e.key === "Escape") close(); };
    wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("button")) close(); });
    document.addEventListener("keydown", esc);
    root.appendChild(wrap);
    wrap.querySelector("button").focus();
  }

  return { load, render, layout, reveal, get data() { return data; } };
})();

/* Magical portal transition: a golden circle opens from a point and swallows the screen */
const Portal = {
  go(x, y, then) {
    const el = document.getElementById("portalFlash");
    el.style.setProperty("--px", x + "px"); el.style.setProperty("--py", y + "px");
    el.className = "portal-flash";
    if (Motion.reduced) { el.style.opacity = "1"; setTimeout(() => { then(); this.out(); }, 250); return; }
    void el.offsetWidth; el.classList.add("go");
    setTimeout(() => { then(); this.out(); }, 1150);
  },
  out() {
    const el = document.getElementById("portalFlash");
    el.className = "portal-flash"; void el.offsetWidth; el.classList.add("out");
    setTimeout(() => { el.className = "portal-flash"; el.style.opacity = ""; }, 950);
  }
};
