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


for (const [name, w, h] of [["wide", 1280, 850], ["phone width", 390, 844], ["scaled up", 620, 900], ["scaled down", 900, 850]]) {
  test(`${name}: the mouse drags the row of tiles and starts nothing`, async () => {
    await b.size(w, h, false);
    await b.open(makeHome(), {}); await sent();
    // how far the tiles moved on the screen, which on a scaled card is not scrollLeft
    const tile = 'card.shadowRoot.querySelector(".row .tile").getBoundingClientRect().x';
    const from = await b.run(tile), row = async () => { const d = from - await b.run(tile); return Math.abs(d - 60) < 1.5 ? 60 : Math.round(d); };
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
      let last = 0; // a browser sends the mouse event right after the pointer event
      const P = (type, x, o = {}) => { last = x; const e = { pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: 0, bubbles: true, composed: true, ...o };
        (o.on || row).dispatchEvent(new PointerEvent(type, e)); if (e.pointerType === "mouse") (o.on || row).dispatchEvent(new MouseEvent(type.replace("pointer", "mouse"), e)); };
      const C = (k = 1) => { tiles[k].dispatchEvent(new MouseEvent("click", { detail: 1, clientX: last, bubbles: true, composed: true })); return calls.splice(0).filter((c) => c[0] !== "ws").length; };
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
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440, { buttons: 0 }); P("pointermove", 400); return at();`), 0, "a release nobody saw: the next move without a button ends it");
  assert.deepEqual(await go('P("pointerdown", 500, { on: tiles[1], pointerType: "touch" }); P("pointermove", 440, { pointerType: "touch" }); return [at(), C()];'), [0, 1], "a finger is left to the browser");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440); P("pointerup", 440); await rest(); const r = card.shadowRoot.querySelector(".row");
    P("pointermove", 400, { on: r }); const x = Math.round(r.scrollLeft); r.querySelectorAll(".tile")[1].click(); return [x, calls.filter((c) => c[0] !== "ws").length];`), [60, 1], "after letting go it no longer follows, and a key press on a tile works");
  assert.deepEqual(await go(`P("pointerdown", 500, ${on}); P("pointermove", 440); card.remove(); document.body.append(card); await rest(); card.shadowRoot.querySelectorAll(".row .tile")[1].click();
    return calls.filter((c) => c[0] !== "ws").length;`), 1, "taken off the page in the middle of a drag, it works when it is back");
  assert.deepEqual(b.errors, []);
  await b.size(1280, 850);
});

test("a tile clicked with the mouse keeps the focus: Tab goes on to the next tile", async () => {
  await b.size(1280, 850, false); await b.open(makeHome(), {}); await sent();
  const [x, y, ...ids] = await b.run('(() => { const t = [...card.shadowRoot.querySelectorAll(".row .tile")], q = t[1].getBoundingClientRect(); return [q.x + 40, q.y + q.height / 2, t[1].dataset.key, t[2].dataset.key]; })()');
  await b.mouse("mousePressed", x, y, 1); await b.mouse("mouseReleased", x, y, 0); await new Promise((r) => setTimeout(r, 120));
  await b.run('ran()'); // the robot did it: the row is drawn anew
  await b.space(true); await b.space();
  assert.deepEqual((await sent()).map((c) => "routine" + c[1]), ids);
  await b.size(1280, 850);
});

test("mouse drag: no way round it to a clean", async () => {
  await b.size(1280, 850, false);
  const start = async () => {
    await b.open(makeHome(), {}); await sent();
    return b.run('(() => { const q = card.shadowRoot.querySelector(".row .tile").getBoundingClientRect(); return [q.right - 15, q.y + q.height / 2]; })()');
  };
  const at = () => b.run('Math.round(card.shadowRoot.querySelector(".row").scrollLeft)');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const got = {}; // scroll position, calls sent
  let [x, y] = await start(); // two quick drags while the page is busy
  await b.mouse("mousePressed", x, y, 1); await b.mouse("mouseMoved", x - 30, y, 1);
  await b.run('set("sensor.robbi_akku", "41")'); // and the row is drawn anew under the second drag
  const busy = b.run("new Promise((r) => setTimeout(() => { const t = performance.now(); while (performance.now() - t < 150); r(); }, 0))");
  await wait(20); const up = b.mouse("mouseReleased", x - 30, y, 0); await wait(60); const down = b.mouse("mousePressed", x, y, 1);
  await Promise.all([busy, up, down]); await wait(30);
  await b.mouse("mouseMoved", x - 30, y, 1); await b.mouse("mouseReleased", x - 30, y, 0); await wait(80);
  got["two quick drags"] = [await at(), (await sent()).length];

  [x, y] = await start(); // no move event before the release
  await b.mouse("mousePressed", x, y, 1); await b.mouse("mouseReleased", x - 40, y, 0); await wait(80);
  got["a flick"] = [await at(), (await sent()).length];

  [x, y] = await start(); // the page around the card keeps the moves to itself
  await b.run('for (const t of ["pointermove", "mousemove", "mouseup"]) document.body.addEventListener(t, (e) => e.stopPropagation())');
  await b.drag([x, y], [x - 40, y]);
  got["moves stopped on the way up"] = [await at(), (await sent()).length];

  [x, y] = await start(); // the right button was down first
  await b.mouse("mousePressed", x, y, 2, "right"); await b.mouse("mousePressed", x, y, 3); await b.mouse("mouseMoved", x - 40, y, 3);
  await b.mouse("mouseReleased", x - 40, y, 2); await b.mouse("mouseReleased", x - 40, y, 0, "right"); await wait(80);
  got["with another button down"] = [await at(), (await sent()).length];

  [x, y] = await start(); // a finger on the same screen
  await b.mouse("mousePressed", x, y, 1); await b.mouse("mouseMoved", x - 40, y, 1);
  await b.run('for (const t of ["pointerdown", "pointercancel"]) card.shadowRoot.querySelector(".row").dispatchEvent(new PointerEvent(t, { pointerType: "touch", pointerId: 9, button: 0, bubbles: true, composed: true }))');
  await wait(30); await b.mouse("mouseReleased", x - 40, y, 0); await wait(80);
  got["with a finger"] = [await at(), (await sent()).length];

  assert.deepEqual(got, { "two quick drags": [60, 0], "a flick": [40, 0], "moves stopped on the way up": [40, 0], "with another button down": [40, 0], "with a finger": [40, 0] });
  [x, y] = await start(); // Space, to scroll the page, after a drag
  await b.drag([x, y], [x - 40, y]); await b.space();
  assert.deepEqual([await at(), await sent()], [40, []], "Space after a drag");
  await b.run('card.shadowRoot.querySelector(".row .tile").focus()'); await b.space(); // but a tile reached with Tab is pressed
  assert.deepEqual(await sent(), [["vacuum.start", "vacuum.robbi", {}]]);

  assert.equal(await b.run('card.shadowRoot.querySelector(".row").getAttribute("tabindex")'), "-1", "not every browser focuses a scrolling row without it");
  const later = {}; // what had the focus before the drag, and the calls a Space after it sends
  for (const [name, focus] of [
    ["a tile reached with Tab", () => b.run('card.shadowRoot.querySelector(".row .tile").focus()')],
    ["a button of the page around the card", () => b.run('(() => { const o = document.createElement("button"); o.onclick = () => calls.push(["outside"]); document.body.append(o); o.focus(); })()')],
    ["Dock, clicked", async () => { const d = await b.run('(() => { const q = [...card.shadowRoot.querySelectorAll("[data-key]")].find((e) => e.dataset.key === "dock").getBoundingClientRect(); return [q.right - 15, q.y + q.height / 2]; })()'); await b.drag(d, d); assert.equal((await sent()).length, 1); await b.run("ran()"); }],
  ]) {
    [x, y] = await start(); await focus();
    await b.drag([x, y], [x - 40, y]); await b.space(); later[name] = await sent();
  }
  [x, y] = await start(); // the right button on a tile in the middle of a drag
  await b.mouse("mousePressed", x, y, 1); await b.mouse("mouseMoved", x - 40, y, 1); await b.mouse("mousePressed", x - 40, y, 3, "right");
  await b.mouse("mouseReleased", x - 40, y, 1, "right"); await b.mouse("mouseReleased", x - 40, y, 0); await b.space(); later["a right press"] = await sent();
  assert.deepEqual(later, { "a tile reached with Tab": [], "a button of the page around the card": [], "Dock, clicked": [], "a right press": [] });

  [x, y] = await start();
  await b.drag([x, y], [x, y]); // and after all that a plain click works
  assert.equal((await sent()).length, 1);
  assert.deepEqual(b.errors, []);
  await b.size(1280, 850);
});
