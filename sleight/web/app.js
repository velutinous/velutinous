import { command, Gestures, layouts } from "./gestures.js";
import { Link } from "./link.js";
import { perform } from "./performer.js";
import { Relief } from "./relief.js";

const $ = (id) => document.getElementById(id), preview = !!document.documentElement.dataset.preview;
const relief = new Relief($("scene")), link = new Link(location.hash.slice(1));
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
let layout = "desktop"; try { const l = localStorage.getItem("sleight-layout"); if (Object.hasOwn(layouts, l)) layout = l; } catch {}
let gestures = new Gestures(), live = false, hands = [], pointer = null, held = false, level = null, volume = 0.45, tracker = null, stream = null, ticker = null, pip = null, sayUntil = 0, run = 0;

const moves = [
  ["wake", "Open hand", () => "Hold it up to begin"], ["move", "Point", () => "Move the pointer"], ["down", "Pinch", () => "Click, or hold to drag"],
  ["scroll", "Two fingers", () => "Move up or down to scroll"], ["volume", "Turn a knob", () => "Open hand, pinch, twist: volume"],
  ["swipe", "Swipe", () => `${layouts[layout].left[1]}, or back`], ["fist", "Close your fist", () => layouts[layout].fist[1]], ["zoom", "Pinch with both", () => "Pull apart to zoom"],
];
const done = new Set();
function list() { $("moves").innerHTML = moves.map(([k, a, b]) => `<li${done.has(k) ? ' class="done"' : ""}><span><b>${a}</b>${b()}</span></li>`).join(""); for (const b of $("layout").children) b.setAttribute("aria-pressed", String(b.dataset.l === layout)); }
$("layout").innerHTML = Object.entries(layouts).map(([k, l]) => `<button data-l="${k}">${l.label}</button>`).join("");
$("layout").onclick = (e) => { if (e.target.dataset.l) { layout = e.target.dataset.l; try { localStorage.setItem("sleight-layout", layout); } catch {} list(); } };

function say(text, t, ms = 1100) { $("said").textContent = text; sayUntil = t + ms; }
function meant(e, t) {
  const at = hands[0]?.[5] ?? [2 / 3, 0.5], first = !done.has(e.type);
  done.add(e.type); if (first) list();
  switch (e.type) {
    case "move": pointer = e; break;
    case "wake": say("Hello", t); relief.wave("ring", at[0], at[1], t); break;
    case "sleep": pointer = null; held = false; level = null; say("Resting", t, 1600); break;
    case "down": held = true; relief.wave("ring", at[0], at[1], t); say("Click", t); break;
    case "up": held = false; break;
    case "scroll": say(e.steps > 0 ? "Scroll up" : "Scroll down", t, 400); break;
    case "grip": level = volume; say("Volume", t, 900); break;
    case "volume": volume = Math.min(1, Math.max(0, volume + e.steps * 0.02)); level = volume; say(e.steps > 0 ? "Louder" : "Quieter", t, 500); break;
    case "zoom": say(e.steps > 0 ? "Zoom in" : "Zoom out", t, 500); break;
    case "swipe": relief.wave(e.direction, 0, 0, t); say(layouts[layout][e.direction][1], t); break;
    case "fist": relief.wave("drop", at[0], at[1], t); say(layouts[layout].fist[1], t); break;
  }
  if (live && $("control").getAttribute("aria-pressed") === "true") link.send(command(e, layout));
}
function feed(now, t) {
  hands = now;
  for (const e of gestures.update(now, t)) meant(e, t);
  if (gestures.mode !== "knob") level = null;
  if (!held && gestures.pose !== "point" && gestures.pose !== "pinch") pointer = null;
}
function status() {
  $("state").textContent = !live ? (preview ? "Demonstration" : link.on ? "Ready to control this PC" : "Practice only") : !gestures.awake ? "Hold up an open hand" : link.on ? ($("control").getAttribute("aria-pressed") === "true" ? "Controlling this PC" : "Practising, PC control is off") : "Practice only";
}

// ---- drawing ----
const wide = () => innerWidth > 760;
let shown = 0;
function frame(t) {
  (pip ?? window).requestAnimationFrame(frame);
  if (!live) feed(perform(still ? 400 : t + 700), t);
  if (t > sayUntil && $("said").textContent) $("said").textContent = "";
  relief.draw(t, hands, { pointer: live ? pointer : null, held, level, still, box: pip ? [0, 0, 1, 1] : live ? (wide() ? [0, -0.06, 0.8, 1.14] : [0, 0.1, 1, 0.86]) : wide() ? [0.16, -0.12, 0.8, 1.24] : [-0.12, 0.02, 1.24, 0.98] });
  if (t - shown > 200) { shown = t; status(); }
}

// ---- camera ----
async function load() {
  if (tracker) return tracker;
  const { FilesetResolver, HandLandmarker } = await import("./tracker/vision_bundle.js");
  const files = await FilesetResolver.forVisionTasks("./tracker/wasm");
  const make = (delegate) => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: "./tracker/hand_landmarker.task", delegate }, numHands: 2, runningMode: "VIDEO", minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.55 });
  // Use the graphics card, unless it turns out slower than the processor on a blank picture.
  const blank = new OffscreenCanvas(640, 480); blank.getContext("2d").fillRect(0, 0, 640, 480);
  const time = (m) => { let at; for (let i = 0; i < 4; i++) { if (i === 1) at = performance.now(); m.detectForVideo(blank, i + 1); } return performance.now() - at; };
  let fast = null, speed = Infinity;
  for (const how of ["GPU", "CPU"]) {
    try { const m = await make(how), ms = time(m); if (ms < speed) { fast?.close(); fast = m; speed = ms; } else m.close(); } catch { /* not available here */ }
    if (speed < 60) break;
  }
  if (!fast) throw new Error("Hand tracking could not start on this computer.");
  return (tracker = fast);
}
async function start(deviceId) {
  const me = ++run, v = $("video");
  $("err").textContent = ""; $("start").disabled = true; $("start").textContent = "Starting";
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use a camera here. Open sleight from its own window.");
    stream?.getTracks().forEach((s) => s.stop());
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
    const track = stream.getVideoTracks()[0];
    track.onended = () => { if (me === run) { stop(); $("err").textContent = "The camera was unplugged or taken by another app."; } };
    v.srcObject = stream; await v.play();
    const t = await load();
    if (me !== run) return;
    gestures = new Gestures({ aspect: v.videoWidth / v.videoHeight }); done.clear(); hands = []; pointer = null; held = false; live = true; $("said").textContent = "";
    document.body.classList.add("live"); $("intro").hidden = true; $("tools").hidden = false; $("control").hidden = !link.on; $("float").hidden = !("documentPictureInPicture" in window); list();
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    $("camera").hidden = cams.length < 2; $("camera").replaceChildren(...cams.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId, false, d.deviceId === track.getSettings().deviceId)));
    // A worker keeps time, because browsers slow a page's own timers once other windows cover it.
    ticker?.terminate(); ticker = new Worker(URL.createObjectURL(new Blob(["onmessage=()=>setTimeout(()=>postMessage(0),6)"], { type: "text/javascript" })));
    let seen = -1, lastAt = 0;
    // The worker waits for an answer each time, so a slow computer never builds up a backlog.
    ticker.onmessage = () => { try { look(); } finally { ticker?.postMessage(0); } };
    ticker.postMessage(0);
    const look = () => {
      const now = performance.now(); link.beat(now);
      if (!live || v.currentTime === seen || v.readyState < 2 || now <= lastAt) return;
      seen = v.currentTime; lastAt = now;
      const a = v.videoWidth / v.videoHeight;
      feed(t.detectForVideo(v, now).landmarks.map((h) => h.map((p) => [(1 - p.x) * a, p.y, p.z])), now);
    };
  } catch (e) {
    if (me === run) { stop(); $("err").textContent = e.name === "NotAllowedError" ? "Camera access is blocked. Allow it from the camera icon in the address bar or Windows privacy settings, then try again." : e.name === "NotFoundError" ? "No camera was found. Plug one in and try again." : e.name === "NotReadableError" ? "Another app is using the camera. Close it and try again." : e.message; }
  }
  $("start").disabled = false; $("start").textContent = "Start the camera";
}
function stop() {
  run++; if (held) link.send("up");
  ticker?.terminate(); ticker = null; stream?.getTracks().forEach((s) => { s.onended = null; s.stop(); }); stream = null; $("video").srcObject = null; pip?.close();
  live = false; gestures = new Gestures(); pointer = null; held = false; level = null; hands = []; done.clear(); list();
  document.body.classList.remove("live"); $("intro").hidden = false; $("tools").hidden = true;
}
$("start").onclick = () => start();
$("stop").onclick = stop;
$("camera").onchange = () => start($("camera").value);
$("control").onclick = () => { const on = $("control").getAttribute("aria-pressed") !== "true"; if (!on) link.send("up"); $("control").setAttribute("aria-pressed", String(on)); };
$("float").onclick = async () => {
  if (pip) return pip.close();
  try {
    const w = await documentPictureInPicture.requestWindow({ width: 360, height: 280 }), c = $("scene");
    w.document.body.style.cssText = "margin:0;background:#000;overflow:hidden"; c.style.cssText = "width:100vw;height:100vh;display:block"; w.document.body.append(c); pip = w; $("float").textContent = "Back to the window";
    w.addEventListener("pagehide", () => { pip = null; c.style.cssText = ""; document.body.prepend(c); $("float").textContent = "Float on top"; requestAnimationFrame(frame); });
  } catch { /* the browser refused: nothing changes */ }
};
link.mouse = () => say("Your mouse has it", performance.now(), 500);
link.lost = () => { $("control").hidden = true; say("PC control stopped", performance.now(), 4000); };
addEventListener("pagehide", stop);

if (preview) { $("start").hidden = true; $("promise").textContent = "This is a demonstration. The camera works in the version you run on your PC."; }
list(); status(); link.open().then(status); requestAnimationFrame(frame);
