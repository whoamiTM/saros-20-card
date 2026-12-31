// Minimal Chrome driver (DevTools protocol over Node's own WebSocket): no dependencies.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const card = new URL("../dist/saros-20-card.js", import.meta.url);
const MAP = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><path d="M40 40h240v150H40z" fill="#a569bd"/><path d="M290 40h260v210H290z" fill="#f0b27a"/><path d="M40 200h240v160H40z" fill="#d98880"/><path d="M290 260h260v100H290z" fill="#349bdb"/><path d="M300 100h200M60 60l200 100" stroke="#93c2ee" stroke-width="4"/><path d="M340 120h60v60h-60z" fill="#5d6d7e"/><circle cx="310" cy="340" r="9" fill="#0b0d11" stroke="#7bd88f" stroke-width="4"/></svg>`;

export async function launch({ files = {}, args = [] } = {}) {
  const seen = []; // which map pictures the card asked for
  const server = createServer((q, r) => {
    const path = q.url.split("?")[0];
    if (files[path]) { r.setHeader("content-type", typeof files[path] === "string" ? "image/svg+xml" : "image/png"); return r.end(files[path]); }
    if (path === "/card.js") { r.setHeader("content-type", "text/javascript"); return r.end(readFileSync(card)); }
    if (path === "/map.svg" || path === "/wrong.svg") { seen.push(path); r.setHeader("content-type", "image/svg+xml"); return r.end(MAP); }
    if (path === "/") { r.setHeader("content-type", "text/html"); return r.end('<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#111"><script type="module" src="/card.js"></script>'); }
    r.statusCode = 404; r.end();
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const dir = mkdtempSync(join(tmpdir(), "saros-card-"));
  const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--no-sandbox", "--mute-audio", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${dir}`, ...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((ok, no) => {
    let buf = "";
    chrome.stderr.on("data", (d) => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) ok(m[0]); });
    chrome.on("exit", () => no(new Error("Chrome did not start: " + buf)));
  });
  const http = url.replace(/^ws/, "http").replace(/\/devtools.*/, "");
  const target = await (await fetch(`${http}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok) => { ws.onopen = ok; });
  let id = 0; const wait = new Map(), errors = [], handlers = {};
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(new Error(d.error.message)) : ok(d.result); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    handlers[d.method]?.(d.params);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  await send("Page.enable"); await send("Runtime.enable");
  const run = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const size = (width, height, touch = true, scale = 1) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: touch })
    .then(() => send("Emulation.setTouchEmulationEnabled", { enabled: touch }));
  const open = async (home, history, config = {}) => {
    await new Promise((ok) => { handlers["Page.loadEventFired"] = ok; send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` }); });
    await run(`(async () => {
      await customElements.whenDefined("saros-20-card");
      const home = ${JSON.stringify(home)}; const nice = (s) => String(s).replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
      window.calls = []; window.fired = []; window.home = home; window.history_ = ${JSON.stringify(history)};
      home.formatEntityState = (s, v) => nice(v ?? s.state); home.formatEntityAttributeValue = (s, a, v) => nice(v);
      home.callService = async (d, s, data, target) => { calls.push([d + "." + s, target.entity_id, data]); if (window.hold) await window.hold; if (window.refuse) throw new Error(window.refuse); };
      home.callWS = async (m) => { calls.push(["ws", m.type, m]); if (window.slow) await window.slow; if (m.type.startsWith("history")) return window.history_;
        if (m.type === "media_source/browse_media") { if (!home.shots) throw (home.shotsError || { code: "browse_media_failed", message: "Path does not exist." }); return { children: home.shots.map((n) => ({ title: n, media_content_id: m.media_content_id + "/" + n })) }; }
        if (m.type === "media_source/resolve_media") return { url: "/map.svg?saved=" + m.media_content_id.split("/").pop() };
        if (m.type === "call_service" && m.service === "get_maps") { if (!home.maps) throw new Error("no such service"); return { response: { [m.target.entity_id]: { maps: home.maps } } }; }
        if (m.type === "config/entity_registry/get_entries") return Object.fromEntries(m.entity_ids.map((id) => [id, id.startsWith("vacuum.") ? home.entry : { original_name: home.names?.[id] }]));
        throw new Error("unexpected " + m.type); };
      for (const t of ["hass-more-info", "hass-action"]) addEventListener(t, (e) => fired.push([t, e.detail]));
      window.card = document.createElement("saros-20-card");
      card.setConfig(${JSON.stringify({ entity: "vacuum.robbi", ...config })}); card.hass = home; document.body.append(card);
      window.set = (id, state) => { const h = card.hass; card.hass = { ...h, states: { ...h.states, [id]: { ...h.states[id], state } } }; };
      window.ran = () => { set("vacuum.robbi", "cleaning"); set("vacuum.robbi", "docked"); }; // the robot did it and is back
      await new Promise((r) => setTimeout(r, 150)); })()`);
  };
  // a real tap at the button's place on screen: an element that is covered or off screen fails
  const tap = async (key, across = 0.5, down = 0.5) => {
    const p = await run(`(async () => { const b = [...card.shadowRoot.querySelectorAll("[data-key]")].find((e) => e.dataset.key === ${JSON.stringify(key)});
      if (!b) return null; b.scrollIntoView({ block: "center", inline: "center" }); await new Promise((r) => setTimeout(r, 60));
      const r = b.getBoundingClientRect(), x = r.x + r.width * ${across}, y = r.y + r.height * ${down}; return { x, y, hit: b.contains(card.shadowRoot.elementFromPoint(x, y)) }; })()`);
    if (!p) throw new Error(`no button ${key}`);
    if (!p.hit) throw new Error(`button ${key} is covered or off screen`);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await new Promise((ok) => setTimeout(ok, 120));
  };
  // a real mouse: press at one point, move in steps, let go at the other
  const mouse = (type, x, y, buttons, button = "left") => send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  const drag = async (from, to, steps = 8) => {
    await mouse("mousePressed", ...from, 1);
    for (let k = 1; k <= steps; k++) await mouse("mouseMoved", from[0] + (to[0] - from[0]) * k / steps, from[1] + (to[1] - from[1]) * k / steps, 1);
    await mouse("mouseReleased", ...to, 0);
    await new Promise((ok) => setTimeout(ok, 120));
  };
  const space = async (tab) => {
    const k = tab ? { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 } : { key: " ", code: "Space", windowsVirtualKeyCode: 32 };
    await send("Input.dispatchKeyEvent", { type: tab ? "rawKeyDown" : "keyDown", ...(tab ? {} : { text: " " }), ...k }); await send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
    await new Promise((ok) => setTimeout(ok, 120));
  };
  const text = () => run('card.shadowRoot.getElementById("ui").innerText');
  const shot = async (file) => { await run("scrollTo(0,0)"); writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const close = async () => { ws.close(); const gone = new Promise((ok) => chrome.on("exit", ok)); chrome.kill(); await gone; server.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); };
  return { open, tap, drag, mouse, space, text, run, shot, size, close, errors, seen };
}
