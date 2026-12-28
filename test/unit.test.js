import test from "node:test";
import assert from "node:assert/strict";
import { resolve, roomsFrom, runsFrom, finished, segmentsFrom, traceRooms } from "../dist/saros-20-card.js";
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
// a picture of w x h map cells, 4 pixels each; paint = [[colour, x0, y0, x1, y1], ...] in cells
function picture(w, h, paint) {
  const px = new Uint8Array(w * h * 64);
  for (let y = 0; y < h * 4; y++) for (let x = 0; x < w * 4; x++) {
    let c = [0, 0, 0];
    for (const [rgb, x0, y0, x1, y1] of paint) if (x >= x0 * 4 && x < x1 * 4 && y >= y0 * 4 && y < y1 * 4) c = rgb;
    px.set([...c, 255], (y * w * 4 + x) * 4);
  }
  return [px, w * 4, h * 4];
}
const C = { r1: [240, 178, 122], r2: [133, 193, 233], r3: [217, 136, 128], path: [147, 194, 238], grey: [93, 109, 126] };

test("a traced room keeps its shape under a path and furniture", () => {
  const pic = picture(60, 40, [[C.r1, 5, 5, 30, 35], [C.r3, 31, 5, 55, 35], [C.path, 5, 18, 55, 19], [C.grey, 10, 8, 18, 14]]);
  const t = traceRooms(...pic, [{ n: 1, area: "a" }, { n: 3, area: "b" }]);
  assert.deepEqual(t.rooms.map((r) => r.area).sort(), ["a", "b"]);
  for (const r of t.rooms) assert.equal(r.points.split(" ").length, 4, "a plain rectangle");
  assert.notEqual(t.rooms[0].rgb, t.rooms[1].rgb);
  assert.deepEqual([t.w, t.h], [56, 36]);
  const long = traceRooms(...picture(60, 40, [[C.r1, 5, 5, 55, 11]]), [{ n: 1, area: "a" }]);
  assert.ok(Math.abs(long.rooms[0].x - long.w / 2) < 2, "the label of a long room sits in its middle");
  assert.deepEqual([90, 270].map((d) => { const q = traceRooms(...pic, [{ n: 1, area: "a" }], d); return [q.w, q.h]; }), [[36, 56], [36, 56]]);
});
test("rooms 2 and 12 share a colour: with both on the map neither is guessed", () => {
  const pic = picture(60, 40, [[C.r2, 5, 5, 25, 35], [C.r2, 35, 5, 55, 35], [C.r3, 26, 5, 34, 35]]);
  const t = traceRooms(...pic, [{ n: 2, area: "a" }, { n: 12, area: "b" }, { n: 3, area: "c" }]);
  assert.deepEqual(t.rooms.map((r) => r.area).filter(Boolean), ["c"]);
  assert.equal(traceRooms(...pic, [{ n: 12, area: "b" }]).rooms.find((r) => r.area).area, "b", "alone it is certain");
});
test("nothing to trace is null", () => {
  assert.equal(traceRooms(...picture(20, 20, []), [{ n: 1, area: "a" }]), null);
  assert.equal(traceRooms(...picture(20, 20, [[C.r1, 2, 2, 18, 18]]), []), null);
  assert.equal(traceRooms(new Uint8Array(0), 0, 0, [{ n: 1, area: "a" }]), null);
});
test("room numbers come from the loaded map only", () => {
  const { entry } = makeHome();
  assert.deepEqual(segmentsFrom(entry, "Ground"), [{ n: 16, area: "atelier" }, { n: 17, area: "pantry" }]);
  assert.deepEqual(segmentsFrom(entry, "Unknown floor"), [], "two floors and no idea which: do not guess");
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
test("a clean of the dock's own room still names the room", () => {
  const at = (t) => new Date(t * 1000).toISOString(), row = (t, s) => ({ s, lu: t }), b = T0;
  const h = { b: [row(b + 130, at(b))], e: [row(b + 130, at(b + 120))], r: [row(b - 5000, "Utility")], s: [row(b - 5000, "charging"), row(b + 30, "segment_cleaning"), row(b + 121, "returning_home")] };
  assert.deepEqual(runsFrom(h, { begin: "b", end: "e", room: "r", status: "s" }, String)[0].steps, [{ s: 0, v: "Utility" }]);
});
test("finished: rule edges", () => {
  const f = (...v) => finished(v.map((x) => ({ v: x })));
  assert.equal(f("segment_mopping", "washing_the_mop", "segment_mopping", "returning_home", "charging"), true);
  assert.equal(f("charging", "returning_home"), false);
  assert.equal(f("segment_cleaning"), null);
  assert.equal(f(), null);
});
test("no history at all is an empty list", () => assert.deepEqual(runsFrom({}, resolve(makeHome(), "vacuum.robbi"), String), []));
