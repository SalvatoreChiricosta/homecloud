"use strict";

// Bit dei pulsanti: devono coincidere con l'enum GamepadButtons del server (Input/ControllerState.cs).
// I layout usano sempre questi bit; il significato per ogni console lo dà la configurazione dell'emulatore.
const BUTTONS = {
  A: 1 << 0, B: 1 << 1, X: 1 << 2, Y: 1 << 3,
  L1: 1 << 4, R1: 1 << 5, L2: 1 << 6, R2: 1 << 7,
  Share: 1 << 8, Options: 1 << 9, L3: 1 << 10, R3: 1 << 11, Home: 1 << 12,
  DpadUp: 1 << 13, DpadDown: 1 << 14, DpadLeft: 1 << 15, DpadRight: 1 << 16,
};

// ---------- Layout ----------
// x, y = centro del comando in % della zona; w = larghezza in % della zona;
// vh = dimensione massima in % del lato corto dello schermo (vmin).
// "lock" = piccolo pulsante che blocca/sblocca un tasto fisso senza aprire le impostazioni.
// Un layout può avere una variante "portrait" (telefono in verticale), con tutti i comandi in un'unica zona.
const DPAD = (x, y, w, vh, extra = {}) => ({ type: "dpad", x, y, w, vh, ...extra });
const LOCK = (target, x, y) => ({ type: "lock", target, x, y, w: 13, vh: 11 });

const LAYOUTS = {
  gc: {
    name: "GameCube",
    shoulders: [
      { label: "L", bit: "L2", analog: "l" },
      { label: "Z", bit: "R1", color: "c-purple", narrow: true },
      { label: "R", bit: "R2", analog: "r" },
    ],
    left: [
      { type: "stick", stick: "left", x: 50, y: 40, w: 72, vh: 46 },
      DPAD(16, 84, 28, 22),
    ],
    right: [
      { type: "button", label: "A", bit: "A", color: "c-green", x: 50, y: 54, w: 34, vh: 26 },
      { type: "button", label: "B", bit: "B", color: "c-red", x: 25, y: 78, w: 20, vh: 15 },
      { type: "button", label: "X", bit: "X", color: "c-gray", x: 80, y: 46, w: 20, vh: 15 },
      { type: "button", label: "Y", bit: "Y", color: "c-gray", x: 50, y: 22, w: 20, vh: 15 },
      { type: "stick", stick: "right", cstick: true, x: 84, y: 82, w: 26, vh: 20 },
      LOCK("A", 18, 40),
    ],
    center: [{ label: "START", bit: "Options" }],
  },
  wii: {
    name: "Wiimote",
    shoulders: [
      { label: "A", bit: "A" },
      { label: "B", bit: "B" },
    ],
    left: [DPAD(50, 50, 70, 50, { sideways: true })],
    right: [
      { type: "button", label: "1", bit: "X", color: "c-dark", x: 28, y: 50, w: 32, vh: 26 },
      { type: "button", label: "2", bit: "Y", color: "c-blue", x: 70, y: 50, w: 32, vh: 26 },
      LOCK("Y", 70, 88),
    ],
    center: [
      { label: "−", bit: "Share" },
      { label: "⌂", bit: "Home" },
      { label: "+", bit: "Options" },
    ],
    // Wiimote in verticale (puntare, Wii Sports con il giroscopio)
    portrait: [
      DPAD(50, 14, 46, 40),
      { type: "button", label: "A", bit: "A", color: "c-gray", x: 50, y: 38, w: 30, vh: 28 },
      { type: "button", label: "B", bit: "B", color: "c-dark", x: 84, y: 38, w: 22, vh: 20 },
      LOCK("A", 16, 38),
      { type: "button", label: "−", bit: "Share", color: "c-dark", x: 22, y: 58, w: 16, vh: 14 },
      { type: "button", label: "⌂", bit: "Home", color: "c-dark", x: 50, y: 58, w: 16, vh: 14 },
      { type: "button", label: "+", bit: "Options", color: "c-dark", x: 78, y: 58, w: 16, vh: 14 },
      { type: "button", label: "1", bit: "X", color: "c-dark", x: 50, y: 75, w: 22, vh: 20 },
      { type: "button", label: "2", bit: "Y", color: "c-dark", x: 50, y: 91, w: 22, vh: 20 },
    ],
  },
  gba: {
    name: "GBA",
    shoulders: [
      { label: "L", bit: "L1" },
      { label: "R", bit: "R1" },
    ],
    left: [DPAD(50, 50, 70, 50)],
    right: [
      { type: "button", label: "B", bit: "B", color: "c-purple", x: 30, y: 62, w: 30, vh: 24 },
      { type: "button", label: "A", bit: "A", color: "c-purple", x: 70, y: 38, w: 30, vh: 24 },
      LOCK("A", 88, 78),
    ],
    center: [
      { label: "SELECT", bit: "Share" },
      { label: "START", bit: "Options" },
    ],
  },
};

const TOKEN_KEY = "homecloud.pad.token";
const LAYOUT_KEY = "homecloud.pad.layout";
const SEND_INTERVAL_MS = 16;   // ~60 controlli al secondo
const HEARTBEAT_MS = 250;      // reinvio dello stato anche se non cambia (il server azzera dopo 1 s di silenzio)
const MIN_PRESS_MS = 60;       // un tocco veloce resta premuto almeno così, perché il gioco lo veda
const CLOSE_BAD_CODE = 4001;
const CLOSE_FULL = 4003;

const params = new URLSearchParams(location.search);
const code = (params.get("c") || "").trim();

// Stato inviato al server. Levette e grilletti 0..255, 128 = centro; per l'asse Y l'alto è positivo.
const state = { b: 0, lx: 128, ly: 128, rx: 128, ry: 128, l: 0, r: 0 };

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const playerEl = $("player");
const zones = { shoulders: $("zone-shoulders"), left: $("zone-left"), right: $("zone-right"), center: $("center-buttons"), full: $("zone-full") };
const portraitQuery = matchMedia("(orientation: portrait)");

let socket = null;
let lastSent = "";
let lastSentAt = 0;
let reconnectDelay = 500;
let layoutId = LAYOUTS[params.get("l")] ? params.get("l") : (LAYOUTS[localStorage.getItem(LAYOUT_KEY)] ? localStorage.getItem(LAYOUT_KEY) : "gc");

const setStatus = (text) => { statusEl.textContent = text; };

// ---------- Diagnostica: /pad?c=CODICE&debug=1 ----------

const debugEl = params.has("debug") ? $("debug") : null;
const debugLines = [];
const t0 = performance.now();
function debug(text) {
  if (!debugEl) return;
  debugLines.unshift(`${Math.round(performance.now() - t0)} ms  ${text}`);
  debugLines.length = Math.min(debugLines.length, 14);
  debugEl.textContent = debugLines.join("\n");
}
if (debugEl) {
  debugEl.hidden = false;
  for (const type of ["pointerdown", "pointerup", "pointercancel"]) {
    document.addEventListener(type, (e) => debug(`${type} id=${e.pointerId} su ${e.target.dataset?.bit ?? e.target.className}`), { capture: true });
  }
}

// ---------- Stato dei pulsanti ----------

const held = new Set();             // pulsanti premuti (anche durante la pressione minima)
const pressedBy = new Map();        // pointerId -> pulsante premuto da quel dito
const pressedAt = new Map();        // pulsante -> istante della pressione
const pendingRelease = new Map();   // pulsante -> timer del rilascio ritardato
const locks = new Map();            // layout -> Set dei bit fissi (solo in memoria: per sicurezza non sopravvivono a un ricaricamento)

const currentLocks = () => {
  if (!locks.has(layoutId)) locks.set(layoutId, new Set());
  return locks.get(layoutId);
};

// Ricalcola bitmask e grilletti da pulsanti premuti + tasti fissi, poi invia subito
function updateButtons() {
  const fixed = currentLocks();
  let bits = 0;
  let l = 0;
  let r = 0;
  document.querySelectorAll("[data-bit]").forEach((el) => {
    const on = held.has(el) || fixed.has(el.dataset.bit);
    el.classList.toggle("pressed", held.has(el));
    el.classList.toggle("locked", fixed.has(el.dataset.bit));
    if (!on) return;
    bits |= BUTTONS[el.dataset.bit];
    if (el.dataset.analog === "l") l = 255;
    if (el.dataset.analog === "r") r = 255;
  });
  document.querySelectorAll("[data-lock-target]").forEach((el) => {
    el.classList.toggle("active", fixed.has(el.dataset.lockTarget));
  });
  state.b = bits;
  state.l = l;
  state.r = r;
  renderLockChips();
  sendState();
}

function press(el, e) {
  e.preventDefault();
  pressedBy.set(e.pointerId, el);
  clearTimeout(pendingRelease.get(el));
  pendingRelease.delete(el);
  pressedAt.set(el, performance.now());
  held.add(el);
  updateButtons();
  navigator.vibrate?.(8);
}

// Il rilascio si ascolta sull'intero documento: il dito può alzarsi anche fuori dal pulsante
function releasePointer(e) {
  const el = pressedBy.get(e.pointerId);
  if (!el) return;
  pressedBy.delete(e.pointerId);
  if ([...pressedBy.values()].includes(el)) return; // un altro dito lo tiene ancora premuto

  const wait = MIN_PRESS_MS - (performance.now() - (pressedAt.get(el) ?? 0));
  const release = () => {
    pendingRelease.delete(el);
    held.delete(el);
    updateButtons();
  };
  if (wait <= 0) release();
  else pendingRelease.set(el, setTimeout(release, wait));
}

document.addEventListener("pointerup", releasePointer);
document.addEventListener("pointercancel", releasePointer);

// ---------- Levette ----------

const sticks = new Map(); // elemento -> { pointerId, axisX, axisY }

function bindStick(el, which) {
  const knob = el.querySelector(".knob");
  const axisX = which === "left" ? "lx" : "rx";
  const axisY = which === "left" ? "ly" : "ry";
  const info = { pointerId: null, cx: 0, cy: 0 };
  sticks.set(el, info);

  const move = (e) => {
    const max = el.getBoundingClientRect().width / 2;
    let dx = e.clientX - info.cx;
    let dy = e.clientY - info.cy;
    const distance = Math.hypot(dx, dy);
    if (distance > max) {
      dx = (dx / distance) * max;
      dy = (dy / distance) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    state[axisX] = Math.round(128 + (dx / max) * 127);
    state[axisY] = Math.round(128 - (dy / max) * 127); // sullo schermo la Y cresce verso il basso
  };

  info.reset = () => {
    info.pointerId = null;
    state[axisX] = 128;
    state[axisY] = 128;
    knob.style.transform = "";
  };

  el.addEventListener("pointerdown", (e) => {
    if (info.pointerId !== null) return;
    e.preventDefault();
    info.pointerId = e.pointerId;
    el.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    info.cx = rect.left + rect.width / 2;
    info.cy = rect.top + rect.height / 2;
    move(e);
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId === info.pointerId) move(e);
  });
  for (const type of ["pointerup", "pointercancel"]) {
    el.addEventListener(type, (e) => {
      if (e.pointerId === info.pointerId) info.reset();
    });
  }
}

// ---------- Costruzione del layout ----------

function makeButton(def, classes) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `btn ${classes} ${def.color ?? ""}`;
  el.textContent = def.label;
  el.dataset.bit = def.bit;
  if (def.analog) el.dataset.analog = def.analog;
  el.addEventListener("pointerdown", (e) => press(el, e));
  return el;
}

function place(el, def) {
  el.classList.add("ctl");
  el.style.left = `${def.x}%`;
  el.style.top = `${def.y}%`;
  el.style.width = `min(${def.w}%, ${def.vh}vmin)`;
  return el;
}

function makeControl(def) {
  if (def.type === "button") return place(makeButton(def, "round"), def);

  if (def.type === "lock") {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "lock-btn round";
    el.dataset.lockTarget = def.target;
    el.textContent = "🔒";
    el.setAttribute("aria-label", "Blocca o sblocca il tasto");
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const fixed = currentLocks();
      if (fixed.has(def.target)) fixed.delete(def.target); else fixed.add(def.target);
      navigator.vibrate?.(fixed.has(def.target) ? [10, 40, 10] : 10);
      updateButtons();
    });
    return place(el, def);
  }

  if (def.type === "stick") {
    const el = document.createElement("div");
    el.className = `stick${def.cstick ? " c-stick" : ""}`;
    el.innerHTML = '<div class="knob"></div>';
    bindStick(el, def.stick);
    return place(el, def);
  }

  // Croce direzionale
  // Wiimote in orizzontale: il telecomando è ruotato di 90°, quindi la freccia vista sullo schermo
  // corrisponde a un'altra freccia fisica (su visivo = destra fisica, ecc.). Così Dolphin usa
  // una sola configurazione per verticale e orizzontale.
  const bits = def.sideways
    ? { up: "DpadRight", left: "DpadUp", right: "DpadDown", down: "DpadLeft" }
    : { up: "DpadUp", left: "DpadLeft", right: "DpadRight", down: "DpadDown" };
  const el = document.createElement("div");
  el.className = "dpad";
  for (const [cls, label] of [["up", "▲"], ["left", "◀"], ["right", "▶"], ["down", "▼"]]) {
    el.append(makeButton({ label, bit: bits[cls] }, cls));
  }
  return place(el, def);
}

function renderLayout() {
  releaseAll();
  sticks.clear();
  const layout = LAYOUTS[layoutId];
  for (const zone of Object.values(zones)) zone.replaceChildren();

  // In verticale si usa la variante "portrait" se esiste, altrimenti si chiede di ruotare il telefono
  const portrait = portraitQuery.matches;
  document.body.classList.toggle("portrait", portrait && !!layout.portrait);
  document.body.classList.toggle("ask-rotate", portrait && !layout.portrait);
  if (portrait && layout.portrait) {
    for (const def of layout.portrait) zones.full.append(makeControl(def));
    updateButtons();
    return;
  }

  for (const def of layout.shoulders) {
    const el = makeButton(def, "shoulder");
    if (def.narrow) el.style.maxWidth = "18%";
    zones.shoulders.append(el);
  }
  for (const def of layout.left) zones.left.append(makeControl(def));
  for (const def of layout.right) zones.right.append(makeControl(def));
  for (const def of layout.center) zones.center.append(makeButton(def, "pill"));

  updateButtons();
}

// ---------- Tasti fissi e impostazioni ----------

function buttonsOfLayout() {
  // Pulsanti del layout (esclusa la croce), nell'ordine in cui compaiono
  const layout = LAYOUTS[layoutId];
  if (document.body.classList.contains("portrait")) return layout.portrait.filter((d) => d.type === "button");
  return [...layout.shoulders, ...layout.right.filter((d) => d.type === "button"), ...layout.center];
}

function renderLockChips() {
  const box = $("locks");
  box.replaceChildren();
  const fixed = currentLocks();
  for (const def of buttonsOfLayout().filter((d) => fixed.has(d.bit))) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "lock-chip";
    chip.textContent = `🔒 ${def.label}`;
    chip.addEventListener("click", () => { fixed.delete(def.bit); updateButtons(); });
    box.append(chip);
  }
}

function renderSettings() {
  const layoutBox = $("layout-choice");
  layoutBox.replaceChildren();
  for (const [id, layout] of Object.entries(LAYOUTS)) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `choice${id === layoutId ? " selected" : ""}`;
    el.textContent = layout.name;
    el.addEventListener("click", () => {
      layoutId = id;
      localStorage.setItem(LAYOUT_KEY, id);
      renderLayout();
      renderSettings();
    });
    layoutBox.append(el);
  }

  const lockBox = $("lock-choice");
  lockBox.replaceChildren();
  const fixed = currentLocks();
  for (const def of buttonsOfLayout()) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `choice${fixed.has(def.bit) ? " selected" : ""}`;
    el.textContent = `${fixed.has(def.bit) ? "🔒" : "○"} ${def.label}`;
    el.addEventListener("click", () => {
      if (fixed.has(def.bit)) fixed.delete(def.bit); else fixed.add(def.bit);
      updateButtons();
      renderSettings();
    });
    lockBox.append(el);
  }
}

$("open-settings").addEventListener("click", () => {
  renderSettings();
  $("settings").hidden = false;
});
$("close-settings").addEventListener("click", () => { $("settings").hidden = true; });

// Se il telefono va in background o si blocca, nessun tasto deve restare premuto (fissi compresi)
function releaseAll() {
  held.clear();
  pressedBy.clear();
  pendingRelease.forEach((timer) => clearTimeout(timer));
  pendingRelease.clear();
  locks.clear();
  sticks.forEach((info) => info.reset?.());
  state.b = 0;
  state.l = 0;
  state.r = 0;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    releaseAll();
    updateButtons();
  }
});

document.addEventListener("contextmenu", (e) => e.preventDefault());

// Rotazione del telefono: si ridisegna il layout (i tasti premuti e fissi si rilasciano)
portraitQuery.addEventListener("change", () => renderLayout());

// ---------- Collegamento al server ----------

function connect() {
  if (!code) {
    setStatus("Codice partita mancante: inquadra il QR sulla TV");
    return;
  }

  const token = localStorage.getItem(TOKEN_KEY) || "";
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${scheme}://${location.host}/ws?c=${encodeURIComponent(code)}&t=${encodeURIComponent(token)}`);
  setStatus("Connessione…");

  socket.onopen = () => {
    reconnectDelay = 500;
    lastSent = "";
  };

  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.t === "welcome") {
      localStorage.setItem(TOKEN_KEY, msg.token);
      document.documentElement.style.setProperty("--player", msg.color);
      playerEl.textContent = `Giocatore ${msg.player}`;
      setStatus(msg.resumed ? "Riconnesso" : "Pronto");
    } else if (msg.t === "full") {
      setStatus("Partita piena: 4 giocatori già collegati");
    } else if (msg.t === "badcode") {
      localStorage.removeItem(TOKEN_KEY);
      setStatus("Codice non valido: inquadra di nuovo il QR");
    }
  };

  socket.onclose = (event) => {
    socket = null;
    // Connessione persa: i tasti fissi si sbloccano, così al rientro nessuno parte da solo
    releaseAll();
    updateButtons();
    if (event.code === CLOSE_BAD_CODE || event.code === CLOSE_FULL) return;
    setStatus("Connessione persa, riprovo…");
    setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 5000);
  };
}

// Invio dello stato: subito quando cambia, comunque ogni HEARTBEAT_MS
function sendState() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const message = JSON.stringify({ t: "s", ...state });
  const now = performance.now();
  if (message !== lastSent || now - lastSentAt > HEARTBEAT_MS) {
    socket.send(message);
    if (message !== lastSent) debug(`inviato b=${state.b} l=${state.l} r=${state.r}`);
    lastSent = message;
    lastSentAt = now;
  }
}

setInterval(sendState, SEND_INTERVAL_MS);

// Schermo intero e blocco in orizzontale (dove il browser lo permette, es. Android)
$("fullscreen").addEventListener("click", async () => {
  try {
    await document.documentElement.requestFullscreen?.();
    await screen.orientation?.lock?.("landscape");
  } catch {
    // non supportato (es. Safari su iPhone): si usa "Aggiungi alla schermata Home"
  }
});

renderLayout();
connect();
