/* Talks to the Netlify Function at /api. Results that fail to send are queued
   on the device and re-sent automatically later. */
const Api = (() => {
  const QKEY = "tms.queue";

  async function req(method, path, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const r = await fetch("/api" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await r.json(); } catch (e) { /* empty */ }
    if (!r.ok) {
      const err = new Error((data && data.error) || ("Request failed (" + r.status + ")"));
      err.status = r.status;
      throw err;
    }
    return data;
  }

  function queue() { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch (e) { return []; } }
  function setQueue(q) { localStorage.setItem(QKEY, JSON.stringify(q)); }

  async function sendResult(result) {
    try {
      await req("POST", "/results", result);
      flush();
      return true;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 404 && e.status !== 429) return false; // bad data: don't retry
      const q = queue(); q.push(result); setQueue(q.slice(-200));
      return false;
    }
  }

  let flushing = false;
  async function flush() {
    if (flushing) return;
    const q = queue(); if (!q.length) return;
    flushing = true;
    const left = [];
    for (const item of q) {
      try { await req("POST", "/results", item); }
      catch (e) { if (!e.status || e.status >= 500 || e.status === 404 || e.status === 429) left.push(item); }
    }
    setQueue(left);
    flushing = false;
  }
  window.addEventListener("online", flush);
  setTimeout(flush, 3000);

  return { req, sendResult, flush, pending: () => queue().length };
})();
