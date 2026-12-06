/* Exercise engine: runs one section of a booklet, part by part, item by item.
   Every item gets: read-aloud, instant feedback, one retry with a hint, then the answer is shown.
   Score = items correct on the first try. */

const SPK_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';

const U = {
  esc: s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
  h(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; },
  spk(text, cls = "") { return `<button class="spk ${cls}" type="button" data-say="${U.esc(text)}" aria-label="Listen">${SPK_SVG}</button>`; },
  shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  shuffleNotSame(a) {
    if (a.length < 2) return a.slice();
    let s; let n = 0;
    do { s = U.shuffle(a); n++; } while (s.every((x, i) => x === a[i]) && n < 20);
    return s;
  },
  norm: w => String(w).toLowerCase().replace(/[^a-z']/g, ""),
  pick: a => a[Math.floor(Math.random() * a.length)],
  img: f => "img/" + f
};

const PRAISE = ["Great job!", "Well done!", "You got it!", "Super!", "Excellent!", "Yes, that's right!", "Fantastic!", "Brilliant!"];
const RETRY = ["Not quite. Try again!", "Almost! Try again.", "Oops! Have another go."];

/* ---------- Feedback bar ---------- */
const Feedback = (() => {
  let el;
  function ensure() {
    if (el) return el;
    el = U.h(`<div class="feedback" role="status" aria-live="polite"><div class="msg"><span class="emo"></span><span class="t"></span></div><div class="act"></div></div>`);
    document.body.appendChild(el);
    return el;
  }
  return {
    show(kind, text, { say, button, emoji } = {}) {
      ensure();
      el.className = "feedback show " + kind;
      el.querySelector(".emo").textContent = emoji || (kind === "good" ? "🌟" : kind === "bad" ? "🤔" : "👉");
      el.querySelector(".t").textContent = text;
      const act = el.querySelector(".act");
      act.innerHTML = "";
      if (button) act.appendChild(button);
      if (say !== false) Speech.speak(say || text);
    },
    hide() { if (el) el.className = "feedback"; }
  };
})();

/* ---------- Section runner ---------- */
class SectionRunner {
  constructor(root, booklet, section, { onFinish, onExit }) {
    this.root = root;
    this.booklet = booklet;
    this.section = section;
    this.onFinish = onFinish;
    this.onExit = onExit;
    this.records = [];
    this.writes = [];   // typed answers from "write" items
    this.writing = { path: null, opening: "", facts: [], closing: "" };
    this.partIdx = 0;
    this.itemIdx = 0;
    this.started = Date.now();
    Speech.setAutoplay(!(booklet.grade >= 4)); // Grades 1-3 read automatically; 4-9 only on tap
    this.renderShell();
    this.startPart();
  }

  renderShell() {
    this.root.innerHTML = "";
    this.shell = U.h(`
      <div>
        <div class="act-head">
          <button class="pill no-print" data-exit type="button" aria-label="Back to map">✖</button>
          <div class="progress"><div></div></div>
          <span class="pill" style="border:none">${this.section.icon || ""}</span>
        </div>
        <div class="stage"></div>
      </div>`);
    this.root.appendChild(this.shell);
    this.stage = this.shell.querySelector(".stage");
    this.shell.querySelector("[data-exit]").onclick = () => { Speech.stop(); Feedback.hide(); this.onExit(); };
  }

  get part() { return this.section.parts[this.partIdx]; }

  partItems(part) {
    const items = part.items || [];
    return items.filter(it => !it.path || it.path === this.writing.path);
  }

  setProgress() {
    const parts = this.section.parts.length;
    const items = this.partItems(this.part);
    const frac = items.length && PER_ITEM.has(this.part.type) ? this.itemIdx / items.length : 0;
    this.shell.querySelector(".progress > div").style.width = Math.round(((this.partIdx + frac) / parts) * 100) + "%";
  }

  startPart() {
    this.itemIdx = 0;
    this.renderStep();
  }

  renderStep() {
    Feedback.hide();
    Speech.stop();
    this.clearNextBar();
    this.setProgress();
    const part = this.part;
    const head = U.h(`<div>
        <div class="part-title">${U.esc(part.title || "")}</div>
      </div>`);
    this.stage.innerHTML = "";
    this.stage.appendChild(head);
    if (part.remember && this.itemIdx === 0) {
      const lines = part.remember.lines.map(l => `<p>${U.esc(l)}</p>`).join("");
      const say = [part.remember.title, ...part.remember.lines].join(" ");
      this.stage.appendChild(U.h(`<div class="remember"><h3>${U.spk(say, "sm")} 💡 Remember: ${U.esc(part.remember.title)}</h3>${lines}</div>`));
    }
    if (part.instruction) {
      this.stage.appendChild(U.h(`<div class="instr say-line">${U.spk(part.instruction, "sm")}<span class="txt">${U.esc(part.instruction)}</span></div>`));
    }
    const box = U.h(`<div class="qbox"></div>`);
    this.stage.appendChild(box);
    const fn = TYPES[part.type];
    if (!fn) { box.textContent = "Unknown exercise type: " + part.type; this.showNext(); return; }
    const items = this.partItems(part);
    fn.call(this, box, part, PER_ITEM.has(part.type) ? items[this.itemIdx] : null, this.itemIdx);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* Move on */
  next() {
    Feedback.hide();
    Speech.stop();
    this.clearNextBar();
    const part = this.part;
    if (PER_ITEM.has(part.type) && this.itemIdx < this.partItems(part).length - 1) {
      this.itemIdx++;
      this.renderStep();
      return;
    }
    if (this.partIdx < this.section.parts.length - 1) {
      this.partIdx++;
      this.startPart();
      return;
    }
    this.finish();
  }

  nextButton(label = "Next ▶") {
    const b = U.h(`<button class="btn green" type="button">${label}</button>`);
    b.onclick = () => this.next();
    return b;
  }

  showNext(label) {
    // a plain next bar (no feedback)
    this.clearNextBar();
    const bar = U.h(`<div class="next-bar"></div>`);
    bar.appendChild(this.nextButton(label));
    document.body.appendChild(bar);
    this._bar = bar;
  }
  clearNextBar() { if (this._bar) { this._bar.remove(); this._bar = null; } }

  record(id, ok, extra = {}) {
    this.records.push({ id, ok: !!ok, ...extra });
  }

  /* Controller for one scored item (possibly multi-step). */
  item(id, { hint } = {}) {
    const self = this;
    let wrong = 0, stepWrong = 0, done = false, firstWrong;
    return {
      get done() { return done; },
      /* ok: boolean. opts: { final, reveal, revealText, goodSay, hint, onContinue, answer } */
      check(ok, opts = {}) {
        if (done) return "done";
        const final = opts.final !== false;
        if (ok) {
          stepWrong = 0;
          Sfx.good();
          if (!final) {
            Feedback.show("good", U.pick(["Yes!", "Good!", "Right!"]), { say: opts.goodSay || undefined });
            setTimeout(() => opts.onContinue && opts.onContinue(), 700);
            return "continue";
          }
          done = true;
          const p = U.pick(PRAISE);
          self.record(id, wrong === 0, { tries: wrong + 1, answer: wrong === 0 ? opts.answer : firstWrong });
          Feedback.show("good", p, { say: [p, opts.goodSay].filter(Boolean), button: self.nextButton(), emoji: wrong === 0 ? "🌟" : "👍" });
          return "correct";
        }
        if (wrong === 0) firstWrong = opts.answer;
        wrong++; stepWrong++;
        Sfx.bad();
        if (stepWrong === 1) {
          const h = opts.hint || hint;
          const r = U.pick(RETRY);
          Feedback.show("bad", h ? r + " " + h : r, { say: [r, h].filter(Boolean) });
          return "retry";
        }
        // second miss on this step: show the answer
        stepWrong = 0;
        opts.reveal && opts.reveal();
        const msg = opts.revealText || "Here is the right answer.";
        if (!final) {
          Feedback.show("info", msg, { emoji: "👀" });
          setTimeout(() => opts.onContinue && opts.onContinue(), 1600);
          return "continue";
        }
        done = true;
        self.record(id, false, { tries: wrong, answer: firstWrong });
        Feedback.show("info", msg, { button: self.nextButton(), emoji: "👀" });
        return "reveal";
      },
      open(answer, msg) {
        if (done) return;
        done = true;
        Sfx.good();
        self.record(id, true, { tries: 1, answer, open: true });
        const text = msg || U.pick(["Lovely!", "Great choice!", "Nice!"]);
        Feedback.show("good", text, { say: msg ? false : undefined, button: self.nextButton(), emoji: msg ? "📨" : "😊" });
      }
    };
  }

  finish() {
    Feedback.hide();
    this.clearNextBar();
    const scored = this.records.filter(r => !r.open);
    const total = scored.length;
    const score = scored.filter(r => r.ok).length;
    const pct = total ? score / total : 1;
    const stars = pct >= 0.9 ? 3 : pct >= 0.6 ? 2 : 1;
    const body = [this.writing.opening, ...this.writing.facts, this.writing.closing].filter(Boolean).join(" ");
    const para = body ? (this.writing.title ? this.writing.title + ": " : "") + body : "";
    const typed = this.writes.map(w => `Q: ${w.q}\nA: ${w.a}`).join("\n\n");
    const writing = [para, typed].filter(Boolean).join("\n\n") || undefined;
    this.onFinish({
      bookletId: this.booklet.id,
      sectionId: this.section.id,
      score, total, stars,
      seconds: Math.round((Date.now() - this.started) / 1000),
      items: this.records,
      writing,
      at: new Date().toISOString()
    });
  }

  saveWrite(slot, text) {
    if (!slot || !text) return;
    if (slot === "facts") this.writing.facts.push(text);
    else this.writing[slot] = text;
  }

  destroy() { Speech.stop(); Feedback.hide(); this.clearNextBar(); }
}

/* Types that show one item per screen */
const PER_ITEM = new Set(["write", "pickPicture", "picSelect", "mcq", "inline", "fill", "tapWords", "nounKind", "nounVerb", "builder", "frame"]);

/* What to say after a tapWords item (must match tools/make-audio.py) */
function tapSay(targets, label, any) {
  if (any || targets.length === 1) {
    const t = any ? targets.join(" ") : targets[0];
    return { good: `${t} is the ${label}.`, reveal: `The ${label} is: ${t}` };
  }
  const list = targets.join(" and ");
  return { good: `${list} are the ${label}s.`, reveal: `The ${label}s are: ${list}` };
}

/* Turn plain text into tappable word buttons */
function tapWordsHTML(text) {
  return text.split(/\s+/).map((w, i) => `<button type="button" class="tapw" data-i="${i}" data-w="${U.esc(U.norm(w))}">${U.esc(w)}</button>`).join(" ");
}

/* ---------- Exercise types ---------- */
const TYPES = {

  /* Tap each picture to hear it. Continue once all were heard. */
  flashcards(box, part) {
    const seen = new Set();
    box.innerHTML = `<div class="pics">${part.items.map((it, i) => `
      <button type="button" class="pic" data-i="${i}"><img src="${U.img(it.img)}" alt="${U.esc(it.word)}"><span>${U.esc(it.label || it.word)}</span></button>`).join("")}</div>
      <p class="muted center" style="margin-top:14px">Tap all the pictures to go on.</p>`;
    box.querySelectorAll(".pic").forEach(b => b.onclick = () => {
      const it = part.items[+b.dataset.i];
      Sfx.tap();
      Speech.speak(it.say || it.word, { manual: true });
      b.classList.add("seen", "pop");
      setTimeout(() => b.classList.remove("pop"), 400);
      seen.add(b.dataset.i);
      if (seen.size === part.items.length) this.showNext();
    });
  },

  /* Hear a clue, tap the matching picture */
  pickPicture(box, part, it, idx) {
    if (!part._order) part._order = U.shuffle(part.choices);
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint });
    box.innerHTML = `
      <div class="say-line q">${U.spk(it.q)}<span class="txt">${U.esc(it.q)}</span></div>
      <div class="pics">${part._order.map(c => `
        <button type="button" class="pic" data-w="${U.esc(c.word)}"><img src="${U.img(c.img)}" alt="${U.esc(c.word)}"><span>${U.esc(c.word)}</span></button>`).join("")}</div>`;
    Speech.speak(it.q);
    box.querySelectorAll(".pic").forEach(b => b.onclick = () => {
      if (ctl.done) return;
      const ok = b.dataset.w === it.answer;
      b.classList.add(ok ? "good" : "bad");
      if (!ok) setTimeout(() => b.classList.remove("bad"), 900);
      ctl.check(ok, {
        goodSay: `It is a ${it.answer}.`,
        reveal: () => box.querySelector(`.pic[data-w="${it.answer}"]`).classList.add("reveal"),
        revealText: `This one is the ${it.answer}.`,
        answer: b.dataset.w
      });
    });
  },

  /* Open writing: the student types; the teacher reads it on the dashboard (not auto-marked) */
  write(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`);
    const min = it.minWords || 3;
    box.innerHTML = `
      ${it.img ? `<img class="q-img" src="${U.img(it.img)}" alt="">` : ""}
      <div class="say-line q">${U.spk(it.prompt)}<span class="txt">${U.esc(it.prompt)}</span></div>
      ${it.hint ? `<p class="muted say-line" style="font-size:17px">${U.spk(it.hint, "sm")}<span class="txt">💡 ${U.esc(it.hint)}</span></p>` : ""}
      <textarea class="write-box" rows="${it.lines || 4}" maxlength="1500" placeholder="Type your answer here…" spellcheck="true"></textarea>
      <div class="row" style="justify-content:space-between;margin-top:8px">
        <span class="muted wc" style="font-size:15px">0 words</span>
        <button class="btn green" type="button" data-send disabled>Done ✔</button>
      </div>
      <div class="model hidden"></div>`;
    Speech.speak(it.prompt);
    const ta = box.querySelector("textarea"), send = box.querySelector("[data-send]"), wc = box.querySelector(".wc");
    const words = () => (ta.value.trim().match(/\S+/g) || []).length;
    ta.addEventListener("input", () => { const n = words(); wc.textContent = n + (n === 1 ? " word" : " words"); send.disabled = n < min; });
    send.onclick = () => {
      if (ctl.done) return;
      const text = ta.value.trim().replace(/\s+\n/g, "\n");
      ta.readOnly = true; send.classList.add("hidden");
      this.writes.push({ q: it.prompt, a: text });
      if (it.model) {
        const m = box.querySelector(".model");
        m.classList.remove("hidden");
        m.innerHTML = `<div class="remember" style="margin-top:14px"><h3>${U.spk(it.model, "sm")} 📝 Compare with an example answer</h3><p>${U.esc(it.model)}</p></div>`;
      }
      ctl.open(text.slice(0, 300), "Saved! Your teacher will read it.");
      setTimeout(() => (box.querySelector(".model:not(.hidden)") || ta).scrollIntoView({ behavior: "smooth", block: "center" }), 300);
    };
  },

  /* Tap all the pictures that match (e.g. words with the sh sound) */
  picSelect(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint || part.hint });
    box.innerHTML = `<div class="say-line q">${U.spk(it.q)}<span class="txt">${U.esc(it.q)}</span></div>
      <div class="pics">${it.choices.map(c => `<button type="button" class="pic" data-w="${U.esc(c.word)}"><img src="${U.img(c.img)}" alt="picture"></button>`).join("")}</div>
      <p class="muted center" style="margin-top:12px">Tap ${it.answers.length} pictures.</p>`;
    Speech.speak(it.q);
    const pics = [...box.querySelectorAll(".pic")];
    const sel = new Set();
    pics.forEach(b => b.onclick = () => {
      if (ctl.done) return;
      const w = b.dataset.w;
      Speech.speak(w);
      if (sel.has(w)) { sel.delete(w); b.classList.remove("seen"); return; }
      sel.add(w); b.classList.add("seen"); Sfx.tap();
      if (sel.size === it.answers.length) {
        const ok = it.answers.every(a => sel.has(a));
        pics.forEach(p => sel.has(p.dataset.w) && p.classList.add(it.answers.includes(p.dataset.w) ? "good" : "bad"));
        const res = ctl.check(ok, {
          goodSay: "The answers are: " + it.answers.join(", "),
          reveal: () => pics.forEach(p => it.answers.includes(p.dataset.w) && p.classList.add("reveal")),
          revealText: "The answers are: " + it.answers.join(", "),
          answer: [...sel].join(" | ")
        });
        if (res === "retry") setTimeout(() => { sel.clear(); pics.forEach(p => p.classList.remove("seen", "good", "bad")); }, 1100);
      }
    });
  },

  /* Multiple choice: single, multi ("answers" + "need") or open (any answer) */
  mcq(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint });
    const multi = Array.isArray(it.answers);
    const learn = it.learn ? `<div class="learn-box"><img src="${U.img(it.learn.img)}" alt=""><div>
        <div class="lw">${U.esc(it.learn.word)}</div>
        <div class="say-line">${U.spk(it.learn.meaning, "sm")}<span class="txt">${U.esc(it.learn.meaning)}</span></div></div></div>` : "";
    const img = it.img ? `<img class="q-img" src="${U.img(it.img)}" alt="">` : "";
    box.innerHTML = `${learn}${img}
      <div class="say-line q">${U.spk(it.q)}<span class="txt">${U.esc(it.q)}</span></div>
      <div class="options">${it.options.map((o, i) => `
        <div class="opt" role="button" tabindex="0" data-i="${i}"><span class="lt">${U.esc(o)}</span>${U.spk(o, "sm")}</div>`).join("")}</div>`;
    Speech.speak([it.learn ? it.learn.meaning : "", it.q].filter(Boolean));
    const opts = [...box.querySelectorAll(".opt")];
    const sel = new Set();
    const fill = o => it.q.includes("___") ? it.q.replace("___", o) : o;
    const sentence = o => it.sentence ? it.sentence.replace("___", o) : fill(o);   // text saved into the child's paragraph

    opts.forEach(o => {
      const act = e => {
        if (e.target.closest(".spk")) return;
        if (ctl.done) return;
        const i = +o.dataset.i;
        Sfx.tap();
        if (it.open) {
          o.classList.add("good");
          const ans = fill(it.options[i]);
          this.saveWrite(it.write || part.write, sentence(it.options[i]));
          Speech.speak(ans);
          setTimeout(() => ctl.open(ans), 300);
          return;
        }
        if (!multi) {
          const ok = it.accept ? it.accept.includes(i) : i === it.answer;
          o.classList.add(ok ? "good" : "bad");
          if (!ok) setTimeout(() => o.classList.remove("bad"), 900);
          const res1 = ctl.check(ok, {
            goodSay: it.q.includes("___") ? fill(it.options[ok ? i : it.answer]) : "",
            reveal: () => opts[it.answer].classList.add("reveal"),
            revealText: "The answer is: " + it.options[it.answer],
            answer: it.options[i]
          });
          if (res1 === "correct" || res1 === "reveal") this.saveWrite(it.write || part.write, sentence(it.options[ok ? i : it.answer]));
          return;
        }
        // multi-select
        if (sel.has(i)) { sel.delete(i); o.classList.remove("sel"); return; }
        sel.add(i); o.classList.add("sel");
        if (sel.size === it.need) {
          const ok = it.answers.every(a => sel.has(a));
          const picked = [...sel];
          picked.forEach(j => opts[j].classList.add(it.answers.includes(j) ? "good" : "bad"));
          const res = ctl.check(ok, {
            reveal: () => it.answers.forEach(a => opts[a].classList.add("reveal")),
            revealText: "The answers are: " + it.answers.map(a => it.options[a]).join(" — "),
            answer: picked.map(j => it.options[j]).join(" | ")
          });
          if (res === "retry") setTimeout(() => { sel.clear(); opts.forEach(x => x.classList.remove("sel", "good", "bad")); }, 1100);
        }
      };
      o.addEventListener("click", act);
      o.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(e); } });
    });
  },

  /* Sentence with an inline choice: "The little {kitten|cub*} will..." */
  inline(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint });
    const m = it.text.match(/\{([^}]*)\}/);
    const choices = m[1].split("|");
    const correct = choices.find(c => c.endsWith("*")).replace("*", "");
    const words = choices.map(c => c.replace("*", ""));
    const [before, after] = it.text.split(m[0]);
    const full = before + correct + after;
    const sayQ = it.say || it.text;
    box.innerHTML = `${it.img ? `<img class="q-img" src="${U.img(it.img)}" alt="">` : ""}
      <div class="say-line">${U.spk(sayQ)}<div class="txt sentence">${U.esc(before)}<span class="choice-inline">${words.map(w => `<button type="button" data-w="${U.esc(w)}">${U.esc(w)}</button>`).join("")}</span>${U.esc(after)}</div></div>`;
    Speech.speak(sayQ);
    const btns = [...box.querySelectorAll(".choice-inline button")];
    btns.forEach(b => b.onclick = () => {
      if (ctl.done) return;
      const ok = b.dataset.w === correct;
      b.classList.add(ok ? "good" : "bad");
      if (!ok) setTimeout(() => b.classList.remove("bad"), 900);
      ctl.check(ok, {
        goodSay: full,
        reveal: () => btns.find(x => x.dataset.w === correct).classList.add("reveal"),
        revealText: full,
        answer: b.dataset.w
      });
    });
  },

  /* Fill the gap from a word bank */
  fill(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint });
    const [before, after] = it.text.split("___");
    if (!part._bank) part._bank = part.keepOrder ? part.bank.slice() : U.shuffle(part.bank);  // keepOrder: show the word box as printed
    box.innerHTML = `
      <div class="say-line">${U.spk(it.text)}<div class="txt sentence">${U.esc(before)}<span class="gap">&nbsp;</span>${U.esc(after)}</div></div>
      <div class="bank">${part._bank.map(w => `<button type="button" class="tile" data-w="${U.esc(w)}">${U.esc(w)}</button>`).join("")}</div>`;
    Speech.speak(it.text);
    const gap = box.querySelector(".gap");
    box.querySelectorAll(".tile").forEach(t => t.onclick = () => {
      if (ctl.done) return;
      const w = t.dataset.w;
      gap.textContent = w;
      const ok = w === it.answer;
      gap.className = "gap " + (ok ? "good" : "bad");
      const res = ctl.check(ok, {
        goodSay: before + it.answer + after,
        reveal: () => { gap.textContent = it.answer; gap.className = "gap good"; },
        revealText: before + it.answer + after,
        answer: w
      });
      if (res === "retry") setTimeout(() => { if (!ctl.done) { gap.innerHTML = "&nbsp;"; gap.className = "gap"; } }, 1000);
    });
  },

  /* Tap the target word(s) in a sentence */
  tapWords(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`, { hint: it.hint || part.hint });
    box.innerHTML = `<div class="say-line">${U.spk(it.text)}<div class="txt sentence">${tapWordsHTML(it.text)}</div></div>`;
    Speech.speak(it.text);
    const label = part.word || "action word";
    const targets = it.targets.map(U.norm);
    const need = it.any ? 1 : targets.length;          // "any": tapping one word of a name is enough
    const what = tapSay(it.targets, label, it.any);
    const found = new Set();
    const btns = [...box.querySelectorAll(".tapw")];
    btns.forEach(b => b.onclick = () => {
      if (ctl.done || found.has(b.dataset.w)) return;
      const ok = targets.includes(b.dataset.w);
      b.classList.add(ok ? "good" : "bad");
      if (!ok) setTimeout(() => b.classList.remove("bad"), 900);
      if (ok) { found.add(b.dataset.w); if (found.size < need) { Sfx.tap(); return; } }
      ctl.check(ok, {
        goodSay: what.good,
        reveal: () => btns.filter(x => targets.includes(x.dataset.w)).forEach(x => x.classList.add("reveal")),
        revealText: what.reveal,
        answer: b.textContent
      });
    });
  },

  /* Step 1: tap the noun. Step 2: what does it name? */
  nounKind(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`);
    box.innerHTML = `<div class="say-line">${U.spk(it.text)}<div class="txt sentence">${tapWordsHTML(it.text)}</div></div>
      <div class="kinds hidden" style="margin-top:14px">
        <div class="say-line q">${U.spk("It names ...", "sm")}<span class="txt">It names ...</span></div>
        <div class="options">${part.kinds.map(k => `<div class="opt" role="button" tabindex="0" data-k="${U.esc(k)}"><span class="lt">${U.esc(k)}</span></div>`).join("")}</div>
      </div>`;
    Speech.speak([it.text, "Tap the naming word."]);
    const btns = [...box.querySelectorAll(".tapw")];
    const kinds = box.querySelector(".kinds");
    let step = 1;
    const noun = U.norm(it.noun);
    const toStep2 = () => {
      step = 2;
      btns.forEach(b => { b.classList.remove("good", "bad", "reveal"); if (b.dataset.w === noun) b.classList.add("noun"); });
      kinds.classList.remove("hidden");
      Speech.speak([it.noun, "It names ..."]);
    };
    btns.forEach(b => b.onclick = () => {
      if (step !== 1 || ctl.done) return;
      const ok = b.dataset.w === noun;
      b.classList.add(ok ? "good" : "bad");
      if (!ok) setTimeout(() => b.classList.remove("bad"), 900);
      ctl.check(ok, {
        final: false,
        hint: "A naming word names a person, an animal, a place, or a thing.",
        reveal: () => btns.find(x => x.dataset.w === noun).classList.add("reveal"),
        revealText: `The naming word is ${it.noun}.`,
        onContinue: toStep2
      });
    });
    const opts = [...kinds.querySelectorAll(".opt")];
    opts.forEach(o => o.onclick = () => {
      if (step !== 2 || ctl.done) return;
      const ok = o.dataset.k === it.kind;
      o.classList.add(ok ? "good" : "bad");
      if (!ok) setTimeout(() => o.classList.remove("bad"), 900);
      ctl.check(ok, {
        hint: `Is ${it.noun} a person, an animal, a place, or a thing?`,
        goodSay: `${it.noun} names ${it.kind}.`,
        reveal: () => opts.find(x => x.dataset.k === it.kind).classList.add("reveal"),
        revealText: `${it.noun} names ${it.kind}.`,
        answer: o.dataset.k
      });
    });
  },

  /* Step 1: tap the noun (blue). Step 2: tap the verb (red). */
  nounVerb(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`);
    box.innerHTML = `<div class="say-line">${U.spk(it.text)}<div class="txt sentence">${tapWordsHTML(it.text)}</div></div>
      <div class="legend"><span style="border-color:#2563eb;background:#dbeafe">noun = naming word</span><span style="border-color:var(--red);background:#fde2e2">verb = action word</span></div>
      <p class="q step-label" style="margin-top:12px">Tap the noun.</p>`;
    Speech.speak([it.text, "Tap the noun."]);
    const btns = [...box.querySelectorAll(".tapw")];
    const label = box.querySelector(".step-label");
    const noun = U.norm(it.noun), verb = U.norm(it.verb);
    let step = 1;
    const toStep2 = () => {
      step = 2;
      btns.forEach(b => { b.classList.remove("good", "bad", "reveal"); if (b.dataset.w === noun) b.classList.add("noun"); });
      label.textContent = "Now tap the verb.";
      Speech.speak("Now tap the verb.");
    };
    btns.forEach(b => b.onclick = () => {
      if (ctl.done) return;
      if (step === 1) {
        const ok = b.dataset.w === noun;
        b.classList.add(ok ? "good" : "bad");
        if (!ok) setTimeout(() => b.classList.remove("bad"), 900);
        ctl.check(ok, {
          final: false, hint: "The noun names a person, an animal, a place, or a thing.",
          reveal: () => btns.find(x => x.dataset.w === noun).classList.add("reveal"),
          revealText: `The noun is ${it.noun}.`, onContinue: toStep2
        });
      } else {
        if (b.dataset.w === noun) return;
        const ok = b.dataset.w === verb;
        if (ok) b.classList.add("verb"); else { b.classList.add("bad"); setTimeout(() => b.classList.remove("bad"), 900); }
        ctl.check(ok, {
          hint: "The verb tells what it does.",
          goodSay: `${it.noun} is the noun. ${it.verb} is the verb.`,
          reveal: () => btns.find(x => x.dataset.w === verb).classList.add("verb"),
          revealText: `${it.noun} is the noun. ${it.verb} is the verb.`
        });
      }
    });
  },

  /* Sentence builder: tap tiles in order. Optional follow-up: tap the nouns. */
  builder(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`);
    const tiles = U.shuffleNotSame(it.tiles.map((t, i) => ({ t, i })));
    box.innerHTML = `
      <div class="build-line" aria-label="Your sentence"></div>
      <div class="bank">${tiles.map((x, k) => `<button type="button" class="tile" data-k="${k}">${U.esc(x.t)}</button>`).join("")}</div>
      <p class="q step-label hidden" style="margin-top:14px"></p>`;
    Speech.speak(part.instruction || "Build the sentence.");
    const line = box.querySelector(".build-line");
    const bankBtns = [...box.querySelectorAll(".bank .tile")];
    const label = box.querySelector(".step-label");
    let placed = []; // indexes into tiles
    let phase = "build";

    const redraw = () => {
      line.innerHTML = placed.map((k, pos) => `<button type="button" class="tile" data-pos="${pos}">${U.esc(tiles[k].t)}</button>`).join("");
      bankBtns.forEach(b => b.classList.toggle("used", placed.includes(+b.dataset.k)));
      line.querySelectorAll(".tile").forEach(b => b.onclick = () => {
        if (phase !== "build" || ctl.done) return;
        placed.splice(+b.dataset.pos, 1); Sfx.tap(); redraw();
      });
    };
    const sentence = () => placed.map(k => tiles[k].t).join(" ");
    const saveWriting = s => this.saveWrite(part.write, s);
    const startNouns = () => {
      phase = "nouns";
      line.classList.remove("bad");
      line.innerHTML = tapWordsHTML(it.answer);
      label.textContent = `Now tap the ${it.nouns.length} naming words (nouns).`;
      label.classList.remove("hidden");
      Speech.speak(label.textContent);
      const want = it.nouns.map(U.norm);
      const got = new Set();
      line.querySelectorAll(".tapw").forEach(b => b.onclick = () => {
        if (ctl.done || got.has(b.dataset.i)) return;
        const ok = want.includes(b.dataset.w);
        if (ok) {
          b.classList.add("noun"); got.add(b.dataset.i); Sfx.tap(); Speech.speak(b.textContent);
          if (got.size === want.length) ctl.check(true, { goodSay: "The nouns are " + it.nouns.join(", ") + ".", answer: it.answer });
        } else {
          b.classList.add("bad"); setTimeout(() => b.classList.remove("bad"), 900);
          ctl.check(false, {
            hint: "A noun names a person, an animal, a place, or a thing.",
            reveal: () => line.querySelectorAll(".tapw").forEach(x => want.includes(x.dataset.w) && x.classList.add("noun")),
            revealText: "The nouns are " + it.nouns.join(", ") + ".",
            answer: it.answer
          });
        }
      });
    };
    const afterBuilt = () => {
      saveWriting(it.answer);
      if (it.nouns) startNouns();
    };
    // correct order of tile indexes (safe with repeated words like "the")
    const correctOrder = () => {
      const used = new Set();
      return it.tiles.map(t => { const j = tiles.findIndex((x, n) => x.t === t && !used.has(n)); used.add(j); return j; });
    };

    bankBtns.forEach(b => b.onclick = () => {
      if (phase !== "build" || ctl.done) return;
      const k = +b.dataset.k;
      if (placed.includes(k)) return;
      placed.push(k); Sfx.tap(); Speech.speak(tiles[k].t); redraw();
      if (placed.length === tiles.length) {
        const s = sentence();
        const ok = s === it.answer;
        line.classList.add(ok ? "good" : "bad");
        const res = ctl.check(ok, {
          final: !it.nouns,
          hint: "Which word starts with a capital letter? Which word has the period?",
          goodSay: it.answer,
          reveal: () => { placed = correctOrder(); redraw(); line.classList.remove("bad"); line.classList.add("good"); },
          revealText: it.answer,
          answer: s,
          onContinue: afterBuilt
        });
        if (res === "correct" || res === "reveal") saveWriting(it.answer);
        if (res === "retry") setTimeout(() => { placed = []; line.classList.remove("bad"); redraw(); }, 1100);
      }
    });
  },

  /* Choose words to finish a sentence frame (open answer) */
  frame(box, part, it, idx) {
    const ctl = this.item(`${part.id}#${idx}`);
    const picks = it.frame.map(f => Array.isArray(f) ? null : f);
    box.innerHTML = `<div class="sentence frame-line"></div><div class="choosers"></div>`;
    const lineEl = box.querySelector(".frame-line");
    const ch = box.querySelector(".choosers");
    const draw = () => {
      lineEl.innerHTML = it.frame.map((f, i) => Array.isArray(f) ? `<span class="gap ${picks[i] ? "good" : ""}">${picks[i] ? U.esc(picks[i]) : "&nbsp;"}</span>` : U.esc(f)).join(" ");
    };
    it.frame.forEach((f, i) => {
      if (!Array.isArray(f)) return;
      const row = U.h(`<div class="bank">${f.map(w => `<button type="button" class="tile" data-w="${U.esc(w)}">${U.esc(w)}</button>`).join("")}</div>`);
      row.querySelectorAll(".tile").forEach(t => t.onclick = () => {
        if (ctl.done) return;
        row.querySelectorAll(".tile").forEach(x => x.classList.remove("sel"));
        t.classList.add("sel"); picks[i] = t.dataset.w; Sfx.tap(); draw();
        if (picks.every(Boolean)) {
          const s = picks.join(" ");
          Speech.speak(s);
          setTimeout(() => ctl.open(s), 900);
        } else Speech.speak(t.dataset.w);
      });
      ch.appendChild(row);
    });
    draw();
    Speech.speak(part.instruction);
  },

  /* Put events in order: tap cards to fill the slots */
  order(box, part) {
    const id = part.id;
    const ctl = this.item(id, { hint: part.hint });
    const cards = U.shuffleNotSame(part.items);
    let slots = part.items.map(() => null);
    box.innerHTML = `<div class="slots"></div><div class="cards"></div>`;
    const slotsEl = box.querySelector(".slots");
    const cardsEl = box.querySelector(".cards");
    let locked = new Set();
    const draw = (marks = {}) => {
      slotsEl.innerHTML = slots.map((c, i) => `<button type="button" class="slot ${c ? "filled" : ""} ${marks[i] || ""}" data-i="${i}"><span class="lab">${U.esc(part.labels[i])}</span><span>${c ? U.esc(c) : ""}</span></button>`).join("");
      cardsEl.innerHTML = cards.filter(c => !slots.includes(c)).map(c => `<div class="opt" role="button" data-c="${U.esc(c)}"><span class="lt">${U.esc(c)}</span>${U.spk(c, "sm")}</div>`).join("");
      slotsEl.querySelectorAll(".slot").forEach(s => s.onclick = () => {
        const i = +s.dataset.i;
        if (ctl.done || !slots[i] || locked.has(i)) return;
        slots[i] = null; Sfx.tap(); draw();
      });
      cardsEl.querySelectorAll(".opt").forEach(o => o.onclick = e => {
        if (e.target.closest(".spk") || ctl.done) return;
        const c = o.dataset.c;
        const free = slots.indexOf(null);
        if (free < 0) return;
        slots[free] = c; Sfx.tap(); Speech.speak(c); draw();
        if (!slots.includes(null)) evaluate();
      });
    };
    const evaluate = () => {
      const marks = {};
      let ok = true;
      slots.forEach((c, i) => { const r = c === part.items[i]; marks[i] = r ? "good" : "bad"; if (!r) ok = false; });
      draw(marks);
      const res = ctl.check(ok, {
        goodSay: part.items.map((c, i) => part.labels[i] + ", " + c).join(" "),
        reveal: () => { slots = part.items.slice(); draw(Object.fromEntries(slots.map((_, i) => [i, "good"]))); },
        revealText: "Here is the right order.",
        answer: slots.join(" | ")
      });
      if (res === "retry") setTimeout(() => {
        slots = slots.map((c, i) => { if (c === part.items[i]) { locked.add(i); return c; } return null; });
        draw(Object.fromEntries([...locked].map(i => [i, "good"])));
      }, 1300);
    };
    draw();
  },

  /* Sort words into bins: tap a word, then tap a bin */
  sort(box, part) {
    const words = U.shuffle(part.items);
    const placed = {};
    const tries = {};
    let selected = null;
    const f = (tpl, w, b) => tpl.replace("{w}", w).replace("{bin}", b);
    const goodT = part.goodSay || "{w} is a {bin}.", badT = part.badSay || "Is {w} a {bin}? Try again!";
    const low = b => part.keepCase ? b : b.toLowerCase();
    box.innerHTML = `${part.img ? `<img class="q-img" src="${U.img(part.img)}" alt="">` : ""}<div class="bank"></div><div class="bins">${part.bins.map(b => `
      <div role="button" tabindex="0" class="bin" data-b="${U.esc(b)}"><h4>${U.esc(b)} ${U.spk(b, "sm")}</h4><div class="in"></div></div>`).join("")}</div>`;
    const bank = box.querySelector(".bank");
    const binEls = [...box.querySelectorAll(".bin")];
    const draw = () => {
      bank.innerHTML = words.filter(w => !placed[w.w]).map(w => `<button type="button" class="tile ${selected === w.w ? "sel" : ""}" data-w="${U.esc(w.w)}">${U.esc(w.w)}</button>`).join("");
      binEls.forEach(b => {
        b.querySelector(".in").innerHTML = words.filter(w => placed[w.w] === b.dataset.b).map(w => `<span>${U.esc(w.w)}</span>`).join("");
        b.classList.toggle("target", !!selected);
      });
      bank.querySelectorAll(".tile").forEach(t => t.onclick = () => {
        selected = t.dataset.w; Sfx.tap(); Speech.speak(selected); Feedback.hide(); draw();
      });
    };
    binEls.forEach(b => b.onclick = e => {
      if (e.target.closest(".spk")) return;
      if (!selected) { Speech.speak("First tap a word."); return; }
      const w = words.find(x => x.w === selected);
      const ok = w.bin === b.dataset.b;
      tries[w.w] = (tries[w.w] || 0) + 1;
      if (ok) {
        placed[w.w] = w.bin;
        this.record(`${part.id}#${w.w}`, tries[w.w] === 1, { tries: tries[w.w] });
        Sfx.good();
        Feedback.show("good", `${w.w}: ${w.bin}`, { say: f(goodT, w.w, low(w.bin)) });
      } else if (tries[w.w] === 1) {
        Sfx.bad();
        b.classList.add("flash-bad"); setTimeout(() => b.classList.remove("flash-bad"), 500);
        Feedback.show("bad", f(badT, w.w, low(b.dataset.b)));
        return;
      } else {
        placed[w.w] = w.bin;
        this.record(`${part.id}#${w.w}`, false, { tries: tries[w.w] });
        Sfx.bad();
        Feedback.show("info", f(goodT, w.w, low(w.bin)), { emoji: "👀" });
      }
      selected = null;
      draw();
      if (Object.keys(placed).length === words.length) {
        setTimeout(() => { const pr = U.pick(PRAISE); Feedback.show("good", "All sorted! " + pr, { say: ["All sorted!", pr], button: this.nextButton() }); }, 900);
      }
    });
    draw();
    Speech.speak(part.instruction);
  },

  /* Read-along story */
  story(box, part) {
    box.innerHTML = `
      <div class="genre">
        <div class="say-line">${U.spk("Genre study. " + part.genre, "sm")}<span class="txt"><b>GENRE STUDY</b><br>${U.esc(part.genre)}</span></div>
        <div class="say-line">${U.spk("Before you read. " + part.think, "sm")}<span class="txt"><b>BEFORE YOU READ</b><br>${U.esc(part.think)}</span></div>
      </div>
      <div class="story-tools no-print">
        <button class="btn" type="button" data-play>▶ Read to me</button>
        <button class="btn light" type="button" data-stop>⏹ Stop</button>
      </div>
      <h2 class="center">${U.esc(part.title)}</h2>
      <div class="story">${part.paragraphs.map((p, i) => `
        ${p.img ? `<img class="story-img" src="${U.img(p.img)}" alt="">` : ""}
        <div class="story-p" data-i="${i}"><button class="spk sm" type="button" data-para="${i}" aria-label="Listen">${SPK_SVG}</button><div class="txt">${Speech.wrap(p.text)}</div></div>`).join("")}</div>`;
    const paras = [...box.querySelectorAll(".story-p")];
    let playing = false;
    const readFrom = async i => {
      playing = true;
      for (let k = i; k < paras.length && playing; k++) {
        paras.forEach(p => p.classList.remove("reading"));
        paras[k].classList.add("reading");
        paras[k].scrollIntoView({ behavior: "smooth", block: "center" });
        const finished = await Speech.speakEl(paras[k].querySelector(".txt"), paras[k].querySelector(".spk"), true);
        if (!finished) break;
        await new Promise(r => setTimeout(r, 250));
      }
      paras.forEach(p => p.classList.remove("reading"));
      playing = false;
    };
    box.querySelector("[data-play]").onclick = () => readFrom(0);
    box.querySelector("[data-stop]").onclick = () => { playing = false; Speech.stop(); paras.forEach(p => p.classList.remove("reading")); };
    box.querySelectorAll("[data-para]").forEach(b => b.onclick = () => {
      playing = false;
      const p = paras[+b.dataset.para];
      paras.forEach(x => x.classList.remove("reading"));
      p.classList.add("reading");
      Speech.speakEl(p.querySelector(".txt"), b, true).then(() => p.classList.remove("reading"));
    });
    box.querySelectorAll(".story .w").forEach(w => w.onclick = () => {
      playing = false;
      Speech.speak(w.textContent.replace(/[“”".,!?]/g, ""), { words: [w], manual: true });
      w.classList.add("hl");
    });
    this.showNext("I finished the story ✔");
  },

  /* Fact cards to listen to */
  factcards(box, part) {
    box.innerHTML = `<div class="grid2">${part.cards.map(c => `
      <div class="fact-card"><h3><img src="${U.img(c.img)}" alt="">${U.esc(c.title)} ${U.spk(c.title + ". " + c.facts.join(" "), "sm")}</h3>
      <ul>${c.facts.map(f => `<li class="say-line">${U.spk(f, "sm")}<span class="txt">${U.esc(f)}</span></li>`).join("")}</ul></div>`).join("")}</div>`;
    this.showNext();
  },

  /* Pick a path (used by the writing section) */
  choosePath(box, part) {
    box.innerHTML = `<div class="pics" style="grid-template-columns:1fr 1fr">${part.options.map(o => `
      <button type="button" class="pic" data-id="${o.id}"><img src="${U.img(o.img)}" alt=""><span>${U.esc(o.label)}</span></button>`).join("")}</div>`;
    box.querySelectorAll(".pic").forEach(b => b.onclick = () => {
      box.querySelectorAll(".pic").forEach(x => x.classList.remove("good"));
      b.classList.add("good");
      const o = part.options.find(x => x.id === b.dataset.id);
      this.writing.path = o.id;
      this.writing.facts = [];
      Sfx.good();
      Speech.speak(`You chose the ${o.label}.`);
      this.showNext();
    });
  },

  /* Show the child's paragraph + self-check */
  paragraph(box, part) {
    const w = this.writing;
    const sentences = [w.opening, ...w.facts, w.closing].filter(Boolean);
    const text = sentences.join(" ");
    box.innerHTML = `${w.title ? `<h2 class="say-line">${U.spk(w.title, "sm")}<span class="txt">${U.esc(w.title)}</span></h2>` : ""}
      ${text ? `<div class="say-line">${U.spk(text)}<div class="txt para">${Speech.wrap(text)}</div></div>` : ""}
      <h3 style="margin-top:18px">Check your writing</h3>
      ${part.checklist.map((c, i) => `<button type="button" class="check-item" data-i="${i}"><span class="box"></span><span>${U.esc(c)}</span></button>`).join("")}
      <div class="row no-print" style="margin-top:16px"><button class="btn light" type="button" data-print>🖨️ Print my writing</button></div>`;
    const ticks = new Set();
    box.querySelectorAll(".check-item").forEach(b => b.onclick = () => {
      const i = b.dataset.i;
      if (ticks.has(i)) { ticks.delete(i); b.classList.remove("on"); b.querySelector(".box").textContent = ""; }
      else { ticks.add(i); b.classList.add("on"); b.querySelector(".box").textContent = "✔"; Sfx.tap(); Speech.speak(part.checklist[i]); }
      if (ticks.size === part.checklist.length) this.showNext("Finish ✔");
    });
    box.querySelector("[data-print]").onclick = () => window.print();
    const el = box.querySelector(".para");
    if (el) setTimeout(() => Speech.speakEl(el, box.querySelector(".spk")), 400);
  }
};
