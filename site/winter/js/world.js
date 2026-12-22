/* A grade's world: a background scene with magical objects (Grade 1: four snow globes).
   Everything shown comes from data/grade-N.json, so new grades reuse this file unchanged.
   Nothing is marked, scored, or submitted. */
const World = (() => {
  const cache = {};
  let data = null, root = null, nav = null, run = 0;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const SPK = "🔊";

  async function load(grade, file) {
    if (!cache[grade]) cache[grade] = await (await fetch(file)).json();
    return cache[grade];
  }

  const visitedKey = () => `winter.g${data.grade}.visited`;
  const visited = () => { try { return JSON.parse(sessionStorage.getItem(visitedKey()) || "[]"); } catch (e) { return []; } };
  const markVisited = id => { const v = new Set(visited()); v.add(id); sessionStorage.setItem(visitedKey(), JSON.stringify([...v])); };

  /* Read a list of {id,text} one after another, highlighting each line; stops if the view changes */
  const talks = () => !data || data.narration !== false;   // Grades 4-9: text only, no speech
  async function narrate(items, { onLine, auto = true } = {}) {
    const my = ++run;
    auto = auto && talks();
    for (const it of items) {
      if (my !== run) return false;
      onLine && onLine(it);
      if (!auto) continue;
      await WinterAudio.say(it.id, { text: it.say || it.text });
      if (my !== run) return false;
      await new Promise(r => setTimeout(r, 220));
    }
    return my === run;
  }
  const stopNarration = () => { run++; WinterAudio.stop(); };
  const sayBtn = (it, label = "Listen") => !talks() ? "" : `<button class="say" type="button" data-say="${it.id}" data-text="${esc(it.say || it.text)}" aria-label="${label}">${SPK}</button>`;

  /* One delegated handler for every "Listen" button */
  function bindSay(scope) {
    scope.addEventListener("click", async e => {
      const b = e.target.closest("[data-say]");
      if (!b) return;
      e.stopPropagation();
      stopNarration();
      scope.querySelectorAll(".say.playing").forEach(x => x.classList.remove("playing"));
      b.classList.add("playing");
      WinterAudio.unlock();
      await WinterAudio.say(b.dataset.say, { text: b.dataset.text });
      b.classList.remove("playing");
    });
  }

  /* ---------- Garden ---------- */
  function render(container, d, navigate) {
    data = d; root = container; nav = navigate;
    stopNarration();
    container.innerHTML = `
      <div class="stage world"><img class="bg" src="${d.background}" alt="An enchanted winter garden at night with lanterns, a stone balcony and a glowing circle on the ground."><div class="scene-veil"></div></div>
      <header class="world-title"><h1>${esc(d.name)}</h1><p>${d.tagline ? esc(d.tagline) : `Grade ${d.grade} · The Wonderful World of What If…?`}</p></header>
      <div class="world-nav"><button class="btn small" type="button" data-go="village">⟵ Village of Nine Doors</button></div>
      <div class="globes" role="list" aria-label="Magical ${d.objectNoun}s"></div>
      <div class="layer"></div>`;
    const seen = visited();
    container.querySelector(".globes").innerHTML = d.objects.map(o => `
      <button class="globe ${seen.includes(o.id) ? "visited" : ""}" type="button" role="listitem" data-id="${o.id}" aria-label="${esc(o.title)}: ${esc(o.question.text)}">
        <span class="shine"></span><img src="${o.image}" alt="" draggable="false"><span class="tag">${esc(o.title)}</span>
      </button>`).join("");
    container.querySelectorAll(".globe").forEach(b => {
      b.addEventListener("click", () => nav(`world/${d.grade}/${b.dataset.id}`));
      b.addEventListener("pointerenter", () => WinterAudio.sfx.sparkle());
      Particles.addMotes(b, 0.7);
    });
    container.querySelector("[data-go=village]").onclick = () => nav("village");
    bindSay(container);
    layout();
    clearTimeout(render.calmT);
    render.calmT = setTimeout(() => container.classList.add("calm"), 1800);   // full scene first, then soften behind the choices
  }

  function layout() {
    if (!root || !data) return;
    const st = root.querySelector(".stage");
    const box = coverBox(data.bgWidth, data.bgHeight);
    Object.assign(st.style, { width: box.w + "px", height: box.h + "px", left: box.left + "px", top: box.top + "px" });
    const portrait = isPortrait();
    const spots = data.layout[portrait ? "portrait" : "landscape"];
    root.querySelectorAll(".globe").forEach(b => {
      const p = spots.find(s => s.id === b.dataset.id);
      let x, y, w;
      if (portrait) {   // phones: a tidy two-column grid in the middle of the screen
        const i = data.objects.findIndex(o => o.id === b.dataset.id), rows = Math.ceil(data.objects.length / 2);
        const r = Math.floor(i / 2), top = 0.40, bottom = 0.75;
        x = (i % 2 ? 0.73 : 0.27) * box.vw;
        y = (rows > 1 ? top + r * (bottom - top) / (rows - 1) : (top + bottom) / 2) * box.vh;
        w = Math.min(box.vw * 0.36, box.vh * 0.19);
      } else {
        x = box.left + p.x * box.w; y = box.top + p.y * box.h; w = Math.max(110, p.w * box.w);
      }
      b.style.left = x + "px"; b.style.top = y + "px"; b.style.width = w + "px";
      b.style.setProperty("--tag", Math.max(12, Math.min(16, w / 11)) + "px");
      const t = b.querySelector(".tag").getBoundingClientRect(), g = b.getBoundingClientRect();   // keep object and name tag on screen
      if (t.bottom > innerHeight - 10) b.style.top = (y - (t.bottom - innerHeight + 10)) + "px";
      const L = Math.min(t.left, g.left), R = Math.max(t.right, g.right);
      if (L < 8) b.style.left = (x + 8 - L) + "px"; else if (R > innerWidth - 8) b.style.left = (x - (R - innerWidth + 8)) + "px";
    });
  }
  addEventListener("resize", layout);

  const layer = () => root.querySelector(".layer");
  function clearLayer() { stopNarration(); layer().innerHTML = ""; root.classList.remove("layer-open"); }

  /* ---------- Welcome note (once per visit) ---------- */
  function welcome() {
    const w = data.welcome;
    const title = { id: `g${data.grade}-w0`, text: w.title };
    layer().innerHTML = `<div class="note-wrap"><div class="note" role="dialog" aria-modal="true" aria-label="${esc(w.title)}">
        <h2>${esc(w.title)}</h2>
        ${w.lines.map(l => `<p class="ln" data-id="${l.id}">${esc(l.text)}</p>`).join("")}
        <div class="actions">
          ${talks() ? `<button class="btn" type="button" data-listen>${SPK} Listen</button>` : ""}
          <button class="btn gold" type="button" data-explore>${esc(w.button)}</button>
        </div></div></div>`;
    const note = layer().querySelector(".note");
    const read = auto => narrate([title, ...w.lines], {
      auto,
      onLine: it => {
        const ps = [...note.querySelectorAll(".ln")], i = ps.findIndex(p => p.dataset.id === it.id);
        ps.forEach((p, k) => { p.classList.toggle("on", k <= i || i < 0); p.classList.toggle("now", k === i); });
      }
    }).then(ok => { if (ok) { note.classList.add("static"); note.querySelectorAll(".now").forEach(p => p.classList.remove("now")); } });
    if (note.querySelector("[data-listen]")) note.querySelector("[data-listen]").onclick = () => { WinterAudio.unlock(); note.classList.remove("static"); read(true); };
    note.querySelector("[data-explore]").onclick = () => { sessionStorage.setItem(`winter.g${data.grade}.welcomed`, "1"); clearLayer(); WinterAudio.sfx.chime(880, 3, 0.05); };
    note.querySelector("[data-explore]").focus({ preventScroll: true });
    if (talks() && WinterAudio.enabled && WinterAudio.unlocked) read(true); else note.classList.add("static");
  }

  /* ---------- A snow globe up close ---------- */
  function openObject(id) {
    root.classList.add("layer-open");
    const o = data.objects.find(x => x.id === id);
    if (!o) return nav(`world/${data.grade}`);
    markVisited(id);
    root.querySelector(`.globe[data-id="${id}"]`)?.classList.add("visited");
    const L = data.labels;
    const from = root.querySelector(`.globe[data-id="${id}"] img`)?.getBoundingClientRect();
    layer().innerHTML = `<div class="focus dark" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
        <div class="big-globe"><img src="${o.image}" alt="${esc(o.title)} snow globe"></div>
        <div class="panel">
          <div class="kicker">${esc(o.title)}</div>
          <h2>${sayBtn(o.question)}<span>${esc(o.question.text)}</span></h2>
          <ul class="sparks" aria-live="polite"></ul>
          <div class="row actions-1">
            <button class="btn small" type="button" data-next>${esc(L.nextSpark)}</button>
          </div>
          <div class="more"></div>
          <div class="row">
            <button class="btn small" type="button" data-back>⟵ ${esc(L.backToGarden)}</button>
          </div>
        </div></div>`;
    const view = layer().querySelector(".focus");
    const big = view.querySelector(".big-globe");
    // the globe glows, enlarges and moves toward the viewer from where it stood
    if (from && !Motion.reduced) {
      const to = big.getBoundingClientRect();
      big.style.setProperty("--fx", (from.left + from.width / 2 - (to.left + to.width / 2)) + "px");
      big.style.setProperty("--fy", (from.top + from.height / 2 - (to.top + to.height / 2)) + "px");
      big.style.setProperty("--fs", (from.width / to.width).toFixed(3));
      big.classList.add("fly");
      setTimeout(() => { const r = big.getBoundingClientRect(); Particles.burst(r.left + r.width / 2, r.top + r.height * 0.4, 30); }, 700);
    }
    WinterAudio.sfx.chime(988, 4, 0.06);

    const list = view.querySelector(".sparks"), more = view.querySelector(".more"), nextBtn = view.querySelector("[data-next]");
    let shown = 0;
    const addSpark = () => {
      if (shown >= o.guiding.length) return null;
      const g = o.guiding[shown++];
      list.insertAdjacentHTML("beforeend", `<li>${sayBtn(g)}<span>${esc(g.text)}</span></li>`);
      WinterAudio.sfx.sparkle();
      if (shown >= o.guiding.length) nextBtn.remove();
      return g;
    };
    const showChoices = () => {
      more.innerHTML = `<div class="row">
          <button class="btn small" type="button" data-inspire>💡 ${esc(L.inspirationButton)}</button>
          <button class="btn gold" type="button" data-ready>✨ ${esc(L.readyButton)}</button>
        </div><div class="insp"></div>`;
      more.querySelector("[data-inspire]").onclick = e => {
        e.currentTarget.remove();
        const it = o.inspiration;
        more.querySelector(".insp").innerHTML = `<div class="inspire"><h3>${sayBtn(it)}${esc(L.inspirationTitle)}</h3>${it.items
          ? `<ul class="insp-list">${it.items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p>${esc(it.text)}</p>`}</div>`;
        WinterAudio.sfx.chime(1175, 3, 0.04);
        narrate([o.inspiration]);
      };
      more.querySelector("[data-ready]").onclick = () => nav(`world/${data.grade}/create`);
    };
    showChoices();
    nextBtn.onclick = () => { stopNarration(); const g = addSpark(); if (g) narrate([g]); };
    view.querySelector("[data-back]").onclick = () => nav(`world/${data.grade}`);

    // the main question is read aloud, then the guiding questions appear one by one
    (async () => {
      await new Promise(r => setTimeout(r, Motion.reduced ? 100 : 900));
      if (!(await narrate([o.question]))) return;
      while (shown < o.guiding.length) {
        const g = addSpark();
        const ok = await narrate([g]);
        if (!ok) return;
        if (!(talks() && WinterAudio.enabled && WinterAudio.unlocked)) await new Promise(r => setTimeout(r, 1600));
      }   // if the child taps "Another spark" or a Listen button, the automatic reading stops and they lead
    })();
  }

  /* ---------- Imagine it. Make it. Share it. ---------- */
  function create() {
    root.classList.add("layer-open");
    const c = data.creative;
    layer().innerHTML = `<div class="sheet dark"><div class="sheet-inner">
        <h2 class="line-say">${sayBtn(c.title)}<span>${esc(c.title.text)}</span></h2>
        <p style="font-size:20px;margin:6px 0 0">${esc(c.intro.text)}</p>
        <div class="ways">${c.options.map(o => `<div class="way"><span class="ic" aria-hidden="true">${o.icon}</span><span>${esc(o.text)}</span></div>`).join("")}</div>
        ${c.own ? `<p class="own-q">✨ ${esc(c.own.text)}</p>` : ""}
        <div class="whisper">${c.reassurance.map(r => `<p class="${r.style || ""}">${esc(r.text)}</p>`).join("")}</div>
        <div class="row" style="margin-top:22px">
          <button class="btn small" type="button" data-go="garden">⟵ ${esc(data.labels.backToGarden)}</button>
          <button class="btn gold" type="button" data-go="closing">✨ Keep my magic safe</button>
        </div></div></div>`;
    const s = layer().querySelector(".sheet");
    s.querySelector("[data-go=garden]").onclick = () => nav(`world/${data.grade}`);
    s.querySelector("[data-go=closing]").onclick = () => nav(`world/${data.grade}/closing`);
    WinterAudio.sfx.chime(784, 5, 0.05);
    narrate([c.title, c.intro, ...c.options, ...(c.own ? [c.own] : []), ...c.reassurance]);
  }

  /* ---------- Closing ---------- */
  function closing() {
    root.classList.add("layer-open");
    const z = data.closing, L = data.labels;
    layer().innerHTML = `<div class="sheet dark"><div class="sheet-inner">
        <h2 class="line-say">${sayBtn(z.title)}<span>${esc(z.title.text)}</span></h2>
        ${z.lines.map(l => `<p style="font-size:20px;margin:8px 0">${esc(l.text)}</p>`).join("")}
        ${L.starterTitle ? `<p class="starter-title">${esc(L.starterTitle)}</p>` : ""}
        <ul class="starters">${z.starters.map(s => `<li>${sayBtn(s)}<span>${esc(s.text)}</span></li>`).join("")}</ul>
        <p class="farewell">${esc(z.farewell.text)}</p>
        ${z.motto ? `<p class="motto">${esc(z.motto.text)}</p>` : ""}
        <div class="row">
          <button class="btn small" type="button" data-go="garden">⟵ ${esc(L.backToGarden)}</button>
          <button class="btn small" type="button" data-go="garden2">🔮 ${esc(L.anotherGlobe)}</button>
          <button class="btn gold" type="button" data-go="village">🚪 ${esc(L.backToVillage)}</button>
        </div></div></div>`;
    const s = layer().querySelector(".sheet");
    s.querySelector("[data-go=garden]").onclick = () => nav(`world/${data.grade}`);
    s.querySelector("[data-go=garden2]").onclick = () => nav(`world/${data.grade}`);
    s.querySelector("[data-go=village]").onclick = () => nav("village");
    WinterAudio.sfx.chime(523, 6, 0.06);
    const r = s.querySelector(".farewell").getBoundingClientRect();
    setTimeout(() => Particles.burst(r.left + r.width / 2, r.top, 40), 500);
    narrate([z.title, ...z.lines, ...z.starters, z.farewell, ...(z.motto ? [z.motto] : [])]);
  }

  /* Show the right view for a sub-route: "", objectId, "create", "closing" */
  function show(sub) {
    if (!sub) {
      clearLayer();
      if (!sessionStorage.getItem(`winter.g${data.grade}.welcomed`)) welcome();
      return;
    }
    clearLayer();
    if (sub === "create") return create();
    if (sub === "closing") return closing();
    openObject(sub);
  }

  return { load, render, show, layout, stop: stopNarration, get grade() { return data && data.grade; } };
})();
