/*!
 * saros-20-card: an app-style dashboard card for the Roborock Saros 20 in Home Assistant.
 * Unofficial. Not affiliated with or endorsed by Roborock. MIT License.
 * This file is the source: there is no build step.
 */
const VERSION = "0.3.2";
const TAG = "saros-20-card";
const DOMAIN = "roborock";
// where the blueprint saves one map picture per clean, as <end of the clean, unix time>.png
const SHOTS = "media-source://media_source/local/saros-20-card";

/* ---------------------------------------------------------------- lookups */

// role -> [entity domain, Roborock translation_key]. Translation keys do not change when a
// user renames an entity or runs Home Assistant in another language; entity ids do.
const ROLES = {
  job: ["binary_sensor", "in_cleaning"],
  status: ["sensor", "status"],
  room: ["sensor", "current_room"],
  progress: ["sensor", "clean_percent"],
  area: ["sensor", "cleaning_area"],
  time: ["sensor", "cleaning_time"],
  begin: ["sensor", "last_clean_start"],
  end: ["sensor", "last_clean_end"],
  totalArea: ["sensor", "total_cleaning_area"],
  totalTime: ["sensor", "total_cleaning_time"],
  totalCount: ["sensor", "total_cleaning_count"],
  vacuumError: ["sensor", "vacuum_error"],
  dockError: ["sensor", "dock_error"],
  drying: ["sensor", "mop_drying_remaining_time"],
  waterShortage: ["binary_sensor", "water_shortage"],
  cleanWater: ["binary_sensor", "clean_box_empty"],
  dirtyWater: ["binary_sensor", "dirty_box_full"],
  detergent: ["binary_sensor", "clean_fluid_empty"],
  mode: ["select", "cleaning_mode"],
  water: ["select", "mop_intensity"],
  route: ["select", "mop_mode"],
  selectedMap: ["select", "selected_map"],
};

// Wear parts: time-left sensor, reset button, label, full life in hours (python-roborock's
// constants), and what to have done before resetting.
const PARTS = [
  ["main_brush_time_left", "reset_main_brush_consumable", "Main brush", 300, "fitting a new main brush"],
  ["side_brush_time_left", "reset_side_brush_consumable", "Side brush", 200, "fitting a new side brush"],
  ["filter_time_left", "reset_air_filter_consumable", "Filter", 150, "fitting a new filter"],
  ["sensor_time_left", "reset_sensor_consumable", "Sensors", 30, "wiping the sensors"],
  ["strainer_time_left", "reset_dock_strainer_consumable", "Dock strainer", 150, "cleaning the dock strainer"],
  ["cleaning_brush_time_left", "reset_dock_cleaning_brush_consumable", "Dock brush", 300, "replacing the dock brush"],
];

const HOURS = { s: 1 / 3600, min: 1 / 60, h: 1, d: 24, w: 168 };
const BAD = [undefined, null, "", "unknown", "unavailable"];
const TINTS = ["217,164,65", "64,140,230", "44,190,190", "224,122,95", "150,120,230", "123,216,143"];

// Statuses in which the robot is on the floor working.
const CLEANING = [
  "cleaning", "spot_cleaning", "zoned_cleaning", "segment_cleaning", "robot_status_mopping",
  "clean_mop_cleaning", "clean_mop_mopping", "segment_mopping", "segment_clean_mop_cleaning",
  "segment_clean_mop_mopping", "zoned_mopping", "zoned_clean_mop_cleaning", "zoned_clean_mop_mopping",
];
// What the robot is doing: the ONE reading of it. Every text, icon and button follows from
// activity(); nothing else may look at the vacuum's state or guess from it.
// kind -> [the vacuum states Home Assistant gives for it, the statuses]. Home Assistant has no
// vacuum state for some statuses (a patrol, most mopping ones) and then says "unknown".
const KINDS = {
  working: [["cleaning"], [...CLEANING, "remote_control_active", "manual_mode", "going_to_target", "mapping", "patrol"]],
  returning: [["returning"], ["returning_home", "docking", "going_to_wash_the_mop", "back_to_dock_washing_duster"]],
  paused: [["paused"], ["paused"]],
  idle: [["idle"], ["idle", "charger_disconnected"]],
  docked: [["docked"], ["charging", "charging_complete"]],
  chores: [["docked"], ["washing_the_mop", "emptying_the_bin", "attaching_the_mop", "detaching_the_mop", "air_drying_stopping"]],
  notReady: [["idle", "docked"], ["starting", "shutting_down", "updating", "locked", "in_call", "egg_attack"]],
  error: [["error"], ["error", "charging_problem"]],
  offline: [["error"], ["device_offline"]],
};
/** { kind, main: what the round button does (start | pause | resume | none), open: a clean is
 *  not finished yet, detail: the status sensor can be quoted }. */
export function activity(vacuum, status, job) {
  const open = job === "on";
  let kind = Object.keys(KINDS).find((k) => KINDS[k][1].includes(status) && [...KINDS[k][0], "unknown"].includes(vacuum));
  const detail = !!kind;
  // no status, or one that contradicts the vacuum: the vacuum's own word
  if (vacuum === undefined || vacuum === "unavailable") kind = "offline";
  else if (!kind) kind = { cleaning: "working", returning: "returning", paused: "paused", idle: "idle", docked: "docked", error: "error" }[vacuum] || "unknown";
  // Start goes on with an open clean. The robot turns its own pause into idle after 10 minutes.
  const go = open ? "resume" : "start";
  const main = { working: "pause", returning: "pause", paused: "resume", idle: go, docked: go, error: go, chores: open ? "none" : "start" }[kind] || "none";
  return { kind, main, open, detail };
}

const EVENT_TEXT = {
  paused: "Pause",
  returning_home: "Returning to dock",
  emptying_the_bin: "Auto Emptying",
  washing_the_mop: "Wash Mop",
  attaching_the_mop: "Attaching the mop pads",
  detaching_the_mop: "Detaching the mop pads",
};
const ROOM_STEP_S = 55; // a shorter stay is the robot passing through, not cleaning the room

const esc = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (s) => (s && !BAD.includes(s.state) && !isNaN(parseFloat(s.state)) ? parseFloat(s.state) : null);
const round = (v) => (v === null || v === undefined ? null : v > 0 && v < 1 ? "<1" : String(Math.round(v)));

/** Find every entity the card uses from the vacuum's own device and its dock. */
export function resolve(hass, entity) {
  const reg = hass.entities || {};
  const me = reg[entity];
  const out = { vacuum: entity, parts: [], routines: [], maps: [], ok: false };
  if (!me || me.platform !== DOMAIN || !me.device_id) return out;
  out.ok = true;
  const devices = hass.devices || {};
  const ids = (devices[me.device_id]?.identifiers || []).filter((i) => i[0] === DOMAIN).map((i) => i[1]);
  const mine = new Set([me.device_id]);
  for (const d of Object.values(devices)) {
    if (d.via_device_id === me.device_id) mine.add(d.id);
    if ((d.identifiers || []).some((i) => i[0] === DOMAIN && ids.includes(String(i[1]).replace(/_dock$/, "")))) mine.add(d.id);
  }
  const byKey = {};
  for (const e of Object.values(reg)) {
    if (e.platform !== DOMAIN || !mine.has(e.device_id)) continue;
    const domain = e.entity_id.split(".")[0];
    if (e.translation_key) byKey[`${domain}.${e.translation_key}`] = e.entity_id;
    else if (domain === "button") out.routines.push(e.entity_id); // app routines have a name, not a key
    else if (domain === "image") out.maps.push(e.entity_id);
    else if (domain === "sensor" && hass.states[e.entity_id]?.attributes.device_class === "battery") out.battery = e.entity_id;
  }
  for (const [role, [domain, key]] of Object.entries(ROLES)) out[role] = byKey[`${domain}.${key}`];
  for (const [sensor, reset, name, hours, after] of PARTS) {
    const id = byKey[`sensor.${sensor}`];
    if (id) out.parts.push({ id, reset: byKey[`button.${reset}`], name, hours, after });
  }
  out.routines.sort();
  out.maps.sort();
  return out;
}

/** The one item called `name`, or undefined. Being the only item in the list is no proof: the
 *  others can be disabled or unlisted. It counts only when there is no name to compare. */
const called = (list, name, nameOf) => {
  const x = BAD.includes(name) ? list : list.filter((i) => nameOf(i) === name);
  return x.length === 1 ? x[0] : undefined;
};

/** The floor the robot has loaded: { flag, rooms, names }, or null when that is not certain. `maps`
 *  is the robot's own list (roborock.get_maps). The one Home Assistant saved when the areas were
 *  matched can be out of date, so nothing is ever offered on its word alone. */
function floorOf(maps, mapName) {
  const m = maps && called(maps, mapName, (x) => x.name || `Map ${x.flag}`);
  return m ? { flag: String(m.flag), rooms: new Set(Object.keys(m.rooms || {}).map(Number)), names: m.rooms || {} } : null;
}

/** Which area is which room number of the loaded floor: { of: { area: [numbers] }, changed: [areas] }.
 *  The robot can give a number to another room when its map is changed in the app, and Home
 *  Assistant would then clean that one. So an area counts only while its rooms still have the
 *  names they had when the user matched them. */
function matched(entry, floor) {
  const opt = entry?.options?.vacuum || {}, was = Object.fromEntries((opt.last_seen_segments || []).map((x) => [x.id, x.name]));
  const of = {}, changed = [];
  for (const [area, segs] of Object.entries(opt.area_mapping || {})) {
    const here = (segs || []).map((x) => String(x).split("_")).filter(([flag, n]) => flag === floor.flag && floor.rooms.has(Number(n))).map((x) => Number(x[1]));
    if (!here.length) continue;
    if (here.some((n) => { const a = was[`${floor.flag}_${n}`], b = floor.names[n]; return a && b && a !== b; })) changed.push(area);
    else of[area] = here;
  }
  return { of, changed };
}

/** The rooms that can be cleaned: areas matched to rooms of the loaded floor. The robot silently
 *  ignores rooms of another floor, so without a certain floor there are none. */
export function roomsFrom(hass, entry, maps, mapName) {
  const floor = floorOf(maps, mapName);
  return !floor ? [] : Object.keys(matched(entry, floor).of)
    .map((id) => ({ id, name: hass.areas?.[id]?.name || id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every room number on the loaded floor, each with the area it is matched to (if any). */
export function segmentsFrom(entry, maps, mapName) {
  const floor = floorOf(maps, mapName), area = {};
  if (!floor) return [];
  for (const [id, numbers] of Object.entries(matched(entry, floor).of)) for (const n of numbers) area[n] = id;
  return [...floor.rooms].map((n) => ({ n, area: area[n] }));
}

/* ------------------------------------------------------------ map tracing */

// Home Assistant's map picture paints each room in a colour fixed by its room number
// (vacuum-map-parser's ROOM_COLORS, 1 to 16, then again from the start), so the picture itself
// says which shape is which room. Some numbers share a colour (2 and 12, 8 and 13, 10 and
// 15): if both are on one map nothing tells them apart, so neither is offered as a shape.
const ROOM_COLORS = [
  [240, 178, 122], [133, 193, 233], [217, 136, 128], [52, 152, 219], [205, 97, 85], [243, 156, 18], [88, 214, 141], [245, 176, 65],
  [252, 212, 81], [72, 201, 176], [84, 153, 199], [133, 193, 233], [245, 176, 65], [82, 190, 128], [72, 201, 176], [165, 105, 189],
];
// drawn over rooms: carpet (every other cell of the floor under it), walls and furniture, path, robot, dock
const COVER = [[169, 247, 169], [93, 109, 126], [147, 194, 238], [255, 255, 255], [102, 254, 218]];
const OUTSIDE = [19, 87, 148]; // around the home when "Show background" is on; otherwise nothing or black
const ROOM_MIN = 40; // cells: 0.1 m², anything smaller is a speck
const BITE = 20; // cells: half the widest bite to fill
const PAD = BITE + 1;
const CELL = 4; // the integration draws one map cell as 4 x 4 pixels
const FLAT = ["111,155,232", "44,207,195", "224,122,95", "226,184,74", "150,120,230", "110,190,110"];

/** Trace the rooms of a map picture. px = RGBA bytes. Returns null when there is nothing to
 *  trace, else { w, h, rooms: [{ n, area, points: "x,y x,y", x, y, rgb }] } in map cells;
 *  n and area are missing on a shape that is no known room, or could be two. */
export function traceRooms(px, width, height, segments, turn = 0) {
  const pw = Math.floor(width / CELL), ph = Math.floor(height / CELL);
  if (!pw || !ph || !segments.length) return null;
  const w = pw + 2 * PAD, h = ph + 2 * PAD, size = w * h; // a margin, so close() has room to work in
  const colors = [], owners = [];
  ROOM_COLORS.forEach((c, i) => {
    let k = colors.findIndex((x) => x.join() === c.join());
    if (k < 0) { k = colors.push(c) - 1; owners.push([]); }
    owners[k].push(...segments.filter((s) => (s.n - 1) % 16 === i));
  });
  // 1. every cell: k + 1 = room colour, 0 = outside, -1 = something drawn over a room, -2 = carpet
  const kinds = [...colors, ...COVER], cache = new Map(), cell = new Int8Array(size);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const i = ((y * CELL + 2) * width + x * CELL + 2) * 4;
    if (px[i + 3] < 128) continue;
    const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    let v = cache.get(key);
    if (v === undefined) {
      let best = 25, at = -1;
      kinds.forEach((c, k) => { const d = Math.abs(c[0] - px[i]) + Math.abs(c[1] - px[i + 1]) + Math.abs(c[2] - px[i + 2]); if (d < best) { best = d; at = k; } });
      v = px[i] + px[i + 1] + px[i + 2] < 60 || Math.abs(OUTSIDE[0] - px[i]) + Math.abs(OUTSIDE[1] - px[i + 1]) + Math.abs(OUTSIDE[2] - px[i + 2]) < 25 ? 0 : at < 0 ? -1 : at < colors.length ? at + 1 : at === colors.length ? -2 : -1;
      cache.set(key, v);
    }
    cell[(y + PAD) * w + x + PAD] = v;
  }
  const near = (i) => { const x = i % w, o = []; if (x) o.push(i - 1); if (x < w - 1) o.push(i + 1); if (i >= w) o.push(i - w); if (i < size - w) o.push(i + w); return o; };
  // carpet leaves every other cell of its room bare: a carpet cell belongs to the room most of its neighbours are
  const drawn = cell.slice();
  for (let i = 0; i < size; i++) if (drawn[i] === -2) {
    const by = near(i).map((j) => drawn[j]).filter((v) => v > 0);
    cell[i] = by.length ? by.reduce((a, v) => (by.filter((x) => x === v).length > by.filter((x) => x === a).length ? v : a)) : -1;
  }
  // 2. a lone room-coloured cell is a blended edge of something else
  const raw = cell.slice();
  for (let i = 0; i < size; i++) if (raw[i] > 0 && !near(i).some((j) => raw[j] === raw[i])) cell[i] = -1;
  // 3. grow the rooms over what covers them, furniture included (outside is black, so they stay inside)
  let edge = [];
  for (let i = 0; i < size; i++) if (cell[i] > 0) edge.push(i);
  for (let step = 0; edge.length && step < 60; step++) {
    const next = [];
    for (const i of edge) for (const j of near(i)) if (cell[j] < 0) { cell[j] = cell[i]; next.push(j); }
    edge = next;
  }
  // 4. one clean outline per room
  const rooms = [];
  let unlisted = false;
  colors.forEach((_, k) => {
    const own = biggest(close(cell, k + 1, w, h), near);
    if (!own || own.count < ROOM_MIN) return;
    // The robot lists only rooms that were given a name. A colour nobody owns proves that rooms
    // are missing from the list, so none of its names is certain; a second piece in one colour
    // is another room with it. Not provable from the picture (README, "The wrong name on a
    // shape?"): an unnamed room in the colour of a listed one right next to it, or the only one drawn.
    if (!owners[k].length) unlisted = true;
    const several = own.second >= ROOM_MIN; // however small beside the other: the small one can be the listed room
    for (let i = 0; i < size; i++) if (own.mask[i]) cell[i] = k + 1; // taken: the next room cannot claim it
    const [x, y] = middle(own.mask, w, h);
    const one = owners[k].length === 1 && !several ? owners[k][0] : {};
    rooms.push({ n: one.n, area: one.area, mask: own.mask, count: own.count, loop: square(simplify(outline(own.mask, w, h), 3)), x: x + 0.5, y: y + 0.5 });
  });
  if (unlisted || !rooms.some((r) => r.area)) return null;
  // 5. neighbours get different colours, in room order so they stay the same from clean to clean
  rooms.sort((a, b) => (a.n ?? 99) - (b.n ?? 99));
  rooms.forEach((r, i) => {
    const used = rooms.slice(0, i).filter((o) => touching(r.mask, o.mask, w, h)).map((o) => o.rgb);
    r.rgb = FLAT.find((c) => !used.includes(c)) || FLAT[i % FLAT.length];
  });
  rooms.sort((a, b) => b.count - a.count); // drawn largest first
  // 6. turn, and cut to size
  const spin = ([x, y]) => (turn === 90 ? [h - y, x] : turn === 180 ? [w - x, h - y] : turn === 270 ? [y, w - x] : [x, y]);
  const all = rooms.flatMap((r) => (r.loop = r.loop.map(spin)));
  const x0 = Math.min(...all.map((p) => p[0])) - 3, y0 = Math.min(...all.map((p) => p[1])) - 3;
  const out = { w: Math.max(...all.map((p) => p[0])) + 3 - x0, h: Math.max(...all.map((p) => p[1])) + 3 - y0 };
  out.rooms = rooms.map((r) => { const [x, y] = spin([r.x, r.y]); return { n: r.n, area: r.area, rgb: r.rgb, x: x - x0, y: y - y0, points: r.loop.map((p) => `${p[0] - x0},${p[1] - y0}`).join(" ") }; });
  return out;
}

/** Fill the bites furniture leaves in a room (up to 2 m wide; a cell is 5 cm), without taking
 *  another room's cells, then shave off thin spikes. */
function close(cell, v, w, h) {
  let r = BITE;
  const sweep = (m, on) => { // box dilate (on = 1) or erode (on = 0), rows then columns
    for (const [n, len, a, b] of [[h, w, w, 1], [w, h, 1, w]])
      for (let i = 0; i < n; i++) {
        // two passes per line, each carrying the distance to the last cell that was on
        const far = new Uint8Array(len);
        for (let j = 0, d = r + 1; j < len; j++) { d = m[i * a + j * b] === on ? 0 : d + 1; far[j] = Math.min(d, r + 1); }
        for (let j = len - 1, d = r + 1; j >= 0; j--) { d = far[j] === 0 ? 0 : d + 1; if (Math.min(d, far[j]) <= r) m[i * a + j * b] = on; }
      }
    return m;
  };
  const m = new Uint8Array(cell.length);
  for (let i = 0; i < m.length; i++) m[i] = cell[i] === v ? 1 : 0;
  sweep(sweep(m, 1), 0);
  for (let i = 0; i < m.length; i++) if (cell[i] === v) m[i] = 1; else if (cell[i] > 0) m[i] = 0;
  r = 3;
  const smooth = sweep(sweep(m.slice(), 0), 1);
  return smooth.includes(1) ? smooth : m; // a room narrower than the spikes keeps its shape
}
/** The largest connected piece, and the size of the second largest. */
function biggest(m, near) {
  const seen = new Uint8Array(m.length);
  let best = null, second = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (let q = 0; q < list.length; q++) for (const j of near(list[q])) if (m[j] && !seen[j]) { seen[j] = 1; list.push(j); }
    if (!best || list.length > best.length) { second = best ? best.length : 0; best = list; } else second = Math.max(second, list.length);
  }
  if (!best) return null;
  const mask = new Uint8Array(m.length);
  for (const i of best) mask[i] = 1;
  return { mask, count: best.length, second };
}
/** The outer edge of a mask as a loop of corner points; holes (furniture) are dropped. */
function outline(m, w, h) {
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  const s = m.indexOf(1), sx = s % w, sy = (s - sx) / w; // topmost row, leftmost cell: on the outer edge
  let x = sx, y = sy, d = 0; // walk clockwise, room on the right; d: 0 right, 1 down, 2 left, 3 up
  const pts = [], D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const ahead = [[[0, -1], [0, 0]], [[0, 0], [-1, 0]], [[-1, 0], [-1, -1]], [[-1, -1], [0, -1]]]; // cells ahead: left, right
  do {
    x += D[d][0]; y += D[d][1];
    const [l, r] = ahead[d].map(([a, b]) => on(x + a, y + b));
    const turn = l && r ? 3 : r ? 0 : 1; // left, straight on, right
    if (turn) { pts.push([x, y]); d = (d + turn) % 4; }
  } while (x !== sx || y !== sy || d !== 0);
  return pts;
}
/** Douglas-Peucker on a closed loop. */
function simplify(p, eps) {
  const cut = (a) => {
    if (a.length < 3) return a;
    const [[x1, y1], [x2, y2]] = [a[0], a[a.length - 1]], len = Math.hypot(x2 - x1, y2 - y1) || 1;
    let far = 0, at = 0;
    for (let i = 1; i < a.length - 1; i++) { const d = Math.abs((x2 - x1) * (a[i][1] - y1) - (y2 - y1) * (a[i][0] - x1)) / len; if (d > far) { far = d; at = i; } }
    return far > eps ? [...cut(a.slice(0, at + 1)).slice(0, -1), ...cut(a.slice(at))] : [a[0], a[a.length - 1]];
  };
  let far = 0, at = 0;
  p.forEach((q, i) => { const d = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (d > far) { far = d; at = i; } });
  return [...cut(p.slice(0, at + 1)).slice(0, -1), ...cut([...p.slice(at), p[0]]).slice(0, -1)];
}
/** Walls are mostly straight: bring corners joined by a nearly upright or level edge in line. */
function square(p) {
  const out = p.map((q) => [...q]);
  for (const axis of [0, 1]) {
    const group = p.map((_, i) => i), top = (i) => (group[i] === i ? i : top(group[i]));
    p.forEach((q, i) => {
      const j = (i + 1) % p.length, off = Math.abs(q[axis] - p[j][axis]), along = Math.abs(q[1 - axis] - p[j][1 - axis]);
      if (off <= 5 && along > 2 * off) group[top(i)] = top(j);
    });
    p.forEach((_, i) => { const mates = p.filter((_, j) => top(j) === top(i)); out[i][axis] = Math.round(mates.reduce((a, q) => a + q[axis], 0) / mates.length); });
  }
  // lining corners up can fold a small bump flat: drop corners that go out and straight back
  for (let i = 0; i < out.length && out.length > 3; i++) {
    const [a, b, c] = [out.at(i - 1), out[i], out[(i + 1) % out.length]], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
    if (u[0] * v[1] === u[1] * v[0]) { out.splice(i, 1); i = Math.max(-1, i - 3); }
  }
  return out;
}
/** The cell deepest inside a mask, nearest its middle if several are: where its label goes. */
function middle(m, w, h) {
  const d = new Uint16Array(m.length);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  let best = 0, bx = 0, by = 0, cx = 0, cy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { n++; cx += x; cy += y; d[y * w + x] = 1 + Math.min(at(x - 1, y), at(x, y - 1), at(x - 1, y - 1), at(x + 1, y - 1)); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!m[i]) continue;
    d[i] = Math.min(d[i], 1 + Math.min(at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), at(x - 1, y + 1)));
    if (d[i] > best) best = d[i];
  }
  let gap = Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (best && d[y * w + x] === best) {
    const g = Math.hypot(x - cx / n, y - cy / n);
    if (g < gap) { gap = g; bx = x; by = y; }
  }
  return [bx, by];
}
function touching(a, b, w, h) {
  for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) {
    const i = y * w + x;
    if (a[i] && (b[i + 1] || b[i - 1] || b[i + w] || b[i - w] || b[i + 4] || b[i - 4] || b[i + 4 * w] || b[i - 4 * w])) return true;
  }
  return false;
}

/* ---------------------------------------------------------------- names on the phone map */

const PHONE_MAP = { w: 294, h: 340 }; // the room .narrow .mapbox gives the plan
const SIZES = [10, 9, 8]; // type sizes, best first; smaller cannot be read
const PAD_LB = 2, ICON_LB = 14; // around a label; an icon and its gap

/** Ways to break a name into lines, one line first: at spaces, hyphens and slashes, never inside a word. */
function breaks(name, measure) {
  let lines = name.trim().replace(/\s+/g, " ").match(/[^\s/-]*[/-]?\s?/g).filter(Boolean);
  const out = [];
  for (;;) {
    out.unshift(lines.map((l) => l.trim()));
    if (lines.length < 2) return out;
    let at = 0, least = Infinity;
    for (let i = 0; i < lines.length - 1; i++) { const w = measure((lines[i] + lines[i + 1]).trim()).w; if (w < least) { least = w; at = i; } }
    lines = [...lines.slice(0, at), lines[at] + lines[at + 1], ...lines.slice(at + 2)];
  }
}
const within = (loop, x, y) => {
  let on = false;
  loop.forEach(([x1, y1], i) => { const [x2, y2] = loop.at(i - 1); if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) on = !on; });
  return on;
};
/** Does the wall p-q pass through the box? */
const cuts = (p, q, b) => {
  let from = 0, to = 1;
  for (const [i, lo, hi] of [[0, b.l, b.r], [1, b.t, b.b]]) {
    const d = q[i] - p[i];
    if (!d) { if (p[i] <= lo || p[i] >= hi) return false; continue; }
    from = Math.max(from, Math.min((lo - p[i]) / d, (hi - p[i]) / d)); to = Math.min(to, Math.max((lo - p[i]) / d, (hi - p[i]) / d));
  }
  return from < to;
};
/** Where and how each room's name goes. rooms: [{ id, name, x, y, loop }] in the map's own px;
 *  measure(line) = its { w, h } at 1 px type. Inside its room if it can: in smaller type, on more
 *  lines, without its icon, off the middle. Else in the smallest type over the edge, at least half of it at
 *  home. Never over another name or off the map: then no lines, and the room gets a button.
 *  -> Map id: { x, y, size, lines, icon: "beside" | "above" | "", over } */
export function placeNames(rooms, map, measure) {
  const none = (m) => [...m.values()].filter((v) => !v.lines.length).length;
  const names = place(rooms, map, measure, []), lost = [...names].filter(([, v]) => v.over || !v.lines.length).map(([id]) => id);
  if (!none(names)) return names;
  const again = place(rooms, map, measure, lost); // the names too long for their room choose first
  return none(again) < none(names) ? again : names;
}
function place(rooms, map, measure, first) {
  const out = new Map(), taken = [];
  const jobs = [...rooms].reverse().map((r) => { // smallest first: it has the fewest places to go
    const xs = r.loop.map((p) => p[0]), ys = r.loop.map((p) => p[1]), spots = [];
    for (let x = r.x - 2 * Math.floor((r.x - Math.min(...xs)) / 2); x < Math.max(...xs); x += 2)
      for (let y = r.y - 2 * Math.floor((r.y - Math.min(...ys)) / 2); y < Math.max(...ys); y += 2)
        if (within(r.loop, x, y)) spots.push([x, y, Math.hypot(x - r.x, y - r.y)]);
    if (!spots.length) spots.push([r.x, r.y, 0]);
    return { r, spots: spots.sort((a, b) => a[2] - b[2]), texts: breaks(r.name, measure) };
  });
  const box = (lines, size, icon, [x, y]) => {
    const all = lines.map(measure), w = Math.max(0, ...all.map((l) => l.w)) * size, h = all.reduce((n, l) => n + l.h, 0) * size;
    const W = (icon === "beside" ? w + ICON_LB : icon ? Math.max(w, ICON_LB) : w) / 2 + PAD_LB, H = (icon === "above" ? h + ICON_LB : icon ? Math.max(h, ICON_LB) : h) / 2 + PAD_LB;
    return { l: x - W, r: x + W, t: y - H, b: y + H };
  };
  const free = (b) => b.l >= 0 && b.t >= 0 && b.r <= map.w && b.b <= map.h && !taken.some((o) => b.l < o.r && o.l < b.r && b.t < o.b && o.t < b.b);
  const put = (r, b, [x, y], size, lines, icon, over = false) => { taken.push(b); out.set(r.id, { x, y, size, lines, icon, over }); return true; };
  const crosses = (r, b) => r.loop.some((p, i) => cuts(r.loop.at(i - 1), p, b));
  const inside = ({ r, spots, texts }) => {
    for (const size of SIZES) for (const [lines, icon] of [...texts.flatMap((t) => [[t, "beside"], [t, "above"]]), ...texts.map((t) => [t, ""])]) for (const at of spots) {
      const b = box(lines, size, icon, at);
      if (free(b) && !crosses(r, b)) return put(r, b, at, size, lines, icon);
    }
    return false;
  };
  const beyond = ({ r, spots, texts }) => {
    let best = null;
    for (const lines of texts) for (const at of spots) {
      const b = box(lines, SIZES.at(-1), "", at);
      if (!free(b)) continue;
      let home = 0;
      for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (within(r.loop, b.l + ((i + 0.5) / 9) * (b.r - b.l), b.t + ((j + 0.5) / 9) * (b.b - b.t))) home++;
      const score = home / 81 - at[2] / 1000;
      if (home > 40 && !(best?.score >= score)) best = { score, b, at, lines };
    }
    return best && put(r, best.b, best.at, SIZES.at(-1), best.lines, "", crosses(r, { l: best.b.l + 3, r: best.b.r - 3, t: best.b.t + 3, b: best.b.b - 3 }));
  };
  const iconOnly = ({ r, spots }) => {
    for (const at of spots) { const b = box([], 0, "above", at); if (free(b)) return put(r, b, at, 0, [], "above"); }
    return out.set(r.id, { lines: [], icon: "" });
  };
  for (const j of jobs) if (first.includes(j.r.id)) beyond(j);
  for (const way of [inside, beyond, iconOnly]) for (const j of jobs) if (!out.has(j.r.id)) way(j);
  return out;
}

/* ---------------------------------------------------------------- history */

// history/history_during_period rows -> [{t: seconds, v: state}], oldest first
const rowsOf = (hist, id) =>
  ((id && hist[id]) || []).map((r) => ({ t: r.lc ?? r.lu, v: r.s })).filter((r) => !BAD.includes(r.v));
// the same with the gaps left in (v: null): a blank sensor ends what it said before
const gapsOf = (hist, id) => ((id && hist[id]) || []).map((r) => ({ t: r.lc ?? r.lu, v: BAD.includes(r.s) ? null : r.s }));
const lastBefore = (rows, t) => {
  let hit = null;
  for (const r of rows) if (r.t <= t) hit = r;
  return hit;
};

/** Turn plain recorder history into a list of runs, newest first. */
export function runsFrom(hist, ids, routineName) {
  const begins = rowsOf(hist, ids.begin);
  const statuses = rowsOf(hist, ids.status).filter((r, i, a) => !i || a[i - 1].v !== r.v);
  const rooms = gapsOf(hist, ids.room);
  const areas = gapsOf(hist, ids.area);
  const times = gapsOf(hist, ids.time);
  const seen = new Set();
  const runs = [];
  for (const row of rowsOf(hist, ids.end)) {
    const end = Date.parse(row.v) / 1000;
    if (isNaN(end) || seen.has(end)) continue;
    seen.add(end);
    // begin and end are written milliseconds apart, in either order
    const b = lastBefore(begins, row.t + 5);
    const begin = b ? Date.parse(b.v) / 1000 : NaN;
    if (isNaN(begin) || begin >= end) continue;
    runs.push({ begin, end, seenAt: row.t });
  }
  runs.sort((a, b) => a.begin - b.begin);
  runs.forEach((run, i) => {
    const next = runs[i + 1]?.begin ?? Infinity;
    const settle = Math.min(run.seenAt + 60, next - 1);
    // both count from 0 in every clean: a figure from before this one is another clean's
    const figure = (rows) => { const x = lastBefore(rows, settle); return x && x.t >= run.begin - 5 ? parseFloat(x.v ?? NaN) : NaN; };
    run.area = figure(areas);
    run.mins = figure(times);
    let best = 120;
    for (const id of ids.routines || [])
      for (const p of rowsOf(hist, id)) {
        const gap = run.begin - Date.parse(p.v) / 1000;
        if (gap >= -30 && Math.abs(gap) < best) { best = Math.abs(gap); run.routine = routineName(id); }
      }
    const covered = statuses.length && statuses[0].t <= run.begin; // the recorder reaches back this far
    const during = statuses.filter((r) => r.t >= run.begin - 5 && r.t <= Math.min(run.end + 240, next - 5));
    run.events = covered ? during.map((r) => ({ s: Math.max(0, r.t - run.begin), v: r.v })) : [];
    run.cruise = during.some((r) => r.v === "patrol");
    run.ok = covered && during.length ? finished(during.filter((r) => r.t <= run.end + 90)) : null;
    // a finished clean ends as the robot heads home. Home long before the end = it went to charge
    // and never went on: no telling how much was done.
    const home = during.findLast((r) => r.v === "returning_home" && r.t <= run.end + 90);
    if (run.ok && home.t < run.end - 180) run.ok = null;
    run.steps = covered && !run.cruise ? roomSteps(run, rooms, during) : [];
  });
  return runs.reverse();
}

/** true = finished, false = interrupted (it never cleaned, or its last trip home did not
 *  start from cleaning; a pause that was resumed and finished counts as finished),
 *  null = no final trip home was recorded, so no claim either way. */
export function finished(statuses) {
  // paused on the way home and sent on is still the same trip
  const v = statuses.map((s) => s.v).filter((x, i, a) => !(x === "paused" && a[i - 1] === "returning_home" && a[i + 1] === "returning_home")).filter((x, i, a) => x !== a[i - 1]);
  const home = v.lastIndexOf("returning_home");
  if (home < 1 || v.slice(home).some((s) => CLEANING.includes(s))) return null; // it went out again after that one
  return CLEANING.includes(v[home - 1]) && v.some((s) => CLEANING.includes(s));
}

function roomSteps(run, rooms, statuses) {
  const inRun = rooms.filter((r) => r.t >= run.begin - 5 && r.t <= run.end);
  // The room it started in (the dock's) changed before the run, so nothing was logged for it.
  // It counts if the robot was cleaning there long enough before the next room, or never left.
  const home = lastBefore(rooms, run.begin - 5.001)?.v, work = statuses.find((x) => CLEANING.includes(x.v));
  if (home && work && (!inRun.length || inRun[0].t - work.t >= ROOM_STEP_S)) inRun.unshift({ t: work.t, v: home, start: true, stayed: !inRun.length });
  const out = [];
  let passing = [];
  inRun.forEach((r, i) => {
    const stay = (inRun[i + 1]?.t ?? run.end) - r.t;
    const st = lastBefore(statuses, r.t)?.v;
    if (r.v === null || (!CLEANING.includes(st) && st !== "paused")) { passing = []; return; }
    if (stay < ROOM_STEP_S && !r.stayed) { passing.push(r); return; }
    const first = passing.find((p) => p.v === r.v) || r;
    if (out[out.length - 1]?.v !== r.v) out.push({ s: r.start ? 0 : Math.max(0, first.t - run.begin), v: r.v });
    passing = [];
  });
  return out;
}

/* ---------------------------------------------------------------- drawing */

const svg = (size, body, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
const ICON = {
  chev: svg(18, '<path d="M9 5l7 7-7 7"/>'),
  back: svg(26, '<path d="M15 5l-7 7 7 7"/>'),
  clock: svg(22, '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  menu: svg(20, '<path d="M4 7h16M4 12h16M4 17h16"/>'),
  play: svg(18, '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>'),
  pause: svg(22, '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"/>'),
  reset: svg(16, '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>'),
  dock: svg(26, '<path d="M4 11l8-7 8 7v9h-5v-5h-6v5H4z" fill="#6f7ff2" stroke="none"/>'),
  mode: svg(32, '<circle cx="12" cy="12" r="9" stroke="#5b7cf0" stroke-width="3" stroke-dasharray="14 6"/><circle cx="12" cy="12" r="3" fill="#8fb0ff" stroke="none"/>'),
  ok: svg(24, '<circle cx="12" cy="12" r="9" stroke="#34c759"/><path d="M8 12.5l3 3 5-6" stroke="#34c759"/>'),
  warn: svg(24, '<path d="M12 3.5L22 20H2z" stroke="#f5b454"/><path d="M12 10v4M12 17v.2" stroke="#f5b454"/>'),
};
// Drawn for this card after the app's: a moon, then a fan with more blades for more suction; waves for the route.
const fan = (n) => svg(20, Array.from({ length: n }, (_, k) => `<path d="M12 12C12 7.5 15 4.5 19 5.5" transform="rotate(${(360 / n) * k} 12 12)"/>`).join(""), 'style="stroke-width:1.7"');
const wave = (d, box) => svg(20, `${box ? '<rect x="3" y="3" width="18" height="18" rx="4"/>' : ""}<path d="${d}"/>`, 'style="stroke-width:1.7"');
const LEVEL_ICON = {
  fan: { quiet: svg(20, '<path d="M19 14.500A8 8 0 1 1 10 5a6.5 6.5 0 0 0 9 9.500z"/>', 'style="stroke-width:1.7"'), balanced: fan(3), turbo: fan(4), max: fan(5), max_plus: fan(7) },
  route: { fast: wave("M7 17V9a2.5 2.5 0 0 1 5 0v6a2.5 2.5 0 0 0 5 0V7"), standard: wave("M8 16V10a2 2 0 0 1 4 0v4a2 2 0 0 0 4 0V8", 1), deep: wave("M7 16V9.500a1.7 1.7 0 0 1 3.3 0v5a1.7 1.7 0 0 0 3.4 0v-5a1.7 1.7 0 0 1 3.3 0V16", 1), deep_plus: wave("M6.5 17V7M9.3 17V7M12 17V7M14.7 17V7M17.5 17V7", 1) },
};
const GLYPH = { // routine tiles: a drop for mopping, a fan for the rest
  mop: '<svg class="gly" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3c3 4 4.5 6 4.5 8.200a4.5 4.5 0 0 1-9 0C11.5 9 13 7 16 3z" fill="#2f5f8f"/><path d="M9 6c3.8 5 5.6 7.6 5.6 10.300a5.6 5.6 0 0 1-11.2 0C3.4 13.6 5.2 11 9 6z" fill="#4f9fe6"/></svg>',
  vac: `<svg class="gly" viewBox="0 0 24 24" aria-hidden="true">${[0, 60, 120, 180, 240, 300].map((a, k) => `<path d="M12 12C10 7 13 2.5 18 3.5 21 6 19 11 12 12z" fill="#3fb0b0" fill-opacity="${0.35 + 0.1 * k}" transform="rotate(${a} 12 12)"/>`).join("")}</svg>`,
};
// the area's own icon comes first; these are guesses from an English name
const ROOM_ICON = [[/dining/i, "mdi:silverware-fork-knife"], [/bath|toilet|wc|shower/i, "mdi:toilet"], [/kitchen/i, "mdi:pot-steam"], [/living|lounge|family/i, "mdi:sofa"], [/office|study/i, "mdi:desk"], [/bed|guest/i, "mdi:bed"], [/laundry|utility/i, "mdi:washing-machine"], [/hall|entry|entrance|corridor/i, "mdi:door"], [/garage/i, "mdi:garage"]];
const HOUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11l7-6 7 6v8h-4.500v-5h-5v5H5z" fill="currentColor"/></svg>';
const BADGE = {
  done: ["#34c759", "M5 12.5l4.5 4.5L19 7.5", "Finished"],
  cut: ["#f5a524", "M12 6v8M12 18.5v.1", "Interrupted"],
  none: ["rgba(255,255,255,.16)", "M12 12h.01", "Result unknown"],
  cruise: ["#34c759", "M5 12.5l4.5 4.5L19 7.5", "Cruise"], // the app's green tick for every patrol, however it ended
};
const badge = (run) => {
  const [bg, d, label] = BADGE[run.cruise ? "cruise" : run.ok === true ? "done" : run.ok === false ? "cut" : "none"];
  return `<span class="badge" role="img" aria-label="${label}" style="background:${bg}">${svg(26, `<path d="${d}" stroke="#fff" stroke-width="3"/>`)}</span>`;
};

const CSS = `
:host { display: block; }
ha-card { background: none; border: none; box-shadow: none; padding: 0; overflow: visible; }
* { box-sizing: border-box; }
.app { position: relative; width: 1240px; height: 795px; margin: 0 auto; border-radius: 30px; overflow: hidden; color: #fff;
  font-family: Inter, var(--ha-font-family-body, system-ui), sans-serif; line-height: 1.25; text-align: left;
  background: radial-gradient(900px 520px at 88% 0%, #113024 0%, rgba(17,48,36,0) 62%), radial-gradient(900px 600px at 0% 0%, #141d2a, #060708 72%); }
.app.plain { background: #000; }
button { font: inherit; color: #fff; cursor: pointer; border: none; padding: 0; background: none; -webkit-tap-highlight-color: transparent; }
button:focus-visible { outline: 3px solid #7db9ff; outline-offset: 2px; }
button[aria-disabled=true] { cursor: default; } .ctl [aria-disabled=true], .tile[aria-disabled=true], .side[aria-disabled=true] { opacity: .45; }
.card { background: #2a2b2f; } button.card:active { background: #34363b; }
.scroll { overflow-y: auto; scrollbar-width: none; } .scroll::-webkit-scrollbar { display: none; }
.u { font-size: .75em; }
.icon { width: 52px; height: 52px; display: grid; place-items: center; flex-shrink: 0; }

.home { position: absolute; inset: 0; padding: 30px 34px 26px; display: flex; gap: 30px; }
.lc { width: 520px; flex-shrink: 0; display: flex; flex-direction: column; gap: 16px; }
.pic { flex: 1; min-height: 0; display: grid; place-items: center; }
.robot { height: 560px; width: 100%; object-fit: contain; display: block; }
.ctl { display: flex; gap: 16px; }
.ctl button { flex: 1; height: 64px; border-radius: 32px; background: rgba(255,255,255,.08); display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 19px; font-weight: 500; }
.rc { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 22px; }
.pill { align-self: flex-start; min-height: 56px; border-radius: 28px; background: rgba(255,255,255,.08); padding: 0 22px; display: flex; align-items: center; gap: 14px; font-size: 19px; }
.pill i { width: 1px; height: 18px; background: rgba(255,255,255,.35); }
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-top: 30px; }
.title { font-size: 52px; font-weight: 700; letter-spacing: -.01em; overflow-wrap: anywhere; }
.stat { display: flex; align-items: center; gap: 10px; font-size: 22px; margin-top: 10px; }
.enter { height: 78px; padding: 0 34px; border-radius: 39px; background: #1b8cf5; font-size: 26px; font-weight: 500; display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
.row { flex-shrink: 0; display: flex; gap: 16px; overflow-x: auto; margin-top: 18px; padding-bottom: 4px; scrollbar-width: none; }
.row::-webkit-scrollbar { display: none; } .row:focus { outline: none; }
.tile { flex: 0 0 220px; height: 160px; border-radius: 28px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; text-align: left; }
.tile.n { flex-basis: 170px; }
.tile .top { display: flex; justify-content: space-between; align-items: center; width: 100%; height: 50px; }
.sw { width: 40px; height: 40px; border-radius: 14px; }
.pl { width: 50px; height: 50px; border-radius: 50%; background: rgba(255,255,255,.08); display: grid; place-items: center; margin-left: auto; }
.nm { font-size: 21px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.info { border-radius: 28px; min-height: 78px; display: flex; align-items: center; gap: 16px; padding: 12px 26px; font-size: 20px; }
.info svg { flex-shrink: 0; }
.parts { border-radius: 28px; padding: 18px 26px; display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 18px; }
.pt { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.pn { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 14px; line-height: 1.15; min-height: 34px; color: rgba(255,255,255,.7); }
.pv { font-size: 20px; font-weight: 600; text-align: left; }
.bar { height: 5px; border-radius: 3px; background: rgba(255,255,255,.1); overflow: hidden; } .bar i { display: block; height: 100%; }
.rs { width: 32px; height: 32px; flex-shrink: 0; border-radius: 50%; background: rgba(255,255,255,.08); display: grid; place-items: center; }

.map { position: absolute; inset: 0; padding: 24px 30px; display: flex; flex-direction: column; gap: 16px; }
.mh { display: flex; align-items: center; gap: 18px; }
.mt { font-size: 32px; font-weight: 600; } .ms { font-size: 16px; color: rgba(255,255,255,.85); }
.hint { font-size: 16px; color: rgba(255,255,255,.65); margin-left: auto; text-align: right; }
.mb { flex: 1; min-height: 0; display: flex; gap: 22px; }
.ml { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 14px; }
.mapbox { flex: 1; min-height: 0; position: relative; display: grid; place-items: center; }
.mapbox img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.mapbox { container-type: size; }
.plan { position: relative; width: min(100cqw, 100cqh * var(--r)); }
.plan > svg { position: absolute; inset: 0; width: 100%; height: 100%; } .plan polygon[data-act] { cursor: pointer; }
.lb { position: absolute; transform: translate(-50%,-50%); padding: 5px 10px; border-radius: 15px; font-size: 13px; font-weight: 500; line-height: 1.15; text-align: center; width: max-content; max-width: 92px; background: rgba(0,0,0,.4); }
.lb[aria-pressed=true] { background: #fff; color: #0a2a52; }
.swap { min-height: 44px; padding: 0 18px; border-radius: 22px; background: rgba(255,255,255,.1); font-size: 15px; flex-shrink: 0; } .hint + .swap { margin-left: 0; }
.rooms { display: flex; flex-wrap: wrap; gap: 10px; max-height: 172px; }
.rm { min-height: 46px; padding: 0 18px; border-radius: 23px; font-size: 17px; font-weight: 500; background: #2a2b2f; }
.rm[aria-pressed=true] { background: #fff; color: #0a2a52; }
.note { border-radius: 24px; background: #202125; padding: 18px 22px; font-size: 17px; line-height: 1.45; color: rgba(255,255,255,.8); }
.note button { color: #5fb0ff; font-weight: 600; min-height: 40px; }
.rts { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 18px; align-content: start; }
.rts .tile { height: 150px; }
.mr { width: 420px; flex-shrink: 0; display: flex; flex-direction: column; gap: 16px; justify-content: flex-end; min-height: 0; }
.panel { border-radius: 28px; background: #202125; padding: 20px; display: flex; flex-direction: column; gap: 16px; min-height: 0; }
.gl { font-size: 15px; color: rgba(255,255,255,.7); margin-bottom: 8px; }
.seg { display: grid; grid-template-columns: repeat(auto-fit, minmax(88px,1fr)); gap: 6px; background: #2a2b2f; border-radius: 16px; padding: 4px; }
.seg button { min-height: 40px; border-radius: 12px; font-size: 14px; font-weight: 500; padding: 2px 4px; }
.seg button[aria-pressed=true] { background: #4a4c52; }
.tray { border-radius: 32px; background: #202125; padding: 22px 18px 18px; display: flex; flex-direction: column; gap: 18px; flex-shrink: 0; }
.tabs { display: flex; justify-content: space-around; }
.tab { height: 46px; padding: 0 4px; font-size: 21px; font-weight: 500; color: rgba(255,255,255,.6); border-bottom: 3px solid transparent; }
.tab[aria-selected=true] { font-weight: 700; color: #fff; border-bottom-color: #1b8cf5; }
.ctr { display: flex; align-items: center; background: #2a2b2f; border-radius: 28px; height: 120px; padding: 0 10px; }
.side { flex: 1; min-width: 0; height: 100px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; font-size: 17px; }
.go { width: 104px; height: 104px; flex-shrink: 0; border-radius: 50%; border: 7px solid #2c4a7e; color: #3b8ef7; background: radial-gradient(circle, #1d2c48, #141c2c); box-shadow: 0 0 0 6px rgba(27,140,245,.12); display: grid; place-items: center; }
.go svg { width: 40px; height: 40px; } .go[aria-disabled=true] { color: rgba(59,142,247,.4); }
.msg { font-size: 15px; min-height: 20px; color: rgba(255,255,255,.8); text-align: center; overflow-wrap: anywhere; }

.hist { position: absolute; inset: 0; display: flex; flex-direction: column; }
.hh { min-height: 84px; flex-shrink: 0; display: flex; align-items: center; gap: 14px; padding: 0 24px; }
.hh h1 { margin: 0; font-size: 28px; font-weight: 500; white-space: pre; }
.hb { flex: 1; min-height: 0; display: flex; gap: 40px; padding: 0 40px 0 64px; } .one .hb { gap: 28px; padding: 0 28px 24px; } .one .hh { position: relative; justify-content: center; } .one .hh .icon { position: absolute; left: 24px; }
.hs { width: 636px; flex-shrink: 0; display: flex; flex-direction: column; gap: 22px; padding-bottom: 30px; }
.tot { display: flex; flex-direction: column; gap: 30px; padding: 10px 0 0 26px; }
.htabs { display: flex; gap: 44px; margin: 22px 0 6px; } .htabs button { font-size: 40px; font-weight: 500; color: rgba(255,255,255,.4); } .htabs [aria-selected=true] { font-weight: 700; color: #fff; }
.stats { margin: 26px 0 0; border-radius: 36px; background: #2a2b2e; padding: 22px 0; display: grid; grid-template-columns: 1fr 1fr; text-align: center; } .stats b { font-size: 56px; font-weight: 300; } .stats span { font-size: 22px; } .stats div div { font-size: 20px; color: rgba(255,255,255,.62); }
.hside { flex: 1; min-width: 0; display: grid; place-items: center; } .one .hside { flex: 0 0 560px; }
.shot img { width: 100%; max-height: 640px; object-fit: contain; }
.tn { display: flex; align-items: baseline; gap: 8px; } .tn b { font-size: 58px; font-weight: 300; line-height: 1; } .tn.big b { font-size: 120px; letter-spacing: -.02em; }
.tn span { font-size: 26px; color: rgba(255,255,255,.75); } .tl { font-size: 22px; color: rgba(255,255,255,.72); margin-top: 8px; }
.run { min-height: 150px; border-radius: 40px; padding: 14px 34px; display: flex; align-items: center; gap: 30px; text-align: left; background: #262729; width: 100%; flex-shrink: 0; }
.run:active { background: #303135; } .run .w { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.rw { font-size: 34px; white-space: pre; } .rk i, .tags i { width: 1px; height: 18px; background: rgba(255,255,255,.3); } .rk { font-size: 21px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; color: rgba(255,255,255,.85); }
.badge { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; }
.empty { font-size: 19px; line-height: 1.5; color: rgba(255,255,255,.7); padding: 10px 0; }
.sheet { flex: 1; min-width: 0; border-radius: 40px; background: #1c1c1e; padding: 26px 30px; }
.sh { display: flex; align-items: center; gap: 14px; font-size: 28px; font-weight: 700; }
.tags { font-size: 19px; color: rgba(255,255,255,.65); display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; margin: 14px 0 24px 60px; }
.ti { display: grid; grid-template-columns: 100px 26px minmax(0,1fr); gap: 0 16px; position: relative; padding-bottom: 26px; font-size: 19px; }
.ti .t { color: rgba(255,255,255,.62); text-align: right; white-space: nowrap; } .ti .d { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #1b8cf5; background: #1c1c1e; margin: 2px auto 0; z-index: 1; }
.ti.m .d { background: #1b8cf5; } .ti.m b { font-size: 22px; } .ti b { font-weight: 400; } .ti.m b { font-weight: 700; }
.ti:not(:last-child)::before { content: ""; position: absolute; left: 128px; top: 12px; bottom: -8px; width: 2px; background: #1b8cf5; }
.fn { font-size: 15px; line-height: 1.45; color: rgba(255,255,255,.6); }

.gl em { font-style: normal; color: #1b8cf5; margin-left: 10px; }
.px, .gly, .ri, .narrow .swap span { display: none; } .swap svg { display: none; }
.modes { display: flex; gap: 22px; overflow-x: auto; border-bottom: 1px solid rgba(255,255,255,.14); } .modes button { flex: 1 0 auto; font-size: 15px; font-weight: 600; padding: 4px 0 12px; border-bottom: 3px solid transparent; }
.modes [aria-pressed=true] { color: #1b8cf5; border-color: #1b8cf5; }
.seg, .track { grid-auto-flow: column; grid-auto-columns: 1fr; grid-template-columns: none; border-radius: 26px; background: #34353b; gap: 0; } .seg button { border-radius: 22px; display: grid; place-items: center; color: rgba(255,255,255,.6); } .seg button[aria-pressed=true] { background: #66676b; color: #fff; }
.more { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; } .more button { font-size: 13px; padding: 7px 14px; border-radius: 16px; background: #2a2b2f; color: rgba(255,255,255,.75); } .more [aria-pressed=true] { background: #66676b; color: #fff; }
.track { display: grid; padding: 4px; } .track button { height: 40px; display: grid; place-items: center end; } .track button:not(.in)::after { content: ""; width: 4px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.25); justify-self: center; }
.track .in { background: #66676b; } .track .in:first-child { border-radius: 20px 0 0 20px; } .track [aria-pressed=true] { border-radius: 0 20px 20px 0; } .track .in[aria-pressed=true]:first-child { border-radius: 20px; } .track i { width: 32px; height: 32px; margin-right: 4px; border-radius: 50%; background: #a9aaae; }
.sheet { display: flex; flex-direction: column; padding: 0; overflow: hidden; } .sum { padding: 24px 30px 14px; border-bottom: 1px solid rgba(255,255,255,.08); } .sum .tags { margin-bottom: 0; } .line { flex: 1; min-height: 0; padding: 22px 30px; } .gap { flex: 1; } .stats { margin: 0; flex-shrink: 0; } .stats span { margin-left: 4px; }
.tg { margin-left: auto; display: flex; align-items: center; gap: 6px; color: #1b8cf5; font-size: 20px; font-weight: 400; } .sub { display: block; font-size: .85em; color: rgba(255,255,255,.55); margin-top: 6px; }
.ti .d { width: 14px; height: 14px; margin-top: 5px; } .ti.m .d { width: 24px; height: 24px; margin-top: 0; display: grid; place-items: center; }

/* Phone: the Roborock app's own layout and sizes (its screen is 360 wide; _fit scales it) */
.narrow.app { width: 360px; height: auto; border-radius: 20px; background: radial-gradient(260px 330px at 100% 6%, #12281a 0%, rgba(18,40,26,0) 100%), radial-gradient(300px 220px at 25% 0%, #14202b 0%, rgba(20,32,43,0) 100%), #000; }
.narrow.app.plain { background: #000; }
.narrow .home, .narrow .map, .narrow .hist { position: static; }
.narrow .home { flex-direction: column; padding: 16px 0 14px; gap: 0; } .narrow .lc, .narrow .rc { display: contents; }
.narrow .pill { order: 1; margin-left: 23px; min-height: 30px; padding: 0 12px; gap: 7px; font-size: 12px; background: #2a2a2c; color: rgba(255,255,255,.8); } .narrow .pill svg { width: 14px; height: 14px; } .narrow .pill i { height: 9px; }
.narrow .pic { order: 2; flex: none; margin: 6px 0 14px; } .narrow .robot { height: 223px; }
.narrow .head { order: 3; margin: 0 15px 0 19px; align-items: center; gap: 12px; } .narrow .title { font-size: 22.5px; letter-spacing: 0; } .narrow .stat { font-size: 12px; gap: 7px; margin-top: 5px; } .narrow .stat svg { width: 11px; height: 14px; }
.narrow .enter { height: 41px; padding: 0 11px 0 12px; font-size: 13.5px; font-weight: 400; gap: 5px; background: #0091ff; } .narrow .enter svg { width: 13px; height: 13px; }
.narrow .ctl { order: 4; margin: 16px 11px 0; gap: 8px; } .narrow .ctl.idle { display: none; } .narrow .ctl button { height: 45px; font-size: 13.5px; background: #2c2c2e; } .narrow .ctl svg { width: 18px; height: 18px; }
.narrow .row { order: 5; margin: 24px 0 0; padding: 0 11px; gap: 8px; } .narrow .card { background: #2c2c2e; }
.narrow .row .tile, .narrow .row .tile.n { flex: 0 0 139px; height: 99px; border-radius: 19px; padding: 11px 11px 15px 15px; } .narrow .row .tile.mid { flex-basis: 112px; padding: 0; align-items: center; justify-content: center; gap: 9px; }
.narrow .mid .top { width: auto; height: auto; } .narrow .mid .pl { width: auto; height: auto; background: none; margin: 0; } .narrow .mid .pl svg { width: 22px; height: 22px; } .narrow .tile.mid .nm { font-size: 14.5px; }
.narrow .sw { display: none; } .narrow .gly { display: block; width: 24px; height: 24px; } .narrow .tile .top { height: 41px; } .narrow .pl { width: 41px; height: 41px; background: #3a3a3c; } .narrow .pl svg { width: 15px; height: 15px; } .narrow .nm { font-size: 11.5px; font-weight: 400; }
.narrow .info { order: 6; margin: 9px 11px 0; min-height: 45px; border-radius: 22px; padding: 8px 19px; gap: 9px; font-size: 13.5px; } .narrow .info svg { width: 18px; height: 18px; }
.narrow .parts { order: 7; margin: 9px 11px 0; border-radius: 22px; padding: 12px 16px; gap: 12px 14px; grid-template-columns: repeat(3, 1fr); } .narrow .pt { gap: 4px; } .narrow .pn { font-size: 10.5px; min-height: 26px; } .narrow .pv { font-size: 14px; font-weight: 500; } .narrow .rs { width: 26px; height: 26px; } .narrow .rs svg { width: 12px; height: 12px; } .narrow .bar { height: 3px; }
.narrow .map { padding: 12px 11px 11px; gap: 0; } .narrow .mh { gap: 4px; } .narrow .icon { width: 30px; height: 40px; } .narrow .icon svg { width: 21px; height: 21px; } .narrow .mt { font-size: 22.5px; font-weight: 400; } .narrow .ms { font-size: 11.5px; } .narrow .hint { display: none; }
.narrow .swap { margin-left: auto; width: 36px; height: 36px; min-height: 0; padding: 0; display: grid; place-items: center; border-radius: 50%; border: 1px solid rgba(255,255,255,.1); } .narrow .swap svg { display: block; }
.narrow .mb { flex-direction: column; gap: 14px; } .narrow .mapbox { flex: none; height: ${PHONE_MAP.h}px; margin: 18px 22px 0; } .narrow .plan polygon:not(.on) { stroke: #6d747e; stroke-width: 2px; } .narrow .plan polygon.on { stroke-width: 4px; }
.narrow .lb { display: flex; align-items: center; gap: 2px; max-width: none; padding: ${PAD_LB}px; border-radius: 5px; font-weight: 400; white-space: nowrap; background: none; color: var(--ink); } .narrow .lb[aria-pressed=true] { background: none; color: var(--ink); font-weight: 600; }
.narrow .lb.up { flex-direction: column; } .narrow .lb.only { pointer-events: none; } .narrow .lb.over, .narrow .lb.over[aria-pressed=true] { background: var(--floor); }
.ruler { position: absolute; visibility: hidden; white-space: nowrap; font: 600 100px/1.15 Inter, var(--ha-font-family-body, system-ui), sans-serif; }
.narrow .ri { display: grid; place-items: center; flex-shrink: 0; width: 12px; height: 12px; border-radius: 50%; background: var(--ink); color: #fff; } .narrow .ri svg { width: 8px; height: 8px; } .narrow .ri ha-icon { --mdc-icon-size: 8px; display: flex; }
.narrow .rooms { max-height: none; gap: 7px; justify-content: center; } .narrow .rm { min-height: 36px; max-width: 100%; padding: 6px 13px; font-size: 12px; overflow-wrap: anywhere; } .narrow .note { font-size: 12.5px; padding: 12px 15px; border-radius: 18px; }
.narrow .rts { margin: 20px 13px 0; gap: 13px 10px; } .narrow .rts .tile { height: 105px; border-radius: 16px; padding: 14px 13px; background: #1c1c1e; } .narrow .rts .nm { font-size: 13.5px; font-weight: 700; } .narrow .rts .top { height: 26px; } .narrow .rts .pl { width: 32px; height: 32px; }
.narrow .mr { width: auto; } .narrow .tray { padding: 0; gap: 0; border-radius: 22px; background: #1c1c1e; box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); } .narrow .tabs { height: 61px; align-items: center; padding: 0 12px; justify-content: space-around; }
.narrow .tab { position: relative; height: 40px; font-size: 13.5px; border: none; color: rgba(255,255,255,.88); } .narrow .tab[aria-selected=true]::after { content: ""; position: absolute; left: 50%; bottom: 4px; width: 8px; height: 2px; margin-left: -4px; border-radius: 1px; background: #0091ff; }
.narrow .ctr { height: 81px; border-radius: 22px; background: #2c2c2e; box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); } .narrow .side { height: 76px; font-size: 11.5px; gap: 7px; color: rgba(255,255,255,.88); } .narrow .side svg { width: 24px; height: 24px; }
.narrow .go { width: 75px; height: 75px; margin-top: -20px; border: 8px solid #4a639c; background: #30333b; color: #5d95e8; box-shadow: 0 4px 14px rgba(0,0,0,.45); } .narrow .go svg { width: 30px; height: 30px; } .narrow .go[aria-disabled=true] { color: rgba(93,149,232,.45); }
.narrow .msg { position: absolute; top: 66px; left: 24px; right: 24px; min-height: 0; padding: 9px 14px; border-radius: 16px; background: #1c1c1e; font-size: 12px; } .narrow .msg:empty { display: none; } .narrow .panel .msg { position: sticky; z-index: 1; top: 0; left: auto; right: auto; }
.narrow .panel { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; top: 60px; border-radius: 22px 22px 0 0; background: linear-gradient(#1a1f2b, #1d1d1f 60%); padding: 20px 16px; gap: 24px; } .narrow .px { display: grid; place-items: center; align-self: flex-end; width: 28px; height: 28px; border-radius: 50%; background: #33363f; margin-bottom: -14px; }
.narrow .modes button { font-size: 13.5px; } .narrow .gl { font-size: 13.5px; color: rgba(255,255,255,.88); margin-bottom: 9px; } .narrow .gl em { font-size: 11.5px; } .narrow .seg, .narrow .track { border-radius: 19px; padding: 2px; } .narrow .seg button { min-height: 34px; border-radius: 17px; } .narrow .track button { height: 34px; } .narrow .track i { width: 28px; height: 28px; margin-right: 3px; }
.narrow .hh { position: relative; justify-content: center; min-height: 58px; padding: 0; } .narrow .hh .icon { position: absolute; left: 10px; } .narrow .hh h1 { font-size: 15px; font-weight: 400; }
.narrow .hb, .narrow .one .hb { position: relative; flex-direction: column; padding: 0 0 14px; gap: 0; } .narrow .hs { width: auto; overflow: visible; gap: 11px; padding: 0 23px; } .narrow .hside { position: absolute; top: 12px; right: 16px; width: 150px; } .narrow .hside .robot { height: 190px; }
.narrow .tot { gap: 14px; padding: 8px 0 0 22px; min-height: 200px; } .narrow .tn { gap: 4px; } .narrow .tn b { font-size: 21px; font-weight: 400; } .narrow .tn.big b { font-size: 46px; letter-spacing: 0; } .narrow .tn span { font-size: 13px; color: rgba(255,255,255,.55); } .narrow .tl { font-size: 11.5px; margin-top: 5px; color: rgba(255,255,255,.55); }
.narrow .htabs { gap: 16px; margin: 12px 0 8px; } .narrow .htabs button { font-size: 17px; }
.narrow .run { min-height: 70px; border-radius: 18px; padding: 8px 16px; gap: 16px; background: #222223; } .narrow .badge { width: 19px; height: 19px; } .narrow .badge svg { width: 11px; height: 11px; } .narrow .run .w { gap: 5px; } .narrow .rw { font-size: 17px; } .narrow .rk { font-size: 12.5px; gap: 3px 10px; } .narrow .rk i, .narrow .tags i { height: 9px; } .narrow .run > svg { width: 14px; height: 14px; opacity: .5; } .narrow .empty { font-size: 13px; }
.narrow .one .hside { position: static; width: auto; flex: none; margin: 10px 0 16px; } .narrow .det .hside { display: none; } .narrow .shot img { width: 270px; max-height: 330px; }
.narrow .sheet { margin: 0 10px; border-radius: 30px; } .narrow .sum { padding: 20px 19px 14px; border: none; } .narrow .sh { font-size: 16.5px; gap: 6px; } .narrow .tg { font-size: 13px; gap: 4px; } .narrow .tg svg { width: 13px; height: 13px; } .narrow .tags { font-size: 11.5px; margin: 7px 0 0 25px; gap: 4px 7px; } .narrow .line { padding: 14px 19px 6px; }
.narrow .stats { border-radius: 30px; padding: 24px 0; background: #2c2c2e; } .narrow .stats b { font-size: 34px; font-weight: 400; } .narrow .stats span { font-size: 11px; margin-left: 2px; } .narrow .stats div div { font-size: 11.5px; }
.narrow .ti { grid-template-columns: 52px 16px minmax(0,1fr); gap: 0 11px; font-size: 11.5px; padding-bottom: 24px; } .narrow .ti .t { padding-top: 1px; } .narrow .ti.m b { font-size: 13.5px; } .narrow .ti .d { width: 8px; height: 8px; margin-top: 4px; } .narrow .ti.m .d { width: 15px; height: 15px; margin-top: 0; } .narrow .ti.m .d svg { width: 9px; height: 9px; } .narrow .ti:not(:last-child)::before { left: 70px; width: 1px; top: 8px; } .narrow .fn { font-size: 11px; }
.err { padding: 18px 20px; border-radius: 16px; background: #202125; color: #fff; font-size: 16px; line-height: 1.45; }
`;

function pixels(img) {
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height);
}
/** The picture without its empty border (everything like the corner pixel), turned clockwise. */
function trim(img, turn) {
  const { data: p, width: w, height: h } = pixels(img);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    // 60: above JPEG noise, below any room colour
    if (Math.abs(p[i] - p[0]) + Math.abs(p[i + 1] - p[1]) + Math.abs(p[i + 2] - p[2]) + Math.abs(p[i + 3] - p[3]) > 60) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, side = turn % 180 !== 0;
  const o = document.createElement("canvas"), d = o.getContext("2d");
  o.width = side ? ch : cw; o.height = side ? cw : ch;
  d.translate(o.width / 2, o.height / 2);
  d.rotate((turn * Math.PI) / 180);
  d.drawImage(img, x0, y0, cw, ch, -cw / 2, -ch / 2, cw, ch);
  return o.toDataURL("image/png");
}

/* ------------------------------------------------------------------- card */

// Node (the unit tests) has no HTMLElement
const Base = globalThis.HTMLElement ?? class {};

export class Saros20Card extends Base {
  constructor() {
    super();
    this._ui = { screen: "home", tab: "Room", sel: [], panel: false, msg: "", open: null, cruise: false };
    this._html = "";
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${CSS}</style><ha-card><div id="ui"></div></ha-card>`;
    this._root = this.shadowRoot.getElementById("ui");
    this._root.addEventListener("click", (ev) => this._click(ev));
    // A redraw between finger-down and finger-up would swallow the tap: hold it back.
    this._root.addEventListener("pointerdown", (ev) => { if (ev.button === 0) this._down = true; });
    // Fingers scroll the row of tiles by themselves; a mouse has to drag it. Mouse events, not pointer events: every
    // button sends its own mousedown, and a finger sends no mouse moves. Only the next press replaces a drag, so
    // nothing in between can turn its click back into a press.
    this._root.addEventListener("mousedown", (ev) => {
      const row = ev.target.closest?.(".row");
      if (row) { ev.preventDefault(); row.focus({ preventScroll: true }); } // focus goes to the row, no button: a later Space presses nothing
      if (ev.button !== 0) return;
      this._drag = row ? { x: ev.clientX, left: row.scrollLeft, held: true, moved: false } : null;
    });
    this._move = (ev) => {
      const d = this._drag, up = ev.type === "mouseup" && ev.button === 0;
      if (!d?.held) return;
      d.held = !up && (ev.buttons & 1) === 1;
      if (!d.held && !up) return;
      if (Math.abs(ev.clientX - d.x) > 5) d.moved = true;
      const row = d.moved && this._root.querySelector(".row"); // a redraw may have replaced it
      if (row) row.scrollLeft = d.left + (d.x - ev.clientX) * row.offsetWidth / row.getBoundingClientRect().width; // the card may be scaled
    };
    this._widths = new Map();
    this._fonts = () => { this._widths.clear(); this._spots = null; if (this._narrow && this._ui.screen === "map") this._draw(); }; // names were measured in the font before
    this._up = () => { if (this._down) setTimeout(() => { this._down = false; this._draw(); }, 0); };
  }

  // History after a clean: once the recorder has it, and once the blueprint has saved its map
  static LATER = [15000, 150000];

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { filter: { domain: "vacuum", integration: DOMAIN } } } },
        { name: "name", selector: { text: {} } },
        { name: "image", selector: { media: { accept: ["image/*"], clearable: true, image_upload: true, hide_content_type: true } } },
        { name: "map_rotation", selector: { select: { mode: "dropdown", options: ["0", "90", "180", "270"].map((v) => ({ value: v, label: `${v}°` })) } } },
      ],
      computeLabel: (s) => ({ entity: "Vacuum", name: "Name", image: "Picture", map_rotation: "Turn the map" })[s.name],
      computeHelper: (s) => ({
        entity: "Everything else is found from the vacuum",
        image: "Optional. Upload or choose your own; without one you see the Saros 20",
        map_rotation: "Clockwise, to match the Roborock app or your floor plan",
      })[s.name],
    };
  }

  static getStubConfig(hass) {
    const e = Object.values(hass?.entities || {}).find((x) => x.platform === DOMAIN && x.entity_id.startsWith("vacuum."));
    return { entity: e?.entity_id || "" };
  }

  setConfig(config) {
    if (!config?.entity) throw new Error("Choose your vacuum (entity)");
    if (!String(config.entity).startsWith("vacuum.")) throw new Error("entity must be a vacuum");
    const turn = Number(config.map_rotation || 0);
    if (![0, 90, 180, 270].includes(turn)) throw new Error("map_rotation must be 0, 90, 180 or 270");
    if (config.entity !== this._config?.entity) { this._made = this._shots = this._maps = this._names = this._entry = this._runs = this._ids = undefined; }
    this._config = config;
    this._turn = turn;
    this._draw();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    const registry = !old || old.entities !== hass.entities || old.devices !== hass.devices;
    if (registry || !this._ids) this._ids = resolve(hass, this._config.entity);
    if (registry || old.areas !== hass.areas || this._watch().some((id) => old.states[id] !== hass.states[id])) this._draw();
    const end = hass.states[this._ids.end]?.state;
    if (old && end !== old.states[this._ids.end]?.state && !BAD.includes(end)) { // a clean was recorded
      this._runsAt = 0;
      for (const ms of Saros20Card.LATER) setTimeout(() => { if (this.isConnected && this._ui.screen === "history") { this._runsAt = 0; this._loadRuns(); this._loadShots(); } }, ms);
    }
    const floor = hass.states[this._ids.selectedMap]?.state;
    if (this._ids.ok && (this._entry === undefined || floor !== this._floor)) { this._floor = floor; this._loadRooms(); }
  }
  get hass() { return this._hass; }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", min_columns: 6, rows: "auto" }; }

  connectedCallback() {
    for (const t of ["mousemove", "mouseup"]) window.addEventListener(t, this._move, true);
    window.addEventListener("pointerup", this._up);
    window.addEventListener("pointercancel", this._up);
    this._size = new ResizeObserver(() => this._fit());
    this._size.observe(this);
    document.fonts?.addEventListener("loadingdone", this._fonts);
    this._draw();
  }
  disconnectedCallback() {
    for (const t of ["mousemove", "mouseup"]) window.removeEventListener(t, this._move, true);
    window.removeEventListener("pointerup", this._up);
    window.removeEventListener("pointercancel", this._up);
    this._size?.disconnect();
    document.fonts?.removeEventListener("loadingdone", this._fonts);
    this._down = false; this._drag = null;
  }

  /* ---- data ---- */

  _watch() {
    const i = this._ids;
    return [i.vacuum, i.battery, ...Object.keys(ROLES).map((r) => i[r]), ...i.maps, ...i.routines, ...i.parts.map((p) => p.id)].filter(Boolean);
  }
  _s(role) { return this._hass.states[this._ids[role]]; }
  _live(role) { const s = this._s(role); return s && !BAD.includes(s.state) ? s : null; }

  async _loadRooms() {
    const entity = this._config.entity;
    if (this._entry === undefined) this._entry = null;
    try {
      const [entries, maps] = await Promise.all([
        this._hass.callWS({ type: "config/entity_registry/get_entries", entity_ids: [entity, ...this._ids.maps] }),
        // a read: the robot's current floors and rooms
        this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "get_maps", target: { entity_id: entity }, return_response: true })
          .then((x) => x.response[entity].maps, () => null),
      ]);
      if (entity !== this._config.entity) return;
      this._entry = entries[entity] || {};
      this._names = Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, e?.original_name])); // the map's name, also when its entity was renamed
      this._maps = maps?.length ? maps : null;
      this._roomsError = !this._maps;
    } catch (e) { this._roomsError = true; }
    this._draw();
  }

  async _loadRuns() {
    const i = this._ids, entity = this._config.entity;
    if (!i.begin || !i.end) { this._runs = []; return this._draw(); }
    if (this._runs && Date.now() - this._runsAt < 60000) return;
    this._runsAt = Date.now();
    const ids = [i.begin, i.end, i.area, i.time, i.status, i.room, ...i.routines].filter(Boolean);
    try {
      const hist = await this._hass.callWS({
        type: "history/history_during_period", entity_ids: ids, minimal_response: true, no_attributes: true,
        start_time: new Date(Date.now() - 10 * 864e5).toISOString(),
      });
      if (entity !== this._config.entity) return;
      this._runs = runsFrom(hist, i, (id) => this._short(id));
      this._runsError = false;
    } catch (e) { this._runs = this._runs || []; this._runsError = true; this._runsAt = 0; }
    this._draw();
  }

  /** Which cleans have a saved map picture (see blueprints/). No folder = none saved; null = no
   *  telling. */
  async _loadShots() {
    try {
      const dir = await this._hass.callWS({ type: "media_source/browse_media", media_content_id: SHOTS });
      this._shots = Object.fromEntries((dir.children || []).map((c) => [String(c.media_content_id).split("/").pop().replace(/\.png$/, ""), { id: c.media_content_id }]));
    } catch (e) { this._shots = ["browse_media_failed", "unknown_command"].includes(e?.code) ? {} : null; }
    this._draw();
  }
  /** Its address; undefined = there is none, or not yet; null = it could not be loaded. */
  _shotOf(run) {
    if (this._shots === null) return null;
    const shot = this._shots?.[run.end];
    if (!shot) return undefined;
    if (!shot.asked) {
      shot.asked = true;
      this._hass.callWS({ type: "media_source/resolve_media", media_content_id: shot.id }).then((r) => { shot.url = r.url; this._draw(); }, () => { shot.failed = true; this._draw(); });
    }
    return shot.failed ? null : shot.url ? this._picOf(`shot${run.end}`, shot.url) : undefined;
  }

  _state() {
    const a = activity(this._s("vacuum")?.state, this._s("status")?.state, this._s("job")?.state);
    // Home Assistant can take half a minute to see a command take effect: until it does, or
    // a minute has passed, do not offer the same command again.
    if (this._sent && (this._sent.act !== a.main || Date.now() > this._sent.until)) this._sent = null;
    return { ...a, waiting: !!this._sent };
  }
  /** What it is doing, in words; "" = nothing to tell. */
  _doing(st) {
    const status = st.detail ? this._text(this._s("status")) : "";
    const more = st.open ? "clean not finished" : "";
    switch (st.kind) {
      case "offline": return "The robot is offline";
      case "error": return status || "The robot reports a problem";
      case "unknown": return "The robot's state is unknown";
      case "chores": case "notReady": return [status, more].filter(Boolean).join(" · ");
      case "paused": return "Paused";
      case "working": case "returning": return "The robot is working";
      default: return more && "Clean not finished";
    }
  }

  _text(st, value) {
    if (!st) return "";
    try { return this._hass.formatEntityState(st, value) || value || st.state; } catch (e) { return value || st.state; }
  }
  _title() { return this._config.name || this._devName() || this._s("vacuum")?.attributes.friendly_name || "Vacuum"; }
  _devName() { const d = this._hass.devices?.[this._hass.entities?.[this._config.entity]?.device_id]; return d?.name_by_user || d?.name; }
  /** An entity's own name, without the device name in front. */
  _short(id) {
    const reg = this._hass.entities?.[id], full = this._hass.states[id]?.attributes.friendly_name || id;
    const dev = this._devName();
    if (reg?.name) return dev && reg.name.startsWith(`${dev} `) ? reg.name.slice(dev.length + 1) : reg.name;
    return dev && full.startsWith(`${dev} `) ? full.slice(dev.length + 1) : full;
  }
  _fmt(sec, opt) {
    const l = this._hass.locale || {};
    const o = { ...opt };
    if (l.time_format === "12") o.hour12 = true;
    if (l.time_format === "24") o.hourCycle = "h23";
    if (l.time_zone === "server") o.timeZone = this._hass.config?.time_zone;
    return new Intl.DateTimeFormat(l.language || "en", o).format(new Date(sec * 1000));
  }
  _day(sec) { return `${this._fmt(sec, { month: "numeric", day: "numeric" })}  ${this._clock(sec)}`; }
  _clock(sec) { return this._fmt(sec, { hour: "2-digit", minute: "2-digit" }); }
  _unit(role, dflt) { return esc(this._s(role)?.attributes.unit_of_measurement || dflt); }

  /** Cleaning time in minutes, whatever unit the user shows that sensor in. */
  _mins(v) { return v * (HOURS[this._s("time")?.attributes.unit_of_measurement] ?? HOURS.min) * 60; }

  _rooms() { return this._entry ? roomsFrom(this._hass, this._entry, this._maps, this._s("selectedMap")?.state) : []; }
  _mapId() { return called(this._ids.maps, this._s("selectedMap")?.state, (m) => this._names?.[m] ?? this._short(m)); }
  _mapUrl() {
    const id = this._mapId();
    const s = id && this._hass.states[id];
    if (!s || s.state === "unavailable" || !s.attributes.entity_picture) return null;
    const url = s.attributes.entity_picture;
    return `${url}${url.includes("?") ? "&" : "?"}state=${encodeURIComponent(s.state)}`;
  }
  _noMap() {
    const { maps } = this._ids, id = this._mapId();
    if (id || !maps.length) return "No map from the robot yet.";
    return maps.length > 1 ? "Cannot tell which floor the robot has loaded, so its map is not shown. Renamed a map in the app? Reload the Roborock integration."
      : "Home Assistant's map picture has another name than the map the robot has loaded. Reload the Roborock integration.";
  }
  /** make(picture), worked out once per key. Until it is ready: the slot's previous result.
   *  null = the picture did not load; fallback = it loaded, but make() failed. */
  _work(slot, key, url, make, fallback) {
    this._made = this._made || {};
    const old = this._made[slot];
    if (old?.key !== key) {
      const job = (this._made[slot] = { key, value: old?.value });
      const done = (v) => { job.value = v; if (this._made?.[slot] === job) this._draw(); };
      const img = new Image();
      img.onerror = () => done(null);
      img.onload = () => { job.read = true; try { done(make(img)); } catch (e) { done(fallback); } };
      img.src = url;
    }
    return this._made[slot].value;
  }
  /** The robot's own picture, without its wide empty margins, turned. */
  _picOf(slot, url) { return url && this._work(slot, `${url}|${this._turn}`, url, (img) => trim(img, this._turn), url); }
  /** The traced rooms: undefined = not ready yet, null = this map cannot be traced. */
  _plan(url) {
    if (url && this._entry === null && !this._roomsError) return undefined; // rooms still loading
    const segs = segmentsFrom(this._entry, this._maps, this._s("selectedMap")?.state);
    if (!url || !segs.some((s) => s.area)) return null;
    return this._work(`plan ${this._s("selectedMap")?.state}`, `${url}|${this._turn}|${JSON.stringify(segs)}`, url, (img) => {
      const g = pixels(img);
      return traceRooms(g.data, g.width, g.height, segs, this._turn);
    }, null);
  }

  /** The last answer of _plan, asked now only if there is none (a picture that did not load is no answer): at work the picture changes all the time. */
  _planOnce(url) {
    const last = this._made?.[`plan ${this._s("selectedMap")?.state}`];
    return last?.value || last?.read ? last.value : this._plan(url);
  }

  /* ---- drawing ---- */

  _fit() {
    const app = this._root.firstElementChild;
    const w = this.clientWidth;
    if (!app || !w || !app.classList.contains("app")) return;
    const narrow = w < 900;
    app.classList.toggle("narrow", narrow);
    // phone sizes are the app's own, for a screen 360 wide; the wide layout is 1240 wide
    app.style.zoom = (narrow ? Math.min(1.5, w / 360) : Math.min(1, w / 1240)).toFixed(4);
    if (this._narrow !== narrow) { this._narrow = narrow; if (this._ui.open !== null || this._ui.panel || this._ui.screen === "map") this._draw(); }
    else if (narrow && this._ui.screen === "map" && this._unseen) this._draw(); // drawn while hidden: nothing could be measured
  }

  _draw() {
    if (!this._hass || !this._config || this._down) return;
    if (!this._ids) this._ids = resolve(this._hass, this._config.entity);
    let html;
    if (!this._ids.ok) {
      html = `<div class="err">${esc(this._config.entity)} is not a vacuum from Home Assistant's Roborock integration. Pick the vacuum entity that integration made.</div>`;
    } else {
      const s = this._ui.screen;
      html = s === "map" ? this._mapScreen() : s === "history" ? this._historyScreen() : this._homeScreen();
    }
    if (html === this._html) return;
    const keep = {};
    if (this._drawn === this._ui.screen + this._ui.open)
      this._root.querySelectorAll("[data-keep]").forEach((e) => { keep[e.dataset.keep] = [e.scrollLeft, e.scrollTop]; });
    const focus = this.shadowRoot.activeElement?.dataset.key;
    this._html = html;
    this._drawn = this._ui.screen + this._ui.open;
    this._root.innerHTML = html;
    this._fit();
    this._root.querySelectorAll("[data-keep]").forEach((e) => { const k = keep[e.dataset.keep]; if (k) [e.scrollLeft, e.scrollTop] = k; });
    if (focus) [...this._root.querySelectorAll("[data-key]")].find((e) => e.dataset.key === focus)?.focus({ preventScroll: true });
  }

  _btn(act, body, { cls = "", arg = "", label = "", off = false, attrs = "" } = {}) {
    return `<button class="${cls}" data-act="${act}" data-key="${esc(act + arg)}" data-arg="${esc(arg)}"${label ? ` aria-label="${esc(label)}"` : ""}${off ? ' aria-disabled="true"' : ""} ${attrs}>${body}</button>`;
  }

  _statusLine() {
    const b = num(this._hass.states[this._ids.battery]);
    const h = b === null ? 0 : Math.max(1, Math.round((16 * Math.min(100, b)) / 100));
    return `<svg width="20" height="26" viewBox="0 0 20 26" aria-hidden="true"><rect x="2" y="4" width="16" height="20" rx="3" fill="none" stroke="#fff" stroke-width="2"/><rect x="7" y="1" width="6" height="3" rx="1" fill="#fff"/><rect x="5" y="${22 - h}" width="10" height="${h}" rx="1" fill="#fff"/></svg><span>${b === null ? "" : `${Math.round(b)}%&ensp;`}${esc((this._s("vacuum")?.state === "unknown" && this._live("status") ? this._text(this._live("status")) : this._text(this._s("vacuum"))) || "Offline")}</span>`;
  }

  _alerts() {
    const out = [];
    const v = this._live("vacuumError"), d = this._live("dockError");
    if (v && v.state !== "none") out.push(this._text(v));
    if (d && d.state !== "ok") out.push(`Dock: ${this._text(d)}`);
    if (this._s("cleanWater")?.state === "on") out.push("Clean water tank needs attention");
    if (this._s("dirtyWater")?.state === "on") out.push("Dirty water tank needs attention");
    if (this._s("waterShortage")?.state === "on") out.push("Robot is short of water");
    if (this._s("detergent")?.state === "on") out.push("Cleaning fluid needs attention");
    return out;
  }

  _info(st) {
    if (this._ui.msg) return [/^(Not sent|Home Assistant refused)/.test(this._ui.msg) ? ICON.warn : ICON.ok, esc(this._ui.msg)];
    const doing = this._doing(st);
    if (st.kind === "offline") return [ICON.warn, esc(doing)];
    const alerts = this._alerts(), busy = this._busy(st, doing);
    // what it is doing stays readable next to a warning, which can be on for weeks
    if (alerts.length) return [ICON.warn, [...alerts.map(esc), ...(busy && st.kind !== "error" ? [busy] : [])].join(" · ")];
    if (st.kind === "error" || st.kind === "unknown") return [ICON.warn, esc(doing)];
    if (busy) return [ICON.clock, busy];
    // only what the error sensors themselves say earns the green tick
    if (["vacuumError", "dockError"].some((k) => this._ids[k] && !this._live(k))) return [ICON.warn, "Cannot tell whether there is a problem: Home Assistant has no reading"];
    return this._live("vacuumError") ? [ICON.ok, "No problems reported"] : [ICON.clock, "Ready"];
  }
  /** The job in hand, as HTML: where it is and how far, or what is left to do; "" = nothing. */
  _busy(st, doing) {
    if (["working", "returning", "paused"].includes(st.kind)) {
      const bits = st.kind === "paused" ? [doing] : [];
      const room = this._live("room"), p = num(this._s("progress")), a = num(this._s("area"));
      if (room) bits.push(esc(this._text(room)));
      if (p) bits.push(`${Math.round(p)}%`);
      if (a !== null) bits.push(`${esc(round(a))} ${this._unit("area", "m²")}`);
      return bits.join(" · ") || "Working";
    }
    if (doing) return esc(doing);
    const dry = this._live("drying");
    return num(dry) > 0 ? `Drying the mop · ${esc(this._text(dry))} left` : "";
  }

  /** The user's picture (an address, or what Home Assistant's picture picker saves), else the photo. */
  _picture() {
    const id = this._config.image?.media_content_id ?? this._config.image;
    let src = id || PHOTO;
    if (String(id).startsWith("media-source://")) {
      if (this._pic?.id !== id) {
        const pic = (this._pic = { id, src: "" });
        // Loaded once and kept: the address dies after a day or a restart, and Home Assistant
        // counts asking for a dead one as a failed login.
        this._hass.callWS({ type: "media_source/resolve_media", media_content_id: id })
          .then((x) => fetch(x.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
          .then((data) => { pic.src = URL.createObjectURL(data); }, () => { pic.src = PHOTO; }).then(() => this._draw());
      }
      src = this._pic.src;
    }
    return src ? `<img class="robot" src="${esc(src)}" alt="${esc(this._title())}">` : "";
  }

  _routineTile(id, i) {
    return this._btn("routine", `<span class="top"><span class="sw" style="background:rgb(${TINTS[i % TINTS.length]})"></span>${/mop|wash|wisch|dweil|lava|serpill/i.test(this._short(id)) ? GLYPH.mop : GLYPH.vac}<span class="pl">${ICON.play}</span></span><span class="nm">${esc(this._short(id))}</span>`,
      { cls: "card tile", arg: id, off: this._hass.states[id]?.state === "unavailable" });
  }

  /** A routine deleted in the Roborock app stays in Home Assistant as a "restored" leftover. */
  _routines() { return this._ids.routines.filter((id) => this._hass.states[id] && !this._hass.states[id].attributes.restored); }

  _homeScreen() {
    const i = this._ids, st = this._state();
    const end = this._live("end"), begin = this._live("begin");
    let pill = "History";
    if (end && begin && !isNaN(Date.parse(begin.state))) {
      pill = esc(this._day(Date.parse(begin.state) / 1000));
      if (!st.open && st.main !== "pause") { // while a job runs these two count that job, not the last one
        const t = num(this._s("time")), a = num(this._s("area"));
        if (t !== null) pill += `<i></i><span>${esc(round(this._mins(t)))} <span class="u">min</span></span>`;
        if (a !== null) pill += `<i></i><span>${esc(round(a))} <span class="u">${this._unit("area", "m²")}</span></span>`;
      }
    }
    const [icon, info] = this._info(st);
    const parts = i.parts.map((p) => {
      const s = this._hass.states[p.id], v = num(s);
      const pct = v === null ? null : Math.max(0, Math.min(100, Math.round((100 * v * (HOURS[s.attributes.unit_of_measurement] ?? 1)) / p.hours)));
      const c = pct === null ? "rgba(255,255,255,.5)" : pct < 40 ? "rgb(245,180,84)" : "#fff";
      return `<div class="pt"><div class="pn"><span>${p.name}</span>${p.reset ? this._btn("reset", ICON.reset, { cls: "rs", arg: p.reset, label: `Reset ${p.name}` }) : ""}</div>${this._btn("more", pct === null ? "—" : `${pct}%`, { cls: "pv", arg: p.id, label: `${p.name} details`, attrs: `style="color:${c}"` })}<div class="bar"><i style="width:${pct || 0}%;background:${c}"></i></div></div>`;
    }).join("");
    const top = (ic) => `<span class="top"><span class="pl">${ic}</span></span>`;
    return `<div class="app"><div class="home"><div class="lc"><div class="pic">${this._picture()}</div><div class="ctl${st.main === "start" ? " idle" : ""}">`
      + this._btn("hold", (st.main === "resume" ? ICON.play : ICON.pause) + (st.main === "resume" ? "Resume" : "Pause"), { arg: st.main === "resume" ? "resume" : "pause", off: st.waiting || (st.main !== "pause" && st.main !== "resume") })
      + this._btn("dock", `${ICON.dock}Dock`, { off: st.kind === "offline" })
      + `</div></div><div class="rc">${this._btn("history", ICON.clock + pill + ICON.chev, { cls: "pill", label: "Cleaning history" })}`
      + `<div class="head"><div><div class="title">${esc(this._title())}</div><div class="stat">${this._statusLine()}</div></div>${this._btn("map", `Enter${ICON.chev}`, { cls: "enter" })}</div>`
      + `<div class="row" data-keep="row" tabindex="-1">${this._btn("full", `${top(ICON.play)}<span class="nm">Clean</span>`, { cls: "card tile n mid", off: st.waiting || st.main !== "start" })}`
      + this._routines().map((id, n) => this._routineTile(id, n)).join("")
      + this._btn("rooms", `${top(ICON.menu)}<span class="nm">More</span>`, { cls: "card tile n mid" }) + "</div>"
      + `<div class="card info" role="status">${icon}<span>${info}</span></div>`
      + (parts ? `<div class="card parts">${parts}</div>` : "") + "</div></div></div>";
  }

  /** One setting: its name, its value in blue, then icons for the usual levels and words for the rest. */
  _choices(title, st, options, act, current, label) {
    const icons = LEVEL_ICON[act] || {}, order = Object.keys(icons), blank = BAD.includes(st.state) && act !== "fan", off = blank || st.state === "unavailable"; // suction is an attribute: it is there whatever the vacuum's state
    const one = (o, body) => this._btn(act, body, { arg: o, label: label(o), attrs: `aria-pressed="${o === current}"`, off });
    const main = order.filter((o) => options.includes(o)), rest = options.filter((o) => !main.includes(o));
    const value = off ? "<em>not reported right now</em>" : current === undefined || current === null ? "" : `<em>${esc(label(current))}</em>`;
    let body;
    if (act === "water") {
      // lowest to highest, as Home Assistant lists them: a filled track like the app's slider
      const at = options.indexOf(current);
      body = `<div class="track">${options.map((o, k) => this._btn(act, k === at ? "<i></i>" : "", { cls: k <= at ? "in" : "", arg: o, label: label(o), attrs: `aria-pressed="${o === current}" title="${esc(label(o))}"`, off })).join("")}</div>`;
    } else if (act === "mode") body = `<div class="modes scroll">${options.map((o) => one(o, esc(label(o)))).join("")}</div>`;
    else body = (main.length ? `<div class="seg">${main.map((o) => one(o, icons[o])).join("")}</div>` : "") + (rest.length ? `<div class="more">${rest.map((o) => one(o, esc(label(o)))).join("")}</div>` : "");
    return `<div class="set ${act}">${act === "mode" && !off ? "" : `<div class="gl">${title}${value}</div>`}${body}</div>`;
  }

  _mapScreen() {
    const u = this._ui, st = this._state(), i = this._ids;
    const routines = this._routines(), tabs = routines.length ? ["Full", "Room", "Routine"] : ["Full", "Room"];
    if (!tabs.includes(u.tab)) u.tab = "Room";
    const rooms = this._rooms(), picked = u.sel.filter((id) => rooms.some((r) => r.id === id));
    const n = picked.length, roomTab = u.tab === "Room";
    let left, swap = "";
    if (u.tab === "Routine") left = `<div class="rts scroll" data-keep="rts">${routines.map((id, k) => this._routineTile(id, k)).join("")}</div>`;
    else {
      const url = this._mapUrl();
      // At work the robot's own picture is more use: it shows the robot and its path.
      const busy = st.main === "pause" || st.main === "resume" || st.open, live = u.live ?? busy;
      const plan = live ? null : this._plan(url);
      const pic = plan === null ? this._picOf(`map ${this._s("selectedMap")?.state}`, url) : null;
      const names = plan && this._narrow ? this._labelsFor(plan, rooms) : null;
      const shown = plan ? this._planView(plan, rooms, picked, roomTab, names) : pic ? `<img src="${esc(pic)}" alt="Map of your home">` : url ? (pic === null && plan === null ? '<div class="note">The robot\'s map could not be loaded.</div>' : "") : `<div class="note">${this._noMap()}</div>`;
      swap = url && (plan || live) ? this._btn("live", `<span>${live ? "Show rooms" : "Show robot map"}</span>${svg(18, '<path d="M3 6.5L9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>')}`, { cls: "swap", arg: live ? "" : "1", label: live ? "Show rooms" : "Show robot map" }) : "";
      left = `<div class="mapbox">${shown}</div>`;
      // rooms that have no shape to tap, or no space for their name, get a button. At work the shapes are one tap away (Show rooms).
      const drawn = url && live && busy ? this._planOnce(url) : plan;
      const chips = drawn === undefined ? [] : rooms.filter((r) => !drawn?.rooms.some((x) => x.area === r.id) || names?.get(r.id)?.lines.length === 0);
      if (roomTab && chips.length) left += `<div class="rooms scroll" data-keep="rooms">${chips.map((r) => this._btn("pick", esc(r.name), { cls: "rm", arg: r.id, attrs: `aria-pressed="${picked.includes(r.id)}"` })).join("")}</div>`;
      const floor = roomTab && floorOf(this._maps, this._s("selectedMap")?.state), changed = floor ? matched(this._entry, floor).changed.length : 0;
      if (changed) left += `<div class="note">${changed} ${changed === 1 ? "room" : "rooms"} changed in the Roborock app since you matched them, and may be another room now. Open the vacuum, then its settings, and do <b>Map vacuum segments to areas</b> again. ${this._btn("more", "Open the vacuum", { arg: i.vacuum })} ${this._btn("reload", "Check again")}</div>`;
      else if (roomTab && !rooms.length && this._roomsError) left += `<div class="note">Could not read your rooms from Home Assistant. ${this._btn("reload", "Try again")}</div>`;
      else if (roomTab && !rooms.length && this._entry && !floorOf(this._maps, this._s("selectedMap")?.state) && Object.keys(this._entry.options?.vacuum?.area_mapping || {}).length) left += '<div class="note">Cannot tell which floor the robot has loaded, so no rooms are offered. A full clean still works.</div>';
      else if (roomTab && !rooms.length && this._entry) left += `<div class="note">To clean single rooms, tell Home Assistant which robot room is which area: open the vacuum, then its settings, and choose <b>Map vacuum segments to areas</b>. ${this._btn("more", "Open the vacuum", { arg: i.vacuum })} ${this._btn("reload", "Check again")}</div>`;
    }
    const mode = this._s("mode"), vac = this._s("vacuum"), water = this._s("water"); // these read unknown now and then: keep their rows
    const fans = vac?.attributes.fan_speed_list || [];
    const fanName = (o) => { try { return this._hass.formatEntityAttributeValue(vac, "fan_speed", o) || o; } catch (e) { return o; } };
    let panel = "";
    const answer = `<div class="msg" role="status">${esc(u.msg)}</div>`; // on a phone a bubble over the map, or on top of the open settings
    if (u.panel) {
      if (mode?.attributes.options?.length) panel += this._choices("Mode", mode, mode.attributes.options, "mode", mode.state, (o) => this._text(mode, o));
      if (fans.length) panel += this._choices("Suction Power", vac, fans, "fan", vac.attributes.fan_speed, fanName);
      if (water?.attributes.options?.length) panel += this._choices("Water Flow", water, water.attributes.options, "water", water.state, (o) => this._text(water, o));
      const route = this._s("route");
      if (route?.attributes.options?.length) panel += this._choices("Route", route, route.attributes.options, "route", route.state, (o) => this._text(route, o));
      panel = panel && `<div class="panel scroll" data-keep="panel">${this._btn("panel", svg(18, '<path d="M6 6l12 12M18 6L6 18"/>'), { cls: "px", arg: "close", label: "Close settings" })}${this._narrow ? answer : ""}${panel}</div>`;
    }
    const start = st.main === "start";
    const ready = st.main !== "none" && !st.waiting && (!start || u.tab === "Full" || (roomTab && n > 0));
    const count = `${n} ${n === 1 ? "room" : "rooms"}`;
    const label = st.main === "none" ? (st.kind === "offline" ? "Offline" : "Not ready") : st.waiting ? { start: "Starting…", pause: "Pausing…", resume: "Resuming…" }[st.main] : st.main === "pause" ? "Pause" : st.main === "resume" ? "Resume" : roomTab ? (n ? `Clean ${count}` : "Pick rooms") : u.tab === "Full" ? "Clean all" : "Pick a routine";
    const hint = st.waiting ? label : st.main === "resume" ? `${this._doing(st)}: press start to go on` : !start ? this._doing(st) : roomTab ? (n ? `${label}: press start` : rooms.length ? "Tap rooms to pick them" : "") : u.tab === "Full" ? "Cleans every room" : "Tap a routine to start it";
    return `<div class="app"><div class="map"><div class="mh">${this._btn("home", ICON.back, { cls: "icon", label: "Back" })}<div><div class="mt">${esc(this._title())}</div><div class="ms">${this._statusLine().replace(/<svg.*<\/svg>/, "")}</div></div><div class="hint">${esc(hint)}</div>${swap}</div>`
      + `<div class="mb"><div class="ml">${left}</div><div class="mr">${panel}<div class="tray"><div class="tabs" role="tablist">${tabs.map((t) => this._btn("tab", t, { cls: "tab", arg: t, attrs: `role="tab" aria-selected="${t === u.tab}"` })).join("")}</div>`
      + `<div class="ctr">${this._btn("panel", ICON.mode + esc(this._live("mode") ? this._text(mode) : "Settings"), { cls: "side", attrs: `aria-expanded="${u.panel}"` })}`
      + this._btn("go", st.main === "pause" ? ICON.pause : ICON.play, { cls: "go", arg: st.main, label, off: !ready })
      + this._btn("dock", `${ICON.dock}Dock`, { cls: "side", off: st.kind === "offline" })
      + `</div>${panel && this._narrow ? "" : answer}</div></div></div></div></div>`;
  }

  /** Width and height of a line of a label per px of type, as this device draws it. */
  _measure(line) {
    let m = this._widths.get(line);
    if (m) return m;
    const e = document.createElement("span");
    e.className = "ruler"; e.textContent = line; this.shadowRoot.append(e);
    m = { w: e.offsetWidth / 100, h: e.offsetHeight / 100 }; e.remove();
    if (m.w) this._widths.set(line, m); else this._unseen = true;
    return m;
  }
  /** placeNames for this plan, worked out once. */
  _labelsFor(plan, rooms) {
    const font = getComputedStyle(this).getPropertyValue("--ha-font-family-body"); // the theme's
    if (font !== this._font) { this._font = font; this._widths.clear(); }
    const key = JSON.stringify([font, rooms.map((r) => [r.id, r.name])]), old = this._spots;
    if (old?.plan === plan && old.key === key) return old.names;
    const k = Math.min(PHONE_MAP.w / plan.w, PHONE_MAP.h / plan.h), list = [];
    for (const r of plan.rooms) {
      const room = rooms.find((x) => x.id === r.area);
      if (room && !list.some((x) => x.id === room.id)) list.push({ id: room.id, name: room.name, x: r.x * k, y: r.y * k, loop: r.points.split(" ").map((p) => p.split(",").map((v) => v * k)) });
    }
    this._unseen = false;
    const names = placeNames(list, { w: plan.w * k, h: plan.h * k }, (l) => this._measure(l));
    this._spots = this._unseen ? null : { plan, key, names };
    return names;
  }

  _planView(plan, rooms, picked, tap, names) {
    const named = new Set();
    let shapes = "", labels = "";
    // largest first: a room drawn inside another one stays on top
    for (const r of plan.rooms) {
      const room = rooms.find((x) => x.id === r.area), on = !!(tap && room && picked.includes(room.id));
      const dim = tap && picked.length && !on;
      shapes += `<polygon points="${r.points}"${tap && room ? ` data-act="pick" data-arg="${esc(room.id)}" data-key="shape${r.n}"` : ""} fill="rgba(${r.rgb},${dim ? 0.25 : 1})" class="${on ? "on" : ""}" stroke="${on ? "#fff" : "#000"}" stroke-width="${on ? 7 : 3}" vector-effect="non-scaling-stroke"/>`;
      if (!room || named.has(room.id)) continue;
      named.add(room.id);
      const ink = dim ? "rgba(255,255,255,.7)" : `rgb(${r.rgb.split(",").map((c) => Math.round(c * 0.3)).join()})`;
      const icon = this._hass.areas?.[room.id]?.icon || ROOM_ICON.find(([re]) => re.test(room.name))?.[1];
      const spot = names?.get(room.id);
      if (spot && !spot.icon && !spot.lines.length) continue;
      const pic = `<span class="ri">${icon ? `<ha-icon icon="${esc(icon)}"></ha-icon>` : HOUSE}</span>`;
      if (spot) { // a phone
        const k = Math.min(PHONE_MAP.w / plan.w, PHONE_MAP.h / plan.h), cls = `lb${spot.icon === "above" ? " up" : ""}${spot.over ? " over" : ""}`;
        const css = `style="--ink:${ink};--floor:${dim ? "#1c1c1e" : `rgb(${r.rgb})`};left:${((spot.x / k / plan.w) * 100).toFixed(2)}%;top:${((spot.y / k / plan.h) * 100).toFixed(2)}%;font-size:${spot.size}px"`;
        const text = (spot.icon ? pic : "") + (spot.lines.length ? `<span class="rn">${spot.lines.map(esc).join(" <br>")}</span>` : "");
        labels += tap && spot.lines.length ? this._btn("pick", text, { cls, arg: room.id, label: room.name, attrs: `aria-pressed="${on}" ${css}` }) : `<span class="${cls}${spot.lines.length ? "" : " only"}" ${css}>${text}</span>`;
        continue;
      }
      const name = `${pic}<span class="rn">${esc(room.name)}</span>`;
      const at = `style="--ink:${ink};left:${((r.x / plan.w) * 100).toFixed(2)}%;top:${((r.y / plan.h) * 100).toFixed(2)}%"`;
      labels += tap ? this._btn("pick", name, { cls: "lb", arg: room.id, attrs: `aria-pressed="${on}" ${at}` }) : `<span class="lb" ${at}>${name}</span>`;
    }
    return `<div class="plan" style="aspect-ratio:${plan.w}/${plan.h};--r:${plan.w / plan.h}"><svg viewBox="0 0 ${plan.w} ${plan.h}" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>${labels}</div>`;
  }

  _figures(r) {
    const out = [];
    if (!isNaN(r.mins)) out.push(`${esc(round(this._mins(r.mins)))} min`);
    if (!isNaN(r.area)) out.push(`${esc(round(r.area))} ${this._unit("area", "m²")}`);
    return out;
  }

  _historyScreen() {
    const u = this._ui, runs = this._runs;
    const open = u.open !== null && runs?.find((r) => r.end === u.open);
    if (open) return this._runScreen(open);
    const total = (role, unit, label, big) => {
      const v = num(this._s(role));
      return v === null ? "" : `<div><div class="tn ${big ? "big" : ""}"><b>${Math.round(v)}</b><span>${unit}</span></div><div class="tl">${label}</div></div>`;
    };
    const list = (runs || []).filter((r) => r.cruise === u.cruise);
    const sep = "<i></i>";
    let body;
    if (!runs) body = '<div class="empty">Loading…</div>';
    else if (this._runsError) body = '<div class="empty">Could not read the history from Home Assistant. Go back and open this screen again.</div>';
    else if (!this._ids.begin || !this._ids.end) body = '<div class="empty">This robot has no last-clean sensors in Home Assistant, or they are disabled.</div>';
    else body = list.map((r) => this._btn("open", `${badge(r)}<span class="w"><span class="rw">${esc(this._day(r.begin))}</span><span class="rk"><span>${esc(r.cruise ? "Cruise" : r.routine || "Clean")}</span>${this._figures(r).map((f) => `${sep}<span>${f}</span>`).join("")}</span></span>${ICON.chev}`, { cls: "run", arg: String(r.end) })).join("")
      || `<div class="empty">No ${u.cruise ? "cruises" : "cleans"} in the last 10 days of Home Assistant history.</div>`;
    const tabs = `<div class="htabs" role="tablist">${[["Cleaning", false], ["Cruise", true]].map(([t, c]) => this._btn("cruise", t, { arg: c ? "1" : "", attrs: `role="tab" aria-selected="${u.cruise === c}"` })).join("")}</div>`;
    return `<div class="app plain"><div class="hist"><div class="hh">${this._btn("home", ICON.back, { cls: "icon", label: "Back" })}<h1>History</h1></div><div class="hb"><div class="hs scroll" data-keep="runs"><div class="tot">`
      + total("totalArea", this._unit("totalArea", "m²"), "Total Area", true) + total("totalTime", this._unit("totalTime", "h"), "Total Time") + total("totalCount", "time(s)", "Working Times")
      + `</div>${tabs}${body}</div><div class="hside">${this._picture()}</div></div></div></div>`;
  }

  _runScreen(r) {
    const items = [], shot = this._shotOf(r);
    const push = (s, html) => items.push([s, html]);
    const big = (s, what) => push(s, `<div class="ti m"><span class="t">${esc(this._clock(r.begin + s))}</span><span class="d">${svg(12, '<path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="3.6"/>')}</span><b>${esc(what)}</b></div>`);
    const small = (s, what) => push(s, `<div class="ti"><span class="t"></span><span class="d"></span><b>${esc(what)}<span class="sub">${esc(this._clock(r.begin + s))}</span></b></div>`);
    const count = (v) => r.events.filter((e) => e.v === v && r.begin + e.s <= r.end + (v === "paused" ? 0 : 240)).length;
    if (r.events.length) {
      big(0, r.cruise ? "Start cruise" : r.routine ? `Start ${r.routine}` : "Start cleaning");
      r.steps.forEach((s) => big(s.s, `Clean ${s.v}`));
      r.events.forEach((e) => EVENT_TEXT[e.v] && small(e.s, EVENT_TEXT[e.v]));
      big(r.end - r.begin, r.cruise ? "Cruise ended" : r.ok ? "Finished cleaning" : "Ended");
      items.sort((a, b) => a[0] - b[0]);
    }
    const tags = [`<span>${esc(r.cruise ? "Cruise" : r.routine ? `Routine · ${r.routine}` : "Clean")}</span>`];
    for (const [v, t] of [["emptying_the_bin", "Dust collection"], ["washing_the_mop", "Mop wash"], ["paused", "Pause"]]) if (count(v)) tags.push(`<span>${t} x ${count(v)}</span>`);
    const head = r.cruise ? "Cruise" : r.ok === true ? "Finished cleaning" : r.ok === false ? "Cleaning interrupted" : "Clean";
    // like the app, a phone shows the map first and the timeline on request
    const show = this._ui.details ?? !(this._narrow && shot !== undefined);
    const toggle = this._btn("details", `${show ? "Hide" : "Details"}${svg(16, `<path d="${show ? "M5 9l7 7 7-7" : "M5 15l7-7 7 7"}"/>`)}`, { cls: "tg", arg: show ? "" : "1", attrs: `aria-expanded="${show}"` });
    const line = items.length ? `<div>${items.map((x) => x[1]).join("")}</div>${r.steps.length ? '<div class="fn">Room times come from where the robot was, so they are approximate.</div>' : ""}` : '<div class="fn">No timeline: Home Assistant has no status history for this clean.</div>';
    const lost = shot === null ? '<div class="note">The saved map could not be loaded.</div>' : "";
    const stats = [[this._mins(r.mins), "min", "Cleaning Time"], [r.area, this._unit("area", "m²"), "Cleaning Area"]].map(([v, unit, label]) => `<div><b>${isNaN(v) ? "–" : esc(round(v))}</b><span>${unit}</span><div>${label}</div></div>`).join("");
    return `<div class="app plain"><div class="hist one"><div class="hh">${this._btn("list", ICON.back, { cls: "icon", label: "Back to history" })}<h1>${esc(this._day(r.begin))}</h1></div><div class="hb${show ? " det" : ""}">${shot ? `<div class="hside shot"><img src="${esc(shot)}" alt="Map after this clean"></div>` : `<div class="hside">${lost || this._picture()}</div>`}`
      + `<div class="sheet"><div class="sum"><div class="sh">${badge(r)}<span>${head}</span>${toggle}</div><div class="tags">${tags.join("<i></i>")}</div></div>${show ? `<div class="line scroll" data-keep="run">${line}</div>` : '<div class="gap"></div>'}<div class="stats">${stats}</div></div></div></div></div>`;
  }

  /* ---- taps ---- */

  /** The answer to a tap: on the home page's message line or the map page's tray, for a while. */
  _say(msg) {
    this._ui.msg = msg;
    clearTimeout(this._quiet);
    if (msg) this._quiet = setTimeout(() => { this._ui.msg = ""; this._draw(); }, 10000);
  }
  _fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }
  /** Home Assistant skips a target it cannot reach without an error, and a routine's button never
   *  says that the robot is offline: say so here, and send nothing. */
  _reaches(entity) {
    if ((this._hass.states[entity]?.state ?? "unavailable") !== "unavailable" && this._state().kind !== "offline") return true;
    this._say("Not sent: Home Assistant cannot reach it");
    this._draw();
    return false;
  }
  async _call(domain, service, entity, data = {}, sent = "", act = "") {
    this._checking = null;
    this._ui.msg = "";
    if (!this._reaches(entity)) return;
    if (act) {
      this._sent = { act, until: Date.now() + 60000 };
      setTimeout(() => this._draw(), 60100);
      this._draw();
    }
    try {
      await this._hass.callService(domain, service, data, { entity_id: entity });
      this._say(sent);
    } catch (e) { if (act) this._sent = null; this._say(`Home Assistant refused: ${e?.message || e}`); }
    this._draw();
  }

  /** Room numbers can change in the app at any time: ask the robot once more, then send. */
  async _cleanRooms(areas) {
    if (this._checking || !this._reaches(this._ids.vacuum)) return;
    const entity = this._config.entity;
    const mine = (this._checking = {});
    await this._loadRooms();
    if (this._checking !== mine) return; // another command was given meanwhile: that one counts
    this._checking = null;
    if (entity !== this._config.entity) return;
    const ok = this._rooms().map((r) => r.id);
    if (this._roomsError) this._say("Not sent: could not check your rooms with the robot. Try again");
    else if (!areas.every((id) => ok.includes(id))) this._say("Not sent: your rooms changed. Look at the map and pick again");
    else if (this._state().main === "start") return this._call("vacuum", "clean_area", entity, { cleaning_area_id: areas }, `Sent: ${areas.length} ${areas.length === 1 ? "room" : "rooms"}`, "start");
    else this._say("Not sent: the robot is already busy");
    this._draw();
  }

  _click(ev) {
    if (this._drag?.moved && ev.detail) return; // the end of a drag, not a press; a key press has detail 0
    const b = ev.target.closest?.("[data-act]");
    if (!b || b.getAttribute("aria-disabled") === "true") return;
    const { act, arg } = b.dataset, u = this._ui, i = this._ids;
    const vac = (service, data, sent, act) => this._call("vacuum", service, i.vacuum, data, sent, act);
    const go = (screen) => { u.screen = screen; u.live = null; u.msg = ""; u.panel = false; u.open = null; };
    const st = this._state();
    // no more than that: Home Assistant decides whether Start begins, goes on or sends it home
    const whole = "Start sent";
    switch (act) {
      case "home": go("home"); break;
      case "map": go("map"); this._loadRooms(); break;
      case "rooms": go("map"); u.tab = this._routines().length ? "Routine" : "Room"; this._loadRooms(); break;
      case "history": go("history"); this._loadRuns(); this._loadShots(); break;
      case "open": u.open = Number(arg); u.details = null; break;
      case "list": u.open = null; break;
      case "details": u.details = arg === "1"; break;
      case "cruise": u.cruise = arg === "1"; break;
      case "tab": u.tab = arg; u.msg = ""; break;
      case "live": u.live = arg === "1"; break;
      case "panel": u.panel = !u.panel; break;
      case "reload": this._loadRooms(); return;
      case "pick": u.sel = u.sel.includes(arg) ? u.sel.filter((x) => x !== arg) : [...u.sel, arg]; u.msg = ""; break;
      case "more": this._fire("hass-more-info", { entityId: arg }); return;
      case "dock": vac("return_to_base"); return;
      case "routine": this._call("button", "press", arg, {}, `Sent: ${this._short(arg)}`); return;
      case "mode": this._call("select", "select_option", i.mode, { option: arg }); return;
      case "route": this._call("select", "select_option", i.route, { option: arg }); return;
      case "water": this._call("select", "select_option", i.water, { option: arg }); return;
      case "fan": vac("set_fan_speed", { fan_speed: arg }); return;
      case "reset": {
        if (!this._reaches(arg)) return;
        const p = i.parts.find((x) => x.reset === arg);
        // Home Assistant's own confirmation dialog; the press happens only after OK
        this._fire("hass-action", { action: "tap", config: { tap_action: {
          action: "perform-action", perform_action: "button.press", target: { entity_id: arg },
          confirmation: { text: `Reset the ${p.name.toLowerCase()} counter? Only after ${p.after}.` } } } });
        return;
      }
      // These do only what the button showed: if the robot moved on since, just redraw.
      case "full": if (st.main === "start") { vac("start", {}, whole, "start"); return; } break;
      case "hold": case "go": {
        if (st.main !== arg) break;
        if (arg === "pause") { vac("pause", {}, "", arg); return; }
        if (arg === "resume") { vac("start", {}, "", arg); return; }
        if (u.tab === "Full") { vac("start", {}, whole, "start"); return; }
        const ok = this._rooms().map((r) => r.id), areas = u.sel.filter((id) => ok.includes(id));
        if (u.tab === "Room" && areas.length) { this._cleanRooms(areas); return; }
        break;
      }
    }
    this._draw();
  }
}

// The picture shown unless the user picks another (`image`). Product photo of the Saros 20: (c) Roborock.
const PHOTO = "data:image/webp;base64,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";

if (globalThis.customElements && !customElements.get(TAG)) {
  customElements.define(TAG, Saros20Card);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: TAG, name: "Saros 20 Card", preview: true, documentationURL: "https://github.com/whoamiTM/saros-20-card",
    description: "App-style control for the Roborock Saros 20: map, rooms, routines, history and wear parts",
  });
  console.info(`%c ${TAG} ${VERSION} `, "background:#1b8cf5;color:#fff;border-radius:3px");
}
