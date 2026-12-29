import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./browser.js";
import { makeHome, makeHistory } from "./home.js";

let b;
before(async () => { b = await launch(); });
after(async () => { await b.close(); });
const sent = async () => (await b.run("calls.splice(0)")).filter((c) => c[0] !== "ws");

for (const [name, w, h] of [["wide", 1280, 850], ["phone", 390, 844]]) {
  test(`${name}: every control sends exactly its own call`, async () => {
    await b.size(w, h);
    await b.open(makeHome(), makeHistory());
    assert.deepEqual(await sent(), [], "drawing sends nothing");
    await b.tap("full"); assert.deepEqual(await sent(), [["vacuum.start", "vacuum.robbi", {}]]);
    await b.tap("full"); assert.deepEqual(await sent(), [], "a second press before the robot reacts sends nothing"); await b.run("ran()");
    if (name === "phone") await b.tap("map"); // like the app: on a phone Dock is on the map page
    await b.tap("dock"); assert.deepEqual(await sent(), [["vacuum.return_to_base", "vacuum.robbi", {}]]);
    if (name === "phone") await b.tap("home");
    await b.tap("routinebutton.robbi_morgen"); assert.deepEqual(await sent(), [["button.press", "button.robbi_morgen", {}]]);
    await b.tap("resetbutton.robbi_reset");
    assert.deepEqual(await sent(), [], "reset waits for the confirmation");
    const [type, d] = await b.run("fired.pop()");
    assert.equal(type, "hass-action");
    assert.equal(d.config.tap_action.target.entity_id, "button.robbi_reset");
    assert.match(d.config.tap_action.confirmation.text, /main brush/);

    await b.tap("map"); await b.tap("gostart"); assert.deepEqual(await sent(), [], "no room picked");
    await b.tap("pickpantry"); await b.tap("pickatelier"); await b.tap("pickpantry"); await b.tap("pickpantry");
    assert.deepEqual(await sent(), []);
    await b.tap("gostart"); assert.deepEqual(await sent(), [["vacuum.clean_area", "vacuum.robbi", { cleaning_area_id: ["atelier", "pantry"] }]]);
    assert.match(await b.run('card.shadowRoot.querySelector(".go").getAttribute("aria-label")'), /Starting/);
    await b.tap("gostart"); assert.deepEqual(await sent(), [], "nor here"); await b.run("ran()");
    await b.tap("panel"); await b.tap("modemop"); assert.deepEqual(await sent(), [["select.select_option", "select.robbi_modus", { option: "mop" }]]);
    await b.tap("fanturbo"); assert.deepEqual(await sent(), [["vacuum.set_fan_speed", "vacuum.robbi", { fan_speed: "turbo" }]]);
    if (name === "phone") await b.tap("panelclose"); // there the settings are a sheet over the page
    await b.tap("tabFull"); await b.tap("gostart"); assert.deepEqual(await sent(), [["vacuum.start", "vacuum.robbi", {}]]);
    assert.equal(await b.run("document.documentElement.scrollWidth <= innerWidth"), true, "nothing sticks out sideways");
    assert.deepEqual(b.errors, []);
  });
}

test("pause, resume, and a robot that moved on while the finger was down", async () => {
  await b.open(makeHome({ vacuum: "cleaning", job: "on" }), {});
  await b.tap("full"); assert.deepEqual(await sent(), [], "no second clean during a job");
  await b.tap("holdpause"); assert.deepEqual(await sent(), [["vacuum.pause", "vacuum.robbi", {}]]);
  await b.run('set("vacuum.robbi", "idle")'); // Roborock turns a pause into idle after 10 minutes
  await b.tap("holdresume"); assert.deepEqual(await sent(), [["vacuum.start", "vacuum.robbi", {}]]);
  await b.tap("map"); await b.tap("tabFull");
  await b.run('set("vacuum.robbi", "cleaning")');
  await b.run(`(() => { const x = card.shadowRoot.querySelector(".go"); x.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true })); set("vacuum.robbi", "paused"); x.click(); dispatchEvent(new PointerEvent("pointerup")); })()`);
  assert.deepEqual(await sent(), [], "the button said Pause, the robot is already paused: send nothing");
});

