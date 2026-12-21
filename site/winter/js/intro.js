/* The shared opening cinematic.
   envelope floats in → glows → seal breaks (tap, or automatically) → flap opens → parchment rises and unrolls
   → narrated text appears line by line → 5-second countdown (only after narration) → the letter burns into embers
   → village comes into focus and the nine doors light up. */
const Intro = (() => {
  const $ = id => document.getElementById(id);
  const root = $("intro"), env = $("envelope"), hint = $("introHint"), letter = $("letter"), paper = letter.querySelector(".letter-paper"),
        textBox = $("letterText"), burnCv = $("burnFx"), countdown = $("countdown"), skipBtn = $("skipBtn"), sealBtn = $("sealBtn");
  let run = 0, data = null, onFinish = null, playing = false;

  class Abort extends Error {}
  const wait = (ms, my) => new Promise((res, rej) => setTimeout(() => (my === run ? res() : rej(new Abort())), ms));
  const check = my => { if (my !== run) throw new Abort(); };

  async function load() {
    if (!data) data = await (await fetch("data/invitation.json")).json();
    return data;
  }

  function reset() {
    root.classList.remove("hidden", "fading");
    env.className = "envelope";
    env.style.cssText = "";
    letter.className = "letter"; letter.style.cssText = "";
    paper.className = "letter-paper"; paper.style.cssText = "";
    countdown.textContent = ""; countdown.className = "countdown";
    hint.classList.remove("show");
    const g = burnCv.getContext("2d"); g.clearRect(0, 0, burnCv.width, burnCv.height);
    textBox.innerHTML = `<div class="letter-scroll">${data.lines.map(l =>
      `<p class="ln ${l.style || ""}" data-id="${l.id}">${l.text.split(/(\s+)/).map(w => /^\s+$/.test(w) ? w : `<span class="w">${esc(w)}</span>`).join("")}</p>`).join("")}</div>`;
  }
  const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* Wait for a tap on the seal, or continue by itself after a few seconds */
  function sealTap(my, ms) {
    return new Promise((res, rej) => {
      let done = false;
      const go = () => { if (done) return; done = true; sealBtn.onclick = null; clearTimeout(timer); my === run ? res() : rej(new Abort()); };
      sealBtn.onclick = go;
      env.onclick = go;
      const timer = setTimeout(go, ms);
    });
  }

  function keepLatestVisible() {
    const sc = textBox.querySelector(".letter-scroll");
    const on = [...sc.querySelectorAll(".ln.on")].pop();
    if (!on) return;
    const over = on.offsetTop + on.offsetHeight - textBox.clientHeight;
    sc.style.transition = "transform .6s";
    sc.style.transform = over > 0 ? `translateY(${-over - 4}px)` : "";
  }

  async function sequence(my) {
    const reduced = Motion.reduced;
    const A = WinterAudio, fx = A.sfx;
    // 1-2: village already behind, blurred; snow is falling
    await wait(reduced ? 200 : 700, my);

    // 3: envelope floats toward the centre
    if (reduced) { env.style.transform = "translate(-50%,-50%)"; }
    else { env.classList.add("float-in"); fx.whoosh(0.15); }
    await wait(reduced ? 300 : 3200, my);
    env.classList.remove("float-in"); env.style.transform = "translate(-50%,-50%)";
    if (!reduced) env.classList.add("bob");

    // 4: the envelope glows; invite a tap on the seal
    env.classList.add("glow"); fx.chime(660, 3, 0.05);
    hint.classList.add("show");
    await sealTap(my, 6500);
    hint.classList.remove("show");

    // 5: the wax seal breaks
    const sr = sealBtn.getBoundingClientRect();
    if (!reduced) { env.classList.add("cracking"); await wait(650, my); }
    fx.crack();
    env.classList.add("cracked");
    Particles.burst(sr.left + sr.width / 2, sr.top + sr.height / 2, 34);
    await wait(reduced ? 200 : 450, my);

    // 6: the envelope opens and releases the parchment
    env.classList.add("open"); fx.rustle(0.8, 0.1); fx.chime(990, 4, 0.05);
    await wait(reduced ? 200 : 900, my);

    // 7: the parchment rises and unfolds
    env.classList.remove("bob");
    if (reduced) { letter.classList.add("shown"); letter.style.opacity = "1"; }
    else {
      letter.classList.add("rise"); paper.classList.add("unroll");
      fx.rustle(1.3, 0.14);
      setTimeout(() => my === run && env.classList.add("away"), 500);
    }
    await wait(reduced ? 250 : 1550, my);
    letter.classList.remove("rise"); letter.classList.add("shown"); letter.style.opacity = "1";
    env.style.opacity = "0";

    // 8: text appears line by line while the narrator reads it
    for (const line of data.lines) {
      check(my);
      const p = textBox.querySelector(`[data-id="${line.id}"]`);
      const words = [...p.querySelectorAll(".w")];
      const res = await A.say(line.id, {
        text: line.say || line.text,
        onStart: dur => {
          if (my !== run) return;
          p.classList.add("on"); keepLatestVisible();
          if (reduced) { words.forEach(w => w.classList.add("on")); return; }
          const step = (dur * 1000 * 0.86) / Math.max(1, words.length);
          words.forEach((w, i) => setTimeout(() => my === run && w.classList.add("on"), i * step));
        }
      });
      check(my);
      words.forEach(w => w.classList.add("on"));
      await wait(line.style === "whatif" ? 650 : 280, my);
    }

    // 9: countdown starts only after the narration has finished
    await wait(600, my);
    for (let n = 5; n >= 1; n--) {
      countdown.textContent = n; countdown.classList.remove("tick"); void countdown.offsetWidth; countdown.classList.add("tick");
      fx.tick();
      if (n === 2 && !reduced) letter.style.filter = "drop-shadow(0 0 18px rgba(255,150,60,.55))";
      await wait(1000, my);
    }
    countdown.textContent = "";

    // 10-12: the letter burns magically and turns into golden embers
    fx.burn(true);
    await burnAway(paper, burnCv, { duration: reduced ? 1200 : 3400 });
    check(my);
    fx.burn(false);
    const lr = letter.getBoundingClientRect();
    if (!reduced) for (let i = 0; i < 90; i++) Particles.ember(lr.left + Math.random() * lr.width, lr.top + Math.random() * lr.height, Math.random() < 0.4);
    letter.style.transition = "opacity .8s"; letter.style.opacity = "0";
    await wait(reduced ? 200 : 900, my);
    finish(false);
  }

  function finish(skipped) {
    if (!playing) return;
    playing = false;
    run++;                                  // cancels any pending steps
    WinterAudio.stop(); WinterAudio.sfx.burn(false);
    sealBtn.onclick = env.onclick = null;
    root.classList.add("fading");
    setTimeout(() => root.classList.add("hidden"), skipped ? 200 : 1200);
    localStorage.setItem("winter.introSeen", "1");
    onFinish && onFinish({ skipped });
  }

  skipBtn.addEventListener("click", () => finish(true));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && playing) finish(true); });

  return {
    get playing() { return playing; },
    async play(done) {
      await load();
      onFinish = done; playing = true;
      const my = ++run;
      reset();
      try { await sequence(my); }
      catch (e) { if (!(e instanceof Abort)) { console.error(e); finish(true); } }
    },
    skip() { finish(true); },
    seen() { return localStorage.getItem("winter.introSeen") === "1"; }
  };
})();
