// The made-up home in the README pictures. No real house, floor plan or history.
const NOW = Date.parse("2027-01-15T22:10:00Z") / 1000;
const iso = (s) => new Date(s * 1000).toISOString();

// Rooms in the colours Home Assistant's map picture gives these room numbers
const ROOMS = [
  [5, "living_room", "Living Room", "#cd6155", "40,40 400,40 400,320 300,320 300,360 40,360"],
  [1, "kitchen", "Kitchen", "#f0b27a", "408,40 680,40 680,240 408,240"],
  [10, "dining_room", "Dining Room", "#48c9b0", "688,40 920,40 920,240 688,240"],
  [4, "hallway", "Hallway", "#3498db", "408,248 920,248 920,320 408,320"],
  [8, "bedroom", "Bedroom", "#f5b041", "40,368 300,368 300,640 40,640"],
  [3, "bathroom", "Bathroom", "#d98880", "308,368 480,368 480,520 308,520"],
  [7, "office", "Office", "#58d68d", "488,328 700,328 700,560 488,560"],
  [16, "guest_room", "Guest Room", "#a569bd", "708,328 920,328 920,600 708,600"],
];
const lane = (x0, x1, y0, y1) => { let d = `M${x0} ${y0}`, r = true; for (let y = y0; y <= y1; y += 16, r = !r) d += `L${r ? x0 : x1} ${y}L${r ? x1 : x0} ${y}`; return d; };
const wool = (x, y, w, h) => { let s = ""; for (let j = 0; j < h; j += 4) for (let i = (j / 4) % 2 ? 4 : 0; i < w; i += 8) s += `M${x + i} ${y + j}h4v4h-4z`; return s; };
export const map = (path = true) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="860" shape-rendering="crispEdges"><rect width="1200" height="860"/><g transform="translate(120 88)">`
  + `<path d="M32 32H928V328H928V608H704V568H484V528H308V648H32z" fill="#5d6d7e"/>`
  + ROOMS.map((r) => `<polygon points="${r[4]}" fill="${r[3]}"/>`).join("")
  + `<path d="${wool(120, 140, 160, 120)}${wool(100, 440, 140, 120)}" fill="#a9f7a9"/>`
  + `<path d="M56 56h40v160h-40zM440 48h200v28h-200zM760 110h88v60h-88zM52 470h28v100h-28zM640 470h48v72h-48zM880 420h32v120h-32zM440 372h32v40h-32z" fill="#5d6d7e"/>`
  + (path ? `<g fill="none" stroke="#93c2ee" stroke-width="4"><path d="${lane(424, 664, 92, 228)}"/><path d="${lane(704, 904, 56, 100)}${lane(704, 904, 184, 228)}"/><path d="M560 228V284H880M600 284V340"/></g>` : "")
  + `<circle cx="600" cy="268" r="14" fill="#fff"/></g></svg>`;

export function home({ working = false } = {}) {
  const states = {}, entities = {};
  const add = (id, key, state, attributes = {}, device_id = "robot") => {
    entities[id] = { entity_id: id, translation_key: key, platform: "roborock", device_id };
    states[id] = { entity_id: id, state: String(state), attributes };
  };
  const h = { unit_of_measurement: "h" }, m2 = { unit_of_measurement: "m²" };
  add("vacuum.saros_20", "roborock", working ? "cleaning" : "docked", { friendly_name: "Saros 20", fan_speed: "balanced", fan_speed_list: ["quiet", "balanced", "turbo", "max", "max_plus", "off", "smart_mode", "custom"] });
  add("sensor.battery", undefined, working ? 83 : 100, { device_class: "battery" });
  add("binary_sensor.cleaning", "in_cleaning", working ? "on" : "off");
  add("sensor.status", "status", working ? "cleaning" : "charging");
  add("sensor.room", "current_room", "Kitchen");
  add("sensor.progress", "clean_percent", working ? 46 : 0);
  add("sensor.area", "cleaning_area", working ? 21 : 46, m2);
  add("sensor.time", "cleaning_time", working ? 19 : 48, { unit_of_measurement: "min" });
  add("sensor.begin", "last_clean_start", iso(RUNS[0].b)); add("sensor.end", "last_clean_end", iso(RUNS[0].b + RUNS[0].mins * 60));
  add("sensor.total_area", "total_cleaning_area", 1284, m2); add("sensor.total_time", "total_cleaning_time", 31, h); add("sensor.total_count", "total_cleaning_count", 38);
  add("sensor.error", "vacuum_error", "none"); add("sensor.dock_error", "dock_error", "ok", {}, "dock");
  for (const [n, left, dev] of [["main_brush", 264], ["side_brush", 148], ["filter", 51], ["sensor", 21], ["strainer", 117, "dock"]]) add(`sensor.${n}`, `${n}_time_left`, left, h, dev);
  for (const [n, dev] of [["main_brush"], ["side_brush"], ["air_filter"], ["sensor"], ["dock_strainer", "dock"]]) add(`button.reset_${n}`, `reset_${n}_consumable`, "unknown", {}, dev);
  add("select.mode", "cleaning_mode", "vac_and_mop", { options: ["vacuum", "vac_and_mop", "mop"] });
  add("select.water", "mop_intensity", "medium", { options: ["off", "slight", "low", "gentle", "medium", "moderate", "high", "extreme"] });
  add("select.route", "mop_mode", "standard", { options: ["standard", "deep_plus", "fast", "smart_mode", "custom"] });
  add("select.map", "selected_map", "Map 0");
  add("image.map", undefined, iso(NOW), { friendly_name: "Saros 20 Map 0", entity_picture: "/map.svg?a=1" });
  for (const n of ["After dinner", "Bedrooms", "Mop the kitchen", "Whole house"]) add(routine(n), undefined, "unknown", { friendly_name: `Saros 20 ${n}` });
  const area_mapping = Object.fromEntries(ROOMS.map((r) => [r[1], [`0_${r[0]}`]]));
  return {
    maps: [{ flag: 0, name: "", rooms: Object.fromEntries(ROOMS.map((r) => [r[0], r[2]])) }], names: { "image.map": "Map 0" },
    states, entities, shots: RUNS.map((r) => `${r.b + r.mins * 60}.png`),
    devices: { robot: { id: "robot", name: "Saros 20", identifiers: [["roborock", "DEMO"]] }, dock: { id: "dock", name: "Saros 20 Dock", identifiers: [["roborock", "DEMO_dock"]] } },
    areas: Object.fromEntries(ROOMS.map((r) => [r[1], { name: r[2] }])),
    entry: { options: { vacuum: { area_mapping, last_seen_segments: ROOMS.map((r) => ({ id: `0_${r[0]}`, name: r[2], group: "" })) } } },
    locale: { language: "en", time_format: "12", time_zone: "server" }, config: { time_zone: "UTC" },
  };
}

const routine = (n) => `button.${n.toLowerCase().replaceAll(" ", "_")}`;
const D = 86400;
const RUNS = [
  { b: NOW - 3 * 3600, mins: 48, area: 46, routine: "After dinner", rooms: [["Kitchen", 1], ["Dining Room", 15], ["Hallway", 26], ["Living Room", 31]], pause: 22 },
  { b: NOW - D - 11 * 3600, mins: 41, area: 38, routine: "Bedrooms", rooms: [["Bedroom", 1], ["Guest Room", 19]] },
  { b: NOW - 2 * D - 4000, mins: 9, area: 7, rooms: [["Office", 1]], cut: true },
  { b: NOW - 3 * D - 13 * 3600, mins: 92, area: 84, routine: "Whole house", rooms: [["Living Room", 1], ["Kitchen", 40]] },
  { b: NOW - 4 * D + 5000, mins: 26, area: 18, routine: "Mop the kitchen", rooms: [["Kitchen", 1]] },
  { b: NOW - 5 * D - 3 * 3600, mins: 47, area: 45, routine: "After dinner", rooms: [["Kitchen", 1]] },
];
export function history() {
  const o = {}, put = (id, t, s) => (o[id] = o[id] || []).push({ s: String(s), lu: t });
  put("sensor.status", RUNS.at(-1).b - 9000, "charging");
  for (const r of [...RUNS].reverse()) {
    const e = r.b + r.mins * 60;
    put("sensor.begin", e + 2, iso(r.b)); put("sensor.end", e + 2, iso(e));
    put("sensor.area", e - 5, r.area); put("sensor.time", e - 5, r.mins);
    if (r.routine) put(routine(r.routine), r.b - 2, iso(r.b - 2));
    for (const [n, m] of r.rooms) put("sensor.room", r.b + m * 60, n);
    put("sensor.status", r.b + 2, "segment_cleaning");
    if (r.pause) { put("sensor.status", r.b + r.pause * 60, "paused"); put("sensor.status", r.b + r.pause * 60 + 100, "segment_cleaning"); }
    if (r.cut) put("sensor.status", e - 20, "paused");
    put("sensor.status", e + 2, "returning_home"); put("sensor.status", e + 50, "charging");
    if (!r.cut) { put("sensor.status", e + 55, "emptying_the_bin"); put("sensor.status", e + 80, "charging"); }
  }
  return o;
}
export const lastRun = String(RUNS[0].b + RUNS[0].mins * 60);
