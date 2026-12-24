"use strict";

/*
 * A picture of the stage with each cue, to check it still looks right.
 *
 *   photo / photo cue 5     the visualiser as it is now, onto the live cue (or cue 5)
 *   photos                  the Cue Photos window: the live and next cue, and every other
 *   photos auto on / off    take one a moment after each cue finishes, if it has none
 *
 * A photo from your phone can be put on a cue too, with "Choose a picture".
 * cue.photo is a small JPEG (about 20 KB), saved in the show.
 */
(function () {
  if (window.LXCuePhotos) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => (window.log?.(m, t), true);
  const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const WIDTH = 480, AUTO = "lx-cue-photos-auto";
  const label = cue => window.formatCueNumber(cue.number);
  let auto = false; try { auto = localStorage.getItem(AUTO) === "1"; } catch (_) {}
  let body = null, asked = 0;
  const waiting = new Map(); // request -> { cue, quiet }

  function put(cue, photo) {
    if (!S().cues?.includes(cue)) return false;
    if (photo) cue.photo = photo; else delete cue.photo;
    draw(true);
    window.dispatchEvent(new CustomEvent("lx-cue-photo", { detail: { cue } }));
    return true;
  }

  // Asks the visualiser for a small picture (js/visualizer/main.js answers).
  function take(cue, quiet = false) {
    if (!cue) return say("Go to a cue first, or say which: photo cue 5", "warn");
    const viz = window.visualizerWindow;
    if (!viz || viz.closed) return quiet ? false : say("Open the visualiser first (type viz): the photo is of its picture of the stage. Or use Choose a picture in the Cue Photos window", "warn");
    const id = ++asked;
    waiting.set(id, { cue, quiet });
    viz.postMessage({ type: "THUMBNAIL", id, width: WIDTH }, "*");
    setTimeout(() => { if (waiting.delete(id) && !quiet) say("The visualiser didn't send a picture. Is it still loading?", "warn"); }, 5000);
    return true;
  }
  window.addEventListener("message", e => {
    if (e.data?.type !== "VIZ_THUMBNAIL") return;
    const job = waiting.get(e.data.id);
    if (!job || !/^data:image\/jpeg;base64,/.test(String(e.data.image || ""))) return;
    waiting.delete(e.data.id);
    if (put(job.cue, e.data.image)) say(`📷 Photo saved with cue ${label(job.cue)}`);
  });

  // A picture file, made small.
  function fromFile(cue, file) {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"), k = Math.min(1, WIDTH / img.naturalWidth);
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      if (put(cue, c.toDataURL("image/jpeg", 0.75))) say(`📷 Picture saved with cue ${label(cue)}`);
    };
    img.onerror = () => { URL.revokeObjectURL(url); say("That picture couldn't be opened. JPEG and PNG work best", "warn"); };
    img.src = url;
  }
  function choose(cue) {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/*";
    input.onchange = () => { if (input.files[0]) fromFile(cue, input.files[0]); };
    input.click();
  }

  window.addEventListener("lx-cue-complete", () => {
    if (!auto) return;
    const cue = S().cues?.[S().currentCue];
    if (!cue || cue.photo) return;
    // Moving lights in the visualiser take a moment to arrive.
    setTimeout(() => { if (S().cues?.[S().currentCue] === cue && !cue.photo && S().fading == null) take(cue, true); }, 1500);
  });
  function setAuto(on) { auto = on; try { localStorage.setItem(AUTO, on ? "1" : "0"); } catch (_) {} draw(true); return say(on ? "Each cue without a photo gets one when it finishes (with the visualiser open)" : "Photos are only taken when you ask"); }

  // -------------------------------------------------------------- window

  let key = "";
  function draw(force = false) {
    if (!body?.isConnected) return;
    const s = S(), live = s.cues?.[s.currentCue], next = s.cues?.[window.LXCueList?.next?.() ?? window.peekNextCue?.() ?? -1];
    const now = `${s.currentCue}|${next ? next.number : ""}|${s.cues?.length}`;
    if (!force && now === key) return;
    key = now;
    const big = (title, cue) => `<div class="ph-big"><h5>${title}${cue ? `: cue ${esc(label(cue))} ${esc(cue.name || "")}` : ""}</h5>${cue?.photo ? `<img src="${cue.photo}" alt="Cue ${esc(label(cue))}">` : `<div class="ph-none">${cue ? "No photo yet" : "—"}</div>`}</div>`;
    body.innerHTML = `<div class="ph"><div class="ph-two">${big("Live", live)}${big("Next", next)}</div>
      <div class="ph-row"><button type="button" class="btn-primary" data-ph="take"${live ? "" : " disabled"}>📷 Photo of the live cue</button><button type="button" class="btn-secondary" data-ph="choose"${live ? "" : " disabled"}>Choose a picture…</button>
      <label><input type="checkbox" data-ph="auto"${auto ? " checked" : ""}> Take one for every cue that has none</label></div>
      <div class="ph-all">${(s.cues || []).map((c, i) => c?.photo ? `<figure><img src="${c.photo}" alt=""><figcaption><b>${esc(label(c))}</b> ${esc(c.name || "")}<button type="button" data-phdel="${i}" title="Remove this photo">×</button></figcaption></figure>` : "").join("") || `<p>No photos yet. Open the visualiser (type viz), go to a cue and press the blue button.</p>`}</div></div>`;
  }
  function build(el) {
    if (!document.getElementById("phStyles")) {
      const st = document.createElement("style"); st.id = "phStyles";
      st.textContent = `.ph{height:100%;box-sizing:border-box;padding:10px;display:flex;flex-direction:column;gap:10px;overflow:auto;color:#c9d5d2;font-size:12px}
        .ph-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ph h5{margin:0 0 5px;font-size:12px;color:#e3ebe9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .ph img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;display:block;background:#000}.ph-none{aspect-ratio:16/9;border:1px dashed var(--border-strong);border-radius:6px;display:grid;place-items:center;color:#8c9a97}
        .ph-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ph-row button{width:auto;min-height:30px;padding:0 12px}.ph-row label{display:flex;gap:6px;align-items:center}
        .ph-all{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.ph figure{margin:0}.ph figcaption{display:flex;gap:5px;align-items:center;padding:3px 0;font-size:11px;white-space:nowrap;overflow:hidden}.ph figcaption button{margin-left:auto;border:0;background:none;color:#8c9a97;cursor:pointer}`;
      document.head.appendChild(st);
    }
    body = el;
    el.onclick = e => {
      const s = S(), live = s.cues?.[s.currentCue], a = e.target.closest("[data-ph]")?.dataset.ph, del = e.target.closest("[data-phdel]");
      if (a === "take") take(live);
      if (a === "choose" && live) choose(live);
      if (del) put(s.cues[Number(del.dataset.phdel)], null);
    };
    el.onchange = e => { if (e.target.dataset.ph === "auto") setAuto(e.target.checked); };
    draw(true);
  }
  setInterval(() => draw(), 250);
  window.addEventListener("lx-show-file", () => draw(true));
  (function install(tries = 0) {
    if (window.LXWindows?.register) window.LXWindows.register({ id: "photos", title: "Cue Photos", build, w: 560, h: 480 });
    else if (tries < 40) setTimeout(() => install(tries + 1), 250);
  })();

  function command(raw) {
    const text = String(raw ?? "").trim();
    if (/^(?:cue )?photos$/i.test(text)) { window.LXWindows?.open("photos"); return true; }
    let m = text.match(/^photos auto (on|off)$/i);
    if (m) return setAuto(m[1].toLowerCase() === "on");
    m = text.match(/^(?:take )?photo(?:\s+cue\s+(\d+(?:\.\d+)?|\.\d+))?(\s+off)?$/i);
    if (!m) return false;
    const i = m[1] ? window.cueIndexOf(m[1]) : S().currentCue, cue = S().cues?.[i];
    if (m[1] && !cue) return say(`Cue ${m[1]} not found`, "warn");
    if (m[2]) return cue ? (put(cue, null), say(`Cue ${label(cue)}: photo removed`)) : say("No live cue", "warn");
    take(cue);
    return true;
  }
  window.LXCommands.use("cue-photos", previous => function (raw) { return command(raw) ? true : previous.apply(this, arguments); });
  window.LXCuePhotos = Object.freeze({ take, put, fromFile });
})();
