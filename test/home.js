// A made-up home: nothing here describes a real one. Entity ids are German and unrelated to
// the robot's name on purpose, so the card can only find them by registry data.
export const T0 = Date.parse("2030-03-04T09:00:00Z") / 1000;
const iso = (s) => new Date(s * 1000).toISOString();

export function makeHome({ routines = true, mapped = true, dock = true, vacuum = "docked", job = "off", battery = "81" } = {}) {
  const states = {}, entities = {};
  const add = (entity_id, translation_key, state, attributes = {}, device_id = "dev-robot") => {
    entities[entity_id] = { entity_id, translation_key, platform: "roborock", device_id };
    states[entity_id] = { entity_id, state, attributes: { friendly_name: `Robbi ${entity_id.split(".")[1]}`, ...attributes } };
  };
  add("vacuum.robbi", "roborock", vacuum, { friendly_name: "Robbi", fan_speed: "balanced", fan_speed_list: ["quiet", "balanced", "turbo"] });
  add("sensor.robbi_akku", undefined, battery, { device_class: "battery", unit_of_measurement: "%" });
  add("binary_sensor.robbi_reinigung", "in_cleaning", job);
  add("sensor.robbi_zustand", "status", vacuum === "docked" ? "charging" : vacuum);
  add("sensor.robbi_raum", "current_room", "Atelier");
  add("sensor.robbi_flaeche", "cleaning_area", "42.4", { unit_of_measurement: "m²" });
  add("sensor.robbi_dauer", "cleaning_time", "0.8", { unit_of_measurement: "h" });
  add("sensor.robbi_beginn", "last_clean_start", iso(T0));
  add("sensor.robbi_ende", "last_clean_end", iso(T0 + 1800));
  add("sensor.robbi_gesamt", "total_cleaning_area", "512", { unit_of_measurement: "m²" });
  add("sensor.robbi_fehler", "vacuum_error", "none");
  add("sensor.robbi_buerste", "main_brush_time_left", "150", { unit_of_measurement: "h" });
  add("sensor.robbi_filter", "filter_time_left", "1.25", { unit_of_measurement: "d" }); // user changed the unit: 30 h of 150
  add("button.robbi_reset", "reset_main_brush_consumable", "unknown");
  add("select.robbi_modus", "cleaning_mode", "vacuum", { options: ["vacuum", "vac_and_mop", "mop"] });
  add("select.robbi_weg", "mop_mode", "standard", { options: ["standard", "deep_plus", "fast"] });
  add("select.robbi_karte", "selected_map", "Ground");
  add("image.robbi_eg", undefined, iso(T0), { friendly_name: "Robbi Ground", entity_picture: "/map.svg?token=a" });
  add("image.robbi_og", undefined, iso(T0), { friendly_name: "Robbi Upstairs", entity_picture: "/wrong.svg?token=b" });
  if (routines) {
    add("button.robbi_abend", undefined, "unknown", { friendly_name: "Robbi <b>Evening</b> & more" });
    add("button.robbi_morgen", undefined, "unknown", { friendly_name: "Robbi Morning" });
  }
  // deleted in the Roborock app: Home Assistant keeps a "restored" leftover
  add("button.robbi_geloescht", undefined, "unavailable", { friendly_name: "Robbi Deleted", restored: true });
  const devices = { "dev-robot": { id: "dev-robot", name: "Robbi", identifiers: [["roborock", "DUID1"]] } };
  if (dock) {
    devices["dev-dock"] = { id: "dev-dock", name: "Robbi Dock", identifiers: [["roborock", "DUID1_dock"]] };
    add("sensor.station_sieb", "strainer_time_left", "15", { unit_of_measurement: "h" }, "dev-dock");
    add("sensor.station_fehler", "dock_error", "ok", {}, "dev-dock");
    add("binary_sensor.station_schmutz", "dirty_box_full", "off", {}, "dev-dock");
  }
  // a second robot and an unrelated vacuum: never to be mixed in
  devices["dev-other"] = { id: "dev-other", name: "Other", identifiers: [["roborock", "DUID2"]] };
  add("vacuum.other", "roborock", "docked", { friendly_name: "Other" }, "dev-other");
  add("sensor.other_status", "status", "error", {}, "dev-other");
  add("button.other_routine", undefined, "unknown", { friendly_name: "Other Party" }, "dev-other");
  entities["vacuum.different_brand"] = { entity_id: "vacuum.different_brand", platform: "demo", device_id: "x" };
  const entry = { options: { vacuum: mapped ? {
    area_mapping: { atelier: ["0_16"], pantry: ["0_17"], attic: ["1_16"], unused: [] },
    last_seen_segments: [{ id: "0_16", name: "A", group: "Ground" }, { id: "0_17", name: "P", group: "Ground" }, { id: "1_16", name: "T", group: "Upstairs" }],
  } : {} } };
  return {
    states, entities, devices, entry,
    maps: [{ flag: 0, name: "Ground", rooms: { 16: "A", 17: "P", 3: "Unmapped", 4: "Unmapped too" } }, { flag: 1, name: "Upstairs", rooms: { 16: "T" } }],
    names: { "image.robbi_eg": "Ground", "image.robbi_og": "Upstairs" },
    areas: { atelier: { name: "Atelier" }, pantry: { name: "Pantry" }, attic: { name: "Attic" } },
    locale: { language: "en", time_format: "24", time_zone: "server" }, config: { time_zone: "UTC" },
  };
}

const row = (t, s) => ({ s, lu: t });
export function makeHistory() {
  const a = T0, b = T0 + 86400;
  return {
    "sensor.robbi_beginn": [row(a - 9000, iso(a - 90000)), row(a + 1802, iso(a)), row(b + 602, iso(b))],
    "sensor.robbi_ende": [row(a - 9000, iso(a - 86000)), row(a + 1801.9, iso(a + 1800)), row(a + 5000, "unavailable"), row(a + 5100, iso(a + 1800)), row(b + 601.9, iso(b + 600))],
    "sensor.robbi_flaeche": [row(a + 5, "0.0"), row(a + 1700, "42.4"), row(b + 5, "0.0"), row(b + 500, "6.1")],
    "sensor.robbi_dauer": [row(a + 5, "0"), row(a + 1700, "30"), row(b + 5, "0"), row(b + 500, "9.6")],
    "sensor.robbi_zustand": [row(a - 9000, "charging"), row(a + 1, "segment_cleaning"), row(a + 600, "paused"), row(a + 700, "segment_cleaning"), row(a + 1802, "returning_home"), row(a + 1850, "charging"), row(a + 1855, "emptying_the_bin"), row(a + 1880, "charging"),
      row(b + 1, "segment_cleaning"), row(b + 550, "paused"), row(b + 602, "returning_home"), row(b + 640, "charging")],
    "sensor.robbi_raum": [row(a + 30, "Hall"), row(a + 60, "Atelier"), row(a + 900, "Hall"), row(a + 930, "Pantry")],
    "button.robbi_morgen": [row(a - 2, iso(a - 2))],
  };
}
