/* Routes:  #/village   #/world/1   #/world/1/<globe>   #/world/1/create   #/world/1/closing
   The invitation plays automatically on the first visit only; ↺ replays it at any time. */
(() => {
  const scene = document.getElementById("scene");
  const html = document.documentElement;
  const soundBtn = document.getElementById("soundBtn"), motionBtn = document.getElementById("motionBtn"), replayBtn = document.getElementById("replayBtn");
  const nudge = document.getElementById("soundNudge"), toast = document.getElementById("toast");
  let current = null;   // "village" | "world:1"

  /* ---------- Settings ---------- */
  const MKEY = "winter.reduceMotion";
  const prefersReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function applyMotion(on) {
    html.classList.toggle("reduce", on);
    html.classList.toggle("motion-ok", !on);
    motionBtn.setAttribute("aria-pressed", on);
    motionBtn.title = on ? "Motion reduced (tap for full animation)" : "Reduce motion";
    if (on) { Snow.stop(); Particles.clear(); } else Snow.start();
  }
  applyMotion(localStorage.getItem(MKEY) ? localStorage.getItem(MKEY) === "1" : prefersReduced);
  motionBtn.onclick = () => { const on = !html.classList.contains("reduce"); localStorage.setItem(MKEY, on ? "1" : "0"); applyMotion(on); say(on ? "Motion reduced." : "Full magic on!"); };

  function drawSound() { soundBtn.textContent = WinterAudio.enabled ? "🔊" : "🔇"; soundBtn.setAttribute("aria-pressed", WinterAudio.enabled); soundBtn.title = WinterAudio.enabled ? "Sound on (tap to mute)" : "Sound off (tap to turn on)"; }
  soundBtn.onclick = () => { WinterAudio.setEnabled(!WinterAudio.enabled); drawSound(); if (!WinterAudio.enabled) WinterAudio.stop(); };
  drawSound();
  // Browsers block sound until the first tap: invite one, gently
  function updateNudge() { nudge.classList.toggle("hidden", !(WinterAudio.enabled && !WinterAudio.unlocked)); }
  WinterAudio.on(() => updateNudge());
  nudge.onclick = () => { WinterAudio.unlock(); updateNudge(); };
  setTimeout(updateNudge, 1500);

  let toastTimer = 0;
  function say(text) { toast.textContent = text; toast.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 2600); }

  replayBtn.onclick = () => {
    if (Intro.playing) return;
    if (current !== "village") { location.hash = "#/village"; setTimeout(playIntro, 50); }
    else playIntro();
  };

  /* ---------- Scenes ---------- */
  async function showVillage({ doorsOn }) {
    await Village.load();
    World.stop?.();
    Village.render(scene, { doorsOn, open: g => go(`world/${g}`) });
    current = "village";
    document.title = "The Wonderful World of What If…? · TMS Winter Imagination Project";
  }

  async function playIntro() {
    if (current !== "village") await showVillage({ doorsOn: false });
    scene.classList.add("dreaming");
    scene.querySelector(".doors")?.classList.remove("doors-on");
    scene.querySelector(".village-title")?.classList.remove("show");
    Particles.clearMotes();
    Intro.play(({ skipped }) => {
      scene.classList.remove("dreaming");
      setTimeout(() => Village.reveal(skipped), skipped ? 0 : 900);
      setTimeout(() => document.querySelector(".door")?.focus({ preventScroll: true }), 1800);
    });
  }

  async function showWorld(grade, sub) {
    await Village.load();
    const w = Village.data.worlds.find(x => x.grade === grade);
    if (!w || w.status !== "open") return go("village");
    const d = await World.load(grade, w.data);
    if (current !== "world:" + grade) {
      Particles.clearMotes();
      World.render(scene, d, go);
      current = "world:" + grade;
      document.title = `${d.name} · The Wonderful World of What If…?`;
    }
    World.show(sub);
  }

  function go(path) { location.hash = "#/" + path; }

  async function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (Intro.playing && parts[0] !== "village" && parts[0]) Intro.skip();
    if (parts[0] === "world" && parts[1]) return showWorld(+parts[1], parts[2] || "");
    // village (default)
    const fromWorld = current && current.startsWith("world");
    if (current !== "village") await showVillage({ doorsOn: true });
    if (fromWorld) { Village.reveal(true); return; }
  }

  addEventListener("hashchange", route);

  /* ---------- Start ---------- */
  (async () => {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (parts[0] === "world") return route();
    if (!Intro.seen()) { await showVillage({ doorsOn: false }); playIntro(); }
    else { await showVillage({ doorsOn: true }); }
    if (!location.hash) history.replaceState(null, "", "#/village");
  })();
})();
