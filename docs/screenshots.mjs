// Regenerates the README pictures from the made-up test home: node docs/screenshots.mjs
import { launch } from "../test/browser.js";
import { makeHome, makeHistory } from "../test/home.js";

const home = makeHome();
const name = (id, n) => { home.states[id].attributes.friendly_name = `Robbi ${n}`; };
name("button.robbi_abend", "After dinner"); name("button.robbi_morgen", "Morning");
home.states["sensor.robbi_flaeche"].state = "42"; home.states["sensor.robbi_dauer"].state = "0.5";
const b = await launch();
const at = (f) => b.shot(new URL(f, import.meta.url).pathname);
const pause = () => new Promise((ok) => setTimeout(ok, 300));
await b.size(1240, 795);
await b.open(home, makeHistory(), { name: "Saros 20" });
await at("home.png");
await b.tap("map"); await b.tap("panel"); await b.tap("pickatelier"); await pause(); await at("map.png");
await b.tap("home"); await b.tap("history"); await pause(); await at("history.png");
await b.close();
