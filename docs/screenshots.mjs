// Regenerates every README picture from the made-up home in demo.mjs: node docs/screenshots.mjs
import { launch } from "../test/browser.js";
import { home, history, map, lastRun } from "./demo.mjs";

const b = await launch({ files: { "/map.svg": map() } });
const at = async (f) => { await new Promise((ok) => setTimeout(ok, 350)); await b.shot(new URL(f, import.meta.url).pathname); };
const cfg = { entity: "vacuum.saros_20" };
await b.size(1240, 795);
await b.open(home(), history(), cfg); await at("home.png");
await b.tap("map"); await b.tap("panel"); await b.tap("pickkitchen"); await b.tap("pickdining_room"); await at("rooms.png");
await b.tap("panel"); await b.tap("tabFull"); await at("full.png");
await b.tap("tabRoutine"); await at("routines.png");
await b.tap("home"); await b.tap("history"); await at("history.png");
await b.tap(`open${lastRun}`); await at("clean.png");
await b.open(home({ working: true }), history(), cfg); await b.tap("map"); await at("working.png");
await b.size(390, 844);
await b.open(home(), history(), cfg); await at("phone-home.png");
await b.tap("map"); await b.tap("pickkitchen"); await at("phone-rooms.png");
await b.tap("home"); await b.tap("history"); await at("phone-history.png");
if (b.errors.length) throw new Error(b.errors.join("\n"));
await b.close();
