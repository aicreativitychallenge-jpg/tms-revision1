/* Teacher dashboard */
(() => {
  const app = document.getElementById("t-app");
  const modal = document.getElementById("modal");
  const logoutBtn = document.getElementById("logout");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let token = sessionStorage.getItem("tms.tToken");
  let catalog, classesInfo, current = { cls: null, booklet: null, data: null, tab: "overview" };
  const booklets = {};

  modal.querySelector(".close").onclick = () => modal.classList.add("hidden");
  modal.onclick = e => { if (e.target === modal) modal.classList.add("hidden"); };
  logoutBtn.onclick = () => { sessionStorage.removeItem("tms.tToken"); token = null; login(); };

  const call = async (method, path, body) => {
    try { return await Api.req(method, path, body, token); }
    catch (e) { if (e.status === 401 && path !== "/teacher/login") { sessionStorage.removeItem("tms.tToken"); token = null; login("Your session ended. Please sign in again."); } throw e; }
  };

  /* ---------- login ---------- */
  function login(msg = "") {
    logoutBtn.classList.add("hidden");
    app.innerHTML = `<div class="card login center">
      <img src="img/logo-banner.png" alt="Tahwita Modern School">
      <h1>Teacher sign in</h1>
      <form id="lf"><input class="t-input" type="password" id="pw" placeholder="Staff password" style="width:100%" autocomplete="current-password" required>
      <p class="err" id="err">${esc(msg)}</p>
      <button class="btn" style="width:100%" type="submit">Sign in</button></form></div>`;
    app.querySelector("#pw").focus();
    app.querySelector("#lf").onsubmit = async e => {
      e.preventDefault();
      const err = app.querySelector("#err"); err.textContent = "Checking…";
      try {
        const r = await Api.req("POST", "/teacher/login", { password: app.querySelector("#pw").value });
        token = r.token; sessionStorage.setItem("tms.tToken", token); start();
      } catch (x) { err.textContent = x.status === 404 ? "The results server is not running (see the deploy guide)." : x.message; }
    };
  }

  /* ---------- data ---------- */
  async function loadCatalog() { if (!catalog) catalog = await (await fetch("content/catalog.json")).json(); return catalog; }
  async function loadBooklet(id) {
    if (booklets[id]) return booklets[id];
    const cat = await loadCatalog();
    for (const g of cat.grades) for (const b of g.booklets) if (b.id === id) { booklets[id] = await (await fetch(b.file)).json(); }
    return booklets[id];
  }

  /* Human-readable label for an item id like "und-b#2" or "noun-b#pond" */
  function itemLabel(booklet, id) {
    const [pid, key] = id.split("#");
    for (const s of booklet.sections) for (const p of s.parts) {
      if (p.id !== pid) continue;
      if (p.type === "order") return { section: s.title, part: p.title, text: "Put in order: " + p.title };
      if (p.type === "sort") return { section: s.title, part: p.title, text: `Sort “${key}”` };
      const items = p.items || [];
      const it = items[+key];
      if (!it) return { section: s.title, part: p.title, text: p.title + " #" + (+key + 1) };
      if (it.path) return { section: s.title, part: p.title, text: `${p.title} — sentence ${(+key % 3) + 1}` };
      const text = it.q || it.text || it.answer || (it.frame ? "Own sentence" : p.title);
      return { section: s.title, part: p.title, text: text.replace(/\{([^}]*)\}/g, (_, g) => "[" + g.replace(/\*/g, "") + "]") };
    }
    return { section: "", part: "", text: id };
  }

  /* ---------- main ---------- */
  async function start() {
    logoutBtn.classList.remove("hidden");
    app.innerHTML = `<p class="muted">Loading…</p>`;
    try {
      [classesInfo] = await Promise.all([call("GET", "/teacher/classes"), loadCatalog()]);
    } catch (e) { if (token) app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; return; }
    render();
  }

  function allClassIds() {
    const ids = new Set(classesInfo.classes.map(c => c.id));
    for (const g of catalog.grades) {
      const list = classesInfo.sections[g.grade]?.length ? classesInfo.sections[g.grade] : classesInfo.defaults;
      if (g.booklets.length) list.forEach(s => ids.add(`${g.grade}${s}`));
    }
    return [...ids].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  function render() {
    const counts = Object.fromEntries(classesInfo.classes.map(c => [c.id, c.students]));
    app.innerHTML = `
      <div class="tabs">
        <button data-tab="results" class="${current.tab !== "settings" ? "on" : ""}">📊 Results</button>
        <button data-tab="settings" class="${current.tab === "settings" ? "on" : ""}">⚙️ Class sections</button>
      </div>
      <div id="body"></div>`;
    app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { current.tab = b.dataset.tab === "settings" ? "settings" : "overview"; render(); });
    const body = app.querySelector("#body");
    if (current.tab === "settings") return settings(body);

    body.innerHTML = `
      <div class="t-bar">
        <label>Class <select id="cls"><option value="">Choose a class…</option>${allClassIds().map(id => `<option value="${id}" ${id === current.cls ? "selected" : ""}>${id}${counts[id] ? ` (${counts[id]} students)` : " (no work yet)"}</option>`).join("")}</select></label>
        <label id="bkWrap"></label>
        <span class="spacer" style="flex:1"></span>
        <button class="btn light no-print" id="refresh">↻ Refresh</button>
      </div>
      <div id="classBody"><div class="note">Choose a class to see your students’ work. Students appear here as soon as they finish their first part.</div></div>`;
    body.querySelector("#cls").onchange = e => { current.cls = e.target.value; current.booklet = null; loadClass(); };
    body.querySelector("#refresh").onclick = async () => { classesInfo = await call("GET", "/teacher/classes"); render(); };
    if (current.cls) loadClass();
  }

  async function loadClass() {
    const box = app.querySelector("#classBody");
    if (!current.cls) { render(); return; }
    box.innerHTML = `<p class="muted">Loading ${esc(current.cls)}…</p>`;
    const grade = parseInt(current.cls, 10);
    const g = catalog.grades.find(x => x.grade === grade) || { booklets: [] };
    if (!g.booklets.length) { box.innerHTML = `<div class="note">No revision booklets for Grade ${grade} yet.</div>`; return; }
    current.booklet = current.booklet || g.booklets[0].id;
    const wrap = app.querySelector("#bkWrap");
    wrap.innerHTML = `Booklet <select id="bk">${g.booklets.map(b => `<option value="${b.id}" ${b.id === current.booklet ? "selected" : ""}>${esc(b.subject)} · ${esc(b.term)}</option>`).join("")}</select>`;
    wrap.querySelector("#bk").onchange = e => { current.booklet = e.target.value; loadClass(); };
    try {
      const [data, bk] = await Promise.all([call("GET", "/teacher/results?class=" + encodeURIComponent(current.cls)), loadBooklet(current.booklet)]);
      current.data = data; current.bk = bk;
      classView(box);
    } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  const pct = (s, t) => t ? Math.round((s / t) * 100) : 100;
  const fmtDate = iso => iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const fmtTime = s => s >= 60 ? Math.round(s / 60) + " min" : s + " s";

  function classView(box) {
    const bk = current.bk, students = current.data.students;
    const rows = students.map(st => ({ st, b: st.booklets?.[bk.id]?.sections || {} }));
    const active = rows.filter(r => Object.keys(r.b).length);
    const done = active.reduce((n, r) => n + Object.keys(r.b).length, 0);
    const firstScores = active.flatMap(r => Object.values(r.b).map(s => s.first).filter(f => f && f.total));
    const avgFirst = firstScores.length ? Math.round(firstScores.reduce((n, f) => n + f.score / f.total, 0) / firstScores.length * 100) : 0;

    box.innerHTML = `
      <div class="kpis">
        <div class="kpi"><b>${active.length}</b><span>students with work</span></div>
        <div class="kpi"><b>${done}</b><span>parts completed</span></div>
        <div class="kpi"><b>${avgFirst}%</b><span>average first-try score</span></div>
        <div class="kpi"><b>${active.filter(r => bk.sections.every(s => r.b[s.id])).length}</b><span>finished the whole booklet</span></div>
      </div>
      <div class="tabs">
        <button data-v="overview" class="${current.tab === "overview" ? "on" : ""}">Students</button>
        <button data-v="reteach" class="${current.tab === "reteach" ? "on" : ""}">Questions to reteach</button>
        <button data-v="writing" class="${current.tab === "writing" ? "on" : ""}">Writing</button>
      </div>
      <div id="view"></div>`;
    box.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { current.tab = b.dataset.v; classView(box); });
    const view = box.querySelector("#view");
    if (!students.length) { view.innerHTML = `<div class="note">No work from ${esc(current.cls)} yet.</div>`; return; }
    if (current.tab === "reteach") return reteach(view, rows);
    if (current.tab === "writing") return writingView(view, rows);

    view.innerHTML = `
      <div class="t-bar no-print"><button class="btn light" id="csv">⬇ Download CSV</button><button class="btn light" id="print">🖨️ Print</button>
      <span class="muted" style="font-size:14px">Cells show best score (first-try correct). Click a name for full details.</span></div>
      <div class="tbl-wrap"><table class="res">
        <thead><tr><th>Student</th>${bk.sections.map(s => `<th title="${esc(s.title)}">${s.icon}<br>${esc(s.title.split(":")[0])}</th>`).join("")}<th>Stars</th><th>Last active</th></tr></thead>
        <tbody>${rows.map(({ st, b }) => {
          const stars = bk.sections.reduce((n, s) => n + (b[s.id]?.best?.stars || 0), 0);
          return `<tr><td><button class="link" data-st="${esc(st.key)}">${esc(st.name)}</button></td>
            ${bk.sections.map(s => {
              const r = b[s.id];
              if (!r) return `<td><span class="cell c-none">—</span></td>`;
              const best = r.best;
              const label = best.total ? `${pct(best.score, best.total)}%` : "✔";
              return `<td><span class="cell c-${best.stars}" title="Best ${best.score}/${best.total} · ${r.attempts} attempt(s) · first try ${r.first?.score ?? "?"}/${r.first?.total ?? "?"}">${label}</span>${r.attempts > 1 ? `<small class="muted"> ×${r.attempts}</small>` : ""}</td>`;
            }).join("")}
            <td>${"⭐".repeat(Math.min(stars, 3))}<small class="muted"> ${stars}/${bk.sections.length * 3}</small></td>
            <td><small>${esc(fmtDate(st.updatedAt))}</small></td></tr>`;
        }).join("")}</tbody></table></div>`;
    view.querySelectorAll("[data-st]").forEach(b => b.onclick = () => studentDetail(students.find(s => s.key === b.dataset.st)));
    view.querySelector("#csv").onclick = () => exportCSV(rows);
    view.querySelector("#print").onclick = () => window.print();
  }

  function reteach(view, rows) {
    const stats = {};
    for (const { b } of rows) for (const s of Object.values(b)) for (const it of (s.first?.items || [])) {
      if (it.open) continue;
      const k = it.id; stats[k] = stats[k] || { ok: 0, n: 0, wrong: {} };
      stats[k].n++; if (it.ok) stats[k].ok++;
      else if (it.answer) stats[k].wrong[it.answer] = (stats[k].wrong[it.answer] || 0) + 1;
    }
    const list = Object.entries(stats).map(([id, s]) => ({ id, ...s, p: pct(s.ok, s.n), ...itemLabel(current.bk, id) })).sort((a, b) => a.p - b.p);
    if (!list.length) { view.innerHTML = `<div class="note">No answers yet.</div>`; return; }
    const missed = list.filter(x => x.p < 100);
    const shown = current.showAll ? list : missed;
    view.innerHTML = `<div class="note">Based on each student’s <b>first attempt</b> at each part. Lowest scores first, so you can see what to reteach.
      Showing ${current.showAll ? "all " + list.length + " questions" : missed.length + " question(s) that at least one student missed"}.
      <button class="link" id="toggleAll">${current.showAll ? "Show only missed" : "Show all questions"}</button></div>
      <div class="card">${shown.length ? "" : "<p>🎉 Nobody has missed a question yet.</p>"}${shown.map(x => {
        const common = Object.entries(x.wrong).sort((a, b) => b[1] - a[1])[0];
        const color = x.p >= 80 ? "var(--good)" : x.p >= 50 ? "var(--sun)" : "var(--bad)";
        return `<div class="bar-row"><div>${esc(x.text)}<small>${esc(x.section)} · ${esc(x.part)}${common ? ` · common wrong answer: “${esc(common[0])}” (${common[1]})` : ""}</small></div>
          <div class="b"><i style="width:${x.p}%;background:${color}"></i></div><b>${x.p}%</b></div>`;
      }).join("")}</div>`;
    view.querySelector("#toggleAll").onclick = () => { current.showAll = !current.showAll; reteach(view, rows); };
  }

  function writingView(view, rows) {
    const items = rows.map(({ st, b }) => {
      const parts = current.bk.sections.filter(sec => b[sec.id]?.latest?.writing)
        .map(sec => `<h3 style="margin:12px 0 6px">${sec.icon} ${esc(sec.title)}</h3><div class="writing">${esc(b[sec.id].latest.writing)}</div>`);
      return parts.length ? `<div class="card" style="margin-bottom:12px"><h2>${esc(st.name)}</h2>${parts.join("")}</div>` : "";
    }).join("");
    view.innerHTML = items || `<div class="note">No writing submitted yet.</div>`;
  }

  function studentDetail(st) {
    const bk = current.bk;
    const b = st.booklets?.[bk.id]?.sections || {};
    const others = current.data.students.filter(s => s.key !== st.key);
    const body = modal.querySelector(".modal-body");
    body.innerHTML = `
      <h1>${esc(st.name)} <small class="muted">· ${esc(current.cls)}</small></h1>
      <p class="muted">${esc(bk.title)} · last active ${esc(fmtDate(st.updatedAt))}</p>
      ${bk.sections.map(s => {
        const r = b[s.id];
        if (!r) return `<h2>${s.icon} ${esc(s.title)}</h2><p class="muted">Not started</p>`;
        const items = (r.first?.items || []).filter(i => !i.open);
        return `<h2>${s.icon} ${esc(s.title)}</h2>
          <p>${r.best.total ? `Best: <b>${r.best.score}/${r.best.total}</b> ${"⭐".repeat(r.best.stars)} · First try: ${r.first?.score ?? "?"}/${r.first?.total ?? "?"}` : "<b>Done</b> ✔"} · Attempts: ${r.attempts} · Time (latest): ${fmtTime(r.latest?.seconds || 0)}</p>
          ${r.latest?.writing ? `<div class="writing">${esc(r.latest.writing)}</div>` : ""}
          ${items.length ? `<details><summary>First attempt, question by question</summary><ul class="item-list">${items.map(i => {
            const l = itemLabel(bk, i.id);
            return `<li><span class="mk">${i.ok ? "✅" : "❌"}</span><span>${esc(l.text)}${!i.ok && i.answer ? `<br><span class="ans">Answered: ${esc(i.answer)}</span>` : ""}</span></li>`;
          }).join("")}</ul></details>` : ""}`;
      }).join("")}
      <hr style="margin:20px 0;border:none;border-top:1px solid var(--line)">
      <div class="row no-print">
        ${others.length ? `<label>Same student typed differently? Merge into <select id="mergeInto">${others.map(o => `<option value="${esc(o.key)}">${esc(o.name)}</option>`).join("")}</select></label> <button class="btn light" id="merge">Merge</button>` : ""}
        <span style="flex:1"></span><button class="btn red" id="del">Delete this student’s work</button>
      </div>`;
    modal.classList.remove("hidden");
    const mergeBtn = body.querySelector("#merge");
    if (mergeBtn) mergeBtn.onclick = async () => {
      const into = body.querySelector("#mergeInto").value;
      const target = others.find(o => o.key === into);
      if (!confirm(`Move all of “${st.name}” work into “${target.name}”?`)) return;
      await call("POST", "/teacher/merge", { class: current.cls, from: st.key, into });
      modal.classList.add("hidden"); loadClass();
    };
    body.querySelector("#del").onclick = async () => {
      if (!confirm(`Delete all work for “${st.name}”? This cannot be undone.`)) return;
      await call("DELETE", `/teacher/student?class=${encodeURIComponent(current.cls)}&student=${encodeURIComponent(st.key)}`);
      modal.classList.add("hidden"); loadClass();
    };
  }

  function exportCSV(rows) {
    const bk = current.bk;
    const head = ["Student", "Class", ...bk.sections.flatMap(s => [`${s.title} best`, `${s.title} first try`, `${s.title} attempts`]), "Total stars", "Last active"];
    const lines = [head];
    for (const { st, b } of rows) {
      const stars = bk.sections.reduce((n, s) => n + (b[s.id]?.best?.stars || 0), 0);
      lines.push([st.name, current.cls, ...bk.sections.flatMap(s => {
        const r = b[s.id];
        return r ? [`${r.best.score}/${r.best.total}`, `${r.first?.score ?? ""}/${r.first?.total ?? ""}`, r.attempts] : ["", "", ""];
      }), stars, st.updatedAt || ""]);
    }
    const csv = lines.map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `${current.cls}-${bk.id}-results.csv`;
    a.click();
  }

  function settings(body) {
    const grades = catalog.grades.map(g => g.grade);
    body.innerHTML = `<div class="card">
      <h2>Class sections</h2>
      <p class="muted">Students pick their class from this list. Separate sections with commas, for example: A, B, C. If a grade is left empty, students see ${esc(classesInfo.defaults.join(", "))}.</p>
      <form id="sf"><div class="sec-grid">${grades.map(g => `<label for="g${g}">Grade ${g}</label><input class="t-input" id="g${g}" data-g="${g}" value="${esc((classesInfo.sections[g] || []).join(", "))}" placeholder="${esc(classesInfo.defaults.join(", "))}">`).join("")}</div>
      <p><button class="btn" type="submit">Save</button> <span id="saved" class="muted"></span></p></form></div>`;
    body.querySelector("#sf").onsubmit = async e => {
      e.preventDefault();
      const sections = {};
      body.querySelectorAll("[data-g]").forEach(i => { const v = i.value.split(/[,\s]+/).filter(Boolean); if (v.length) sections[i.dataset.g] = v; });
      try { const r = await call("PUT", "/teacher/sections", { sections }); classesInfo.sections = r.sections; body.querySelector("#saved").textContent = "✔ Saved"; }
      catch (x) { body.querySelector("#saved").textContent = x.message; }
    };
  }

  token ? start() : login();
})();
