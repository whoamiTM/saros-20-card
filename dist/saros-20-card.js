/*!
 * saros-20-card: an app-style dashboard card for the Roborock Saros 20 in Home Assistant.
 * Unofficial. Not affiliated with or endorsed by Roborock. MIT License.
 * This file is the source: there is no build step.
 */
const VERSION = "0.1.0";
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
const EVENT_TEXT = {
  paused: "Paused",
  returning_home: "Returning to dock",
  emptying_the_bin: "Emptying the bin",
  washing_the_mop: "Washing the mop",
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

/** The rooms that can be cleaned: areas mapped to segments of the map in use. */
export function roomsFrom(hass, entry, mapName) {
  const opt = entry?.options?.vacuum || {};
  const mapping = opt.area_mapping || {};
  const flagOf = (seg) => String(seg).split("_")[0];
  // The robot silently ignores segments of another map, so offer only the loaded map's rooms.
  const current = new Set(
    (opt.last_seen_segments || []).filter((s) => (s.group || `Map ${flagOf(s.id)}`) === mapName).map((s) => flagOf(s.id)));
  return Object.entries(mapping)
    .filter(([, segs]) => segs?.length && (!current.size || segs.some((s) => current.has(flagOf(s)))))
    .map(([id]) => ({ id, name: hass.areas?.[id]?.name || id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Room numbers of the loaded map, each with the area it is mapped to (if any). */
export function segmentsFrom(entry, mapName) {
  const opt = entry?.options?.vacuum || {};
  const all = (opt.last_seen_segments || []).map((s) => { const [flag, n] = String(s.id).split("_"); return { flag, n: Number(n), id: s.id, map: s.group || `Map ${flag}` }; });
  const here = all.filter((s) => s.map === mapName);
  const use = here.length ? here : new Set(all.map((s) => s.flag)).size === 1 ? all : [];
  const area = {};
  for (const [id, segs] of Object.entries(opt.area_mapping || {})) for (const x of segs || []) area[x] = id;
  return use.map((s) => ({ n: s.n, area: area[s.id] }));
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
// drawn over rooms: walls and furniture, path, carpet, robot, dock
const COVER = [[93, 109, 126], [147, 194, 238], [169, 247, 169], [255, 255, 255], [102, 254, 218]];
const CELL = 4; // the integration draws one map cell as 4 x 4 pixels
const FLAT = ["111,155,232", "44,207,195", "224,122,95", "226,184,74", "150,120,230", "110,190,110"];

/** Trace the rooms of a map picture. px = RGBA bytes. Returns null when there is nothing to
 *  trace, else { w, h, rooms: [{ n, area, points: "x,y x,y", x, y, rgb }] } in map cells;
 *  n and area are missing on a shape that is no known room, or could be two. */
export function traceRooms(px, width, height, segments, turn = 0) {
  const w = Math.floor(width / CELL), h = Math.floor(height / CELL), size = w * h;
  if (!size || !segments.length) return null;
  const colors = [], owners = [];
  ROOM_COLORS.forEach((c, i) => {
    let k = colors.findIndex((x) => x.join() === c.join());
    if (k < 0) { k = colors.push(c) - 1; owners.push([]); }
    owners[k].push(...segments.filter((s) => (s.n - 1) % 16 === i));
  });
  // 1. every cell: k + 1 = room colour, 0 = outside, -1 = something drawn over a room
  const kinds = [...colors, ...COVER], cache = new Map(), cell = new Int8Array(size);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y * CELL + 2) * width + x * CELL + 2) * 4;
    if (px[i + 3] < 128) continue;
    const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    let v = cache.get(key);
    if (v === undefined) {
      let best = 25, at = -1;
      kinds.forEach((c, k) => { const d = Math.abs(c[0] - px[i]) + Math.abs(c[1] - px[i + 1]) + Math.abs(c[2] - px[i + 2]); if (d < best) { best = d; at = k; } });
      v = px[i] + px[i + 1] + px[i + 2] < 60 ? 0 : at < 0 ? -1 : at < colors.length ? at + 1 : -1;
      cache.set(key, v);
    }
    cell[y * w + x] = v;
  }
  const near = (i) => { const x = i % w, o = []; if (x) o.push(i - 1); if (x < w - 1) o.push(i + 1); if (i >= w) o.push(i - w); if (i < size - w) o.push(i + w); return o; };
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
  colors.forEach((_, k) => {
    const own = biggest(close(cell, k + 1, w, h), near);
    if (!own || own.count < 40) return;
    const [x, y] = middle(own.mask, w, h);
    const one = owners[k].length === 1 ? owners[k][0] : {};
    rooms.push({ n: one.n, area: one.area, mask: own.mask, count: own.count, loop: simplify(outline(own.mask, w, h), 1.8), x: x + 0.5, y: y + 0.5 });
  });
  if (!rooms.some((r) => r.area)) return null;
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

/** Fill cracks and nicks up to 6 cells wide, without taking another room's cells. */
function close(cell, v, w, h, r = 3) {
  const sweep = (m, on) => { // box dilate (on = 1) or erode (on = 0), rows then columns
    for (const [n, len, a, b] of [[h, w, w, 1], [w, h, 1, w]]) {
      const src = m.slice();
      for (let i = 0; i < n; i++) for (let j = 0; j < len; j++) if (src[i * a + j * b] === on)
        for (let d = -r; d <= r; d++) if (j + d >= 0 && j + d < len) m[i * a + (j + d) * b] = on;
    }
    return m;
  };
  const m = new Uint8Array(cell.length);
  for (let i = 0; i < m.length; i++) m[i] = cell[i] === v ? 1 : 0;
  sweep(sweep(m, 1), 0);
  for (let i = 0; i < m.length; i++) if (cell[i] === v) m[i] = 1; else if (cell[i] > 0) m[i] = 0;
  return m;
}
/** The largest connected piece. */
function biggest(m, near) {
  const seen = new Uint8Array(m.length);
  let best = null;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (let q = 0; q < list.length; q++) for (const j of near(list[q])) if (m[j] && !seen[j]) { seen[j] = 1; list.push(j); }
    if (!best || list.length > best.length) best = list;
  }
  if (!best) return null;
  const mask = new Uint8Array(m.length);
  for (const i of best) mask[i] = 1;
  return { mask, count: best.length };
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

/* ---------------------------------------------------------------- history */

// history/history_during_period rows -> [{t: seconds, v: state}], oldest first
const rowsOf = (hist, id) =>
  ((id && hist[id]) || []).map((r) => ({ t: r.lc ?? r.lu, v: r.s })).filter((r) => !BAD.includes(r.v));
const lastBefore = (rows, t) => {
  let hit = null;
  for (const r of rows) if (r.t <= t) hit = r;
  return hit;
};

/** Turn plain recorder history into a list of runs, newest first. */
export function runsFrom(hist, ids, routineName) {
  const begins = rowsOf(hist, ids.begin);
  const statuses = rowsOf(hist, ids.status).filter((r, i, a) => !i || a[i - 1].v !== r.v);
  const rooms = rowsOf(hist, ids.room);
  const areas = rowsOf(hist, ids.area);
  const times = rowsOf(hist, ids.time);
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
    run.area = parseFloat(lastBefore(areas, settle)?.v ?? NaN);
    run.mins = parseFloat(lastBefore(times, settle)?.v ?? NaN);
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
    run.steps = covered && !run.cruise ? roomSteps(run, rooms, during) : [];
  });
  return runs.reverse();
}

/** true = finished, false = interrupted (it never cleaned, or its last trip home did not
 *  start from cleaning; a pause that was resumed and finished counts as finished),
 *  null = no trip home was recorded, so no claim either way. */
export function finished(statuses) {
  const v = statuses.map((s) => s.v);
  const home = v.lastIndexOf("returning_home");
  if (home < 1) return null;
  return CLEANING.includes(v[home - 1]) && v.some((s) => CLEANING.includes(s));
}

function roomSteps(run, rooms, statuses) {
  const inRun = rooms.filter((r) => r.t >= run.begin - 5 && r.t <= run.end);
  // It never left the room it started in (the dock's own room): nothing changed, so nothing
  // was logged during the run, but the last room before it is the one it cleaned.
  const home = lastBefore(rooms, run.begin);
  if (!inRun.length && home && statuses.some((s) => CLEANING.includes(s.v))) return [{ s: 0, v: home.v }];
  const out = [];
  let passing = [];
  inRun.forEach((r, i) => {
    const stay = (inRun[i + 1]?.t ?? run.end) - r.t;
    const st = lastBefore(statuses, r.t)?.v;
    if (!CLEANING.includes(st) && st !== "paused") { passing = []; return; }
    if (stay < ROOM_STEP_S) { passing.push(r); return; }
    const first = passing.find((p) => p.v === r.v) || r;
    if (out[out.length - 1]?.v !== r.v) out.push({ s: Math.max(0, first.t - run.begin), v: r.v });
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
const BADGE = {
  done: ["#34c759", "M5 12.5l4.5 4.5L19 7.5", "Finished"],
  cut: ["#f5a524", "M12 6v8M12 18.5v.1", "Interrupted"],
  none: ["rgba(255,255,255,.16)", "M12 12h.01", "Result unknown"],
};
const badge = (run) => {
  const [bg, d, label] = BADGE[run.cruise || run.ok === true ? "done" : run.ok === false ? "cut" : "none"];
  return `<span class="badge" role="img" aria-label="${label}" style="background:${bg}">${svg(26, `<path d="${d}" stroke="#fff" stroke-width="3"/>`)}</span>`;
};

// Original drawing: a round robot in front of its dock. Roborock's own product pictures are
// copyrighted, so none ship with the card (see the `image` option).
const ROBOT = `<svg class="robot" viewBox="0 0 400 480" role="img" aria-label="Robot vacuum on its dock">
<defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b3e45"/><stop offset="1" stop-color="#17181b"/></linearGradient>
<linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#50545d"/><stop offset="1" stop-color="#202226"/></linearGradient>
<radialGradient id="g3"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
<ellipse cx="200" cy="428" rx="190" ry="34" fill="url(#g3)"/>
<rect x="70" y="30" width="260" height="350" rx="34" fill="url(#g1)" stroke="#565a63" stroke-width="2"/>
<rect x="92" y="50" width="104" height="128" rx="18" fill="#24262b" stroke="#4a4e57"/><rect x="204" y="50" width="104" height="128" rx="18" fill="#24262b" stroke="#4a4e57"/>
<rect x="128" y="62" width="32" height="7" rx="3.5" fill="#1b8cf5"/><rect x="240" y="62" width="32" height="7" rx="3.5" fill="#8a8f99"/>
<path d="M96 380V262a30 30 0 0 1 30-30h148a30 30 0 0 1 30 30v118z" fill="#0b0c0e"/>
<circle cx="200" cy="205" r="5" fill="#7bd88f"/>
<path d="M60 372v24c0 32 63 52 140 52s140-20 140-52v-24z" fill="#131417"/>
<ellipse cx="200" cy="372" rx="140" ry="54" fill="url(#g2)" stroke="#6b707a" stroke-width="2"/>
<ellipse cx="200" cy="368" rx="104" ry="38" fill="none" stroke="#6b707a" stroke-opacity=".5"/>
<ellipse cx="200" cy="366" rx="20" ry="8" fill="#17181b"/><ellipse cx="200" cy="366" rx="7" ry="3" fill="#1b8cf5"/>
<path d="M92 414q108 40 216 0" fill="none" stroke="#3d4048" stroke-width="4" stroke-linecap="round"/></svg>`;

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
.pic img, .robot { height: 580px; width: 100%; object-fit: contain; display: block; }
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
.row::-webkit-scrollbar { display: none; }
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
.plan svg { position: absolute; inset: 0; width: 100%; height: 100%; } .plan polygon[data-act] { cursor: pointer; }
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
.hh h1 { margin: 0; font-size: 28px; font-weight: 500; }
.hb { flex: 1; min-height: 0; display: flex; gap: 40px; padding: 0 40px 30px 64px; }
.hs { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 18px; }
.hside { width: 400px; flex-shrink: 0; display: flex; flex-direction: column; gap: 30px; justify-content: center; }
.shot { width: 500px; } .shot img { width: 100%; max-height: 640px; object-fit: contain; }
.tn { display: flex; align-items: baseline; gap: 8px; } .tn b { font-size: 58px; font-weight: 300; line-height: 1; } .tn.big b { font-size: 110px; letter-spacing: -.02em; }
.tn span { font-size: 26px; color: rgba(255,255,255,.75); } .tl { font-size: 20px; color: rgba(255,255,255,.72); margin-top: 8px; }
.run { min-height: 118px; border-radius: 36px; padding: 14px 30px; display: flex; align-items: center; gap: 26px; text-align: left; background: #262729; width: 100%; flex-shrink: 0; }
.run:active { background: #303135; } .run .w { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
.rw { font-size: 28px; } .rk { font-size: 19px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; color: rgba(255,255,255,.85); }
.badge { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; }
.empty { font-size: 19px; line-height: 1.5; color: rgba(255,255,255,.7); padding: 10px 0; }
.sheet { flex: 1; min-width: 0; border-radius: 40px; background: #1c1c1e; padding: 26px 30px; }
.sh { display: flex; align-items: center; gap: 14px; font-size: 28px; font-weight: 700; }
.tags { font-size: 19px; color: rgba(255,255,255,.65); display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 14px 0 24px 60px; }
.ti { display: grid; grid-template-columns: 100px 26px minmax(0,1fr); gap: 0 16px; position: relative; padding-bottom: 26px; font-size: 19px; }
.ti .t { color: rgba(255,255,255,.62); text-align: right; white-space: nowrap; } .ti .d { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #1b8cf5; background: #1c1c1e; margin: 2px auto 0; z-index: 1; }
.ti.m .d { background: #1b8cf5; } .ti.m b { font-size: 22px; } .ti b { font-weight: 400; } .ti.m b { font-weight: 700; }
.ti:not(:last-child)::before { content: ""; position: absolute; left: 128px; top: 12px; bottom: -8px; width: 2px; background: #1b8cf5; }
.fn { font-size: 15px; line-height: 1.45; color: rgba(255,255,255,.6); }

.narrow.app { width: 100%; height: auto; border-radius: 24px; }
.narrow .home, .narrow .map, .narrow .hist { position: static; }
.narrow .home { flex-direction: column; padding: 18px; gap: 16px; } .narrow .lc { width: auto; }
.narrow .rc { order: -1; gap: 16px; flex: none; } .narrow .pic img, .narrow .robot { height: 230px; }
.narrow .head { margin-top: 4px; } .narrow .title { font-size: 32px; } .narrow .stat { font-size: 18px; }
.narrow .enter { height: 56px; padding: 0 22px; font-size: 20px; } .narrow .row { margin-top: 0; } .narrow .pill { font-size: 16px; padding: 0 16px; gap: 10px; }
.narrow .tile { flex-basis: 160px; height: 132px; padding: 16px; border-radius: 24px; } .narrow .tile.n { flex-basis: 130px; } .narrow .nm { font-size: 17px; }
.narrow .info { font-size: 17px; padding: 12px 18px; min-height: 60px; } .narrow .parts { padding: 16px 18px; }
.narrow .map { padding: 12px 14px 16px; } .narrow .mb { flex-direction: column; } .narrow .mapbox { flex: none; height: min(105vw, 520px); }
.narrow .mr { width: auto; } .narrow .mt { font-size: 24px; } .narrow .hint { display: none; } .narrow .mh { gap: 8px; } .narrow .rooms { max-height: none; } .narrow .lb { font-size: 11px; padding: 4px 7px; max-width: 72px; } .narrow .swap { margin-left: auto; font-size: 13px; padding: 0 14px; } .narrow .rts { gap: 12px; }
.narrow .panel, .narrow .hs, .narrow .sheet { overflow: visible; }
.narrow .hb { flex-direction: column; padding: 0 14px 18px; gap: 18px; } .narrow .hh { min-height: 64px; padding: 0 10px; }
.narrow .hside { width: auto; flex-direction: row; flex-wrap: wrap; justify-content: space-between; gap: 14px; padding: 0 8px; } .narrow .hside .robot, .narrow .hside:not(.shot) img { display: none; } .narrow .shot img { max-height: 60vh; }
.narrow .tn b, .narrow .tn.big b { font-size: 34px; } .narrow .tn span { font-size: 16px; } .narrow .tl { font-size: 14px; }
.narrow .run { min-height: 92px; padding: 12px 16px; gap: 16px; border-radius: 26px; } .narrow .rw { font-size: 21px; } .narrow .rk { font-size: 15px; }
.narrow .sheet { padding: 18px 16px; border-radius: 26px; } .narrow .sh { font-size: 21px; } .narrow .tags { margin-left: 0; font-size: 16px; }
.narrow .ti { grid-template-columns: 82px 22px minmax(0,1fr); gap: 0 10px; font-size: 16px; } .narrow .ti.m b { font-size: 18px; } .narrow .ti:not(:last-child)::before { left: 102px; }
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
    this._root.addEventListener("pointerdown", () => { this._down = true; });
    this._up = () => { if (this._down) setTimeout(() => { this._down = false; this._draw(); }, 0); };
  }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { filter: { domain: "vacuum", integration: DOMAIN } } } },
        { name: "name", selector: { text: {} } },
        { name: "image", selector: { text: {} } },
        { name: "map_rotation", selector: { select: { mode: "dropdown", options: ["0", "90", "180", "270"].map((v) => ({ value: v, label: `${v}°` })) } } },
      ],
      computeLabel: (s) => ({ entity: "Vacuum", name: "Name", image: "Picture", map_rotation: "Turn the map" })[s.name],
      computeHelper: (s) => ({
        entity: "Everything else is found from the vacuum",
        image: "Optional. Address of your own picture, for example /local/my-robot.png",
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
    if (config.entity !== this._config?.entity) { this._made = this._shots = this._entry = this._runs = this._ids = undefined; }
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
    if (this._entry === undefined && this._ids.ok) this._loadRooms();
  }
  get hass() { return this._hass; }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", min_columns: 6, rows: "auto" }; }

  connectedCallback() {
    window.addEventListener("pointerup", this._up);
    window.addEventListener("pointercancel", this._up);
    this._size = new ResizeObserver(() => this._fit());
    this._size.observe(this);
    this._draw();
  }
  disconnectedCallback() {
    window.removeEventListener("pointerup", this._up);
    window.removeEventListener("pointercancel", this._up);
    this._size?.disconnect();
    this._down = false;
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
      const entry = await this._hass.callWS({ type: "config/entity_registry/get", entity_id: entity });
      if (entity !== this._config.entity) return;
      this._entry = entry;
      this._roomsError = false;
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

  /** Which cleans have a saved map picture (see blueprints/). No folder = none saved. */
  async _loadShots() {
    try {
      const dir = await this._hass.callWS({ type: "media_source/browse_media", media_content_id: SHOTS });
      this._shots = Object.fromEntries((dir.children || []).map((c) => [String(c.media_content_id).split("/").pop().replace(/\.png$/, ""), { id: c.media_content_id }]));
    } catch (e) { this._shots = {}; }
    this._draw();
  }
  _shotOf(run) {
    const shot = this._shots?.[run.end];
    if (!shot) return null;
    if (!shot.asked) {
      shot.asked = true;
      this._hass.callWS({ type: "media_source/resolve_media", media_content_id: shot.id }).then((r) => { shot.url = r.url; this._draw(); }, () => {});
    }
    return shot.url ? this._picOf(`shot${run.end}`, shot.url) : null;
  }

  _state() {
    const s = this._hass.states[this._ids.vacuum];
    const on = this._s("job")?.state === "on"; // Roborock: a job is not complete yet
    const v = s?.state;
    const offline = BAD.includes(v);
    const busy = v === "cleaning" || v === "returning";
    // The robot turns its own pause into idle after 10 minutes, and washes its mop or
    // recharges "docked" in the middle of a job. Start then continues that same job.
    const held = !busy && (v === "paused" || (on && (v === "idle" || v === "docked")));
    const act = offline ? "none" : busy ? "pause" : held ? "resume" : "start";
    // Home Assistant can take half a minute to see a command take effect: until it does, or
    // a minute has passed, do not offer the same command again.
    if (this._sent && (this._sent.act !== act || Date.now() > this._sent.until)) this._sent = null;
    return { v, on, busy, held, offline, act, waiting: !!this._sent };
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
  _day(sec) { return this._fmt(sec, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
  _clock(sec) { return this._fmt(sec, { hour: "2-digit", minute: "2-digit" }); }
  _unit(role, dflt) { return esc(this._s(role)?.attributes.unit_of_measurement || dflt); }

  /** Cleaning time in minutes, whatever unit the user shows that sensor in. */
  _mins(v) { return v * (HOURS[this._s("time")?.attributes.unit_of_measurement] ?? HOURS.min) * 60; }

  _rooms() { return this._entry ? roomsFrom(this._hass, this._entry, this._s("selectedMap")?.state) : []; }
  _mapUrl() {
    const { maps } = this._ids, now = this._s("selectedMap")?.state;
    const id = maps.find((m) => this._short(m) === now) || (maps.length === 1 || !now ? maps[0] : undefined);
    const s = id && this._hass.states[id];
    if (!s || s.state === "unavailable" || !s.attributes.entity_picture) return null;
    const url = s.attributes.entity_picture;
    return `${url}${url.includes("?") ? "&" : "?"}state=${encodeURIComponent(s.state)}`;
  }
  /** make(picture), worked out once per key. Until it is ready: the slot's previous result. */
  _work(slot, key, url, make, fallback) {
    this._made = this._made || {};
    const old = this._made[slot];
    if (old?.key !== key) {
      const job = (this._made[slot] = { key, value: old?.value });
      const done = (v) => { job.value = v; if (this._made?.[slot] === job) this._draw(); };
      const img = new Image();
      img.onerror = () => done(fallback);
      img.onload = () => { try { done(make(img)); } catch (e) { done(fallback); } };
      img.src = url;
    }
    return this._made[slot].value;
  }
  /** The robot's own picture, without its wide empty margins, turned. */
  _picOf(slot, url) { return url && this._work(slot, `${url}|${this._turn}`, url, (img) => trim(img, this._turn), url); }
  /** The traced rooms: undefined = not ready yet, null = this map cannot be traced. */
  _plan(url) {
    if (url && this._entry === null && !this._roomsError) return undefined; // rooms still loading
    const segs = segmentsFrom(this._entry, this._s("selectedMap")?.state);
    if (!url || !segs.some((s) => s.area)) return null;
    return this._work("plan", `${url}|${this._turn}|${JSON.stringify(segs)}`, url, (img) => {
      const g = pixels(img);
      return traceRooms(g.data, g.width, g.height, segs, this._turn);
    }, null);
  }

  /* ---- drawing ---- */

  _fit() {
    const app = this._root.firstElementChild;
    const w = this.clientWidth;
    if (!app || !w || !app.classList.contains("app")) return;
    const narrow = w < 900;
    app.classList.toggle("narrow", narrow);
    app.style.zoom = narrow ? "" : Math.min(1, w / 1240).toFixed(4);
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
    const st = this._live("status") || this._s("vacuum");
    return `<svg width="20" height="26" viewBox="0 0 20 26" aria-hidden="true"><rect x="2" y="4" width="16" height="20" rx="3" fill="none" stroke="#fff" stroke-width="2"/><rect x="7" y="1" width="6" height="3" rx="1" fill="#fff"/><rect x="5" y="${22 - h}" width="10" height="${h}" rx="1" fill="#fff"/></svg><span>${b === null ? "" : `${Math.round(b)}% · `}${esc(this._text(st) || "Offline")}</span>`;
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
    if (st.offline) return [ICON.warn, "The robot is offline"];
    const alerts = this._alerts();
    if (alerts.length) return [ICON.warn, alerts.map(esc).join(" · ")];
    if (st.busy || st.held) {
      const bits = [];
      const room = this._live("room"), p = num(this._s("progress")), a = num(this._s("area"));
      if (room) bits.push(esc(this._text(room)));
      if (p) bits.push(`${Math.round(p)}%`);
      if (a !== null) bits.push(`${esc(round(a))} ${this._unit("area", "m²")}`);
      return [ICON.clock, bits.join(" · ") || "Working"];
    }
    const dry = this._live("drying");
    if (num(dry) > 0) return [ICON.clock, `Drying the mop · ${esc(this._text(dry))} left`];
    return this._live("vacuumError") ? [ICON.ok, "No problems reported"] : [ICON.clock, "Ready"];
  }

  _picture() {
    return this._config.image ? `<img src="${esc(this._config.image)}" alt="${esc(this._title())}">` : ROBOT;
  }

  _routineTile(id, i) {
    return this._btn("routine", `<span class="top"><span class="sw" style="background:rgb(${TINTS[i % TINTS.length]})"></span><span class="pl">${ICON.play}</span></span><span class="nm">${esc(this._short(id))}</span>`,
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
      if (!st.on && !st.busy) { // while a job runs these two count that job, not the last one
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
    return `<div class="app"><div class="home"><div class="lc"><div class="pic">${this._picture()}</div><div class="ctl">`
      + this._btn("hold", (st.held ? ICON.play : ICON.pause) + (st.held ? "Resume" : "Pause"), { arg: st.held ? "resume" : "pause", off: st.waiting || (st.act !== "pause" && st.act !== "resume") })
      + this._btn("dock", `${ICON.dock}Dock`, { off: st.offline })
      + `</div></div><div class="rc">${this._btn("history", ICON.clock + pill + ICON.chev, { cls: "pill", label: "Cleaning history" })}`
      + `<div class="head"><div><div class="title">${esc(this._title())}</div><div class="stat">${this._statusLine()}</div></div>${this._btn("map", `Enter${ICON.chev}`, { cls: "enter" })}</div>`
      + `<div class="row" data-keep="row">${this._btn("full", `${top(ICON.play)}<span class="nm">Clean all</span>`, { cls: "card tile n", off: st.waiting || st.act !== "start" })}`
      + this._routines().map((id, n) => this._routineTile(id, n)).join("")
      + this._btn("rooms", `${top(ICON.menu)}<span class="nm">Rooms</span>`, { cls: "card tile n" }) + "</div>"
      + `<div class="card info" role="status">${icon}<span>${info}</span></div>`
      + (parts ? `<div class="card parts">${parts}</div>` : "") + "</div></div></div>";
  }

  _choices(title, st, options, act, current, label) {
    return `<div><div class="gl">${title}</div><div class="seg">${options.map((o) => this._btn(act, esc(label(o)), { arg: o, attrs: `aria-pressed="${o === current}"`, off: BAD.includes(st.state) })).join("")}</div></div>`;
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
      const live = u.live ?? (st.busy || st.held);
      const plan = live ? null : this._plan(url);
      const pic = plan === null ? this._picOf("map", url) : null;
      const shown = plan ? this._planView(plan, rooms, picked, roomTab) : pic ? `<img src="${esc(pic)}" alt="Map of your home">` : url ? "" : '<div class="note">No map from the robot yet.</div>';
      swap = url && (plan || live) ? this._btn("live", live ? "Show rooms" : "Show robot map", { cls: "swap", arg: live ? "" : "1" }) : "";
      left = `<div class="mapbox">${shown}</div>`;
      // rooms that have no shape to tap get a button
      const chips = plan === undefined ? [] : rooms.filter((r) => !plan?.rooms.some((x) => x.area === r.id));
      if (roomTab && chips.length) left += `<div class="rooms scroll" data-keep="rooms">${chips.map((r) => this._btn("pick", esc(r.name), { cls: "rm", arg: r.id, attrs: `aria-pressed="${picked.includes(r.id)}"` })).join("")}</div>`;
      if (roomTab && !rooms.length && this._roomsError) left += `<div class="note">Could not read your rooms from Home Assistant. ${this._btn("reload", "Try again")}</div>`;
      else if (roomTab && !rooms.length && this._entry) left += `<div class="note">To clean single rooms, tell Home Assistant which robot room is which area: open the vacuum, then its settings, and choose <b>Map vacuum segments to areas</b>. ${this._btn("more", "Open the vacuum", { arg: i.vacuum })} ${this._btn("reload", "Check again")}</div>`;
    }
    const mode = this._live("mode"), vac = this._s("vacuum"), water = this._s("water"); // it reads unknown on and off after a clean: keep its row
    const fans = vac?.attributes.fan_speed_list || [];
    const fanName = (o) => { try { return this._hass.formatEntityAttributeValue(vac, "fan_speed", o) || o; } catch (e) { return o; } };
    let panel = "";
    if (u.panel) {
      if (mode) panel += this._choices("Mode", mode, mode.attributes.options || [], "mode", mode.state, (o) => this._text(mode, o));
      if (fans.length) panel += this._choices("Suction", vac, fans, "fan", vac.attributes.fan_speed, fanName);
      if (water?.attributes.options?.length) panel += this._choices("Water", water, water.attributes.options, "water", water.state, (o) => this._text(water, o));
      panel = panel && `<div class="panel scroll" data-keep="panel">${panel}</div>`;
    }
    const start = st.act === "start";
    const ready = !st.offline && !st.waiting && (!start || u.tab === "Full" || (roomTab && n > 0));
    const count = `${n} ${n === 1 ? "room" : "rooms"}`;
    const label = st.offline ? "Offline" : st.waiting ? { start: "Starting…", pause: "Pausing…", resume: "Resuming…" }[st.act] : st.busy ? "Pause" : st.held ? "Resume" : roomTab ? (n ? `Clean ${count}` : "Pick rooms") : u.tab === "Full" ? "Clean all" : "Pick a routine";
    const hint = st.offline || st.waiting ? label : st.busy ? "The robot is working" : st.held ? "Paused: press start to go on" : roomTab ? (n ? `${label}: press start` : rooms.length ? "Tap the rooms to clean" : "") : u.tab === "Full" ? "Cleans every room" : "Tap a routine to start it";
    return `<div class="app"><div class="map"><div class="mh">${this._btn("home", ICON.back, { cls: "icon", label: "Back" })}<div><div class="mt">${esc(this._title())}</div><div class="ms stat">${this._statusLine()}</div></div><div class="hint">${esc(hint)}</div>${swap}</div>`
      + `<div class="mb"><div class="ml">${left}</div><div class="mr">${panel}<div class="tray"><div class="tabs" role="tablist">${tabs.map((t) => this._btn("tab", t, { cls: "tab", arg: t, attrs: `role="tab" aria-selected="${t === u.tab}"` })).join("")}</div>`
      + `<div class="ctr">${this._btn("panel", ICON.mode + esc(mode ? this._text(mode) : "Settings"), { cls: "side", attrs: `aria-expanded="${u.panel}"` })}`
      + this._btn("go", st.busy ? ICON.pause : ICON.play, { cls: "go", arg: st.act, label, off: !ready })
      + this._btn("dock", `${ICON.dock}Dock`, { cls: "side", off: st.offline })
      + `</div><div class="msg" role="status">${esc(u.msg)}</div></div></div></div></div></div>`;
  }

  _planView(plan, rooms, picked, tap) {
    const named = new Set();
    let shapes = "", labels = "";
    // largest first: a room drawn inside another one stays on top
    for (const r of plan.rooms) {
      const room = rooms.find((x) => x.id === r.area), on = !!(tap && room && picked.includes(room.id));
      const dim = tap && picked.length && !on;
      shapes += `<polygon points="${r.points}"${tap && room ? ` data-act="pick" data-arg="${esc(room.id)}" data-key="shape${r.n}"` : ""} fill="rgba(${r.rgb},${dim ? 0.25 : 1})" stroke="${on ? "#fff" : "#000"}" stroke-width="${on ? 7 : 3}" vector-effect="non-scaling-stroke"/>`;
      if (!room || named.has(room.id)) continue;
      named.add(room.id);
      const at = `style="left:${((r.x / plan.w) * 100).toFixed(2)}%;top:${((r.y / plan.h) * 100).toFixed(2)}%"`;
      labels += tap ? this._btn("pick", esc(room.name), { cls: "lb", arg: room.id, attrs: `aria-pressed="${on}" ${at}` }) : `<span class="lb" ${at}>${esc(room.name)}</span>`;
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
    const cruises = (runs || []).some((r) => r.cruise);
    const list = (runs || []).filter((r) => !cruises || r.cruise === u.cruise);
    let body;
    if (!runs) body = '<div class="empty">Loading…</div>';
    else if (this._runsError) body = '<div class="empty">Could not read the history from Home Assistant. Go back and open this screen again.</div>';
    else if (!this._ids.begin || !this._ids.end) body = '<div class="empty">This robot has no last-clean sensors in Home Assistant, or they are disabled.</div>';
    else body = list.map((r) => this._btn("open", `${badge(r)}<span class="w"><span class="rw">${esc(this._day(r.begin))}</span><span class="rk"><span>${esc(r.cruise ? "Cruise" : r.routine || "Clean")}</span>${this._figures(r).map((f) => `<span>${f}</span>`).join("")}</span></span>${ICON.chev}`, { cls: "run", arg: String(r.end) })).join("")
      || '<div class="empty">No cleans in the last 10 days of Home Assistant history.</div>';
    const tabs = cruises ? `<div class="tabs" role="tablist" style="justify-content:flex-start;gap:36px">${[["Cleaning", false], ["Cruise", true]].map(([t, c]) => this._btn("cruise", t, { cls: "tab", arg: c ? "1" : "", attrs: `role="tab" aria-selected="${u.cruise === c}"` })).join("")}</div>` : "";
    return `<div class="app plain"><div class="hist"><div class="hh">${this._btn("home", ICON.back, { cls: "icon", label: "Back" })}<h1>History</h1></div><div class="hb"><div class="hside">`
      + total("totalArea", this._unit("totalArea", "m²"), "Total area", true) + total("totalTime", this._unit("totalTime", "h"), "Total time") + total("totalCount", "", "Cleans")
      + `</div><div class="hs scroll" data-keep="runs">${tabs}${body}</div></div></div></div>`;
  }

  _runScreen(r) {
    const items = [], shot = this._shotOf(r);
    const at = (s, what, main) => items.push([s, `<div class="ti ${main ? "m" : ""}"><span class="t">${esc(this._clock(r.begin + s))}</span><span class="d"></span><b>${esc(what)}</b></div>`]);
    const count = (v) => r.events.filter((e) => e.v === v && r.begin + e.s <= r.end + (v === "paused" ? 0 : 240)).length;
    if (r.events.length) {
      at(0, r.cruise ? "Cruise started" : r.routine ? `Started ${r.routine}` : "Started cleaning", true);
      r.steps.forEach((s) => at(s.s, s.v, true));
      r.events.forEach((e) => EVENT_TEXT[e.v] && at(e.s, EVENT_TEXT[e.v]));
      at(r.end - r.begin, r.cruise ? "Cruise finished" : r.ok ? "Cleaning finished" : "Ended", true);
      items.sort((a, b) => a[0] - b[0]);
    }
    const tags = [r.routine && `Routine: ${r.routine}`, ...this._figures(r)].filter(Boolean).map((t) => `<span>${t.includes("Routine: ") ? esc(t) : t}</span>`);
    for (const [v, t] of [["emptying_the_bin", "Bin emptied"], ["washing_the_mop", "Mop washed"], ["paused", "Paused"]]) if (count(v)) tags.push(`<span>${t} ×${count(v)}</span>`);
    const head = r.cruise ? "Cruise" : r.ok === true ? "Cleaning finished" : r.ok === false ? "Cleaning interrupted" : "Clean";
    return `<div class="app plain"><div class="hist"><div class="hh">${this._btn("list", ICON.back, { cls: "icon", label: "Back to history" })}<h1>${esc(this._day(r.begin))}</h1></div><div class="hb">${shot ? `<div class="hside shot"><img src="${esc(shot)}" alt="Map after this clean"></div>` : `<div class="hside">${this._picture()}</div>`}`
      + `<div class="sheet scroll" data-keep="run"><div class="sh">${badge(r)}<span>${head}</span></div><div class="tags">${tags.join("")}</div>`
      + (items.length ? `<div>${items.map((x) => x[1]).join("")}</div><div class="fn">${r.steps.length ? "Room times come from where the robot was, so they are approximate." : ""}</div>` : '<div class="fn">No timeline: Home Assistant has no status history for this clean.</div>')
      + "</div></div></div></div>";
  }

  /* ---- taps ---- */

  _fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }
  async _call(domain, service, entity, data = {}, sent = "", act = "") {
    this._ui.msg = "";
    if (act) {
      this._sent = { act, until: Date.now() + 60000 };
      setTimeout(() => this._draw(), 60100);
      this._draw();
    }
    try {
      await this._hass.callService(domain, service, data, { entity_id: entity });
      this._ui.msg = sent;
    } catch (e) { if (act) this._sent = null; this._ui.msg = `Home Assistant refused: ${e?.message || e}`; }
    this._draw();
  }

  _click(ev) {
    const b = ev.target.closest?.("[data-act]");
    if (!b || b.getAttribute("aria-disabled") === "true") return;
    const { act, arg } = b.dataset, u = this._ui, i = this._ids;
    const vac = (service, data, sent, act) => this._call("vacuum", service, i.vacuum, data, sent, act);
    const go = (screen) => { u.screen = screen; u.live = null; u.msg = ""; u.panel = false; u.open = null; };
    const st = this._state();
    switch (act) {
      case "home": go("home"); break;
      case "map": go("map"); break;
      case "rooms": go("map"); u.tab = "Room"; break;
      case "history": go("history"); this._loadRuns(); this._loadShots(); break;
      case "open": u.open = Number(arg); break;
      case "list": u.open = null; break;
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
      case "water": this._call("select", "select_option", i.water, { option: arg }); return;
      case "fan": vac("set_fan_speed", { fan_speed: arg }); return;
      case "reset": {
        const p = i.parts.find((x) => x.reset === arg);
        // Home Assistant's own confirmation dialog; the press happens only after OK
        this._fire("hass-action", { action: "tap", config: { tap_action: {
          action: "perform-action", perform_action: "button.press", target: { entity_id: arg },
          confirmation: { text: `Reset the ${p.name.toLowerCase()} counter? Only after ${p.after}.` } } } });
        return;
      }
      // These do only what the button showed: if the robot moved on since, just redraw.
      case "full": if (st.act === "start") { vac("start", {}, "Full clean sent", "start"); return; } break;
      case "hold": case "go": {
        if (st.act !== arg) break;
        if (arg === "pause") { vac("pause", {}, "", arg); return; }
        if (arg === "resume") { vac("start", {}, "", arg); return; }
        if (u.tab === "Full") { vac("start", {}, "Full clean sent", "start"); return; }
        const ok = this._rooms().map((r) => r.id), areas = u.sel.filter((id) => ok.includes(id));
        if (u.tab === "Room" && areas.length) { vac("clean_area", { cleaning_area_id: areas }, `Sent: ${areas.length} ${areas.length === 1 ? "room" : "rooms"}`, "start"); return; }
        break;
      }
    }
    this._draw();
  }
}

if (globalThis.customElements && !customElements.get(TAG)) {
  customElements.define(TAG, Saros20Card);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: TAG, name: "Saros 20 Card", preview: true, documentationURL: "https://github.com/whoamiTM/saros-20-card",
    description: "App-style control for the Roborock Saros 20: map, rooms, routines, history and wear parts",
  });
  console.info(`%c ${TAG} ${VERSION} `, "background:#1b8cf5;color:#fff;border-radius:3px");
}
