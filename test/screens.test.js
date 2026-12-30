import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.js";
import { makeHome, makeHistory, T0 } from "./home.js";

// Small rooms side by side with long names, in the colours Home Assistant gives these room numbers
const SMALL = [
  [5, "kitchen", "Kitchen", "#cd6155", 40, 40, 480, 320], [1, "master", "Master Bedroom", "#f0b27a", 488, 40, 920, 240],
  [10, "guest", "Guest Bathroom", "#48c9b0", 488, 248, 620, 380], [4, "laundry", "Laundry Room", "#3498db", 628, 248, 760, 380],
  [8, "closet", "Walk-in Closet", "#f5b041", 768, 248, 920, 380], [3, "schlafen", "Schlafzimmer", "#d98880", 40, 328, 200, 480],
  [7, "kids", "Kids Bedroom", "#58d68d", 208, 328, 360, 480], [16, "hall", "Upstairs Hallway", "#a569bd", 368, 328, 480, 640],
];
const drawn = (rooms) => `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="680" shape-rendering="crispEdges"><rect width="960" height="680"/>${rooms.map(([, , , c, x, y, r, d]) => `<path d="M${x} ${y}H${r}V${d}H${x}z" fill="${c}"/>`).join("")}</svg>`;
const smallHome = (rename = {}) => {
  const h = makeHome(), v = h.entry.options.vacuum;
  h.states["image.robbi_eg"].attributes.entity_picture = "/small.svg";
  h.areas = Object.fromEntries(SMALL.map(([, id, name]) => [id, { name: rename[id] || name }]));
  h.maps[0].rooms = Object.fromEntries(SMALL.map(([n, , name]) => [n, name]));
  v.area_mapping = Object.fromEntries(SMALL.map(([n, id]) => [id, [`0_${n}`]]));
  v.last_seen_segments = SMALL.map(([n, , name]) => ({ id: `0_${n}`, name, group: "Ground" }));
  return h;
};
// what is wrong with the labels on the map, measured on the drawn page
const badLabels = () => b.run(`(() => {
  const root = card.shadowRoot, map = root.querySelector(".plan").getBoundingClientRect(), bad = [], boxes = [];
  for (const l of root.querySelectorAll(".lb")) {
    const name = l.textContent.trim(), r = l.getBoundingClientRect();
    for (const e of [l, ...l.querySelectorAll("*")]) if (getComputedStyle(e).overflow !== "visible" && e.scrollWidth > e.clientWidth) bad.push(name + ": cut off");
    const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
    for (let t; (t = walk.nextNode());) for (const w of t.data.matchAll(/\\S+/g)) {
      const g = document.createRange(); g.setStart(t, w.index); g.setEnd(t, w.index + w[0].length); const q = g.getClientRects();
      if (new Set([...q].map((x) => Math.round(x.top))).size > 1 && !/[-/]/.test(w[0])) bad.push(name + ": split inside a word");
      for (const x of q) if (x.left < r.left - 0.5 || x.right > r.right + 0.5 || x.top < r.top - 0.5 || x.bottom > r.bottom + 0.5) bad.push(name + ": runs out of its label");
    }
    if (r.left < map.left - 0.5 || r.right > map.right + 0.5 || r.top < map.top - 0.5 || r.bottom > map.bottom + 0.5) bad.push(name + ": leaves the map");
    for (const [n, o] of boxes) if (r.left < o.right - 0.1 && o.left < r.right - 0.1 && r.top < o.bottom - 0.1 && o.top < r.bottom - 0.1) bad.push(name + ": over " + n);
    boxes.push([name, r]);
  }
  return [...new Set(bad)]; })()`);

let b;
before(async () => { b = await launch({ files: { "/small.svg": drawn(SMALL) } }); });
after(async () => { await b.close(); });
const sent = async () => (await b.run("calls.splice(0)")).filter((c) => c[0] !== "ws");

test("history: list, one run, back", async () => {
  await b.size(1280, 850);
  await b.open(makeHome(), makeHistory());
  await b.tap("history");
  assert.match(await b.text(), /3\/4\s+09:00/);
  await b.tap(`open${T0 + 1800}`);
  const t = await b.text();
  for (const x of ["Finished cleaning", "Clean Atelier", "Clean Pantry", "Pause x 1", "Dust collection x 1", "Auto Emptying"]) assert.ok(t.includes(x), x);
  await b.tap("list"); await b.tap(`open${T0 + 87000}`);
  assert.match(await b.text(), /Cleaning interrupted/);
  assert.deepEqual(await sent(), []);
});

test("a home without routines, mapped rooms, dock or battery still works", async () => {
  await b.open(makeHome({ routines: false, mapped: false, dock: false, battery: "unavailable" }), {});
  assert.doesNotMatch(await b.text(), /NaN|undefined|null/);
  await b.tap("map");
  assert.match(await b.text(), /Map vacuum segments to areas/);
  assert.doesNotMatch(await b.text(), /Routine/);
  await b.tap("morevacuum.robbi");
  assert.deepEqual(await b.run("fired.pop()"), ["hass-more-info", { entityId: "vacuum.robbi" }]);
  await b.tap("home"); await b.tap("history");
  assert.match(await b.text(), /No cleans in the last 10 days/);
  assert.deepEqual(b.errors, []);
});

test("offline, problems, refusals, names with markup, units", async () => {
  await b.open(makeHome(), {});
  const t = await b.text();
  assert.match(t, /<b>Evening<\/b> & more/, "names are shown as text");
  assert.match(t, /48\s+min/, "0.8 h is shown as minutes");
  assert.match(t, /Main brush\s+50%[\s\S]*Filter\s+20%/, "1.25 days of 150 h = 20%");
  await b.run('set("binary_sensor.station_schmutz", "on")'); assert.match(await b.text(), /Dirty water tank/);
  await b.tap("map"); await b.run('window.refuse = "device busy"'); await b.tap("pickatelier"); await b.tap("gostart");
  assert.match(await b.text(), /refused: device busy/); await sent();
  await b.tap("gostart"); assert.equal((await sent()).length, 1, "after a refusal it can be tried again");
  await b.run('set("vacuum.robbi", "unavailable")'); await b.tap("gonone"); await b.tap("dock"); assert.deepEqual(await sent(), []);
  assert.deepEqual([...new Set(b.seen)], ["/map.svg"], "the loaded map, not the other floor");
});

test("wrong vacuum and bad config say so", async () => {
  await b.open(makeHome(), {}, { entity: "vacuum.different_brand" });
  assert.match(await b.text(), /not a vacuum from Home Assistant's Roborock integration/);
  assert.equal(await b.run('(() => { try { card.setConfig({}); return "no error"; } catch (e) { return e.message; } })()'), "Choose your vacuum (entity)");
  assert.equal(await b.run("customElements.get('saros-20-card').getStubConfig(home).entity"), "vacuum.robbi");
});

test("the map is trimmed to its rooms and turned", async () => {
  const dims = async (map_rotation) => {
    await b.open(makeHome(), {}, { map_rotation }); await b.tap("map"); await b.tap("live1");
    await b.run("new Promise((r) => setTimeout(r, 200))");
    return b.run('(() => { const i = card.shadowRoot.querySelector(".mapbox img"); return [i.naturalWidth, i.naturalHeight, i.src.slice(0, 10)]; })()');
  };
  assert.deepEqual(await dims("0"), [510, 320, "data:image"]); // drawn at 40..550 x 40..360 in a 600x400 picture
  assert.deepEqual(await dims("90"), [320, 510, "data:image"]);
});

test("rooms are traced from the map and can be tapped", async () => {
  for (const [w, h] of [[1280, 850], [390, 844]]) {
    await b.size(w, h); await b.open(makeHome(), {}); await b.tap("map");
    assert.equal(await b.run('card.shadowRoot.querySelectorAll(".plan polygon").length'), 4);
    assert.equal(await b.run('card.shadowRoot.querySelectorAll(".rooms .rm").length'), 0, "no spare buttons");
    await b.run("calls.length = 0"); await b.tap("shape17", 0.1, 0.1); // the floor itself, beside the label
    await b.tap("gostart");
    assert.deepEqual(await sent(), [["vacuum.clean_area", "vacuum.robbi", { cleaning_area_id: ["pantry"] }]]); await b.run("ran()");
    await b.tap("pickpantry"); await b.tap("gostart"); assert.deepEqual(await sent(), [], "the label unpicks it again");
  }
  await b.size(1280, 850);
});

test("while it works the robot's own map shows; the user can switch", async () => {
  await b.open(makeHome({ vacuum: "cleaning", job: "on" }), {}); await b.tap("map");
  const plans = () => b.run('card.shadowRoot.querySelectorAll(".plan").length');
  assert.equal(await plans(), 0); await b.tap("live"); assert.equal(await plans(), 1); await b.tap("live1"); assert.equal(await plans(), 0);
});

test("no room buttons under the robot's own map while it works, except for rooms without a shape", async () => {
  const wait = () => b.run("new Promise((r) => setTimeout(r, 250))");
  const names = () => b.run('[...card.shadowRoot.querySelectorAll(".rooms .rm")].map((e) => e.textContent)');
  const pictures = () => b.run('card.shadowRoot.querySelectorAll(".mapbox img").length');
  for (const [w, h] of [[1280, 850], [390, 844]]) {
    await b.size(w, h);
    for (const vacuum of ["cleaning", "paused"]) {
      await b.open(makeHome({ vacuum, job: "on" }), {}); await b.tap("map"); await wait();
      assert.deepEqual([await pictures(), await names()], [1, []], vacuum);
      await b.tap("live"); await b.tap("live1"); await wait(); assert.deepEqual([await pictures(), await names()], [1, []], `${vacuum}, switched back`);
    }
    await b.open(makeHome(), {}); await b.tap("map"); await b.tap("live1"); await wait();
    assert.deepEqual([await pictures(), (await names()).length], [1, 2], "docked: rooms can still be picked beside the robot's picture");
  }
  await b.size(1280, 850);
  const some = makeHome({ vacuum: "cleaning", job: "on" }), v = some.entry.options.vacuum; // a third room, whose number is not on the picture
  v.area_mapping.attic = ["0_9"]; v.last_seen_segments.push({ id: "0_9", name: "T", group: "Ground" }); some.maps[0].rooms[9] = "T";
  await b.open(some, {}); await b.tap("map"); await wait(); assert.deepEqual(await names(), ["Attic"], "only the room without a shape");
  const none = makeHome({ vacuum: "cleaning", job: "on" }), n = none.entry.options.vacuum; // no room can be traced
  n.area_mapping = { atelier: ["0_9"], pantry: ["0_11"] }; n.last_seen_segments = [{ id: "0_9", group: "Ground" }, { id: "0_11", group: "Ground" }]; none.maps[0].rooms = { 9: "A", 11: "P" };
  await b.open(none, {}); await b.tap("map"); await wait(); assert.equal((await names()).length, 2, "a map that cannot be traced keeps its buttons");
});

test("at work the rooms are traced once, not for every new picture", async () => {
  const wait = () => b.run("new Promise((r) => setTimeout(r, 250))"), buttons = () => b.run('card.shadowRoot.querySelectorAll(".rooms .rm").length');
  const next = async (n) => { for (let k = 0; k < n; k++) { await b.run(`set("image.robbi_eg", "2030-03-04T10:00:0${k}+00:00")`); await wait(); } };
  // every picture is read once to cut its empty margins; a trace would read it a second time
  const count = async (home) => {
    await b.open(home, {}); await b.run('window.reads = 0; { const p = CanvasRenderingContext2D.prototype, was = p.getImageData; p.getImageData = function (...a) { window.reads++; return was.apply(this, a); }; }');
    await b.tap("map"); await wait(); const first = await b.run("reads"); await next(5); return [first, await b.run("reads") - first];
  };
  const work = () => makeHome({ vacuum: "cleaning", job: "on" });
  assert.deepEqual(await count(work()), [2, 5], "a map that can be traced"); assert.equal(await buttons(), 0);
  const none = work(), n = none.entry.options.vacuum;
  n.area_mapping = { atelier: ["0_9"], pantry: ["0_11"] }; n.last_seen_segments = [{ id: "0_9", group: "Ground" }, { id: "0_11", group: "Ground" }]; none.maps[0].rooms = { 9: "A", 11: "P" };
  assert.deepEqual(await count(none), [2, 5], "a map that cannot"); assert.equal(await buttons(), 2);
  const late = work(); late.states["image.robbi_eg"].attributes.entity_picture = "/missing.png"; // the first picture fails, the next one is there
  await b.open(late, {}); await b.tap("map"); await wait(); assert.equal(await buttons(), 2);
  await b.run('{ const h = card.hass, i = h.states["image.robbi_eg"]; card.hass = { ...h, states: { ...h.states, "image.robbi_eg": { ...i, attributes: { ...i.attributes, entity_picture: "/map.svg" } } } }; }'); await wait();
  assert.equal(await buttons(), 0, "a failed picture is not the last word");
  await b.open(work(), {}); await b.tap("map"); await wait(); await b.run('set("image.robbi_eg", "unavailable")'); await wait();
  assert.equal(await buttons(), 2, "no picture at all: there is no Show rooms, so the buttons stay");
});

test("a map that cannot be traced keeps the picture and the buttons", async () => {
  const h = makeHome(), v = h.entry.options.vacuum; // these room numbers are not on the picture
  v.area_mapping = { atelier: ["0_9"], pantry: ["0_11"] }; v.last_seen_segments = [{ id: "0_9", group: "Ground" }, { id: "0_11", group: "Ground" }]; h.maps[0].rooms = { 9: "A", 11: "P" };
  await b.open(h, {}); await b.tap("map"); await b.run("new Promise((r) => setTimeout(r, 200))");
  assert.equal(await b.run('card.shadowRoot.querySelectorAll(".mapbox img").length'), 1);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll(".rooms .rm").length'), 2);
});

test("a saved map shows with its own clean only", async () => {
  await b.open({ ...makeHome(), shots: [`${T0 + 1800}.png`] }, makeHistory());
  const pics = () => b.run('new Promise((r) => setTimeout(() => r(card.shadowRoot.querySelectorAll(".shot img").length), 250))');
  await b.tap("history"); await b.tap(`open${T0 + 1800}`); assert.equal(await pics(), 1);
  await b.tap("list"); await b.tap(`open${T0 + 87000}`); assert.equal(await pics(), 0);
  assert.deepEqual(b.errors, []);
});

test("on a phone a clean opens on its map; Details swaps in the timeline", async () => {
  await b.size(390, 844); await b.open({ ...makeHome(), shots: [`${T0 + 1800}.png`] }, makeHistory());
  await b.tap("history"); await b.tap(`open${T0 + 1800}`); await b.run("new Promise((r) => setTimeout(r, 300))");
  const seen = () => b.run('[...card.shadowRoot.querySelectorAll(".shot img, .line")].filter((e) => e.offsetParent).map((e) => e.localName)');
  assert.deepEqual(await seen(), ["img"]); await b.tap("details1"); assert.deepEqual(await seen(), ["div"]); await b.tap("details"); assert.deepEqual(await seen(), ["img"]);
  await b.size(1280, 850);
});

test("the water row stays while its state is unknown, but cannot be pressed", async () => {
  const h = makeHome(); h.entities["select.robbi_wasser"] = { entity_id: "select.robbi_wasser", translation_key: "mop_intensity", platform: "roborock", device_id: "dev-robot" };
  h.states["select.robbi_wasser"] = { entity_id: "select.robbi_wasser", state: "low", attributes: { options: ["low", "high"] } };
  await b.open(h, {}); await b.tap("map"); await b.tap("panel"); await b.tap("waterhigh");
  assert.deepEqual(await sent(), [["select.select_option", "select.robbi_wasser", { option: "high" }]]);
  await b.run('set("select.robbi_wasser", "unknown")'); await b.tap("waterhigh"); assert.deepEqual(await sent(), []);
});

test("the picture: the robot by default, or the user's own", async () => {
  const src = () => b.run('new Promise((r) => setTimeout(() => r(card.shadowRoot.querySelector("img.robot")?.getAttribute("src").slice(0, 40)), 150))');
  await b.open(makeHome(), {}); assert.match(await src(), /^data:image\/webp/);
  await b.open(makeHome(), {}, { image: "/map.svg" }); assert.equal(await src(), "/map.svg");
  const pick = (id) => ({ image: { media_content_id: id, media_content_type: "image/png", metadata: {} } });
  await b.open(makeHome(), {}, pick("/api/image/serve/abc/original")); assert.equal(await src(), "/api/image/serve/abc/original");
  await b.open(makeHome(), {}, pick("media-source://media_source/local/robot.png")); assert.match(await src(), /^blob:/);
  b.seen.length = 0; await b.run('set("vacuum.robbi", "unavailable"); set("vacuum.robbi", "docked"); 0'); await b.tap("map"); await b.tap("home"); assert.match(await src(), /^blob:/);
  // its address stops working after a day or a restart, and Home Assistant counts a late request as a failed login
  assert.equal(await b.run('performance.getEntriesByType("resource").filter((e) => /saved=robot/.test(e.name)).length'), 1, "asked for once, then kept");
  await b.open(makeHome(), {}, pick("media-source://media_source/local/gone.png")); await b.run('home.callWS = async () => ({ url: "/missing.png" }); card._pic = null; card._html = ""; card._draw(); 0'); assert.match(await src(), /^data:image\/webp/, "a picture that is gone: the robot");
  await b.run('card.setConfig({ entity: "vacuum.robbi" })'); assert.match(await src(), /^data:image\/webp/, "clearing it brings the robot back");
});

test("a command to something Home Assistant cannot reach is never reported as sent", async () => {
  // Home Assistant skips such a target WITHOUT an error
  const gone = async (id, key, before) => {
    await b.open(makeHome(), {}); await b.tap("map"); await before(); await b.run("calls.length = 0");
    // it goes away between the drawing and the tap
    await b.run(`(() => { const h = card.hass; card._draw = () => {}; card.hass = { ...h, states: { ...h.states, ${JSON.stringify(id)}: { ...h.states[${JSON.stringify(id)}], state: "unavailable" } } }; delete card._draw; })()`);
    await b.run(`[...card.shadowRoot.querySelectorAll("[data-key]")].find((e) => e.dataset.key === ${JSON.stringify(key)}).click()`);
    await b.run("new Promise((r) => setTimeout(r, 150))");
    return [(await sent()).length, await b.run('card._ui.msg')];
  };
  assert.deepEqual(await gone("button.robbi_morgen", "routinebutton.robbi_morgen", () => b.tap("tabRoutine")), [0, "Not sent: Home Assistant cannot reach it"]);
  assert.deepEqual(await gone("vacuum.robbi", "dock", async () => {}), [0, "Not sent: Home Assistant cannot reach it"]);
  assert.deepEqual(await gone("select.robbi_modus", "modemop", () => b.tap("panel")), [0, "Not sent: Home Assistant cannot reach it"]);
});

test("a routine deleted in the app gets no tile", async () => {
  await b.open(makeHome(), {});
  assert.equal(await b.run('card.shadowRoot.querySelectorAll("[data-act=routine]").length'), 2);
});

test("on a phone every room name can be read in full", async () => {
  for (const [w, h] of [[390, 844], [360, 780]]) {
    await b.size(w, h); await b.open(smallHome(), {}); await b.tap("map"); await b.run("new Promise((r) => setTimeout(r, 200))");
    const names = () => b.run('[...card.shadowRoot.querySelectorAll(".lb")].map((l) => l.textContent.trim().replace(/\\s+/g, " ")).sort()');
    assert.deepEqual(await names(), SMALL.map((r) => r[2]).sort());
    assert.deepEqual(await badLabels(), [], `${w} px`);
    const picked = () => b.run('[...card.shadowRoot.querySelectorAll(".lb[aria-pressed=true]")].map((l) => l.dataset.arg)');
    for (const [, id] of SMALL) {
      await b.tap(`pick${id}`); assert.deepEqual(await picked(), [id], `${w} px: tapping ${id}`);
      assert.deepEqual(await badLabels(), [], `${w} px, ${id} picked`); await b.tap(`pick${id}`);
    }
    await b.tap("tabFull"); assert.deepEqual(await names(), SMALL.map((r) => r[2]).sort()); assert.deepEqual(await badLabels(), [], `${w} px, Full`);
  }
  await b.size(1280, 850);
});

test("on a phone a name no map space can hold gets a button under the map", async () => {
  await b.size(360, 780); await b.open(smallHome({ schlafen: "Donaudampfschifffahrtsgesellschaft" }), {}); await b.tap("map"); await b.run("new Promise((r) => setTimeout(r, 200))");
  assert.deepEqual(await b.run('[...card.shadowRoot.querySelectorAll(".rooms .rm")].map((e) => e.textContent)'), ["Donaudampfschifffahrtsgesellschaft"]);
  assert.deepEqual(await badLabels(), []);
  await b.run("calls.length = 0"); await b.tap("pickschlafen"); await b.tap("gostart");
  assert.deepEqual(await sent(), [["vacuum.clean_area", "vacuum.robbi", { cleaning_area_id: ["schlafen"] }]]); await b.run("ran()");
  // the room keeps its icon, and a tap there reaches the floor under it
  const icon = await b.run('(() => { const i = card.shadowRoot.querySelector(".lb.only"), r = i.getBoundingClientRect(); return [i.textContent, i.querySelectorAll(".ri").length, card.shadowRoot.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).dataset.arg]; })()');
  assert.deepEqual(icon, ["", 1, "schlafen"]);
  // however long the name: its button stays on the page and shows all of it
  await b.run('card.hass = { ...card.hass, areas: { ...card.hass.areas, schlafen: { name: "Donaudampfschifffahrt".repeat(4) } } }; 0'); await b.run("new Promise((r) => setTimeout(r, 200))");
  assert.deepEqual(await b.run('(() => { const e = card.shadowRoot.querySelector(".rooms .rm"), r = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); return [r.left >= 0 && r.right <= innerWidth, [...g.getClientRects()].every((x) => x.left >= r.left && x.right <= r.right && x.top >= r.top && x.bottom <= r.bottom)]; })()'), [true, true]);
  await b.tap("tabFull"); assert.deepEqual(await b.run('[".rooms .rm", ".plan [data-act]"].map((s) => card.shadowRoot.querySelectorAll(s).length)'), [0, 0], "Full: nothing to pick"); await b.tap("tabRoom");
  await b.size(1280, 850); await b.run("new Promise((r) => setTimeout(r, 200))"); // turned or resized to the wide layout: the map draws its own labels again
  assert.deepEqual(await b.run('[card.shadowRoot.querySelectorAll(".rooms .rm").length, card.shadowRoot.querySelectorAll(".lb").length]'), [0, 8]);
});

test("phone labels follow a turned map, a rename, a late font, a hidden start and a change from the wide layout", async () => {
  const wait = () => b.run("new Promise((r) => setTimeout(r, 200))"), at = () => b.run('[...card.shadowRoot.querySelectorAll(".lb")].map((l) => l.getAttribute("style")).join()');
  const count = () => b.run('card.shadowRoot.querySelectorAll(".lb").length');
  await b.size(360, 780); await b.open(smallHome(), {}, { map_rotation: "90" }); await b.tap("map"); await wait();
  assert.equal(await count(), 8); assert.deepEqual(await badLabels(), [], "turned: a tall map, narrower than its space");
  await b.size(1280, 850); await b.open(smallHome(), {}); await b.tap("map"); await wait();
  assert.equal(await b.run('card.shadowRoot.querySelector("[data-key=pickguest] .rn").innerHTML'), "Guest Bathroom", "wide: as it was");
  await b.size(360, 780); await wait(); assert.deepEqual(await badLabels(), [], "from wide to phone");
  assert.deepEqual(await b.run('(() => { const l = card.shadowRoot.querySelector("[data-key=pickguest]"); return [l.getAttribute("aria-label"), l.querySelectorAll("br").length]; })()'), ["Guest Bathroom", 1]);
  await b.run('card.hass = { ...card.hass, areas: { ...card.hass.areas, guest: { name: "Second Guest Toilet" } } }; 0'); await wait();
  assert.match(await b.text(), /Second/); assert.deepEqual(await badLabels(), [], "renamed");
  const before = await at(); // a font that comes late
  await b.run('(() => { const s = document.createElement("style"); s.textContent = "body { --ha-font-family-body: monospace }"; document.head.append(s); document.fonts.dispatchEvent(new Event("loadingdone")); })()'); await wait();
  assert.notEqual(await at(), before); assert.deepEqual(await badLabels(), [], "after a late font");
  const mono = await at(); // a theme with another font that is already there: no font event, only new states
  await b.run('document.body.style.setProperty("--ha-font-family-body", "serif"); card.hass = { ...card.hass }; set("sensor.robbi_akku", "80"); 0'); await wait();
  assert.notEqual(await at(), mono); assert.deepEqual(await badLabels(), [], "after a theme change");
  await b.run('card.style.display = "none"; card._widths.clear(); card._spots = null; card._draw(); 0'); await b.run('card.style.display = ""; 0'); await wait();
  assert.equal(await b.run("card._unseen"), false, "measured once it is seen"); assert.deepEqual(await badLabels(), [], "drawn while hidden");
  assert.deepEqual(b.errors, []); await b.size(1280, 850);
});
