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


for (const [name, w, h] of [["wide", 1280, 850], ["phone width", 390, 844]]) {
  test(`${name}: the mouse drags the row of tiles and starts nothing`, async () => {
    await b.size(w, h, false);
    await b.open(makeHome(), {}); await sent();
    const row = () => b.run('Math.round(card.shadowRoot.querySelector(".row").scrollLeft)');
    const [x, y, room] = await b.run(`(() => { const r = card.shadowRoot.querySelector(".row"), t = r.querySelectorAll(".tile")[1]; r.scrollIntoView({ block: "center" });
      const q = t.getBoundingClientRect(); return [q.right - 20, q.y + q.height / 2, r.scrollWidth - r.clientWidth]; })()`);
    assert.ok(room > 60, "the row has more tiles than fit");
    await b.drag([x, y], [x - 60, y]); // lets go over the tile it pressed
    assert.equal(await row(), 60); assert.deepEqual(await sent(), [], "a drag is not a press");
    await b.drag([x - 60, y], [x, y]);
    assert.equal(await row(), 0, "and back"); assert.deepEqual(await sent(), []);
    await b.drag([x, y], [x - 60, y - 300]); // lets go outside the row
    assert.equal(await row(), 60); assert.deepEqual(await sent(), []);
    await b.run('card.shadowRoot.querySelector(".row").old = true; set("vacuum.robbi", "cleaning"); set("vacuum.robbi", "docked"); set("sensor.robbi_akku", "41")');
    assert.equal(await b.run('!card.shadowRoot.querySelector(".row").old'), true, "it was drawn again");
    assert.equal(await row(), 60, "a redraw keeps the place");
    await b.run('card.shadowRoot.querySelector(".row").scrollLeft = 0');
    await b.drag([x, y], [x - 3, y]); // a hand that shakes a little still presses
    assert.equal((await sent()).length, 1); assert.equal(await row(), 0);
    assert.deepEqual(b.errors, []);
    await b.size(1280, 850);
  });
}

test("mouse drag: what is a drag, what is a press, and how one ends", async () => {
  await b.size(1280, 850, false);
  // steps run inside the page: P = pointer event, C = click on a tile, at = scroll position now
  const go = async (steps) => {
    await b.open(makeHome(), {}); await sent();
    return b.run(`(async () => {
      const row = card.shadowRoot.querySelector(".row"), tiles = row.querySelectorAll(".tile"), at = () => Math.round(row.scrollLeft);
      const P = (type, x, o = {}) => (o.on || row).dispatchEvent(new PointerEvent(type, { pointerType: "mouse", button: 0, buttons: 1, clientX: x, clientY: 0, bubbles: true, composed: true, ...o }));
      const C = (k = 1) => { tiles[k].click(); return calls.splice(0).filter((c) => c[0] !== "ws").length; };
      const rest = () => new Promise((r) => setTimeout(r, 40));
      ${steps} })()`);
  };
  const on = "{ on: tiles[1] }";
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 495); return [at(), C()];`), [0, 1], "5 px is a press");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 494); return [at(), C()];`), [6, 0], "6 px is a drag, and the row follows at once");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 500, { clientY: 60 }); return [at(), C()];`), [0, 1], "up and down is no drag");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440); P("pointermove", 500); return [at(), C()];`), [0, 0], "out and back is still a drag");
  assert.deepEqual(await go('P("pointerdown", 500, { on: tiles[0] }); P("pointermove", 440); return [at(), C(0)];'), [60, 0], "from Clean too: it does not start");
  assert.deepEqual(await go('P("pointerdown", 500); P("pointermove", 440); return at();'), 60, "from the gap between two tiles");
  assert.deepEqual(await go('P("pointerdown", 500, { on: card.shadowRoot.querySelector(".title") }); P("pointermove", 440); return at();'), 0, "not from outside the row");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440, { buttons: 0 }); return [at(), C()];`), [0, 1], "no button held");
  assert.deepEqual(await go('P("pointerdown", 500, { on: tiles[1], pointerType: "touch" }); P("pointermove", 440, { pointerType: "touch" }); return [at(), C()];'), [0, 1], "a finger is left to the browser");
  for (const end of ["pointerup", "pointercancel"]) assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440); P("${end}", 440); await rest(); const r = card.shadowRoot.querySelector(".row");
    P("pointermove", 400, { on: r }); const x = Math.round(r.scrollLeft); r.querySelectorAll(".tile")[1].click(); return [x, calls.filter((c) => c[0] !== "ws").length];`), [60, 1], `after ${end} it no longer follows, and the next press works`);
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440); card.remove(); document.body.append(card); await rest(); card.shadowRoot.querySelectorAll(".row .tile")[1].click();
    return calls.filter((c) => c[0] !== "ws").length;`), 1, "taken off the page in the middle of a drag, it works when it is back");
  assert.deepEqual(b.errors, []);
  await b.size(1280, 850);
});
