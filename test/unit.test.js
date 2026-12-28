import test from "node:test";
import assert from "node:assert/strict";
import { resolve, roomsFrom, runsFrom, finished } from "../dist/saros-20-card.js";
import { makeHome, makeHistory, T0 } from "./home.js";

test("finds the robot's and its dock's entities, and nobody else's", () => {
  const r = resolve(makeHome(), "vacuum.robbi");
  assert.equal(r.ok, true);
  assert.equal(r.battery, "sensor.robbi_akku");
  assert.equal(r.status, "sensor.robbi_zustand");
  assert.equal(r.dockError, "sensor.station_fehler");
  assert.deepEqual(r.routines, ["button.robbi_abend", "button.robbi_geloescht", "button.robbi_morgen"]);
  assert.deepEqual(r.parts.map((p) => [p.name, p.reset]), [["Main brush", "button.robbi_reset"], ["Filter", undefined], ["Dock strainer", undefined]]);
});
test("a vacuum of another integration, or a missing one, is refused", () => {
  assert.equal(resolve(makeHome(), "vacuum.different_brand").ok, false);
  assert.equal(resolve(makeHome(), "vacuum.nope").ok, false);
});
test("only rooms of the loaded map are offered", () => {
  const h = makeHome();
  assert.deepEqual(roomsFrom(h, h.entry, "Ground").map((r) => r.id), ["atelier", "pantry"]);
  assert.deepEqual(roomsFrom(h, h.entry, "Upstairs").map((r) => r.id), ["attic"]);
  assert.deepEqual(roomsFrom(h, h.entry, undefined).map((r) => r.id), ["atelier", "attic", "pantry"]);
  assert.deepEqual(roomsFrom(h, { options: {} }, "Ground"), []);
});
test("unnamed maps match Home Assistant's 'Map 0'", () => {
  const h = makeHome();
  const entry = { options: { vacuum: { area_mapping: { atelier: ["0_1"], attic: ["1_1"] }, last_seen_segments: [{ id: "0_1", group: "" }, { id: "1_1", group: "" }] } } };
  assert.deepEqual(roomsFrom(h, entry, "Map 0").map((r) => r.id), ["atelier"]);
});
test("runs come out of plain recorder history", () => {
  const ids = resolve(makeHome(), "vacuum.robbi");
  const [cut, done, old] = runsFrom(makeHistory(), ids, (id) => id);
  assert.equal(done.begin, T0);
  assert.equal(done.area, 42.4);
  assert.equal(done.mins, 30);
  assert.equal(done.ok, true); // paused, resumed, finished
  assert.equal(done.routine, "button.robbi_morgen");
  assert.deepEqual(done.steps, [{ s: 60, v: "Atelier" }, { s: 930, v: "Pantry" }]); // Hall was driven through
  assert.equal(cut.ok, false); // sent home from a pause
  assert.equal(cut.routine, undefined);
  assert.equal(old.ok, null); // older than the status history: unknown, not a guess
  assert.equal(old.events.length, 0);
});
test("finished: rule edges", () => {
  const f = (...v) => finished(v.map((x) => ({ v: x })));
  assert.equal(f("segment_mopping", "washing_the_mop", "segment_mopping", "returning_home", "charging"), true);
  assert.equal(f("charging", "returning_home"), false);
  assert.equal(f("segment_cleaning"), null);
  assert.equal(f(), null);
});
test("no history at all is an empty list", () => assert.deepEqual(runsFrom({}, resolve(makeHome(), "vacuum.robbi"), String), []));
