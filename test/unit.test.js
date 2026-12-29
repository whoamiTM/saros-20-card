import test from "node:test";
import assert from "node:assert/strict";
import { activity, resolve, roomsFrom, runsFrom, finished, segmentsFrom, traceRooms, placeNames } from "../dist/saros-20-card.js";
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
  const h = makeHome(), ids = (maps, name, entry = h.entry) => roomsFrom(h, entry, maps, name).map((r) => r.id);
  assert.deepEqual(ids(null, "Ground"), [], "the robot's own list could not be read: the saved one can be out of date");
  for (const maps of [h.maps]) {
    assert.deepEqual(ids(maps, "Ground"), ["atelier", "pantry"]);
    assert.deepEqual(ids(maps, "Upstairs"), ["attic"]);
    assert.deepEqual(ids(maps, undefined), [], "two floors and no idea which: offer nothing");
    assert.deepEqual(ids(maps, "Ground", { options: {} }), []);
  }
  const renamed = structuredClone(h.maps); renamed[1].name = "Attic floor"; // in the app, after the areas were mapped
  assert.deepEqual(ids(renamed, "Attic floor"), ["attic"]);
  const gone = structuredClone(h.maps); delete gone[0].rooms[17];
  assert.deepEqual(ids(gone, "Ground"), ["atelier"], "a room the robot no longer has is not offered");
});
test("unnamed maps match Home Assistant's 'Map 0'", () => {
  const h = makeHome(), maps = [{ flag: 0, name: "", rooms: { 1: "x" } }, { flag: 1, name: null, rooms: { 1: "y" } }];
  const entry = { options: { vacuum: { area_mapping: { atelier: ["0_1"], attic: ["1_1"] }, last_seen_segments: [{ id: "0_1", group: "" }, { id: "1_1", group: "" }] } } };
  assert.deepEqual(roomsFrom(h, entry, maps, "Map 0").map((r) => r.id), ["atelier"]);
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
  assert.deepEqual([90, 270].map((d) => { const q = traceRooms(...pic, [{ n: 1, area: "a" }, { n: 3 }], d); return [q.w, q.h]; }), [[36, 56], [36, 56]]);
});
test("rooms 2 and 12 share a colour: with both on the map neither is guessed", () => {
  const pic = picture(60, 40, [[C.r2, 5, 5, 25, 35], [C.r2, 35, 5, 55, 35], [C.r3, 26, 5, 34, 35]]);
  const t = traceRooms(...pic, [{ n: 2, area: "a" }, { n: 12, area: "b" }, { n: 3, area: "c" }]);
  assert.deepEqual(t.rooms.map((r) => r.area).filter(Boolean), ["c"]);
  const alone = picture(60, 40, [[C.r2, 5, 5, 25, 35], [C.r3, 26, 5, 34, 35]]);
  assert.equal(traceRooms(...alone, [{ n: 12, area: "b" }, { n: 3 }]).rooms.find((r) => r.area).area, "b", "alone it is certain");
});
test("a room the robot's list leaves out: no shape gets a name it may not have", () => {
  const segs = [{ n: 2, area: "bath" }, { n: 3, area: "hall" }]; // the picture also has room 12 (colour of 2) or 1
  const apart = traceRooms(...picture(80, 40, [[C.r2, 5, 5, 20, 20], [C.r3, 21, 5, 34, 35], [C.r2, 36, 5, 75, 35]]), segs);
  assert.deepEqual(apart.rooms.map((r) => r.area).filter(Boolean), ["hall"], "two pieces in one colour: neither is bath");
  assert.equal(traceRooms(...picture(80, 40, [[C.r2, 5, 5, 20, 20], [C.r3, 21, 5, 34, 35], [C.r1, 36, 5, 75, 35]]), segs), null, "a colour nobody owns: the list is incomplete, so nothing is certain");
  const speck = traceRooms(...picture(80, 40, [[C.r2, 5, 5, 20, 35], [C.r3, 21, 5, 34, 35], [C.r2, 40, 5, 43, 8], [C.r1, 50, 5, 54, 9]]), segs);
  assert.deepEqual(speck.rooms.map((r) => r.area).sort(), ["bath", "hall"], "specks do not count");
});
test("a small listed room does not lend its name to a large unlisted one in the same colour", () => {
  const segs = [{ n: 2, area: "bath" }, { n: 3, area: "hall" }]; // room 12 has no name, so the robot does not list it
  const t = traceRooms(...picture(260, 170, [[C.r2, 5, 5, 35, 35], [C.r3, 36, 5, 74, 35], [C.r2, 75, 5, 205, 145]]), segs);
  assert.deepEqual(t.rooms.map((r) => r.area).filter(Boolean), ["hall"]);
});
test("nothing to trace is null", () => {
  assert.equal(traceRooms(...picture(20, 20, []), [{ n: 1, area: "a" }]), null);
  assert.equal(traceRooms(...picture(20, 20, [[C.r1, 2, 2, 18, 18]]), []), null);
  assert.equal(traceRooms(new Uint8Array(0), 0, 0, [{ n: 1, area: "a" }]), null);
});
test("room numbers come from the robot's own list of the loaded map", () => {
  const { entry, maps } = makeHome();
  assert.deepEqual(segmentsFrom(entry, maps, "Ground"), [{ n: 3, area: undefined }, { n: 4, area: undefined }, { n: 16, area: "atelier" }, { n: 17, area: "pantry" }]);
  assert.deepEqual(segmentsFrom(entry, maps, "Unknown floor"), []);
  assert.deepEqual(segmentsFrom(entry, null, "Ground"), [], "without that list nothing is traced: the saved one can be out of date");
  // room 12 was added in the app; it shares its colour with room 2, which is all the saved list knows
  const old = { options: { vacuum: { area_mapping: { kitchen: ["0_2"], hall: ["0_3"] }, last_seen_segments: [{ id: "0_2", group: "Ground" }, { id: "0_3", group: "Ground" }] } } };
  const now = [{ flag: 0, name: "Ground", rooms: { 2: "Kitchen", 3: "Hall", 12: "New room" } }];
  const t = traceRooms(...picture(80, 40, [[C.r2, 5, 5, 20, 20], [C.r3, 21, 5, 34, 35], [C.r2, 36, 5, 75, 35]]), segmentsFrom(old, now, "Ground"));
  assert.deepEqual(t.rooms.map((r) => r.area).filter(Boolean), ["hall"], "the big new room is not called kitchen");
});
test("what happened after the last trip home counts", () => {
  const f = (...v) => finished(v.map((x) => ({ v: x })));
  assert.equal(f("segment_cleaning", "returning_home", "charging", "segment_cleaning", "error"), null);
  assert.equal(f("segment_cleaning", "returning_home", "charging", "segment_cleaning", "returning_home", "charging"), true);
});
const one = (rows) => { const at = (t) => new Date(t * 1000).toISOString(), row = ([t, s]) => ({ s: String(s), lu: T0 + t });
  return runsFrom({ b: [row([-9000, at(T0 - 90000)]), row([1802, at(T0)])], e: [row([-9000, at(T0 - 80000)]), row([1802, at(T0 + 1800)])],
    s: [[-9000, "charging"], [30, "segment_cleaning"], [1802, "returning_home"]].map(row), r: (rows.r || []).map(row), a: (rows.a || []).map(row), t: (rows.t || []).map(row) },
  { begin: "b", end: "e", room: "r", status: "s", area: "a", time: "t" }, String)[0]; };
test("the room it started in is a step too, if it stayed to clean it", () => {
  assert.deepEqual(one({ r: [[-5000, "Kitchen"], [1200, "Hall"]] }).steps, [{ s: 0, v: "Kitchen" }, { s: 1200, v: "Hall" }]);
  assert.deepEqual(one({ r: [[-5000, "Kitchen"], [60, "Hall"]] }).steps, [{ s: 60, v: "Hall" }], "only left the dock from there");
});
test("a sensor that went blank is unknown, not its last value", () => {
  assert.deepEqual(one({ r: [[-5000, "Dock"], [40, "Kitchen"], [50, "unknown"], [900, "Hall"]] }).steps, [{ s: 900, v: "Hall" }], "ten seconds in the kitchen are no clean kitchen");
  assert.deepEqual(one({ r: [[-5000, "unavailable"]] }).steps, []);
  const x = one({ a: [[-9000, 42], [10, "unavailable"]], t: [[-9000, 30], [20, 0], [600, 9], [700, "unknown"]] });
  assert.deepEqual([x.area, x.mins], [NaN, NaN]);
  assert.equal(one({ a: [[-9000, 42], [20, 0], [1700, 31]] }).area, 31);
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
test("a robot that went home to charge long before the clean ended is not called finished", () => {
  const at = (t) => new Date((T0 + t) * 1000).toISOString(), row = (t, s) => ({ s, lu: T0 + t });
  const ok = (home, end) => runsFrom({ b: [row(end + 1, at(0))], e: [row(end + 1, at(end))], s: [row(-9000, "charging"), row(5, "segment_cleaning"), row(home, "returning_home"), row(home + 60, "charging")] }, { begin: "b", end: "e", status: "s" }, String)[0].ok;
  assert.equal(ok(1000, 4000), null, "docked at 1000 s, given up at 4000 s");
  assert.equal(ok(4002, 4000), true); assert.equal(ok(3950, 4000), true);
});
test("finished: rule edges", () => {
  const f = (...v) => finished(v.map((x) => ({ v: x })));
  assert.equal(f("segment_mopping", "washing_the_mop", "segment_mopping", "returning_home", "charging"), true);
  assert.equal(f("charging", "returning_home"), false);
  assert.equal(f("segment_cleaning"), null);
  assert.equal(f(), null);
});
test("paused and sent on during the trip home is a finished clean", () => {
  const f = (...v) => finished(v.map((x) => ({ v: x })));
  assert.equal(f("segment_cleaning", "returning_home", "paused", "returning_home", "charging"), true);
  assert.equal(f("segment_cleaning", "paused", "returning_home", "charging"), false, "sent home from a pause is not");
});
// every status the integration can report (python-roborock RoborockStateCode), with the vacuum state Core gives it
const CORE = { starting: "idle", charger_disconnected: "idle", idle: "idle", remote_control_active: "cleaning", cleaning: "cleaning", returning_home: "returning", manual_mode: "cleaning", charging: "docked", charging_problem: "error", paused: "paused", spot_cleaning: "cleaning", error: "error", shutting_down: "idle", updating: "docked", docking: "returning", going_to_target: "cleaning", zoned_cleaning: "cleaning", segment_cleaning: "cleaning", emptying_the_bin: "docked", washing_the_mop: "docked", going_to_wash_the_mop: "returning", attaching_the_mop: "docked", detaching_the_mop: "docked", charging_complete: "docked", device_offline: "error",
  ...Object.fromEntries(["in_call", "mapping", "egg_attack", "patrol", "locked", "air_drying_stopping", "robot_status_mopping", "clean_mop_cleaning", "clean_mop_mopping", "segment_mopping", "segment_clean_mop_cleaning", "segment_clean_mop_mopping", "zoned_mopping", "zoned_clean_mop_cleaning", "zoned_clean_mop_mopping", "back_to_dock_washing_duster"].map((x) => [x, "unknown"])) };
test("every status has a meaning, and a button that fits it", () => {
  for (const [status, vacuum] of Object.entries(CORE)) {
    const [on, off, blank] = ["on", "off", undefined].map((job) => activity(vacuum, status, job));
    assert.notEqual(off.kind, "unknown", status); assert.equal(off.detail, true, status);
    if (["idle", "docked", "error"].includes(off.kind)) assert.deepEqual([on.main, off.main, blank.main], ["resume", "start", "start"], status);
  }
  const main = (status, job = "off") => activity(CORE[status], status, job).main;
  for (const x of ["segment_cleaning", "patrol", "segment_mopping", "returning_home", "going_to_wash_the_mop"]) assert.equal(main(x), "pause", x);
  for (const x of ["updating", "device_offline", "locked", "in_call", "shutting_down"]) assert.deepEqual([main(x), main(x, "on")], ["none", "none"], x);
  assert.deepEqual([main("washing_the_mop", "on"), main("washing_the_mop"), main("emptying_the_bin")], ["none", "start", "start"]);
});
test("without a usable status the vacuum's own state decides", () => {
  for (const status of [undefined, "unknown", "unavailable", "something_new", "charging"]) {
    assert.deepEqual(["cleaning", "returning", "paused", "error"].map((v) => { const a = activity(v, status, "off"); return [a.main, a.detail]; }), [["pause", false], ["pause", false], ["resume", false], ["start", false]], status);
    assert.equal(activity(undefined, status, "on").kind, "offline"); assert.equal(activity("unavailable", status, "on").main, "none");
  }
  assert.deepEqual([activity("unknown", undefined, "on").kind, activity("unknown", "something_new", "off").main], ["unknown", "none"]);
});
test("no history at all is an empty list", () => assert.deepEqual(runsFrom({}, resolve(makeHome(), "vacuum.robbi"), String), []));
test("a room number that now means another room is neither offered nor drawn with the old name", () => {
  const h = makeHome(); h.maps[0].rooms = { 16: "P", 17: "A", 3: "x", 4: "y" }; // mapped as 16 = A, 17 = P; redrawn in the app since
  assert.deepEqual(roomsFrom(h, h.entry, h.maps, "Ground"), []);
  assert.deepEqual(segmentsFrom(h.entry, h.maps, "Ground").filter((x) => x.area), []);
  h.maps[0].rooms = { 16: "A", 17: "New name" };
  assert.deepEqual(roomsFrom(h, h.entry, h.maps, "Ground").map((r) => r.id), ["atelier"], "only the changed one");
});

test("the map's blue background (an option of the integration) is outside, like black", () => {
  const rooms = [[C.r1, 30, 30, 55, 60], [C.r3, 56, 30, 80, 60]], segs = [{ n: 1, area: "a" }, { n: 3, area: "b" }];
  const plain = traceRooms(...picture(120, 100, rooms), segs), blue = traceRooms(...picture(120, 100, [[[19, 87, 148], 0, 0, 120, 100], ...rooms]), segs);
  assert.deepEqual(blue, plain);
});

test("a room carpeted to its walls keeps its own shape and name", () => {
  const carpet = [169, 247, 169], segs = [{ n: 2, area: "kitchen" }, { n: 3, area: "bedroom" }];
  const checks = (x0, y0, x1, y1) => { const out = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if ((x + y) % 2) out.push([carpet, x, y, x + 1, y + 1]); return out; };
  const rooms = [[C.grey, 4, 4, 91, 61], [C.r2, 5, 5, 40, 60], [C.r3, 41, 5, 90, 60]], bare = traceRooms(...picture(100, 66, rooms), segs);
  assert.deepEqual(bare.rooms.map((r) => r.area).sort(), ["bedroom", "kitchen"]);
  for (const [what, x0, y0] of [["wall to wall", 41, 5], ["one bare corner", 41, 13]]) {
    const t = traceRooms(...picture(100, 66, [...rooms, ...checks(x0, y0, 90, 60)]), segs);
    assert.deepEqual(t.rooms.map((r) => [r.area, r.points]), bare.rooms.map((r) => [r.area, r.points]), what);
  }
  const both = traceRooms(...picture(100, 66, [...rooms, ...checks(5, 5, 40, 60), ...checks(41, 5, 90, 60)]), segs);
  assert.deepEqual(both.rooms.map((r) => [r.area, r.points]), bare.rooms.map((r) => [r.area, r.points]), "both carpeted");
});

test("names on the phone map: smaller, on more lines or without icon, but whole, apart and on the map", () => {
  const measure = (l) => ({ w: l.length * 0.55, h: 1.15 }), map = { w: 294, h: 200 };
  const room = (id, name, x, y, w, h) => ({ id, name, x: x + w / 2, y: y + h / 2, loop: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const put = (...rooms) => Object.fromEntries(placeNames(rooms, map, measure));
  assert.deepEqual(put(room("k", "Kitchen", 0, 0, 150, 100)).k, { x: 75, y: 50, size: 10, lines: ["Kitchen"], icon: "beside", over: false }, "room enough: one line in the middle");
  assert.deepEqual(put(room("g", "Guest Bathroom", 0, 0, 56, 60)).g.lines, ["Guest", "Bathroom"]);
  assert.deepEqual(put(room("w", "Wohn-/Esszimmer", 0, 0, 60, 60)).w.lines, ["Wohn-/", "Esszimmer"]);
  const z = put(room("s", "Schlafzimmer", 0, 0, 60, 60)).s; assert.deepEqual([z.lines, z.size, z.icon], [["Schlafzimmer"], 8, "above"], "one word is never split");
  const l = put({ id: "l", name: "Living Room", x: 20, y: 60, loop: [[0, 0], [40, 0], [40, 100], [200, 100], [200, 160], [0, 160]] }).l; assert.ok(l.y > 100 && l.size === 10, "an L: where there is room for it");
  const lines = (name, w, h = 80) => put(room("r", name, 0, 0, w, h)).r;
  assert.deepEqual(lines("Kids / Play  Room", 40).lines, ["Kids /", "Play", "Room"], "three lines, odd spaces"); assert.deepEqual(lines("Garage/Werkstatt", 58).lines, ["Garage/", "Werkstatt"]);
  assert.equal(lines("Bathroom", 45).size, 9, "no smaller than it must be");
  const o = put(room("t", "Bathroom", 100, 0, 30, 60)).t; assert.deepEqual([o.lines, o.over], [["Bathroom"], true], "a little too long: over the edge, whole");
  const half = (w) => put(room("t", "Bathroom", 100, 0, w, 60)).t.lines.length; assert.deepEqual([half(24), half(16)], [1, 0], "at least half of a name is at home, else a button");
  // a word far too long for its room cannot be shown on the map: no lines, so the card adds a button
  const d = put(room("d", "Donaudampfschifffahrtsraum", 100, 0, 30, 60), room("k", "Kitchen", 130, 0, 150, 100)); assert.deepEqual([d.d.lines, d.d.icon, d.k.lines], [[], "above", ["Kitchen"]]);
});
