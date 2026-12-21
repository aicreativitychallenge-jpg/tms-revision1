/* Student app: choose grade → class section → type name → section map → exercises.
   No student accounts. Work is sent to the school's results store with class + name. */
(() => {
  const app = document.getElementById("app");
  const whoEl = document.getElementById("who");
  const slowBtn = document.getElementById("slowBtn");
  let catalog = null;
  let sectionsCfg = null; // { "1": ["A","B",...], ... }
  const bookletCache = {};
  let runner = null;

  const DEFAULT_SECTIONS = ["A", "B", "C", "D"];
  const AVATARS = ["🦁", "🐼", "🦊", "🐨", "🐯", "🐸", "🐧", "🦉", "🐬", "🦄", "🐢", "🐝"];

  /* ---------- local state ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  };
  const profile = () => store.get("tms.profile", null);
  const progressKey = () => { const p = profile(); return p ? `tms.progress.${p.grade}${p.section}.${p.name.toLowerCase()}` : "tms.progress.guest"; };
  const getProgress = () => store.get(progressKey(), {});
  function saveProgress(r) {
    const pr = getProgress();
    pr[r.bookletId] = pr[r.bookletId] || {};
    const prev = pr[r.bookletId][r.sectionId];
    if (!prev || r.stars > prev.stars || (r.stars === prev.stars && r.score >= prev.score)) pr[r.bookletId][r.sectionId] = { stars: r.stars, score: r.score, total: r.total };
    store.set(progressKey(), pr);
  }

  /* ---------- global listeners ---------- */
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-say]");
    if (!b) return;
    e.preventDefault();
    if (b.classList.contains("playing")) { Speech.stop(); return; }
    Speech.speak(b.dataset.say, { btn: b, manual: true });
  });
  const drawSlow = () => { slowBtn.classList.toggle("on", Speech.slow); slowBtn.setAttribute("aria-pressed", Speech.slow); };
  slowBtn.onclick = () => { Speech.setSlow(!Speech.slow); drawSlow(); Speech.speak(Speech.slow ? "I will read slowly." : "I will read at normal speed.", { manual: true }); };
  drawSlow();

  function drawWho() {
    const p = profile();
    whoEl.innerHTML = p ? `${U.esc(p.avatar || "🙂")} ${U.esc(p.name)} · ${p.grade}${U.esc(p.section)}` : "";
  }

  /* ---------- data ---------- */
  async function loadCatalog() {
    if (!catalog) catalog = await (await fetch("content/catalog.json")).json();
    return catalog;
  }
  async function loadSections() {
    if (sectionsCfg) return sectionsCfg;
    try { sectionsCfg = (await Api.req("GET", "/sections")).sections || {}; }
    catch (e) { sectionsCfg = {}; }
    return sectionsCfg;
  }
  async function loadBooklet(id) {
    if (bookletCache[id]) return bookletCache[id];
    const cat = await loadCatalog();
    for (const g of cat.grades) for (const b of g.booklets) if (b.id === id) {
      bookletCache[id] = await (await fetch(b.file)).json();
      if (bookletCache[id].grade <= 3) await Speech.loadManifest(`audio/${id}/manifest.json`);  // recordings exist for Grades 1-3 only
      return bookletCache[id];
    }
    throw new Error("Booklet not found");
  }

  function starsHTML(n, max = 3) {
    let s = "";
    for (let i = 0; i < max; i++) s += i < n ? "⭐" : '<span class="off">⭐</span>';
    return `<span class="stars">${s}</span>`;
  }

  function teardown() {
    if (runner) { runner.destroy(); runner = null; }
    Feedback.hide();
    document.querySelectorAll(".next-bar").forEach(b => b.remove());
    Speech.stop();
  }

  /* ---------- screens ---------- */
  async function home() {
    const p = profile();
    app.innerHTML = `
      <div class="hero">
        <img class="banner" src="img/logo-banner.png" alt="Tahwita Modern School">
        <h1 class="portal-name">TMS English World</h1>
      </div>
      <a class="winter-entry" href="winter/index.html" aria-label="The Wonderful World of What If…? The Winter Imagination Project 2026 to 2027">
        <span class="we-sparkles" aria-hidden="true"></span>
        <span class="we-kicker">✦ New this winter ✦</span>
        <span class="we-title">The Wonderful World of What&nbsp;If…?</span>
        <span class="we-sub">The Winter Imagination Project — 2026–2027</span>
        <span class="we-cta">Open the secret invitation ✉</span>
      </a>
      <h1 class="say-line" style="justify-content:center;margin-top:26px">${U.spk("Revision Quest. What grade are you in?")} <span>Revision Quest</span></h1>
      ${p ? `<div class="center"><a class="btn big red" style="max-width:420px" href="#/grade/${p.grade}">${U.esc(p.avatar || "🙂")} Continue as ${U.esc(p.name)} ▶</a>
              <p class="muted" style="margin-top:10px">Not you? <button class="pill" id="notMeHome" type="button">Change</button></p></div>`
           : `<p class="muted center">What grade are you in?</p>
              <div class="grades" style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;max-width:520px;margin:0 auto"></div>`}
      <p class="center" style="margin-top:40px"><a href="teacher.html" class="muted">👩‍🏫 Teachers: sign in here</a></p>`;
    if (p) { app.querySelector("#notMeHome").onclick = signOut; return; }
    const cat = await loadCatalog();
    const box = app.querySelector(".grades");
    box.innerHTML = cat.grades.map(g => `<a class="choice-big" href="#/start/${g.grade}" style="padding:18px 8px"><span class="emoji" style="font-size:40px">${g.grade}</span><span style="font-size:18px">Grade ${g.grade}</span></a>`).join("");
  }

  async function startGrade(grade) {
    const cfg = await loadSections();
    const list = (cfg[grade] && cfg[grade].length) ? cfg[grade] : DEFAULT_SECTIONS;
    app.innerHTML = `
      <a href="#/" class="pill" style="text-decoration:none">◀ Back</a>
      <div class="card center" style="margin-top:14px">
        <h1 class="say-line" style="justify-content:center">${U.spk("Which class are you in?")} <span>Which class are you in?</span></h1>
        <div class="names">${list.map(s => `<a class="name-btn" style="text-decoration:none" href="#/name/${grade}/${encodeURIComponent(s)}"><span class="avatar">🏫</span>${grade}${U.esc(s)}</a>`).join("")}</div>
      </div>`;
    Speech.speak("Which class are you in?");
  }

  function askName(grade, section) {
    let avatar = U.pick(AVATARS);
    app.innerHTML = `
      <a href="#/start/${grade}" class="pill" style="text-decoration:none">◀ Back</a>
      <div class="card center" style="margin-top:14px">
        <h1 class="say-line" style="justify-content:center">${U.spk("Type your name. Then tap Start.")} <span>What is your name?</span></h1>
        <p class="muted">Class ${grade}${U.esc(section)}</p>
        <form id="nameForm" autocomplete="off">
          <input class="code-input" style="letter-spacing:1px;text-transform:none" id="nameIn" maxlength="40" placeholder="First and last name" aria-label="Your name" required>
          <p class="muted" style="margin:14px 0 6px">Pick your animal:</p>
          <div class="row" style="justify-content:center" id="avs">${AVATARS.map(a => `<button type="button" class="pill ${a === avatar ? "on" : ""}" style="font-size:28px" data-a="${a}">${a}</button>`).join("")}</div>
          <div style="margin-top:20px"><button class="btn big red" type="submit">Start ▶</button></div>
        </form>
      </div>`;
    Speech.speak("Type your name. Then tap Start.");
    const avs = app.querySelector("#avs");
    avs.onclick = e => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      avatar = b.dataset.a; avs.querySelectorAll(".pill").forEach(x => x.classList.toggle("on", x === b)); Sfx.tap();
    };
    const input = app.querySelector("#nameIn");
    input.focus();
    app.querySelector("#nameForm").onsubmit = e => {
      e.preventDefault();
      const name = input.value.replace(/\s+/g, " ").trim();
      if (name.length < 2) { input.classList.add("shake"); setTimeout(() => input.classList.remove("shake"), 400); Speech.speak("Please type your name."); return; }
      store.set("tms.profile", { grade: +grade, section, name, avatar });
      drawWho();
      Speech.speak("Hello! Let's start.");
      go(`#/grade/${grade}`);
    };
  }

  async function gradeHome(grade) {
    const p = profile();
    if (!p) return go("#/");
    const cat = await loadCatalog();
    const g = cat.grades.find(x => x.grade === +grade) || { booklets: [] };
    if (g.booklets.length === 1) return go(`#/b/${g.booklets[0].id}`, true);
    app.innerHTML = `
      <div class="row" style="justify-content:space-between">
        <h1>Hello, ${U.esc(p.name)}! ${U.esc(p.avatar || "")}</h1>
        <button class="pill" id="notMe" type="button">Not you? Change</button>
      </div>
      <div class="map">${g.booklets.length ? g.booklets.map(b => `
        <a class="node" style="text-decoration:none" href="#/b/${b.id}"><span class="ico">${b.icon || "📘"}</span><span class="t">${U.esc(b.subject)} — ${U.esc(b.term)}<small>${U.esc(b.title)}</small></span><span>▶</span></a>`).join("") :
        `<div class="card center"><p>📚 Revision for Grade ${grade} is coming soon!</p></div>`}</div>`;
    app.querySelector("#notMe").onclick = signOut;
  }

  function signOut() {
    store.set("tms.profile", null);
    localStorage.removeItem("tms.profile");
    drawWho();
    go("#/");
  }

  async function bookletMap(id) {
    const p = profile();
    if (!p) return go("#/");
    const b = await loadBooklet(id);
    const pr = getProgress()[id] || {};
    const total = b.sections.reduce((n, s) => n + (pr[s.id]?.stars || 0), 0);
    app.innerHTML = `
      <div class="row" style="justify-content:space-between">
        <div>
          <div class="part-title">Grade ${b.grade} · ${U.esc(b.subject)} · ${U.esc(b.term)}</div>
          <h1 style="margin:0">${U.esc(b.title)}</h1>
          <div class="total-stars">⭐ ${total} / ${b.sections.length * 3} stars</div>
        </div>
        <button class="pill" id="notMe" type="button">${U.esc(p.avatar || "🙂")} Not ${U.esc(p.name.split(" ")[0])}?</button>
      </div>
      <div class="map">${b.sections.map((s, i) => {
        const r = pr[s.id];
        return `<a class="node ${r ? "done" : ""}" style="text-decoration:none" href="#/b/${id}/${s.id}">
          <span class="ico">${s.icon}</span>
          <span class="t">${U.esc(s.title)}<small>Part ${i + 1}${r ? ` · ${r.total ? `${r.score}/${r.total} correct` : "done"}` : ""}</small></span>
          ${starsHTML(r?.stars || 0)}</a>`;
      }).join("")}</div>
      ${total === b.sections.length * 3 ? `<p class="center" style="margin-top:20px"><a class="btn red" href="#/cert/${id}">🏆 Get my certificate</a></p>` : ""}`;
    app.querySelector("#notMe").onclick = signOut;
  }

  async function runSection(bid, sid) {
    const p = profile();
    if (!p) return go("#/");
    const b = await loadBooklet(bid);
    const sec = b.sections.find(s => s.id === sid);
    if (!sec) return go(`#/b/${bid}`);
    // fresh copy so per-run shuffles reset
    const section = JSON.parse(JSON.stringify(sec));
    runner = window.__tmsRunner = new SectionRunner(app, b, section, {
      onExit: () => go(`#/b/${bid}`),
      onFinish: r => summary(b, section, r)
    });
  }

  async function summary(b, section, r) {
    runner = null;
    const p = profile();
    saveProgress(r);
    Sfx.win();
    confetti();
    const msg = r.stars === 3 ? "Amazing work!" : r.stars === 2 ? "Good work! Try again for 3 stars." : "You finished! Practise again to get more stars.";
    app.innerHTML = `
      <div class="card summary">
        <h1>${U.esc(section.title)}</h1>
        <div class="big-stars">${[1, 2, 3].map(i => `<span>${i <= r.stars ? "⭐" : "☆"}</span>`).join("")}</div>
        <p class="q">${U.esc(msg)}</p>
        ${r.total ? `<p class="muted">${r.score} out of ${r.total} correct on the first try</p>` : ""}
        <div class="row" style="justify-content:center;margin-top:18px">
          <a class="btn light" href="#/b/${b.id}/${section.id}" id="again">🔁 Play again</a>
          <a class="btn green" href="#/b/${b.id}">Next part ▶</a>
        </div>
        <p class="sync-note" id="sync">Sending your work to your teacher…</p>
      </div>`;
    Speech.speak(msg);
    app.querySelector("#again").onclick = e => { e.preventDefault(); route(true); };
    const ok = await Api.sendResult({ grade: p.grade, section: p.section, name: p.name, ...r });
    const s = app.querySelector("#sync");
    if (s) s.textContent = ok ? "✔ Your teacher can see your work." : "Saved on this device. It will be sent when you are online.";
  }

  async function certificate(id) {
    const p = profile(); const b = await loadBooklet(id);
    app.innerHTML = `<div class="cert">
      <img src="img/logo-banner.png" alt="Tahwita Modern School" style="height:auto;max-width:440px;width:100%">
      <p class="muted">Certificate of Achievement</p>
      <h1>${U.esc(p.name)}</h1>
      <p class="q">completed every part of</p>
      <h2>${U.esc(b.title)} · ${U.esc(b.subject)} · ${U.esc(b.term)}</h2>
      <p style="font-size:40px">⭐⭐⭐</p>
      <p class="muted">Class ${p.grade}${U.esc(p.section)} · ${new Date().toLocaleDateString()}</p>
    </div>
    <div class="row no-print" style="justify-content:center;margin-top:16px">
      <button class="btn" onclick="window.print()">🖨️ Print</button><a class="btn light" href="#/b/${id}">◀ Back</a></div>`;
    confetti(); Sfx.win();
  }

  function confetti() {
    const c = document.createElement("div"); c.className = "confetti";
    const colors = ["#d2232a", "#0d3b84", "#ffb703", "#1f9d55", "#fb8500", "#8ecae6"];
    for (let i = 0; i < 60; i++) {
      const s = document.createElement("i");
      s.style.left = Math.random() * 100 + "%"; s.style.background = U.pick(colors);
      s.style.animationDelay = Math.random() * 0.6 + "s"; s.style.animationDuration = 1.2 + Math.random() + "s";
      c.appendChild(s);
    }
    document.body.appendChild(c); setTimeout(() => c.remove(), 2800);
  }

  /* ---------- router ---------- */
  function go(hash, replace) {
    if (location.hash === hash) return route();
    if (replace) { history.replaceState(null, "", hash); route(); } else location.hash = hash;
  }
  async function route() {
    teardown();
    drawWho();
    { const m = location.hash.match(/^#\/(?:start|name|grade)\/(\d+)/); const g = m ? +m[1] : (profile()?.grade || 1); Speech.setAutoplay(g <= 3); }
    const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
    try {
      switch (parts[0]) {
        case "": return await home();
        case "start": return await startGrade(+parts[1]);
        case "name": return askName(+parts[1], parts[2]);
        case "grade": return await gradeHome(+parts[1]);
        case "b": return parts[2] ? await runSection(parts[1], parts[2]) : await bookletMap(parts[1]);
        case "cert": return await certificate(parts[1]);
        default: return await home();
      }
    } catch (e) {
      console.error(e);
      app.innerHTML = `<div class="card center"><p>Sorry, something went wrong. Please check your internet and try again.</p><a class="btn" href="#/">Home</a></div>`;
    }
  }
  window.addEventListener("hashchange", () => route());
  route();

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
