import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.js";
import { makeHome, makeHistory, T0 } from "./home.js";

let b;
before(async () => { b = await launch(); });
after(async () => { await b.close(); });
const sent = async () => (await b.run("calls.splice(0)")).filter((c) => c[0] !== "ws");

test("history: list, one run, back", async () => {
  await b.size(1280, 850);
  await b.open(makeHome(), makeHistory());
  await b.tap("history");
  assert.match(await b.text(), /3\/4, 09:00/);
  await b.tap(`open${T0 + 1800}`);
  const t = await b.text();
  for (const x of ["Cleaning finished", "Atelier", "Pantry", "Paused ×1", "Bin emptied ×1", "Emptying the bin"]) assert.ok(t.includes(x), x);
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
    await b.open(makeHome(), {}, { map_rotation }); await b.tap("map");
    await b.run("new Promise((r) => setTimeout(r, 200))");
    return b.run('(() => { const i = card.shadowRoot.querySelector(".mapbox img"); return [i.naturalWidth, i.naturalHeight, i.src.slice(0, 10)]; })()');
  };
  assert.deepEqual(await dims("0"), [510, 320, "data:image"]); // drawn at 40..550 x 40..360 in a 600x400 picture
  assert.deepEqual(await dims("90"), [320, 510, "data:image"]);
});

test("a routine deleted in the app gets no tile", async () => {
  await b.open(makeHome(), {});
  assert.equal(await b.run('card.shadowRoot.querySelectorAll("[data-act=routine]").length'), 2);
});
