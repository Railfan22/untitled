"use strict";
/*
 * Everything you do to a group, by typing, with the Create Group button, or by
 * right-clicking one. A group is a name for some lights:
 *
 *   group Front = 1 thru 6        make it, or change which lights are in it
 *   record group Front            the same, from the lights selected now
 *   group front                   select it: part of the name will do ("group wall"),
 *                                 or its number in the list ("group 4")
 *   group front @ 50              … and any other action, as with fixture numbers
 *   add 7 + 8 to front            remove 3 from front
 *   rename group front to Wash    delete group front         groups (lists them)
 *
 * Capitals, commas and brackets in a name never matter when typing it.
 */
(() => {
  if (window.LXGroups) return;
  const S = () => window.State || {};
  const say = (m, t = "ok") => { window.log?.(m, t); return true; };
  const list = () => (S().groups || []).filter(g => g && g.name);
  const fixtures = () => (S().fixtures || []).filter(f => f && f.id != null);
  const plain = text => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const quoteless = text => String(text ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();

  // A group's lights are fixture ids (bar groups, Auto Create) or fixture numbers (typed).
  function lightsOf(group) {
    const all = fixtures();
    return [...new Set((group?.members || []).map(m => all.find(f => String(f.id) === String(m)) || all.find(f => Number(f.fixtureNumber) === Number(m))).filter(Boolean))];
  }
  // 1, 2, 3, 7 → "1 thru 3 + 7", which can be typed back in.
  function numbersText(numbers) {
    const sorted = [...new Set(numbers.map(Number))].sort((a, b) => a - b), out = [];
    for (let i = 0; i < sorted.length; i++) {
      const from = i;
      while (sorted[i + 1] === sorted[i] + 1) i++;
      if (i - from >= 2) out.push(`${sorted[from]} thru ${sorted[i]}`); else for (let k = from; k <= i; k++) out.push(sorted[k]);
    }
    return out.join(" + ");
  }
  const contents = group => numbersText(lightsOf(group).map(f => f.fixtureNumber)) || "no lights";

  // ------------------------------------------------------------- finding one

  const byNumber = n => list().find(g => plain(g.name) === `group ${Number(n)}`) || list()[Number(n) - 1] || null;
  // The number that selects this group, shown beside it in the list.
  const numberOf = group => { const own = String(group.name).match(/^group (\d+)$/i), at = list().indexOf(group) + 1; return own && byNumber(own[1]) === group ? Number(own[1]) : byNumber(at) === group ? at : null; };
  function exact(text) {
    const typed = quoteless(text);
    if (/^\d+$/.test(typed)) return byNumber(typed);
    return list().find(g => g.name.toLowerCase() === typed.toLowerCase()) || (plain(typed) && list().find(g => plain(g.name) === plain(typed))) || null;
  }
  // Every group whose name has a word starting with each word typed.
  function like(text) {
    const words = plain(text).split(" ").filter(Boolean);
    return words.length ? list().filter(g => { const name = plain(g.name).split(" "); return words.every(w => name.some(n => n.startsWith(w))); }) : [];
  }
  // → { group } or { error }
  function find(text) {
    const group = exact(text);
    if (group) return { group };
    const near = like(text);
    if (near.length === 1) return { group: near[0] };
    return { error: near.length ? `Which group? ${near.slice(0, 6).map(g => g.name).join("  ·  ")}` : `There's no group called ${quoteless(text)}` };
  }

  // For the command line: puts "group:N" (its place in the list) where a group's name was
  // typed, so names can hold commas, brackets and dashes. "group:?" when it can't tell which.
  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let unclear = null;
  function mark(line) {
    unclear = null;
    const names = list().map((g, i) => [g.name.toLowerCase(), i]).sort((a, b) => b[0].length - a[0].length);
    for (const [name, i] of names) {
      // Without the word "group" in front, only names the parser would trip over.
      const odd = /[^\p{L}\p{N} ]/u.test(name);
      line = line.replace(new RegExp(`(^|[\\s+,-])(${odd ? "(?:group\\s+)?" : "group\\s+"})(["']?)${escape(name)}\\3(?=$|[\\s@+,-])`, "gu"), `$1 group:${i} `);
    }
    // Part of a name: the most words after "group" that fit one.
    return line.replace(/(^|[\s+,-])group\s+((?!at\b)["']?\p{L}(?:(?!\s(?:-|and|except|minus|not)\s)[^@+=,])*)/gu, (whole, before, rest) => {
      const words = rest.trim().split(/\s+/);
      for (let n = words.length; n > 0; n--) {
        const found = find(words.slice(0, n).join(" "));
        if (found.group) return `${before} group:${list().indexOf(found.group)} ${words.slice(n).join(" ")} `;
        if (like(words.slice(0, n).join(" ")).length || n === 1) { unclear = found.error; return `${before} group:? ${words.slice(n).join(" ")} `; }
      }
      return whole;
    });
  }

  // ------------------------------------------------------------ changing one

  // "1 thru 6 - 4", "group Back + 3" → { numbers } or { error }; nothing typed = the selection.
  function lightsFrom(text) {
    let ids;
    if (String(text || "").trim()) {
      const picked = window.LXCommandLine.lights(String(text).replace(/^(?:lights?|fixtures?)\s+/i, ""));
      if (picked.error) return picked;
      ids = picked.ids;
    } else {
      ids = [...(S().selected || [])];
      if (!ids.length) return { error: "Select some lights first, or say which: group Front = 1 thru 6" };
    }
    const byId = new Map(fixtures().map(f => [f.id, f]));
    const numbers = ids.map(id => Number(byId.get(id)?.fixtureNumber)).filter(Number.isFinite);
    if (!numbers.length) return { error: "None of those lights are patched" };
    return { numbers: String(text || "").trim() ? numbers : numbers.sort((a, b) => a - b) };
  }
  const changed = () => { window.renderGroups?.(); return true; };
  const count = n => `${n} light${n === 1 ? "" : "s"}`;

  function save(name, text) {
    name = quoteless(name);
    if (!name) return say("Give the group a name: group Front = 1 thru 6", "warn");
    const lights = lightsFrom(text);
    if (lights.error) return say(lights.error, "warn");
    const was = exact(name);
    if (was) {
      const before = contents(was);
      was.members = lights.numbers; changed();
      return say(`Group "${was.name}" is now ${contents(was)} (it was ${before})`);
    }
    const title = /^\d+$/.test(name) ? `Group ${Number(name)}` : name === name.toLowerCase() ? name.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) : name;
    const group = { name: title, members: lights.numbers };
    if (!Array.isArray(S().groups)) S().groups = [];
    S().groups.push(group); changed();
    return say(`Group "${title}" saved with ${count(lights.numbers.length)}: ${contents(group)}`);
  }

  function edit(name, text, adding) {
    const found = find(name);
    if (found.error) return say(found.error, "warn");
    const lights = lightsFrom(text);
    if (lights.error) return say(lights.error, "warn");
    const { group } = found, now = lightsOf(group).map(f => Number(f.fixtureNumber));
    const next = adding ? [...new Set([...now, ...lights.numbers])] : now.filter(n => !lights.numbers.includes(n));
    if (next.length === now.length) return say(`Group "${group.name}" ${adding ? "already has" : "doesn't have"} ${numbersText(lights.numbers)}`, "warn");
    if (!next.length) return say(`That would leave "${group.name}" empty. To get rid of it: delete group ${group.name}`, "warn");
    group.members = next; changed();
    return say(`Group "${group.name}" is now ${contents(group)}`);
  }

  // Cue delays, faders and sheets know a group by its name, so they follow it.
  function rename(group, name) {
    name = quoteless(name);
    if (!name) return say("Give the group a name", "warn");
    const other = exact(name);
    if (/^\d+$/.test(name)) return say("A group's name needs some letters in it", "warn");
    if (other && other !== group) return say(`There's already a group called ${other.name}`, "warn");
    const was = group.name;
    if (was === name) return true;
    group.name = name;
    const cues = [...(S().cues || []), ...(S().cueLists || []).flatMap(l => l?.cues || [])];
    cues.forEach(c => (c?.partDelays || []).forEach(p => { if (p.group === was) p.group = name; }));
    (window.LXFaders?.data?.()?.pages || []).flat().forEach(f => { if (f && (f.type === "group" || f.type === "limit") && f.name === was) f.name = name; });
    (S().sheets || []).forEach(s => (s.items || []).forEach(i => { if (i.type === "group" && i.ref === was) i.ref = name; }));
    window.LXFaders?.render?.(); changed();
    return say(`Group "${was}" is now called "${name}"`);
  }
  function remove(group) {
    S().groups.splice(S().groups.indexOf(group), 1); changed();
    return say(`Deleted group "${group.name}" (it had ${contents(group)})`);
  }

  // ------------------------------------------------------------- the dialogs

  async function ask() {
    const numbers = [...(S().selected || [])].map(id => fixtures().find(f => f.id === id)?.fixtureNumber).filter(n => n != null);
    const a = await window.LXAsk("New group", [{ key: "name", label: "Name", value: "" }, { key: "lights", label: "Lights, like 1 thru 6 + 9", value: numbersText(numbers) }],
      { ok: "Make group", message: numbers.length ? "These are the lights you've selected." : "Tip: select the lights first and they'll be filled in." });
    if (!a) return;
    if (!a.name.trim()) return say("The group needs a name", "warn");
    if (!a.lights.trim()) return say("The group needs some lights", "warn");
    if (exact(a.name)) return say(`There's already a group called ${exact(a.name).name}. Right-click it to change it`, "warn");
    save(a.name, a.lights);
  }
  async function change(group) {
    const lights = numbersText(lightsOf(group).map(f => f.fixtureNumber));
    const a = await window.LXAsk("Change group", [{ key: "name", label: "Name", value: group.name }, { key: "lights", label: "Lights, like 1 thru 6 + 9", value: lights },
      { key: "what", label: "Then", type: "select", value: "save", options: [["save", "Save these changes"], ["delete", "Delete this group"]] }], { ok: "Done" });
    if (!a || !S().groups.includes(group)) return;
    if (a.what === "delete") return remove(group);
    if (!a.lights.trim()) return say("The group needs some lights", "warn");
    if (a.name.trim() !== group.name) { rename(group, a.name); if (group.name !== quoteless(a.name)) return; }
    if (a.lights.trim() !== lights) save(group.name, a.lights);
  }

  // ------------------------------------------------------------ typed commands

  // "front whites 1,3,5" → name and lights.
  function split(text) {
    const eq = text.match(/^(.*?)\s*=\s*(.*)$/);
    if (eq) return [eq[1], eq[2]];
    const m = text.match(/^(.*?\D)\s+(\d+(?:\s*(?:thru|through|[-–>+,\s])\s*\d+)*)$/i);
    return m ? [m[1], m[2]] : [text, ""];
  }

  function command(raw) {
    const c = String(raw || "").trim().replace(/\s+/g, " ");
    let m;
    if (/^(?:list )?groups$/i.test(c)) {
      if (!list().length) return say("No groups yet. Select some lights, then type: record group Front", "info");
      list().forEach(g => say(`${numberOf(g) ?? "–"}  ${g.name}: ${contents(g)}`, "info"));
      return true;
    }
    if (/^(?:record |save |new |make |create |add )?group$/i.test(c)) { ask(); return true; }
    if ((m = c.match(/^group ?= ?(.+)$/i))) return save(...split(m[1]));
    if ((m = c.match(/^group (.+?) ?= ?(.*)$/i))) return save(m[1], m[2]);
    if ((m = c.match(/^(?:record|save|new|make|create|update) group (.+)$/i))) {
      // "record group Act 2" with lights selected is a name, not light 2.
      const whole = !/=/.test(m[1]) && (exact(m[1]) || (S().selected?.size && /^\d+$/.test(split(m[1])[1])));
      return save(...(whole ? [m[1], ""] : split(m[1])));
    }
    if ((m = c.match(/^group (.+) name (.+)$/i)) && exact(m[1])) return rename(exact(m[1]), m[2]);
    if ((m = c.match(/^rename group (.+)$/i))) {
      for (const to of m[1].matchAll(/ (?:to|as|=) /gi)) { const g = exact(m[1].slice(0, to.index)); if (g) return rename(g, m[1].slice(to.index + to[0].length)); }
      const n = m[1].match(/^(\d+) (.+)$/);
      if (n && byNumber(n[1])) return rename(byNumber(n[1]), n[2]);
      const to = m[1].match(/^(.+?) (?:to|as|=) (.+)$/i), found = to && find(to[1]);
      return found?.group ? rename(found.group, to[2]) : say(found?.error || "Type it like this: rename group Front to Front wash", "warn");
    }
    if ((m = c.match(/^(?:delete|del|remove) group (.+)$/i)) && !/^\d/.test(m[1])) {
      const g = exact(m[1]), near = g ? [] : like(m[1]);
      return g ? remove(g) : say(near.length ? `Type the whole name to delete it: ${near.slice(0, 6).map(x => x.name).join("  ·  ")}` : `There's no group called ${quoteless(m[1])}`, "warn");
    }
    // The last "to" / "from" that names a group; a line that names none belongs to something else.
    if ((m = c.match(/^(add|put|remove|take) (?:(.+) )?(to|in|into|from|out of) (group )?(.+)$/i))) {
      const adding = /^(?:add|put)$/i.test(m[1]);
      if (adding === /^(?:to|in|into)$/i.test(m[3]) && (m[4] || find(m[5]).group) && !/^(?:cue|palette|chase|effect|macro|preset)\b/i.test(m[2] || "")) return edit(m[5], m[2], adding);
    }
    if ((m = c.match(/^group (.+) (add|remove) (.+)$/i)) && find(m[1]).group) return edit(m[1], m[3], /add/i.test(m[2]));
    if ((m = c.match(/^(?:edit|change) group (.+)$/i))) { const found = find(m[1]); if (found.error) return say(found.error, "warn"); change(found.group); return true; }
    return false;
  }

  window.LXCommands?.use("groups", previous => function (raw) {
    if (command(raw)) return true;
    return previous.apply(this, arguments);
  });

  window.LXGroups = Object.freeze({ find, exact, mark, unclear: () => unclear, at: i => list()[i] || null, idsOf: g => lightsOf(g).map(f => f.id), numberOf, contents, ask, change, rename });
})();
