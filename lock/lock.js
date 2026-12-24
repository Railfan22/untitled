"use strict";
// One cover of the lock screen (../lock-screen.js): the picture, and a line
// at the bottom that comes up when somebody touches the mouse or the keys.
(async function () {
  const $ = q => document.querySelector(q), line = $("#say"), form = $("form"), box = $("input"), picture = $("#picture");
  const state = (await LXCover.state()) || {};
  const hint = state.pin ? "Type the PIN, then press Enter" : "Click, then touch the fingerprint button";

  // Until you choose a picture: frost, drawn once so it costs the show nothing.
  function ice() {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let out = `<defs><linearGradient id="g" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#071a33"/><stop offset=".55" stop-color="#1c5f8f"/><stop offset="1" stop-color="#a9dcf0"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/>`;
    const flake = (x, y, r, o) => {
      let d = "";
      for (let a = 0; a < 6; a++) {
        const c = Math.cos(a * Math.PI / 3 + r), s = Math.sin(a * Math.PI / 3 + r), p = (u, v) => `${(x + (u * c - v * s) * r).toFixed(1)} ${(y + (u * s + v * c) * r).toFixed(1)}`;
        d += `M${p(0, 0)}L${p(1, 0)}`;
        for (const [at, len] of [[.4, .26], [.62, .22], [.82, .13]]) d += `M${p(at + len * .7, len)}L${p(at, 0)}L${p(at + len * .7, -len)}`;
      }
      out += `<path d="${d}" fill="none" stroke="#fff" stroke-width="${Math.max(1, r / 34).toFixed(1)}" stroke-linecap="round" opacity="${o}"/>`;
    };
    for (let i = 0; i < 170; i++) out += `<circle cx="${(rnd() * 1600).toFixed(0)}" cy="${(rnd() * 1000).toFixed(0)}" r="${(1 + rnd() * 3).toFixed(1)}" fill="#fff" opacity="${(.2 + rnd() * .5).toFixed(2)}"/>`;
    for (let i = 0; i < 26; i++) flake(rnd() * 1600, rnd() * 1000, 14 + rnd() * 34, (.25 + rnd() * .4).toFixed(2));
    flake(800, 470, 230, .92); flake(330, 270, 105, .6); flake(1290, 700, 125, .6); flake(1230, 210, 70, .5); flake(390, 780, 80, .5);
    $("#ice").innerHTML = out;
  }
  if (state.picture) {
    picture.onload = () => { picture.hidden = false; };
    picture.onerror = ice;
    picture.src = state.picture.url;
  } else ice();

  let sleep = 0;
  function wake(text) {
    line.textContent = text || hint;
    document.body.classList.add("awake");
    clearTimeout(sleep);
    sleep = setTimeout(() => { if (!box.value) { document.body.classList.remove("awake"); form.hidden = true; } }, 6000);
  }
  async function open(pin) {
    const answer = await LXCover.open(pin);
    if (!answer?.ok && answer?.message) wake(answer.message);
    box.value = "";
  }
  function want() {
    wake();
    if (!state.pin) return open();
    form.hidden = false; box.focus();
  }
  window.addEventListener("pointermove", e => { if (e.movementX || e.movementY) wake(document.body.classList.contains("awake") ? line.textContent : ""); });
  window.addEventListener("pointerdown", e => { if (e.target !== box) { e.preventDefault(); want(); } });
  window.addEventListener("keydown", e => { if (e.repeat) return; if (!state.pin) { e.preventDefault(); want(); } else if (form.hidden) want(); else wake(); });
  window.addEventListener("contextmenu", e => e.preventDefault());
  form.addEventListener("submit", e => { e.preventDefault(); open(box.value); });
  wake();
})();
