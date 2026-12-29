import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.js";
import { runsFrom, resolve } from "../dist/saros-20-card.js";
import { makeHome, makeHistory, T0 } from "./home.js";

let b;
before(async () => { b = await launch(); });
after(async () => { await b.close(); });
const all = async () => b.run("calls.splice(0)");
const sent = async () => (await all()).filter((c) => c[0] !== "ws");
const wait = (ms) => b.run(`new Promise((r) => setTimeout(r, ${ms}))`);

test("the home page says when a command was refused or could not be sent", async () => {
  for (const [w, h] of [[1280, 850], [390, 844]]) {
    await b.size(w, h); await b.open(makeHome(), {});
    await b.run('window.refuse = "device busy"'); await b.tap("routinebutton.robbi_morgen");
    assert.match(await b.text(), /refused: device busy/);
    await b.run('window.refuse = ""'); await b.tap("full"); assert.match(await b.text(), /Start sent/);
  }
  await b.size(1280, 850);
});

test("after a floor change only that floor's rooms are cleaned", async () => {
  await b.open(makeHome(), {}); await b.tap("map"); await b.tap("pickpantry");
  await b.run('set("select.robbi_karte", "Upstairs")'); await wait(200); await all();
  await b.tap("gostart"); assert.deepEqual(await sent(), [], "the pick from downstairs is not sent upstairs");
  await b.tap("pickattic"); await b.tap("gostart");
  assert.deepEqual(await sent(), [["vacuum.clean_area", "vacuum.robbi", { cleaning_area_id: ["attic"] }]]);
});

test("another vacuum in the settings: commands, rooms and history are all its own", async () => {
  await b.open(makeHome(), makeHistory());
  const first = await all(); const whose = (c) => [c[1], (c[2].entity_ids || [c[2].target.entity_id])[0]];
  assert.deepEqual(first.map(whose), [["config/entity_registry/get_entries", "vacuum.robbi"], ["call_service", "vacuum.robbi"]]);
  await b.run('card.setConfig({ entity: "vacuum.other" }); card.hass = { ...card.hass };'); await wait(100);
  assert.deepEqual((await all()).map(whose), [["config/entity_registry/get_entries", "vacuum.other"], ["call_service", "vacuum.other"]]);
  await b.tap("dock"); assert.deepEqual(await sent(), [["vacuum.return_to_base", "vacuum.other", {}]]);
  assert.doesNotMatch(await b.text(), /Morning/);
});

test("'sent' appears only once Home Assistant has answered", async () => {
  await b.open(makeHome(), {}); await b.tap("map"); await b.tap("pickatelier");
  await b.run("window.hold = new Promise((r) => { window.release = r; }); 0"); await b.tap("gostart");
  assert.doesNotMatch(await b.text(), /Sent/); await b.run("release()"); await wait(80); assert.match(await b.text(), /Sent: 1 room/);
});

test("every setting's name is the option it sends", async () => {
  await b.open(makeHome(), {}); await b.tap("map"); await b.tap("panel");
  const seen = await b.run(`[...card.shadowRoot.querySelectorAll(".panel [data-act]")].filter((e) => e.dataset.arg !== "close").map((e) => [e.dataset.act, e.dataset.arg, e.getAttribute("aria-label") || e.textContent])`);
  assert.equal(seen.length, 9);
  for (const [, arg, label] of seen) assert.equal(label.toLowerCase().replaceAll(" ", "_"), arg);
  await all(); await b.tap("routefast");
  assert.deepEqual(await sent(), [["select.select_option", "select.robbi_weg", { option: "fast" }]]);
});

test("a reset asks for exactly the press it names", async () => {
  await b.open(makeHome(), {}); await b.tap("resetbutton.robbi_reset");
  const [, d] = await b.run("fired.pop()");
  assert.deepEqual([d.action, d.config.tap_action.action, d.config.tap_action.perform_action, d.config.tap_action.target], ["tap", "perform-action", "button.press", { entity_id: "button.robbi_reset" }]);
});

test("history asks for ten days of this robot's own sensors", async () => {
  await b.open(makeHome(), makeHistory()); await all(); await b.tap("history");
  const m = (await all()).find((c) => c[1].startsWith("history"))[2];
  assert.deepEqual([...m.entity_ids].sort(), ["button.robbi_abend", "button.robbi_geloescht", "button.robbi_morgen", "sensor.robbi_beginn", "sensor.robbi_dauer", "sensor.robbi_ende", "sensor.robbi_flaeche", "sensor.robbi_raum", "sensor.robbi_zustand"]);
  assert.ok(Math.abs(Date.now() - Date.parse(m.start_time) - 10 * 864e5) < 60000);
});

test("two cleans close together keep their own figures and events", () => {
  const iso = (t) => new Date(t * 1000).toISOString(), row = (t, s) => ({ s: String(s), lu: t }), a = T0, c = T0 + 700; // the second starts 100 s after the first ended
  const [two, one] = runsFrom({
    b: [row(a + 602, iso(a)), row(c + 302, iso(c))], e: [row(a + 602, iso(a + 600)), row(c + 302, iso(c + 300))],
    ar: [row(a + 590, 20), row(c + 5, 0), row(c + 290, 5)], ti: [row(a + 590, 10), row(c + 5, 0), row(c + 290, 5)],
    s: [row(a - 10, "charging"), row(a + 1, "segment_cleaning"), row(a + 602, "returning_home"), row(a + 640, "charging"), row(c + 1, "segment_cleaning"), row(c + 100, "paused"), row(c + 302, "returning_home")],
  }, { begin: "b", end: "e", area: "ar", time: "ti", status: "s" }, String);
  assert.deepEqual([one.area, one.mins, two.area, two.mins], [20, 10, 5, 5]);
  assert.deepEqual([one.events.map((x) => x.v).includes("paused"), one.ok, two.ok], [false, true, false]);
});

test("unknown results, patrols, converted times", async () => {
  const h = makeHistory(), t = T0 + 2 * 86400, iso = (x) => new Date(x * 1000).toISOString();
  h["sensor.robbi_beginn"].push({ s: iso(t), lu: t + 301 }); h["sensor.robbi_ende"].push({ s: iso(t + 300), lu: t + 301 });
  h["sensor.robbi_zustand"].push({ s: "patrol", lu: t + 1 }, { s: "returning_home", lu: t + 301 });
  h["sensor.robbi_dauer"] = [{ s: "0.5", lu: T0 + 1700 }, { s: "0.16", lu: T0 + 86900 }]; // this home shows hours
  await b.open(makeHome(), h); await b.tap("history");
  const rows = () => b.run('[...card.shadowRoot.querySelectorAll(".run")].map((e) => [e.querySelector(".badge").getAttribute("aria-label"), e.innerText.replace(/\\s+/g, " ")])');
  const clean = await rows();
  assert.deepEqual(clean.map((r) => r[0]), ["Interrupted", "Finished", "Result unknown"]);
  assert.match(clean[1][1], /Morning 30 min 42 m²/); assert.match(clean[0][1], /10 min 6 m²/);
  await b.tap("cruise1"); const cruise = await rows(); assert.equal(cruise.length, 1); assert.match(cruise[0][1], /Cruise/);
});

test("room names are text, never markup", async () => {
  const h = makeHome(); h.areas.pantry.name = '<img src=x onerror="window.hacked=1">'; h.areas.atelier.name = "A & <b>B</b>";
  await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll(".lb img, .lb b").length'), 0); assert.equal(await b.run("window.hacked"), undefined);
  assert.match(await b.text(), /A & <b>B<\/b>/);
});

test("robot and dock errors are shown", async () => {
  await b.open(makeHome(), {});
  await b.run('set("sensor.robbi_fehler", "main_brush_jammed")'); assert.match(await b.text(), /Main brush jammed/);
  await b.run('set("sensor.robbi_fehler", "none")'); await b.run('set("sensor.station_fehler", "duct_blockage")'); assert.match(await b.text(), /Dock: Duct blockage/);
});

test("dates and times follow the user's language, clock and time zone", async () => {
  const show = async (locale, tz) => { await b.open({ ...makeHome(), locale, config: { time_zone: tz } }, {}); return b.run('card.shadowRoot.querySelector(".pill").innerText.replace(/\\s+/g, " ")'); };
  assert.match(await show({ language: "en", time_format: "12", time_zone: "server" }, "America/New_York"), /3\/4 04:00 AM/);
  assert.match(await show({ language: "de", time_format: "24", time_zone: "server" }, "Asia/Tokyo"), /4\.3\. 18:00/);
});

test("an error in the middle of a job offers Resume, never a new full clean", async () => {
  await b.open(makeHome({ vacuum: "error", job: "on" }), {});
  await b.tap("full"); assert.deepEqual(await sent(), []);
  await b.tap("holdresume"); assert.deepEqual(await sent(), [["vacuum.start", "vacuum.robbi", {}]]); assert.doesNotMatch(await b.text(), /Full clean/);
});

test("a renamed map picture is still found; an unknown floor offers nothing", async () => {
  const h = makeHome(); h.entities["image.robbi_eg"].name = "My plan"; h.states["image.robbi_eg"].attributes.friendly_name = "Robbi My plan";
  b.seen.length = 0; await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.deepEqual([...new Set(b.seen)], ["/map.svg"]); assert.equal(await b.run('card.shadowRoot.querySelectorAll(".plan polygon").length'), 4);
  const g = makeHome(); g.states["select.robbi_karte"].state = "Cellar"; await b.open(g, {}); await b.tap("map"); await wait(200);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll("[data-act=pick]").length'), 0); assert.match(await b.text(), /which floor/);
});

test("without the robot's own room list: picture and buttons, no shapes", async () => {
  await b.open({ ...makeHome(), maps: null }, {}); await b.tap("map"); await wait(250); assert.match(await b.text(), /Could not read your rooms/);
  assert.deepEqual(await b.run('[card.shadowRoot.querySelectorAll(".plan").length, card.shadowRoot.querySelectorAll(".rooms .rm").length, card.shadowRoot.querySelectorAll(".mapbox img").length]'), [0, 0, 1], "the picture stays, but no room is offered on an old list");
});

test("rooms changed in the app are picked up when the map is opened", async () => {
  await b.open(makeHome(), {}); await b.run("home.maps[0].rooms = { 16: 'A', 3: '', 4: '', 1: 'not mapped' }; 0"); await b.tap("map"); await wait(250);
  assert.deepEqual(await b.run('[...card.shadowRoot.querySelectorAll("button[data-act=pick]")].map((e) => e.dataset.arg)'), ["atelier"]);
});

test("a status Home Assistant cannot place is not 'offline'", async () => {
  for (const [status, act, call] of [["segment_mopping", "pause", "vacuum.pause"], ["patrol", "pause", "vacuum.pause"], ["back_to_dock_washing_duster", "pause", "vacuum.pause"]]) {
    const h = makeHome({ vacuum: "unknown", job: "on" }); h.states["sensor.robbi_zustand"].state = status; await b.open(h, {});
    assert.doesNotMatch(await b.text(), /offline/i); assert.match((await b.text()).toLowerCase(), new RegExp(status.replaceAll("_", " ")));
    await all(); await b.tap("hold" + act); assert.deepEqual((await sent()).map((c) => c[0]), [call]);
    await b.tap("dock"); assert.deepEqual((await sent()).map((c) => c[0]), ["vacuum.return_to_base"]);
  }
  // nothing known at all: no start is offered, but it can still be sent home, and its errors still show
  const h = makeHome({ vacuum: "unknown" }); h.states["sensor.robbi_zustand"].state = "locked"; h.states["sensor.robbi_fehler"].state = "wheel_stuck"; await b.open(h, {});
  assert.match(await b.text(), /Wheel stuck/); await all(); await b.tap("full"); assert.deepEqual(await sent(), []); await b.tap("dock"); assert.equal((await sent()).length, 1);
  await b.open(makeHome({ vacuum: "unavailable" }), {}); assert.match(await b.text(), /offline/);
});

test("Start claims no more than that it was sent: Home Assistant may turn it into 'go home' or 'go on'", async () => {
  for (const [opts, change] of [[{ vacuum: "error" }, () => {}], [{}, (h) => { h.states["binary_sensor.robbi_reinigung"].state = "unknown"; }]]) {
    const h = makeHome(opts); change(h); await b.open(h, {}); await b.tap("full");
    assert.match(await b.text(), /Start sent/); assert.doesNotMatch(await b.text(), /[Ff]ull clean/);
  }
});

test("no floor and no map picture unless exactly one fits", async () => {
  const look = async (change) => { const h = makeHome(); change(h); b.seen.length = 0; await b.open(h, {}); await b.tap("map"); await wait(200);
    return [b.seen.length, await b.run('card.shadowRoot.querySelectorAll("[data-act=pick]").length'), /which floor/.test(await b.text())]; };
  assert.deepEqual(await look((h) => { h.maps[1].name = "Ground"; h.names["image.robbi_og"] = "Ground"; }), [0, 0, true], "two floors with one name");
  assert.deepEqual(await look((h) => { delete h.entities["select.robbi_karte"]; delete h.states["select.robbi_karte"]; }), [0, 0, true], "the floor sensor is disabled");
  const one = await look((h) => { delete h.entities["select.robbi_karte"]; delete h.states["select.robbi_karte"]; h.maps.pop(); delete h.entities["image.robbi_og"]; delete h.states["image.robbi_og"]; });
  assert.ok(one[0] > 0 && one[1] > 0 && !one[2], "one floor needs no name");
});

test("the words never contradict the robot", async () => {
  const look = async (vacuum, job, status, change = () => {}) => { const h = makeHome({ vacuum, job }); h.states["sensor.robbi_zustand"].state = status; change(h); await b.open(h, {}); const home = await b.text(); await b.tap("map"); return [home, await b.run('card.shadowRoot.querySelector(".hint").textContent')]; };
  const noSensor = (h) => { delete h.states["sensor.robbi_fehler"]; delete h.entities["sensor.robbi_fehler"]; };
  for (const [v, s, says] of [["error", "charging_problem", /Charging problem/], ["error", "unavailable", /reports a problem/], ["error", "device_offline", /offline/], ["unknown", "something_new", /state is unknown/]])
    for (const change of [undefined, noSensor]) { const [home] = await look(v, "off", s, change); assert.match(home, says); assert.doesNotMatch(home, /No problems|Ready/); }
  let [home, hint] = await look("docked", "on", "washing_the_mop");
  assert.match(home, /Washing the mop · clean not finished/); assert.doesNotMatch(home + hint, /Paused|press start/);
  await all(); await b.tap("gonone"); assert.deepEqual(await sent(), []);
  [home, hint] = await look("docked", "on", "charging"); assert.match(home, /Clean not finished/); assert.equal(hint, "Clean not finished: press start to go on");
  [home, hint] = await look("paused", "on", "paused"); assert.match(home, /Paused/); assert.equal(hint, "Paused: press start to go on");
});

test("a floor's rooms or picture never stand in for another floor's", async () => {
  // one floor's map picture is disabled, and the robot is on that floor
  let h = makeHome(); h.states["select.robbi_karte"].state = "Upstairs"; delete h.entities["image.robbi_og"]; delete h.states["image.robbi_og"];
  b.seen.length = 0; await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.deepEqual(b.seen, []); assert.deepEqual(await b.run('[...card.shadowRoot.querySelectorAll("[data-act=pick]")].map((e) => e.dataset.key)'), ["pickattic"]);
  // the robot's list knows one floor only, and it is not the loaded one
  h = makeHome(); h.maps.pop(); h.states["select.robbi_karte"].state = "Upstairs"; await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll("[data-act=pick]").length'), 0);
});

test("a floor change takes the old map away at once and asks for the rooms again", async () => {
  await b.open(makeHome(), {}); await b.tap("map"); await wait(250); assert.equal(await b.run('card.shadowRoot.querySelectorAll(".plan").length'), 1);
  await all(); assert.equal(await b.run('set("select.robbi_karte", "Upstairs"); card.shadowRoot.querySelectorAll(".plan, .mapbox img").length'), 0);
  assert.ok((await all()).some((c) => c[2]?.service === "get_maps"));
});

test("the answer to a setting is readable while the settings are open", async () => {
  for (const [w, h] of [[390, 844], [1280, 850]]) {
    await b.size(w, h); await b.open(makeHome(), {}); await b.tap("map"); await b.tap("panel");
    await b.run('window.refuse = "device busy"'); await b.tap("modemop");
    assert.deepEqual(await b.run(`[...card.shadowRoot.querySelectorAll("[role=status]")].filter((e) => /refused: device busy/.test(e.textContent)).map((e) => { const r = e.getBoundingClientRect(); return e.contains(card.shadowRoot.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })`), [true], `${w} wide`);
  }
  await b.size(1280, 850);
});

test("a patrol that ended in an error is not called finished", async () => {
  const h = makeHistory(), t = T0 + 2 * 86400, iso = (s) => new Date(s * 1000).toISOString();
  h["sensor.robbi_beginn"].push({ s: iso(t), lu: t + 301 }); h["sensor.robbi_ende"].push({ s: iso(t + 300), lu: t + 301 });
  h["sensor.robbi_zustand"].push({ s: "patrol", lu: t + 1 }, { s: "error", lu: t + 290 });
  await b.open(makeHome(), h); await b.tap("history"); await b.tap("cruise1");
  assert.doesNotMatch(await b.run('card.shadowRoot.querySelector(".run .badge").getAttribute("aria-label")'), /finished/i);
  await b.tap(`open${t + 300}`); assert.doesNotMatch(await b.text(), /finished/i);
});

test("a reset that cannot reach the robot says so and asks nothing", async () => {
  const h = makeHome(); h.states["button.robbi_reset"].state = "unavailable";
  await b.open(h, {}); await b.tap("resetbutton.robbi_reset");
  assert.deepEqual(await b.run("fired.map((f) => f[0])"), []); assert.match(await b.text(), /Not sent: Home Assistant cannot reach it/);
});

test("suction can be set while Home Assistant has no vacuum state for what it does", async () => {
  const h = makeHome({ vacuum: "unknown", job: "on" }); h.states["sensor.robbi_zustand"].state = "segment_mopping";
  await b.open(h, {}); await b.tap("map"); await b.tap("panel"); await all();
  assert.equal(await b.run('[...card.shadowRoot.querySelectorAll("[data-act=fan]")].find((e) => e.getAttribute("aria-pressed") === "true")?.dataset.arg'), "balanced");
  await b.tap("fanturbo"); assert.deepEqual(await sent(), [["vacuum.set_fan_speed", "vacuum.robbi", { fan_speed: "turbo" }]]);
});

test("a setting the robot does not report says so", async () => {
  const h = makeHome(); h.states["select.robbi_weg"].state = "unknown";
  await b.open(h, {}); await b.tap("map"); await b.tap("panel"); assert.match(await b.text(), /Route\s*not reported right now/);
});

test("nothing is sent or called sent while the robot is offline, routines and resets included", async () => {
  for (const change of [(h) => { h.states["vacuum.robbi"].state = "unavailable"; }, (h) => { h.states["vacuum.robbi"].state = "error"; h.states["sensor.robbi_zustand"].state = "device_offline"; }]) {
    const h = makeHome(); change(h); await b.open(h, {}); await all();
    await b.tap("routinebutton.robbi_morgen"); assert.deepEqual(await sent(), []); assert.match(await b.text(), /Not sent: /);
    await b.tap("resetbutton.robbi_reset"); assert.equal(await b.run("fired.length"), 0);
  }
});

test("rooms changed in the Roborock app since they were matched: the card says what to do", async () => {
  const h = makeHome(); h.maps[0].rooms = { 16: "P", 17: "A" };
  await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll("[data-act=pick]").length'), 0);
  assert.match(await b.text(), /2 rooms changed in the Roborock app.*Map vacuum segments to areas/s);
});

test("a problem sensor that cannot be read earns no green tick", async () => {
  for (const id of ["sensor.station_fehler", "sensor.robbi_fehler"]) {
    const h = makeHome(); h.states[id].state = "unknown"; await b.open(h, {});
    assert.doesNotMatch(await b.text(), /No problems reported|Ready/); assert.match(await b.text(), /Cannot tell whether there is a problem/);
  }
});

test("a mode the robot does not report keeps its row and says so", async () => {
  const h = makeHome(); h.states["select.robbi_modus"].state = "unknown";
  await b.open(h, {}); await b.tap("map"); await b.tap("panel"); assert.match(await b.text(), /Mode\s*not reported right now/);
});

test("a map picture that does not load is a message, not a broken image", async () => {
  const h = makeHome(); h.states["image.robbi_eg"].attributes.entity_picture = "/missing.png";
  await b.open(h, {}); await b.tap("map"); await wait(250);
  assert.equal(await b.run('card.shadowRoot.querySelectorAll(".mapbox img").length'), 0); assert.match(await b.text(), /map could not be loaded/);
  assert.deepEqual(await b.run('[...card.shadowRoot.querySelectorAll(".rooms [data-act=pick]")].map((e) => e.dataset.arg)'), ["atelier", "pantry"], "the rooms are buttons");
  const t = Math.round(T0 + 1800), g = { ...makeHome(), shots: [`${t}.png`] }; await b.open(g, makeHistory());
  await b.run('(() => { const ws = home.callWS; home.callWS = async (m) => m.type === "media_source/resolve_media" ? { url: "/missing.png" } : ws(m); })()');
  await b.tap("history"); await wait(150); await b.tap(`open${t}`); await wait(250);
  assert.match(await b.text(), /saved map could not be loaded/i);
  await b.size(390, 844); await wait(150); assert.match(await b.text(), /saved map could not be loaded/i, "on a phone too"); await b.size(1280, 850);
});

test("a map renamed in the app: the card says to reload, not that there is no map", async () => {
  const h = makeHome(); h.maps = [{ ...h.maps[0], name: "Home" }]; h.states["select.robbi_karte"].state = "Home";
  delete h.states["image.robbi_og"]; delete h.entities["image.robbi_og"];
  await b.open(h, {}); await b.tap("map"); await wait(200);
  assert.match(await b.text(), /Reload the Roborock integration/); assert.doesNotMatch(await b.text(), /No map from the robot yet/);
});

test("rooms are checked with the robot at the moment of sending, not when the page was opened", async () => {
  const start = async (change) => { await b.open(makeHome(), {}); await b.tap("map"); await wait(200); await b.tap("pickatelier"); await all(); await b.run(change + "; 0"); await b.tap("gostart"); await wait(150); return [await sent(), await b.text()]; };
  const [a, said] = await start('home.maps = [{ ...home.maps[0], rooms: { 16: "P", 17: "A" } }]'); // the page stayed open while the app swapped the rooms
  assert.deepEqual(a, []); assert.match(said, /Not sent: your rooms changed/);
  const [c, err] = await start("home.maps = null"); assert.deepEqual(c, []); assert.match(err, /Not sent: could not check your rooms/);
  const [d] = await start('const ws = home.callWS; home.callWS = async (m) => { await new Promise((r) => setTimeout(r, 100)); return ws(m); }; card.shadowRoot.querySelector(".go").click()');
  assert.deepEqual(d, [["vacuum.clean_area", "vacuum.robbi", { cleaning_area_id: ["atelier"] }]], "two quick presses are one clean");
  const [e] = await start('const w = home.callWS; home.callWS = async (m) => { const r = await w(m); set("vacuum.robbi", "cleaning"); return r; }');
  assert.deepEqual(e, [], "it started on something else during the check");
});

test("saved maps that cannot be listed are not passed off as none saved", async () => {
  for (const [shotsError, says] of [[{ code: "unauthorized" }, true], [undefined, false]]) {
    await b.open({ ...makeHome(), shotsError }, makeHistory()); await b.tap("history"); await wait(100); await b.tap(`open${T0 + 1800}`); await wait(100);
    assert.equal(/saved map could not be loaded/i.test(await b.text()), says);
  }
});

test("a clean that ends while History is open appears in it", async () => {
  await b.open(makeHome(), makeHistory()); await b.run('customElements.get("saros-20-card").LATER = [50, 300]; 0'); await b.tap("history"); await wait(100); await all();
  const n = () => b.run('card.shadowRoot.querySelectorAll(".run").length'), before = await n(), t = T0 + 2 * 86400, iso = (s) => new Date(s * 1000).toISOString();
  await b.run(`history_["sensor.robbi_beginn"].push({ s: "${iso(t)}", lu: ${t + 601} }); history_["sensor.robbi_ende"].push({ s: "${iso(t + 600)}", lu: ${t + 601} }); set("sensor.robbi_ende", "${iso(t + 600)}"); 0`);
  await wait(500); assert.equal(await n(), before + 1);
  const asked = (await all()).map((c) => c[1]); assert.ok(asked.includes("media_source/browse_media"), "its map is looked for too");
  await b.tap("home"); await b.run(`set("sensor.robbi_ende", "${iso(t + 700)}"); 0`); await wait(450); assert.deepEqual(await all(), [], "not while History is closed");
});

test("Dock during the check of the rooms cancels the clean", async () => {
  await b.open(makeHome(), {}); await b.tap("map"); await wait(200); await b.tap("pickatelier"); await all();
  await b.run("window.slow = new Promise((r) => setTimeout(r, 600)); 0"); await b.tap("gostart"); await b.tap("dock"); await wait(800);
  assert.deepEqual(await sent(), [["vacuum.return_to_base", "vacuum.robbi", {}]]);
});

test("a dock warning does not hide what the robot is doing", async () => {
  const look = async (opts, change = () => {}) => { const h = makeHome(opts); h.states["binary_sensor.station_schmutz"].state = "on"; change(h); await b.open(h, {}); return (await b.run('card.shadowRoot.querySelector(".info").innerText')).trim(); };
  assert.equal(await look({ vacuum: "cleaning", job: "on" }), "Dirty water tank needs attention · Atelier · 42 m²");
  assert.equal(await look({ vacuum: "paused", job: "on" }), "Dirty water tank needs attention · Paused · Atelier · 42 m²");
  assert.equal(await look({ job: "on" }), "Dirty water tank needs attention · Clean not finished");
  const dry = (h) => { h.entities["sensor.trocken"] = { entity_id: "sensor.trocken", translation_key: "mop_drying_remaining_time", platform: "roborock", device_id: "dev-dock" }; h.states["sensor.trocken"] = { entity_id: "sensor.trocken", state: "90", attributes: {} }; };
  assert.match(await look({}, dry), /^Dirty water tank needs attention · Drying the mop · 90/);
  assert.equal(await look({}), "Dirty water tank needs attention", "nothing going on: only the warning");
  await b.size(390, 844); await look({ vacuum: "cleaning", job: "on" }); assert.equal(await b.run('document.documentElement.scrollWidth <= innerWidth && (() => { const i = card.shadowRoot.querySelector(".info"); return i.scrollHeight <= i.clientHeight + 1; })()'), true, "it fits on a phone"); await b.size(1280, 850);
});

test("a right-click does not hold back the drawing", async () => {
  await b.open(makeHome(), {});
  await b.run('card.shadowRoot.getElementById("ui").dispatchEvent(new PointerEvent("pointerdown", { button: 2, bubbles: true, composed: true })); set("vacuum.robbi", "cleaning"); set("sensor.robbi_zustand", "segment_cleaning"); 0');
  assert.match(await b.text(), /81%\s*Cleaning/);
});
