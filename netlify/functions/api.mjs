// TMS Revision Quest API (Netlify Functions v2 + Netlify Blobs)
//
// Public (students, no login):
//   GET  /api/sections               -> class sections per grade
//   POST /api/results                -> save a finished part (grade, section, name, scores, answers)
// Teachers (Authorization: Bearer <token>):
//   POST   /api/teacher/login        { password } -> { token }
//   GET    /api/teacher/classes      -> classes that have results, with student counts
//   GET    /api/teacher/results?class=1A
//   PUT    /api/teacher/sections     { sections: { "1": ["A","B"], ... } }
//   POST   /api/teacher/merge        { class, from, into }   (fix typed-name duplicates)
//   DELETE /api/teacher/student?class=1A&student=<key>
//   DELETE /api/teacher/class?class=1A
//
// Environment variables (Netlify > Site configuration > Environment variables):
//   TEACHER_PASSWORD  (required) shared staff password
//   SESSION_SECRET    (optional) extra secret for signing teacher sessions

import crypto from "node:crypto";
import { openStore } from "../lib/store.mjs";

const DEFAULT_SECTIONS = ["A", "B", "C", "D"];
const MAX_BODY = 96 * 1024;
const SESSION_HOURS = 12;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
const fail = (status, error) => json({ error }, status);

/* ---------- helpers ---------- */
const slug = s => String(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const cleanName = s => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
const classId = (grade, section) => `${grade}${String(section).toUpperCase()}`;
const validSection = s => /^[A-Za-z0-9]{1,4}$/.test(String(s || ""));

function secret() {
  return (process.env.SESSION_SECRET || "") + "|" + (process.env.TEACHER_PASSWORD || "");
}
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  if (!token || !process.env.TEACHER_PASSWORD) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expect = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function readBody(req) {
  const text = await req.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error("Too large"), { status: 413 });
  try { return JSON.parse(text || "{}"); } catch { throw Object.assign(new Error("Bad JSON"), { status: 400 }); }
}

async function getSections(store) {
  return (await store.getJSON("config/sections")) || {};
}

/* Merge one finished attempt into a student's record */
function mergeAttempt(rec, r) {
  rec.sections = rec.sections || {};
  const s = rec.sections[r.sectionId] || { attempts: 0, history: [] };
  const summary = { at: r.at, score: r.score, total: r.total, stars: r.stars, seconds: r.seconds };
  s.attempts += 1;
  s.latest = { ...summary, items: r.items, writing: r.writing };
  const better = !s.best || r.stars > s.best.stars || (r.stars === s.best.stars && r.score > s.best.score);
  if (better) s.best = { ...summary, items: r.items, writing: r.writing };
  s.first = s.first || { ...summary, items: r.items };
  s.history = [...(s.history || []), summary].slice(-15);
  rec.sections[r.sectionId] = s;
  return rec;
}

function sanitizeResult(b) {
  const grade = Number(b.grade);
  if (!(grade >= 1 && grade <= 12)) throw Object.assign(new Error("Bad grade"), { status: 400 });
  if (!validSection(b.section)) throw Object.assign(new Error("Bad section"), { status: 400 });
  const name = cleanName(b.name);
  if (name.length < 2) throw Object.assign(new Error("Name required"), { status: 400 });
  const bookletId = String(b.bookletId || "").slice(0, 60);
  const sectionId = String(b.sectionId || "").slice(0, 60);
  if (!/^[\w-]+$/.test(bookletId) || !/^[\w-]+$/.test(sectionId)) throw Object.assign(new Error("Bad ids"), { status: 400 });
  const int = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
  const items = Array.isArray(b.items) ? b.items.slice(0, 300).map(i => ({
    id: String(i.id || "").slice(0, 80),
    ok: !!i.ok,
    tries: int(i.tries, 99),
    ...(i.open ? { open: true } : {}),
    ...(i.answer != null ? { answer: String(i.answer).slice(0, 300) } : {})
  })) : [];
  return {
    grade, section: String(b.section).toUpperCase(), name,
    bookletId, sectionId,
    score: int(b.score, 1000), total: int(b.total, 1000), stars: int(b.stars, 3),
    seconds: int(b.seconds, 60 * 60 * 6),
    items,
    writing: b.writing ? String(b.writing).slice(0, 12000) : undefined,
    at: new Date().toISOString()
  };
}

/* ---------- handler ---------- */
export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/(\.netlify\/functions\/api|api)/, "") || "/";
  const method = req.method;
  let store;
  try { store = await openStore(); } catch (e) { return fail(500, "Storage is not available: " + e.message); }

  try {
    /* ----- public ----- */
    if (method === "GET" && path === "/sections") {
      return json({ sections: await getSections(store), defaults: DEFAULT_SECTIONS });
    }

    if (method === "POST" && path === "/results") {
      const r = sanitizeResult(await readBody(req));
      const cfg = await getSections(store);
      const allowed = (cfg[r.grade] && cfg[r.grade].length ? cfg[r.grade] : DEFAULT_SECTIONS).map(s => s.toUpperCase());
      if (!allowed.includes(r.section)) return fail(400, "Unknown class section");
      const cls = classId(r.grade, r.section);
      const key = `results/${cls}/${slug(r.name)}`;
      const rec = (await store.getJSON(key)) || { name: r.name, grade: r.grade, section: r.section, booklets: {} };
      // keep the neatest spelling (the one with more capital letters, e.g. "Omar Ali" over "omar ali")
      const caps = x => (String(x).match(/\p{Lu}/gu) || []).length;
      if (caps(r.name) >= caps(rec.name)) rec.name = r.name;
      rec.booklets = rec.booklets || {};
      rec.booklets[r.bookletId] = mergeAttempt(rec.booklets[r.bookletId] || {}, r);
      rec.updatedAt = r.at;
      await store.setJSON(key, rec);
      return json({ ok: true });
    }

    /* ----- teacher ----- */
    if (method === "POST" && path === "/teacher/login") {
      if (!process.env.TEACHER_PASSWORD) return fail(500, "TEACHER_PASSWORD is not set on the server.");
      const { password } = await readBody(req);
      await new Promise(r => setTimeout(r, 400)); // slow down guessing
      if (!password || !safeEqual(password, process.env.TEACHER_PASSWORD)) return fail(401, "Wrong password");
      return json({ token: sign({ role: "teacher", exp: Date.now() + SESSION_HOURS * 3600e3 }) });
    }

    if (path.startsWith("/teacher/")) {
      const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!verify(token)) return fail(401, "Please sign in again");

      if (method === "GET" && path === "/teacher/classes") {
        const keys = await store.list("results/");
        const classes = {};
        for (const k of keys) {
          const cls = k.split("/")[1];
          classes[cls] = (classes[cls] || 0) + 1;
        }
        return json({ classes: Object.entries(classes).map(([id, students]) => ({ id, students })).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })), sections: await getSections(store), defaults: DEFAULT_SECTIONS });
      }

      if (method === "GET" && path === "/teacher/results") {
        const cls = String(url.searchParams.get("class") || "");
        if (!/^\w{2,6}$/.test(cls)) return fail(400, "Bad class");
        const keys = await store.list(`results/${cls}/`);
        const students = await Promise.all(keys.map(async k => ({ key: k.split("/")[2], ...(await store.getJSON(k)) })));
        students.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        return json({ class: cls, students });
      }

      if (method === "PUT" && path === "/teacher/sections") {
        const { sections } = await readBody(req);
        const clean = {};
        for (const [g, list] of Object.entries(sections || {})) {
          const grade = Number(g);
          if (!(grade >= 1 && grade <= 12) || !Array.isArray(list)) continue;
          clean[grade] = [...new Set(list.map(s => String(s).trim().toUpperCase()).filter(validSection))].slice(0, 20);
        }
        await store.setJSON("config/sections", clean);
        return json({ ok: true, sections: clean });
      }

      if (method === "POST" && path === "/teacher/merge") {
        const { class: cls, from, into } = await readBody(req);
        if (!/^\w{2,6}$/.test(cls || "") || !from || !into || from === into) return fail(400, "Bad request");
        const a = await store.getJSON(`results/${cls}/${from}`);
        const b = await store.getJSON(`results/${cls}/${into}`);
        if (!a || !b) return fail(404, "Student not found");
        for (const [bid, bk] of Object.entries(a.booklets || {})) {
          b.booklets[bid] = b.booklets[bid] || { sections: {} };
          for (const [sid, s] of Object.entries(bk.sections || {})) {
            const t = b.booklets[bid].sections[sid];
            if (!t) { b.booklets[bid].sections[sid] = s; continue; }
            t.attempts += s.attempts;
            t.history = [...(t.history || []), ...(s.history || [])].sort((x, y) => (x.at || "").localeCompare(y.at || "")).slice(-15);
            if (s.best && (!t.best || s.best.stars > t.best.stars || (s.best.stars === t.best.stars && s.best.score > t.best.score))) t.best = s.best;
            if (s.latest && (!t.latest || (s.latest.at || "") > (t.latest.at || ""))) t.latest = s.latest;
            if (s.first && (!t.first || (s.first.at || "") < (t.first.at || ""))) t.first = s.first;
          }
        }
        await store.setJSON(`results/${cls}/${into}`, b);
        await store.delete(`results/${cls}/${from}`);
        return json({ ok: true });
      }

      if (method === "DELETE" && path === "/teacher/student") {
        const cls = url.searchParams.get("class"), key = url.searchParams.get("student");
        if (!/^\w{2,6}$/.test(cls || "") || !key) return fail(400, "Bad request");
        await store.delete(`results/${cls}/${key}`);
        return json({ ok: true });
      }

      if (method === "DELETE" && path === "/teacher/class") {
        const cls = url.searchParams.get("class");
        if (!/^\w{2,6}$/.test(cls || "")) return fail(400, "Bad request");
        const keys = await store.list(`results/${cls}/`);
        await Promise.all(keys.map(k => store.delete(k)));
        return json({ ok: true, deleted: keys.length });
      }
    }

    return fail(404, "Not found");
  } catch (e) {
    return fail(e.status || 500, e.status ? e.message : "Server error");
  }
};

export const config = { path: "/api/*" };
