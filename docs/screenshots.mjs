// Regenerates every README picture from the made-up home in demo.mjs:
//   ROBOTO=/folder/with/Roboto-*.woff2 node docs/screenshots.mjs
// Home Assistant brings the Roboto font and the mdi icons; outside it they are supplied here.
import { readFileSync } from "node:fs";
import { launch } from "../test/browser.js";
import { home, history, map, lastRun } from "./demo.mjs";

const files = { "/map.svg": map() }, weights = { Light: 300, Regular: 400, Medium: 500, Bold: 700 };
if (process.env.ROBOTO) for (const w in weights) files[`/${w}.woff2`] = readFileSync(`${process.env.ROBOTO}/Roboto-${w}.woff2`);
const names = ["sofa", "silverware-fork-knife", "toilet", "pot-steam", "desk", "bed", "washing-machine", "door"];
const icons = Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await (await fetch(`https://raw.githubusercontent.com/Templarian/MaterialDesign-SVG/master/svg/${n}.svg`)).text()).match(/ d="([^"]+)"/)[1]])));
const css = Object.entries(weights).map(([f, w]) => `@font-face{font-family:Roboto;font-weight:${w};src:url(/${f}.woff2)}`).join("") + "body{--ha-font-family-body:Roboto}";

const b = await launch({ files });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const open = async (opts) => {
  await b.open(home(opts), history(), { entity: "vacuum.saros_20" });
  await b.run(`(async () => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(css)}; document.head.append(s); const I = ${JSON.stringify(icons)};
    if (!customElements.get("ha-icon")) customElements.define("ha-icon", class extends HTMLElement { connectedCallback() { this.innerHTML = '<svg viewBox="0 0 24 24" style="width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)"><path fill="currentColor" d="' + (I[this.getAttribute("icon").slice(4)] || "") + '"/></svg>'; } });
    await Promise.all([300, 400, 500, 700].map((w) => document.fonts.load(w + " 20px Roboto"))); })()`);
};
const wide = async (name) => { await wait(350); await b.shot(new URL(`${name}.png`, import.meta.url).pathname); };
const phone = async (name) => { // as tall as the card, at most one phone screen
  await wait(350); const h = Math.min(780, Math.ceil(await b.run("card.getBoundingClientRect().height")));
  await b.size(360, h, true, 2); await wait(150); await b.shot(new URL(`phone-${name}.png`, import.meta.url).pathname); await b.size(360, 780, true, 2);
};
const tour = async (shot, sheet) => {
  await open(); await shot("home");
  await b.tap("map"); await b.tap("pickkitchen"); await b.tap("pickdining_room"); if (!sheet) await b.tap("panel"); await shot("rooms");
  if (sheet) { await b.tap("panel"); await shot("settings"); await b.tap("panelclose"); } else await b.tap("panel");
  await b.tap("tabRoutine"); await shot("routines");
  await b.tap("home"); await b.tap("history"); await shot("history");
  await b.tap(`open${lastRun}`); await shot("clean"); if (sheet) { await b.tap("details1"); await shot("timeline"); }
  await open({ working: true }); await b.tap("map"); await shot("working");
};
await b.size(1240, 795); await tour(wide, false);
await b.size(360, 780, true, 2); await tour(phone, true);
if (b.errors.length) throw new Error(b.errors.join("\n"));
await b.close();
