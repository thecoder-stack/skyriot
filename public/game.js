/* ============================================================================
   SKYRIOT — Neon Jetpack Brawl
   2–6 player online deathmatch (Firebase Realtime Database) + offline bots.
   Desktop (keyboard/mouse/gamepad) and Android (multi-touch twin sticks).
   ============================================================================ */

/* ============================================================================
   1. FIREBASE CONFIGURATION  —  PASTE YOUR PROJECT CONFIG HERE
   Firebase console → Project settings → Your apps → Web app → SDK config
   ============================================================================ */
const firebaseConfig = {
  "projectId": "skyriot-82c0b",
  "appId": "1:132611781454:web:6621bc573ee1d87fa5a41f",
  "databaseURL": "https://skyriot-82c0b-default-rtdb.asia-southeast1.firebasedatabase.app",
  "storageBucket": "skyriot-82c0b.firebasestorage.app",
  "apiKey": "AIzaSyBXrbyXQtLBdFUdzktyJNoxlkWOUeBWELk",
  "authDomain": "skyriot-82c0b.firebaseapp.com",
  "messagingSenderId": "132611781454",
  "measurementId": "G-ES2PPK01F1",
  "projectNumber": "132611781454",
  "version": "2"
};
const FIREBASE_SDK = "13.4.0";

const isFirebaseConfigured =
  !!firebaseConfig.apiKey && !firebaseConfig.apiKey.includes("YOUR_") &&
  !!firebaseConfig.databaseURL && !firebaseConfig.databaseURL.includes("YOUR_");

// Firebase is loaded lazily so the game (bot mode) still runs if the CDN is unreachable.
let FB = null;
let serverOffset = 0; // ms difference between this device clock and Firebase server clock
const serverNow = () => Date.now() + serverOffset;
const R = (path) => FB.ref(FB.db, path);

async function loadFirebase() {
  if (FB) return FB;
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}`;
  const [appMod, dbMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-database.js`)
  ]);
  const app = appMod.initializeApp(firebaseConfig);
  FB = { db: dbMod.getDatabase(app), ...dbMod };
  // Sync clocks: every device agrees on "now" using the server's offset.
  await new Promise((res) => {
    FB.onValue(R(".info/serverTimeOffset"), (s) => { serverOffset = s.val() || 0; res(); });
    setTimeout(res, 2500);
  });
  return FB;
}

// Older Android WebViews / Safari < 16 lack ctx.roundRect → polyfill so the game never crashes there
if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(typeof r === "number" ? r : (r && r[0]) || 0, w / 2, h / 2);
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
}

/* ============================================================================
   2. CONSTANTS, WEAPONS & ARENA
   ============================================================================ */
const WORLD_W = 2400;
const WORLD_H = 1350;
const GRAVITY = 1080;      // px/s²
const JET_ACCEL = 2250;    // px/s² upward → net climb = 2250 - 1080 = 1170 px/s²
const MAX_FALL = 760;
const MAX_RISE = -540;
const PLAYER_W = 28;
const PLAYER_H = 40;
const MAX_PLAYERS = 6;
const SYNC_MS = 66;        // ~15 network updates / second (saves Firebase bandwidth)
const STALE_MS = 15000;
const MULTIKILL_WINDOW = 3.5;
const MELEE = { dmg: 42, range: 62, arc: 1.15, cd: 0.7, knock: 560 };
const COLORS = ["#38bdf8", "#f43f5e", "#22c55e", "#facc15", "#c084fc", "#fb923c"];
const EMOTES = ["GG!", "😂", "🔥", "👋"];

const WEAPONS = {
  rifle:   { name: "PULSE RIFLE",     dmg: 16, rate: 0.13,  speed: 1280, spread: 0.045, pellets: 1, mag: 30, maxAmmo: Infinity, reload: 1.25, color: "#38bdf8", radius: 3.5, knock: 110, explosive: 0 },
  shotgun: { name: "SCATTER BLASTER", dmg: 14, rate: 0.65,  speed: 1080, spread: 0.24,  pellets: 6, mag: 6,  maxAmmo: 18,  reload: 1.5,  color: "#fb923c", radius: 3.5, knock: 220, explosive: 0 },
  sniper:  { name: "RAILGUN",         dmg: 68, rate: 0.95,  speed: 2400, spread: 0.005, pellets: 1, mag: 4,  maxAmmo: 10,  reload: 1.65, color: "#e879f9", radius: 4.5, knock: 340, explosive: 0 },
  rocket:  { name: "NOVA LAUNCHER",   dmg: 74, rate: 1.05,  speed: 820,  spread: 0.02,  pellets: 1, mag: 3,  maxAmmo: 8,   reload: 1.85, color: "#f43f5e", radius: 6.5, knock: 460, explosive: 125 },
  minigun: { name: "VORTEX MINIGUN",  dmg: 12, rate: 0.075, speed: 1320, spread: 0.11,  pellets: 1, mag: 50, maxAmmo: 100, reload: 1.8,  color: "#facc15", radius: 3,   knock: 85,  explosive: 0 },
  laser:   { name: "PHOTON SMG",      dmg: 10, rate: 0.06,  speed: 1700, spread: 0.06,  pellets: 1, mag: 40, maxAmmo: 120, reload: 1.3,  color: "#22d3ee", radius: 2.5, knock: 60,  explosive: 0 }
};

// Symmetrical multi-tier neon arena
const WALLS = [
  { x: 0, y: 0, w: WORLD_W, h: 40 }, { x: 0, y: WORLD_H - 40, w: WORLD_W, h: 40 },
  { x: 0, y: 0, w: 40, h: WORLD_H }, { x: WORLD_W - 40, y: 0, w: 40, h: WORLD_H },
  // Center citadel
  { x: 1000, y: 420, w: 400, h: 30 }, { x: 900, y: 760, w: 600, h: 34 },
  { x: 900, y: 794, w: 34, h: 165 }, { x: 1466, y: 794, w: 34, h: 165 },
  { x: 840, y: 1080, w: 720, h: 34 },
  // Left wing
  { x: 160, y: 1040, w: 420, h: 32 }, { x: 260, y: 720, w: 380, h: 32 },
  { x: 150, y: 390, w: 360, h: 32 }, { x: 540, y: 580, w: 30, h: 140 },
  { x: 650, y: 900, w: 150, h: 26 }, { x: 640, y: 510, w: 180, h: 26 },
  // Right wing (mirrored)
  { x: 1820, y: 1040, w: 420, h: 32 }, { x: 1760, y: 720, w: 380, h: 32 },
  { x: 1890, y: 390, w: 360, h: 32 }, { x: 1830, y: 580, w: 30, h: 140 },
  { x: 1600, y: 900, w: 150, h: 26 }, { x: 1580, y: 510, w: 180, h: 26 },
  // Sky perches (new)
  { x: 560, y: 210, w: 140, h: 22 }, { x: 1700, y: 210, w: 140, h: 22 }, { x: 1130, y: 190, w: 140, h: 22 }
];
const JUMP_PADS = [
  { x: 330, y: 1294, w: 84, h: 16, power: -980 },
  { x: 1158, y: 1294, w: 84, h: 16, power: -900 },
  { x: 1986, y: 1294, w: 84, h: 16, power: -980 }
];
const PORTALS = [
  { id: 0, x: 100, y: 965, target: 1, color: "#38bdf8" }, { id: 1, x: 2300, y: 965, target: 0, color: "#38bdf8" },
  { id: 2, x: 100, y: 315, target: 3, color: "#c084fc" }, { id: 3, x: 2300, y: 315, target: 2, color: "#c084fc" }
];
const SPAWNS = [
  { x: 250, y: 960 }, { x: 2150, y: 960 }, { x: 300, y: 320 }, { x: 2100, y: 320 },
  { x: 1200, y: 350 }, { x: 1200, y: 1000 }, { x: 420, y: 650 }, { x: 1980, y: 650 },
  { x: 630, y: 160 }, { x: 1770, y: 160 }
];
const PICKUP_SPOTS = [
  { id: "p0", x: 1200, y: 390, pool: ["sniper", "rocket"] },
  { id: "p1", x: 1200, y: 1050, pool: ["shield", "overdrive"] },
  { id: "p2", x: 1200, y: 730, pool: ["minigun", "shotgun", "laser"] },
  { id: "p3", x: 410, y: 690, pool: ["medkit", "nades"] },
  { id: "p4", x: 1990, y: 690, pool: ["medkit", "nades"] },
  { id: "p5", x: 320, y: 360, pool: ["shotgun", "sniper", "laser"] },
  { id: "p6", x: 2080, y: 360, pool: ["rocket", "overdrive"] },
  { id: "p7", x: 1200, y: 160, pool: ["rocket", "shield"] }
];
const PICKUP_RESPAWN_MS = 13000;

/* ============================================================================
   3. PROCEDURAL AUDIO ENGINE — SFX + JETPACK HUM + SYNTHWAVE MUSIC (no files)
   ============================================================================ */
class SoundFX {
  constructor() {
    this.ctx = null; this.muted = false; this.musicOn = localStorage.getItem("skyriot_music") !== "0";
    this.master = null; this.sfxBus = null; this.musicBus = null; this.jetGain = null;
    this.step = 0; this.nextNoteTime = 0; this.musicTimer = null;
  }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 6;
      this.master = this.ctx.createGain(); this.master.gain.value = 0.9;
      this.sfxBus = this.ctx.createGain(); this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.16;
      this.sfxBus.connect(this.master); this.musicBus.connect(this.master);
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this._buildJet();
      if (this.musicOn) this.startMusic();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; }
  _noiseBuffer(sec) {
    const len = Math.floor(this.ctx.sampleRate * sec);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  _buildJet() {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(2); src.loop = true;
    const bp = this.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 520; bp.Q.value = 0.8;
    this.jetGain = this.ctx.createGain(); this.jetGain.gain.value = 0;
    src.connect(bp); bp.connect(this.jetGain); this.jetGain.connect(this.sfxBus); src.start();
    this.jetFilter = bp;
  }
  jet(on, overdrive) {
    if (!this.jetGain) return;
    const t = this.ctx.currentTime;
    this.jetGain.gain.setTargetAtTime(on ? 0.09 : 0, t, on ? 0.04 : 0.09);
    this.jetFilter.frequency.setTargetAtTime(overdrive ? 900 : 520, t, 0.1);
  }
  tone(freq, endFreq, dur, type = "sawtooth", vol = 0.12, delay = 0, bus = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(); const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g); g.connect(bus || this.sfxBus); osc.start(t); osc.stop(t + dur + 0.02);
  }
  noise(dur, vol = 0.14, cutoff = 900, delay = 0, type = "lowpass", bus = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(dur);
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f); f.connect(g); g.connect(bus || this.sfxBus); src.start(t);
  }
  // Volume falls off with distance from the listener (camera)
  spatial(x, y) {
    const d = Math.hypot(x - state.cam.x, y - state.cam.y);
    return Math.max(0, 1 - d / 1400);
  }
  shoot(weapon, v = 1) {
    if (v < 0.05) return;
    if (weapon === "shotgun") { this.noise(0.2, 0.2 * v, 1300); this.tone(180, 45, 0.16, "triangle", 0.16 * v); }
    else if (weapon === "sniper") { this.tone(1400, 110, 0.3, "sawtooth", 0.15 * v); this.noise(0.12, 0.14 * v, 2600); }
    else if (weapon === "rocket") { this.tone(240, 60, 0.3, "square", 0.11 * v); this.noise(0.28, 0.14 * v, 700); }
    else if (weapon === "minigun") { this.tone(420, 160, 0.05, "square", 0.07 * v); this.noise(0.04, 0.05 * v, 3000); }
    else if (weapon === "laser") { this.tone(1600, 600, 0.06, "sine", 0.08 * v); }
    else { this.tone(620, 170, 0.08, "sawtooth", 0.085 * v); this.noise(0.05, 0.05 * v, 2200); }
  }
  explosion(v = 1) { this.noise(0.6, 0.3 * v, 420); this.tone(120, 26, 0.5, "sine", 0.3 * v); this.noise(0.15, 0.12 * v, 4000, 0, "highpass"); }
  dash() { this.tone(240, 980, 0.15, "sine", 0.12); this.noise(0.12, 0.06, 3000, 0, "highpass"); }
  jumpPad() { this.tone(200, 900, 0.22, "triangle", 0.14); }
  portal() { this.tone(300, 1300, 0.25, "sine", 0.12); this.tone(450, 1800, 0.2, "sine", 0.06, 0.05); }
  hit() { this.tone(1000, 520, 0.05, "triangle", 0.1); }
  hurt() { this.tone(220, 90, 0.12, "square", 0.08); }
  melee(hitSomething) { this.noise(0.12, 0.1, 1800, 0, "bandpass"); if (hitSomething) { this.tone(160, 50, 0.14, "sine", 0.25); this.noise(0.08, 0.16, 900); } }
  reloadStart() { this.tone(900, 700, 0.04, "square", 0.05); this.tone(500, 400, 0.05, "square", 0.05, 0.12); }
  reloadDone() { this.tone(1200, 1000, 0.04, "square", 0.06); this.noise(0.04, 0.06, 4000, 0.03, "highpass"); }
  step_() { this.noise(0.04, 0.035, 500); }
  heartbeat() { this.tone(70, 40, 0.12, "sine", 0.3); this.tone(70, 40, 0.1, "sine", 0.22, 0.16); }
  pickup() { this.tone(480, 960, 0.12, "sine", 0.11); this.tone(720, 1440, 0.14, "sine", 0.08, 0.07); }
  kill() { this.tone(520, 780, 0.11, "triangle", 0.14); this.tone(780, 1040, 0.16, "triangle", 0.14, 0.09); }
  multikill(n) { const base = 440 * Math.pow(1.122, n); for (let i = 0; i < 3 + n; i++) this.tone(base * (1 + i * 0.25), base * (1.1 + i * 0.25), 0.12, "square", 0.07, i * 0.07); }
  death() { this.tone(400, 60, 0.6, "sawtooth", 0.12); this.noise(0.4, 0.15, 600); }
  respawn() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, f, 0.12, "triangle", 0.09, i * 0.06)); }
  emote() { this.tone(700, 1100, 0.08, "sine", 0.08); this.tone(1100, 900, 0.08, "sine", 0.06, 0.08); }
  victory() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, f, 0.22, "triangle", 0.12, i * 0.13)); }
  beep(hi) { this.tone(hi ? 1320 : 660, hi ? 1320 : 660, hi ? 0.35 : 0.14, "square", 0.08); }

  // --- tiny synthwave sequencer (A minor, 112 BPM) ---
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    this.nextNoteTime = this.ctx.currentTime + 0.1; this.step = 0;
    this.musicTimer = setInterval(() => this._schedule(), 60);
  }
  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; }
  _schedule() {
    const spb = 60 / 112 / 4; // 16th note
    const bassLine = [45, 45, 57, 45, 43, 43, 55, 43, 41, 41, 53, 41, 43, 43, 55, 47];
    const chords = [[57, 60, 64], [55, 59, 62], [53, 57, 60], [55, 59, 62]];
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    while (this.nextNoteTime < this.ctx.currentTime + 0.2) {
      const s = this.step % 64, bar = Math.floor(s / 16), t = this.nextNoteTime - this.ctx.currentTime;
      if (s % 2 === 0) this.tone(midi(bassLine[(s / 2) % 16]), midi(bassLine[(s / 2) % 16]) * 0.99, spb * 1.8, "sawtooth", 0.5, t, this.musicBus);
      if (s % 4 === 0) this.tone(60, 30, 0.18, "sine", 0.9, t, this.musicBus);                  // kick
      if (s % 8 === 4) this.noise(0.16, 0.45, 1800, t, "bandpass", this.musicBus);           // snare
      if (s % 2 === 1) this.noise(0.03, 0.18, 7000, t, "highpass", this.musicBus);            // hat
      const ch = chords[bar]; const n = ch[s % 3] + 12;
      if (s % 2 === 0) this.tone(midi(n), midi(n), spb * 1.4, "triangle", 0.22, t, this.musicBus); // arp
      this.nextNoteTime += spb; this.step++;
    }
  }
}
const sfx = new SoundFX();

/* ============================================================================
   4. UI REFERENCES & LOBBY
   ============================================================================ */
const $ = (id) => document.getElementById(id);
const ui = {};
[
  "lobby", "lobbyBg", "fbNotice", "playerName", "colorPicker", "roomCode", "randomRoomBtn", "copyLinkBtn",
  "joinOnlineBtn", "playBotsBtn", "gameContainer", "gameCanvas", "hudRoom", "hudPlayers", "hudTarget",
  "killFeed", "scoreboard", "banner", "announcer", "vignette", "hurtFlash", "respawnOverlay", "respawnKiller",
  "respawnTimer", "victoryOverlay", "victoryWinner", "victoryScores", "hpBar", "hpText", "shieldGroup",
  "shieldBar", "shieldText", "fuelBar", "fuelText", "weaponName", "ammoText", "nadeText", "dashText",
  "meleeText", "musicBtn", "muteBtn", "touchToggleBtn", "fullscreenBtn", "leaveBtn", "touchLayer", "leftZone",
  "leftKnob", "rightZone", "rightKnob", "btnJet", "btnDash", "btnNade", "btnMelee", "btnReload", "btnEmote",
  "touchNadeCount", "installHint"
].forEach((id) => (ui[id] = $(id)));
ui.canvas = ui.gameCanvas;

const settings = { botCount: 3, botDiff: "normal", killTarget: 15 };
let selectedColor = localStorage.getItem("skyriot_color") || COLORS[Math.floor(Math.random() * COLORS.length)];

COLORS.forEach((c) => {
  const el = document.createElement("div");
  el.className = "color-swatch" + (c === selectedColor ? " active" : "");
  el.style.background = c; el.style.color = c;
  el.onclick = () => {
    selectedColor = c; localStorage.setItem("skyriot_color", c);
    document.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("active"));
    el.classList.add("active");
  };
  ui.colorPicker.appendChild(el);
});

function bindSeg(id, key, cast) {
  const seg = $(id);
  seg.querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      seg.querySelectorAll("button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on"); settings[key] = cast(b.dataset.v);
    };
  });
}
bindSeg("botCountSeg", "botCount", Number);
bindSeg("botDiffSeg", "botDiff", String);
bindSeg("killSeg", "killTarget", Number);

document.querySelectorAll(".tab").forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
    t.classList.add("active");
    $("tab-online").classList.toggle("hidden", t.dataset.tab !== "online");
    $("tab-bots").classList.toggle("hidden", t.dataset.tab !== "bots");
  };
});

ui.playerName.value = localStorage.getItem("skyriot_name") || "STRIKER" + Math.floor(10 + Math.random() * 89);
const urlRoom = new URLSearchParams(location.search).get("room");
ui.roomCode.value = (urlRoom || localStorage.getItem("skyriot_room") || "").toUpperCase();
if (!isFirebaseConfigured) {
  ui.fbNotice.classList.remove("hidden");
  // default to bots tab so first-time players can play instantly
  document.querySelector('.tab[data-tab="bots"]').click();
}

const randomCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = "";
  for (let i = 0; i < 5; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
};
ui.randomRoomBtn.onclick = () => { ui.roomCode.value = randomCode(); };
ui.copyLinkBtn.onclick = async () => {
  if (!ui.roomCode.value.trim()) ui.roomCode.value = randomCode();
  const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(ui.roomCode.value.trim().toUpperCase())}`;
  try {
    if (navigator.share && isTouchDevice) await navigator.share({ title: "SKYRIOT", text: "Join my SKYRIOT room!", url: link });
    else { await navigator.clipboard.writeText(link); ui.copyLinkBtn.textContent = "✅"; setTimeout(() => (ui.copyLinkBtn.textContent = "🔗"), 1500); }
  } catch (_) { prompt("Copy this invite link:", link); }
};

// Hide the "Download Android app" button inside the app itself and on iPhone/iPad (APKs don't run there)
{
  const apk = $("apkLink");
  const insideApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (apk && (insideApp || /iPhone|iPad|iPod/i.test(navigator.userAgent))) apk.style.display = "none";
}
// PWA install prompt (Android Chrome "Add to Home screen")
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); deferredInstall = e;
  ui.installHint.innerHTML = '<a href="#" id="installLink" style="color:#38bdf8">📲 Install app</a>';
  $("installLink").onclick = (ev) => { ev.preventDefault(); deferredInstall.prompt(); };
});
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

/* ============================================================================
   5. GAME STATE & INPUT (KEYBOARD/MOUSE + MULTI-TOUCH + GAMEPAD)
   ============================================================================ */
const ctx = ui.canvas.getContext("2d");
const isTouchDevice = "ontouchstart" in window || navigator.maxTouchPoints > 0;
const isPhoneLike = window.matchMedia ? window.matchMedia("(pointer: coarse)").matches : isTouchDevice;

let maxParticles = 900, lowFx = false;
const state = {
  running: false, mode: "bots", roomId: "", myId: "p_" + Math.random().toString(36).slice(2, 10),
  me: null, remotes: {}, bots: [], bullets: [], grenades: [], particles: [], floatTexts: [],
  afterimages: [], gibs: [], rings: [], flashes: [], pickups: {},
  cam: { x: 1200, y: 700, shake: 0, zoom: 1, baseZoom: 1 },
  hitMarker: 0, lastSync: 0, matchOver: false, unsubs: [], touchVisible: isPhoneLike,
  round: 0, killTarget: 15, timeScale: 1, slowmo: 0, firstBlood: false, outbox: [], seq: 0,
  joinedAt: 0, stepTimer: 0, heartTimer: 0, showFullBoard: false
};

const input = {
  left: false, right: false, up: false, down: false, fire: false,
  mouseX: 0, mouseY: 0, usingMouse: !isPhoneLike,
  moveX: 0, stickJet: false, btnJet: false, aimAngle: 0, rightActive: false, rightFire: false,
  pad: null, aimKeys: {}, kbAim: false, keyFire: false
};

window.addEventListener("keydown", (e) => {
  if (!state.running) return;
  const k = e.key.toLowerCase();
  if (k === "a") input.left = true;
  if (k === "d") input.right = true;
  if (k === "w" || k === " ") { input.up = true; e.preventDefault(); }
  if (k === "s") input.down = true;
  // Arrow keys = AIM (right hand), with aim-assist
  if (k.startsWith("arrow")) { input.aimKeys[k] = true; input.usingMouse = false; input.kbAim = true; e.preventDefault(); }
  // Fire keys near the arrows: Enter, / , Right Shift
  if (k === "enter" || k === "/" || e.code === "ShiftRight") { input.keyFire = true; e.preventDefault(); }
  if (e.repeat) return;
  if ((k === "shift" && e.code !== "ShiftRight") || k === "q") tryDash();
  if (k === "e" || k === "g") tryThrowGrenade();
  if (k === "r") tryReload();
  if (k === "f" || k === "v") tryMelee();
  if (["1", "2", "3", "4"].includes(k)) tryEmote(Number(k) - 1);
  if (k === "tab") { e.preventDefault(); state.showFullBoard = true; }
});
window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "a") input.left = false;
  if (k === "d") input.right = false;
  if (k === "w" || k === " ") input.up = false;
  if (k === "s") input.down = false;
  if (k.startsWith("arrow")) input.aimKeys[k] = false;
  if (k === "enter" || k === "/" || e.code === "ShiftRight") input.keyFire = false;
  if (k === "tab") state.showFullBoard = false;
});
window.addEventListener("blur", () => { input.left = input.right = input.up = input.down = input.fire = input.keyFire = false; input.aimKeys = {}; });

let lastTouchAt = 0;
window.addEventListener("touchstart", () => { lastTouchAt = performance.now(); }, { capture: true, passive: true });
const isGhostMouse = () => performance.now() - lastTouchAt < 1000;
ui.canvas.addEventListener("mousemove", (e) => { if (isGhostMouse()) return; input.usingMouse = true; input.kbAim = false; input.mouseX = e.clientX; input.mouseY = e.clientY; });
ui.canvas.addEventListener("mousedown", (e) => {
  if (isGhostMouse()) return;
  if (!state.running) return;
  sfx.unlock(); input.usingMouse = true;
  if (e.button === 0) input.fire = true;
  if (e.button === 2) input.up = true;
  if (e.button === 1) { e.preventDefault(); tryMelee(); }
});
window.addEventListener("mouseup", (e) => { if (e.button === 0) input.fire = false; if (e.button === 2) input.up = false; });
ui.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// ---- Multi-touch twin sticks ----
let leftTouchId = null, rightTouchId = null;
function handleStick(zoneEl, knobEl, touch, isRight) {
  const rect = zoneEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.31;
  const dx = touch.clientX - cx, dy = touch.clientY - cy;
  const dist = Math.hypot(dx, dy), clamped = Math.min(dist, maxR), ang = Math.atan2(dy, dx);
  const kx = Math.cos(ang) * clamped, ky = Math.sin(ang) * clamped;
  knobEl.style.transform = `translate(${kx}px, ${ky}px)`;
  if (!isRight) {
    input.moveX = Math.abs(kx / maxR) < 0.15 ? 0 : kx / maxR;
    input.stickJet = ky / maxR < -0.35;
    input.down = ky / maxR > 0.55;
  } else {
    input.usingMouse = false; input.rightActive = true;
    if (dist > 8) input.aimAngle = ang;
    input.rightFire = dist > maxR * 0.52;
  }
}
function bindStick(zone, knob, isRight) {
  zone.addEventListener("touchstart", (e) => {
    e.preventDefault(); sfx.unlock();
    const t = e.changedTouches[0];
    if (isRight && rightTouchId === null) { rightTouchId = t.identifier; handleStick(zone, knob, t, true); }
    if (!isRight && leftTouchId === null) { leftTouchId = t.identifier; handleStick(zone, knob, t, false); }
  }, { passive: false });
}
bindStick(ui.leftZone, ui.leftKnob, false);
bindStick(ui.rightZone, ui.rightKnob, true);
window.addEventListener("touchmove", (e) => {
  if (!state.running) return;
  for (const t of e.changedTouches) {
    if (t.identifier === leftTouchId) handleStick(ui.leftZone, ui.leftKnob, t, false);
    if (t.identifier === rightTouchId) handleStick(ui.rightZone, ui.rightKnob, t, true);
  }
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === leftTouchId) {
      leftTouchId = null; ui.leftKnob.style.transform = "translate(0px, 0px)";
      input.moveX = 0; input.stickJet = false; input.down = false;
    }
    if (t.identifier === rightTouchId) {
      rightTouchId = null; ui.rightKnob.style.transform = "translate(0px, 0px)";
      input.rightActive = false; input.rightFire = false;
    }
  }
}
window.addEventListener("touchend", endTouch);
window.addEventListener("touchcancel", endTouch);

function tapBtn(el, fn) {
  el.addEventListener("touchstart", (e) => { e.preventDefault(); sfx.unlock(); el.classList.add("pressed"); fn(); }, { passive: false });
  el.addEventListener("touchend", () => el.classList.remove("pressed"));
  el.addEventListener("click", fn);
}
ui.btnJet.addEventListener("touchstart", (e) => { e.preventDefault(); sfx.unlock(); input.btnJet = true; ui.btnJet.classList.add("pressed"); }, { passive: false });
ui.btnJet.addEventListener("touchend", (e) => { e.preventDefault(); input.btnJet = false; ui.btnJet.classList.remove("pressed"); });
ui.btnJet.addEventListener("touchcancel", () => { input.btnJet = false; });
tapBtn(ui.btnDash, tryDash);
tapBtn(ui.btnNade, tryThrowGrenade);
tapBtn(ui.btnMelee, tryMelee);
tapBtn(ui.btnReload, tryReload);
let emoteIdx = 0;
tapBtn(ui.btnEmote, () => { tryEmote(emoteIdx); emoteIdx = (emoteIdx + 1) % EMOTES.length; });

// ---- Gamepad (Xbox/PS/Bluetooth controllers on PC and Android) ----
const padPrev = {};
function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && [...pads].find((p) => p && p.connected);
  if (!gp) { input.pad = null; return; }
  const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
  const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
  const pressed = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4));
  const edge = (i) => { const p = pressed(i); const was = padPrev[i]; padPrev[i] = p; return p && !was; };
  input.pad = {
    move: lx, jet: pressed(0) || pressed(6) || ly < -0.5, down: ly > 0.6,
    fire: pressed(7), aim: Math.hypot(rx, ry) > 0.25 ? Math.atan2(ry, rx) : null
  };
  if (Math.abs(lx) + Math.abs(rx) + Math.abs(ry) > 0.3) input.usingMouse = false;
  if (edge(1) || edge(4)) tryDash();
  if (edge(3)) tryThrowGrenade();
  if (edge(2)) tryReload();
  if (edge(5)) tryMelee();
  if (edge(12)) tryEmote(0); if (edge(13)) tryEmote(1); if (edge(14)) tryEmote(2); if (edge(15)) tryEmote(3);
}

// ---- Top HUD buttons ----
const syncMusicBtn = () => { ui.musicBtn.style.opacity = sfx.musicOn ? 1 : 0.4; };
syncMusicBtn();
ui.musicBtn.onclick = () => {
  sfx.unlock(); sfx.musicOn = !sfx.musicOn; localStorage.setItem("skyriot_music", sfx.musicOn ? "1" : "0");
  sfx.musicOn ? sfx.startMusic() : sfx.stopMusic(); syncMusicBtn();
};
ui.muteBtn.onclick = () => { sfx.unlock(); sfx.setMuted(!sfx.muted); ui.muteBtn.textContent = sfx.muted ? "🔇" : "🔊"; };
ui.touchToggleBtn.onclick = () => { state.touchVisible = !state.touchVisible; ui.touchLayer.classList.toggle("hidden", !state.touchVisible); };
ui.fullscreenBtn.onclick = async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock("landscape").catch(() => {});
    } else await document.exitFullscreen();
  } catch (_) {}
};
ui.leaveBtn.onclick = () => leaveMatch();
ui.scoreboard.addEventListener("touchstart", (e) => { e.preventDefault(); state.showFullBoard = !state.showFullBoard; }, { passive: false });
ui.scoreboard.addEventListener("click", () => { state.showFullBoard = !state.showFullBoard; });
if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) ui.fullscreenBtn.style.display = "none";
const buzz = (p) => { try { if (isPhoneLike && navigator.vibrate) navigator.vibrate(p); } catch (_) {} };

/* ============================================================================
   6. HELPERS & ENTITY CREATION
   ============================================================================ */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const rand = (a, b) => a + Math.random() * (b - a);

// Smart spawn: pick a spawn far from living enemies (max-min distance), random among best 3
function pickSpawn(selfId) {
  const enemies = getAllFighters().filter((f) => f.alive && f.id !== selfId);
  if (!enemies.length) return SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
  const scored = SPAWNS.map((s) => ({ s, d: Math.min(...enemies.map((e) => Math.hypot(e.x - s.x, e.y - s.y))) }))
    .sort((a, b) => b.d - a.d);
  return scored[Math.floor(Math.random() * Math.min(3, scored.length))].s;
}

function createFighter(id, name, color, isBot = false) {
  const sp = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
  return {
    id, name, color, isBot, x: sp.x, y: sp.y, tx: sp.x, ty: sp.y, vx: 0, vy: 0, aim: 0, tAim: 0,
    hp: 100, maxHp: 100, shield: 0, fuel: 100, weapon: "rifle", mag: WEAPONS.rifle.mag, reserve: Infinity,
    reloadTimer: 0, fireCd: 0, nades: 2, dashCd: 0, meleeCd: 0, meleeAnim: 0, kick: 0, invuln: 1.5,
    overdrive: 0, portalCd: 0, padCd: 0, thrust: false, grounded: false, alive: true, respawnTimer: 0,
    kills: 0, deaths: 0, streak: 0, multi: 0, lastKillAt: -99, round: 0, lastSeq: -1,
    emote: null, emoteT: 0, walkPhase: 0,
    aiTimer: 0, aiStrafe: 1, aiNadeCd: 4, aiStuck: 0, aiGoal: null
  };
}

const rectsOverlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

// Sampling step 10px < thinnest wall (22px) so line-of-sight can never skip through a platform
function lineHitsWall(x1, y1, x2, y2) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 10);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
    for (const w of WALLS) if (px >= w.x && px <= w.x + w.w && py >= w.y && py <= w.y + w.h) return true;
  }
  return false;
}

function showBanner(text, ms = 2200) {
  ui.banner.textContent = text;
  ui.banner.classList.remove("hidden");
  ui.banner.style.animation = "none"; void ui.banner.offsetWidth; ui.banner.style.animation = "";
  clearTimeout(showBanner._t);
  showBanner._t = setTimeout(() => ui.banner.classList.add("hidden"), ms);
}
function announce(text) {
  ui.announcer.textContent = text;
  ui.announcer.classList.remove("hidden", "go"); void ui.announcer.offsetWidth; ui.announcer.classList.add("go");
  clearTimeout(announce._t); announce._t = setTimeout(() => ui.announcer.classList.add("hidden"), 950);
}
function addFeed(text, color = "#38bdf8") {
  const div = document.createElement("div");
  div.className = "feed-item"; div.style.borderLeftColor = color; div.textContent = text;
  ui.killFeed.prepend(div);
  while (ui.killFeed.children.length > 5) ui.killFeed.lastChild.remove();
  setTimeout(() => div.remove(), 6500);
}
function spawnParticles(x, y, color, count = 10, speed = 220, size = 3.5, grav = 0) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, s = (0.3 + Math.random() * 0.7) * speed;
    const life = 0.25 + Math.random() * 0.35;
    state.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, maxLife: life, color, size: size * (0.6 + Math.random() * 0.7), grav });
  }
  if (state.particles.length > maxParticles) state.particles.splice(0, state.particles.length - maxParticles);
}
function spawnShell(f) {
  const back = Math.cos(f.aim) >= 0 ? -1 : 1;
  state.particles.push({ x: f.x, y: f.y - 4, vx: back * rand(80, 160), vy: rand(-260, -160), life: 0.8, maxLife: 0.8, color: "#fbbf24", size: 1.8, grav: 1, shell: true });
}
function spawnFloatText(x, y, text, color = "#fff", big = false) {
  state.floatTexts.push({ x: x + rand(-8, 8), y, text, color, life: 0.85, vy: -60, big });
}
function spawnGibs(f) {
  const parts = [
    { w: 20, h: 10, c: "#e2e8f0", helmet: true }, { w: 14, h: 12, c: f.color }, { w: 12, h: 10, c: f.color },
    { w: 6, h: 10, c: "#1e293b" }, { w: 6, h: 10, c: "#1e293b" }, { w: 8, h: 16, c: "#334155" }
  ];
  for (const p of parts) {
    state.gibs.push({ x: f.x, y: f.y - 6, vx: f.vx * 0.4 + rand(-260, 260), vy: rand(-520, -220), rot: 0, vr: rand(-14, 14), ...p, life: 3.2 });
  }
}

/* ============================================================================
   7. START / LEAVE MATCH  +  FIREBASE MULTIPLAYER SYNC
   ============================================================================ */
ui.joinOnlineBtn.onclick = async () => {
  sfx.unlock();
  if (!isFirebaseConfigured) {
    alert("Online mode isn't set up yet.\n\nOpen public/game.js, paste your firebaseConfig at the top, then redeploy.\nYou can play vs bots right now!");
    return;
  }
  const roomId = (ui.roomCode.value.trim() || "SQUAD1").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 10) || "SQUAD1";
  ui.roomCode.value = roomId;
  ui.joinOnlineBtn.disabled = true; ui.joinOnlineBtn.textContent = "CONNECTING…";
  try {
    await loadFirebase();
    const snap = await FB.get(R(`rooms/${roomId}/players`));
    const players = Object.values(snap.val() || {}).filter((p) => p.t && serverNow() - p.t < STALE_MS);
    if (players.length >= MAX_PLAYERS) { alert(`Room ${roomId} is full (${MAX_PLAYERS}/${MAX_PLAYERS}). Try another code.`); return; }
    const metaSnap = await FB.get(R(`rooms/${roomId}/meta`));
    const meta = metaSnap.val();
    if (meta && players.length > 0) {
      settings.killTarget = meta.target || settings.killTarget;
    } else {
      await FB.set(R(`rooms/${roomId}/meta`), { target: settings.killTarget, created: FB.serverTimestamp() });
    }
    state.round = players.reduce((m, p) => Math.max(m, p.r || 0), 0);
    localStorage.setItem("skyriot_room", roomId);
    startMatch("online", roomId);
  } catch (err) {
    console.error(err);
    alert("Could not connect to Firebase.\n" + (err && err.message ? err.message : err) + "\n\nCheck your config, database rules and internet.");
  } finally {
    ui.joinOnlineBtn.disabled = false; ui.joinOnlineBtn.textContent = "JOIN ROOM";
  }
};
ui.playBotsBtn.onclick = () => { sfx.unlock(); startMatch("bots"); };

function resetCollections() {
  state.remotes = {}; state.bots = []; state.bullets = []; state.grenades = []; state.particles = [];
  state.floatTexts = []; state.afterimages = []; state.gibs = []; state.rings = []; state.flashes = []; state.outbox = [];
}

function startMatch(mode, roomId = "") {
  const name = (ui.playerName.value.trim() || "STRIKER").toUpperCase().slice(0, 12);
  localStorage.setItem("skyriot_name", name);
  state.mode = mode;
  state.roomId = mode === "online" ? roomId : "BOT ARENA";
  state.killTarget = settings.killTarget;
  state.running = true; state.matchOver = false; state.firstBlood = false;
  state.timeScale = 1; state.slowmo = 0;
  if (mode === "bots") state.round = 0;
  resetCollections();
  state.me = createFighter(state.myId, name, selectedColor, false);
  state.me.round = state.round;

  state.pickups = {};
  for (const spot of PICKUP_SPOTS) {
    state.pickups[spot.id] = { id: spot.id, x: spot.x, y: spot.y, type: spot.pool[Math.floor(Math.random() * spot.pool.length)], active: true, respawnAt: 0 };
  }

  document.body.classList.add("in-game");
  ui.lobby.classList.add("hidden");
  ui.gameContainer.classList.remove("hidden");
  ui.respawnOverlay.classList.add("hidden");
  ui.victoryOverlay.classList.add("hidden");
  ui.killFeed.innerHTML = "";
  ui.hudRoom.textContent = mode === "online" ? `ROOM ${roomId}` : `VS ${settings.botCount} BOTS · ${settings.botDiff.toUpperCase()}`;
  ui.hudTarget.textContent = `FIRST TO ${state.killTarget}`;
  ui.touchLayer.classList.toggle("hidden", !state.touchVisible);
  resizeCanvas();

  if (mode === "bots") {
    const botNames = ["VIPER", "TITAN-X", "NOVA-7", "GHOST-9", "RAZOR"];
    const botColors = COLORS.filter((c) => c !== selectedColor);
    for (let i = 0; i < settings.botCount; i++) {
      const b = createFighter("bot_" + i, botNames[i], botColors[i % botColors.length], true);
      const sp = pickSpawn(b.id); b.x = sp.x; b.y = sp.y;
      state.bots.push(b);
    }
  } else {
    connectFirebaseRoom(roomId);
  }
  const sp = pickSpawn(state.myId); state.me.x = sp.x; state.me.y = sp.y;
  state.cam.x = state.me.x; state.cam.y = state.me.y;
  countdownIntro();
}

function countdownIntro() {
  let n = 3;
  const tickN = () => {
    if (!state.running) return;
    if (n > 0) { announce(String(n)); sfx.beep(false); n--; setTimeout(tickN, 650); }
    else { announce("FIGHT!"); sfx.beep(true); }
  };
  tickN();
}

document.addEventListener("visibilitychange", () => {
  if (!state.running || !state.me) return;
  if (document.hidden) {
    input.left = input.right = input.up = input.down = input.fire = input.keyFire = input.btnJet = input.stickJet = false;
    input.aimKeys = {}; input.moveX = 0; sfx.jet(false);
    if (state.mode === "online" && FB) FB.update(R(`rooms/${state.roomId}/players/${state.myId}`), { aw: true, t: FB.serverTimestamp() }).catch(() => {});
  } else {
    state.me.invuln = Math.max(state.me.invuln, 1.5);
    lastTime = performance.now();
    if (state.mode === "online" && FB) { lastSent = {}; pushMyPlayerState(true); }
  }
});

function leaveMatch() {
  state.running = false;
  sfx.jet(false);
  if (state.mode === "online" && FB) {
    for (const u of state.unsubs) { try { u(); } catch (_) {} }
    state.unsubs = [];
    const base = `rooms/${state.roomId}`;
    const alone = Object.keys(state.remotes).length === 0;
    if (alone) FB.remove(R(base)).catch(() => {});                 // last one out cleans the room
    else {
      FB.remove(R(`${base}/players/${state.myId}`)).catch(() => {});
      FB.remove(R(`${base}/hits/${state.myId}`)).catch(() => {});
      FB.remove(R(`${base}/kills/${state.myId}`)).catch(() => {});
    }
  }
  document.body.classList.remove("in-game");
  ui.gameContainer.classList.add("hidden");
  ui.lobby.classList.remove("hidden");
}

function connectFirebaseRoom(roomId) {
  lastSent = {}; state.seq = 0;
  const base = `rooms/${roomId}`;
  const myRef = R(`${base}/players/${state.myId}`);
  const playersRef = R(`${base}/players`);
  const hitsRef = R(`${base}/hits/${state.myId}`);
  const killsRef = R(`${base}/kills/${state.myId}`);
  const feedRef = R(`${base}/feed`);
  const pickupsRef = R(`${base}/pickups`);
  const metaRef = R(`${base}/meta`);
  state.joinedAt = serverNow() - 500; state.joinedPerf = performance.now();

  const armDisconnect = () => {
    FB.onDisconnect(myRef).remove();
    FB.onDisconnect(hitsRef).remove();
    FB.onDisconnect(killsRef).remove();
  };
  armDisconnect();
  FB.update(myRef, { j: FB.serverTimestamp() }).catch(() => {});
  pushMyPlayerState(true);
  // Phone switched Wi-Fi <-> 4G / laptop slept: Firebase removed us on disconnect -> re-arm & resend FULL state
  let wasConnected = true;
  state.unsubs.push(FB.onValue(R(".info/connected"), (s) => {
    const on = s.val() === true;
    if (on && !wasConnected && state.running) {
      armDisconnect(); lastSent = {};
      FB.update(myRef, { j: FB.serverTimestamp() }).catch(() => {});
      pushMyPlayerState(true); showBanner("🔄 RECONNECTED", 1500);
    } else if (!on && wasConnected && state.running) showBanner("📡 CONNECTION LOST — RECONNECTING…", 4000);
    wasConnected = on;
  }));
  // Heartbeat on a timer (keeps running when the tab is in the background, unlike the game loop)
  const hb = setInterval(() => { if (state.running && FB) FB.update(myRef, { t: FB.serverTimestamp(), aw: document.hidden }).catch(() => {}); }, 4000);
  state.unsubs.push(() => clearInterval(hb));
  showBanner(`CONNECTED TO ${roomId} — FIRST TO ${state.killTarget}!`);

  state.unsubs.push(FB.onValue(metaRef, (s) => {
    const m = s.val(); if (m && m.target) { state.killTarget = m.target; ui.hudTarget.textContent = `FIRST TO ${m.target}`; }
  }));

  state.unsubs.push(FB.onValue(playersRef, (snap) => {
    const data = snap.val() || {};
    const now = serverNow();
    const activeIds = new Set();
    for (const [id, p] of Object.entries(data)) {
      if (id === state.myId) continue;
      if (p.t && now - p.t > STALE_MS) continue;   // ghost from a crashed tab
      if (!p.n) continue;                            // half-written record (player mid-reconnect) → wait for the full one
      activeIds.add(id);
      if (!state.remotes[id]) {
        const f = createFighter(id, p.n || "PLAYER", p.c || "#f43f5e", false);
        f.x = f.tx = p.x; f.y = f.ty = p.y;
        state.remotes[id] = f;
        addFeed(`${f.name} joined the arena`, f.color);
        sfx.emote();
      }
      const r = state.remotes[id];
      const wasAlive = r.alive;
      r.name = p.n; r.color = p.c;
      r.vx = p.vx || 0; r.vy = p.vy || 0;
      // Dead-reckoning: aim slightly ahead along velocity to hide 66ms network gap
      r.tx = p.x + r.vx * 0.05; r.ty = p.y + r.vy * 0.05;
      r.tAim = p.a || 0; r.hp = p.hp ?? 100; r.shield = p.sh ?? 0; r.alive = p.al !== false;
      r.weapon = WEAPONS[p.w] ? p.w : "rifle"; r.thrust = !!p.th; r.kills = p.k || 0; r.deaths = p.d || 0;
      r.streak = p.st || 0; r.overdrive = p.od ? 1 : 0; r.round = p.r || 0; r.invuln = p.iv ? 0.5 : 0;
      r.away = !!p.aw;
      if (p.t !== r.lastT) { r.lastT = p.t; r.lastHeard = performance.now(); }
      r.joinT = p.j || Infinity;
      if (wasAlive && !r.alive) { spawnGibs(r); spawnParticles(r.x, r.y, r.color, 26, 300, 4.5); sfx.death(); }
      if (!wasAlive && r.alive) { r.x = r.tx; r.y = r.ty; }
      if (Math.hypot(r.tx - r.x, r.ty - r.y) > 260) { r.x = r.tx; r.y = r.ty; } // teleport / respawn snap
      if (r.round > state.round && !state.matchOver) {
        // a new round already started on another client (or we joined late) → catch up & reset our score
        state.round = r.round; const me = state.me;
        Object.assign(me, { kills: 0, deaths: 0, streak: 0, multi: 0, round: r.round });
        ui.victoryOverlay.classList.add("hidden");
      }
      if (typeof p.q === "number" && p.q > r.lastSeq) {
        if (r.lastSeq >= 0 && Array.isArray(p.e)) p.e.forEach((ev) => handleRemoteEvent(r, ev));
        r.lastSeq = p.q;
      }
      checkVictory(r);
    }
    for (const id of Object.keys(state.remotes)) {
      if (!activeIds.has(id)) { addFeed(`${state.remotes[id].name} left`, "#94a3b8"); delete state.remotes[id]; }
    }
    // Two people joined a 5/6 room at the same moment -> the LAST one to join steps out
    const mine = data[state.myId];
    if (mine && mine.j && performance.now() - state.joinedPerf < 8000) {
      const all = [[state.myId, mine.j], ...Object.values(state.remotes).map((r) => [r.id, r.joinT])]
        .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
      if (all.length > MAX_PLAYERS && all.findIndex((x) => x[0] === state.myId) >= MAX_PLAYERS) {
        leaveMatch(); alert(`Room filled up (${MAX_PLAYERS}/${MAX_PLAYERS}) just as you joined. Try another room code.`);
      }
    }
  }));

  // Damage dealt TO ME (shooter's client is authoritative for hit detection)
  state.unsubs.push(FB.onChildAdded(hitsRef, (snap) => {
    const hit = snap.val(); FB.remove(snap.ref).catch(() => {});
    if (!hit || !state.me || !state.me.alive) return;
    applyDamageToMe(hit.dmg, hit.f, hit.fn, hit.w, hit.kx || 0, hit.ky || 0);
  }));
  // Kill credit awarded TO ME by the victim
  state.unsubs.push(FB.onChildAdded(killsRef, (snap) => {
    const k = snap.val(); FB.remove(snap.ref).catch(() => {});
    if (!k || !state.me || (k.r ?? state.round) !== state.round) return;
    awardMyKill(k.b || 1, k.v || "Enemy");
  }));
  state.unsubs.push(FB.onChildAdded(feedRef, (snap) => {
    const f = snap.val();
    if (!f || (f.t && f.t < state.joinedAt)) return;
    if (f.from === state.myId) return;
    addFeed(f.m, f.c || "#38bdf8");
  }));
  state.unsubs.push(FB.onValue(pickupsRef, (snap) => {
    const data = snap.val();
    if (!data) { if (isRoomHost()) FB.set(pickupsRef, state.pickups).catch(() => {}); return; }
    for (const id in data) state.pickups[id] = { ...data[id], pending: false };
  }));
}

function handleRemoteEvent(r, ev) {
  const v = sfx.spatial(ev.x ?? r.x, ev.y ?? r.y);
  switch (ev.k) {
    case "s": spawnBulletLocal(r.id, ev.w, ev.x, ev.y, ev.a, false); state.flashes.push({ x: ev.x, y: ev.y, a: ev.a, life: 0.05, color: WEAPONS[ev.w]?.color || "#fff" }); if (!ev.p) sfx.shoot(ev.w, v * 0.7); break;
    case "g": spawnGrenadeLocal(r.id, ev.x, ev.y, ev.vx, ev.vy, false); break;
    case "d": spawnParticles(ev.x, ev.y, r.color, 14, 240, 4); for (let i = 0; i < 4; i++) state.afterimages.push({ x: ev.x, y: ev.y, color: r.color, life: 0.28 - i * 0.04 }); break;
    case "m": r.meleeAnim = 0.25; sfx.melee(false); break;
    case "e": r.emote = EMOTES[ev.i] || "GG!"; r.emoteT = 2.2; sfx.emote(); break;
  }
}

function isRoomHost() {
  if (state.mode !== "online") return true;
  const ids = [state.myId, ...Object.keys(state.remotes)].sort();
  return ids[0] === state.myId;
}

// Delta sync: only fields that CHANGED are sent (~60–90 bytes per update instead of ~230).
// Firebase Spark (free) allows ~360 MB/day of database downloads, so every byte counts.
let lastSent = {}, lastHeartbeat = 0;
function pushMyPlayerState(force = false) {
  if (state.mode !== "online" || !FB || !state.me) return;
  const nowP = performance.now();
  if (!force && nowP - state.lastSync < SYNC_MS) return;
  state.lastSync = nowP;
  const m = state.me;
  const full = {
    n: m.name, c: m.color, x: Math.round(m.x), y: Math.round(m.y), vx: Math.round(m.vx / 10) * 10, vy: Math.round(m.vy / 10) * 10,
    a: Number(m.aim.toFixed(2)), hp: Math.round(m.hp), sh: Math.round(m.shield), al: m.alive, w: m.weapon,
    th: m.thrust, k: m.kills, d: m.deaths, st: m.streak, od: m.overdrive > 0, iv: m.invuln > 0, r: state.round, aw: document.hidden
  };
  const delta = {};
  for (const k in full) if (force || full[k] !== lastSent[k]) delta[k] = full[k];
  const events = state.outbox.splice(0, 40);
  if (events.length) { state.seq++; delta.e = events; delta.q = state.seq; }
  if (force || nowP - lastHeartbeat > 2000) { delta.t = FB.serverTimestamp(); lastHeartbeat = nowP; }
  if (!Object.keys(delta).length) return; // standing still → send nothing
  Object.assign(lastSent, full);
  FB.update(R(`rooms/${state.roomId}/players/${state.myId}`), delta).catch(() => {});
}
function sendEvent(ev) { if (state.mode === "online") state.outbox.push(ev); }
function sendFeed(msg, color) {
  addFeed(msg, color);
  if (state.mode !== "online" || !FB) return;
  const r = FB.push(R(`rooms/${state.roomId}/feed`));
  FB.set(r, { m: msg, c: color, t: FB.serverTimestamp(), from: state.myId }).catch(() => {});
  setTimeout(() => FB.remove(r).catch(() => {}), 5000);
}

/* ============================================================================
   8. COMBAT ACTIONS (SHOOT, DASH, GRENADE, MELEE, RELOAD, EMOTE, DAMAGE)
   ============================================================================ */
function tryDash() {
  const m = state.me;
  if (!state.running || !m || !m.alive || m.dashCd > 0 || state.matchOver) return;
  m.dashCd = 3.2; m.invuln = Math.max(m.invuln, 0.28);
  const pad = input.pad || {};
  const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0) + input.moveX + (pad.move || 0);
  const dy = (input.down ? 1 : 0) - ((input.up || input.stickJet || input.btnJet) ? 1 : 0);
  const ang = Math.hypot(dx, dy) > 0.15 ? Math.atan2(dy, dx) : m.aim;
  for (let i = 0; i < 5; i++) state.afterimages.push({ x: m.x, y: m.y, color: m.color, life: 0.3 - i * 0.045 });
  m.vx = Math.cos(ang) * 980; m.vy = Math.sin(ang) * 760;
  sfx.dash(); spawnParticles(m.x, m.y, "#38bdf8", 16, 260, 4);
  sendEvent({ k: "d", x: Math.round(m.x), y: Math.round(m.y) });
}

function startReload(f) {
  const w = WEAPONS[f.weapon];
  if (f.reloadTimer > 0 || f.mag >= w.mag || (f.reserve !== Infinity && f.reserve <= f.mag)) return;
  f.reloadTimer = w.reload * (f.overdrive > 0 ? 0.6 : 1);
  if (f.id === state.myId) sfx.reloadStart();
}
function tryReload() { const m = state.me; if (m && m.alive) startReload(m); }

function tryThrowGrenade() {
  const m = state.me;
  if (!state.running || !m || !m.alive || m.nades <= 0 || state.matchOver) return;
  m.nades--;
  const vx = Math.cos(m.aim) * 680 + m.vx * 0.35, vy = Math.sin(m.aim) * 680 - 140;
  spawnGrenadeLocal(m.id, m.x, m.y - 6, vx, vy, true);
  sfx.tone(300, 600, 0.1, "triangle", 0.08);
  sendEvent({ k: "g", x: Math.round(m.x), y: Math.round(m.y - 6), vx: Math.round(vx), vy: Math.round(vy) });
}

function tryEmote(i) {
  const m = state.me;
  if (!state.running || !m || !m.alive) return;
  m.emote = EMOTES[i]; m.emoteT = 2.2; sfx.emote();
  sendEvent({ k: "e", i });
}

function doMelee(f, authoritative) {
  if (!f.alive || f.meleeCd > 0 || state.matchOver) return false;
  f.meleeCd = MELEE.cd; f.meleeAnim = 0.25;
  let landed = false;
  if (authoritative) {
    for (const t of getAllFighters()) {
      if (t.id === f.id || !t.alive) continue;
      const d = Math.hypot(t.x - f.x, t.y - f.y);
      if (d > MELEE.range) continue;
      if (Math.abs(angDiff(Math.atan2(t.y - f.y, t.x - f.x), f.aim)) > MELEE.arc) continue;
      const a = Math.atan2(t.y - f.y, t.x - f.x);
      deliverHit(f.id, t, MELEE.dmg, "melee", Math.cos(a) * MELEE.knock, Math.sin(a) * MELEE.knock * 0.6 - 160);
      spawnParticles(t.x, t.y, "#fff", 12, 260, 3);
      state.rings.push({ x: t.x, y: t.y, r: 6, max: 46, life: 0.25, maxLife: 0.25, color: "#fff" });
      landed = true;
    }
  }
  if (f.id === state.myId || f.isBot) {
    const v = f.id === state.myId ? 1 : sfx.spatial(f.x, f.y);
    if (v > 0.05) sfx.melee(landed);
    if (landed && f.id === state.myId) state.cam.shake = Math.max(state.cam.shake, 7);
  }
  return landed;
}
function tryMelee() {
  const m = state.me;
  if (!state.running || !m) return;
  if (m.meleeCd > 0 || !m.alive) return;
  doMelee(m, true);
  sendEvent({ k: "m" });
}

function fireWeapon(f, isAuthoritative) {
  const key = f.weapon;
  const w = WEAPONS[key];
  if (f.fireCd > 0 || f.reloadTimer > 0) return;
  if (f.mag <= 0) { startReload(f); return; }
  // carry the leftover time so fire-rate is exact regardless of frame rate
  f.fireCd = Math.max(f.fireCd, -0.05) + w.rate * (f.overdrive > 0 ? 0.72 : 1);
  f.mag--;
  if (f.reserve !== Infinity) f.reserve--;
  if (f.reserve !== Infinity && f.reserve <= 0) {
    // out of ammo → fall back to the rifle
    f.weapon = "rifle"; f.mag = WEAPONS.rifle.mag; f.reserve = Infinity; f.reloadTimer = 0;
    if (f.id === state.myId) showBanner("OUT OF AMMO — RIFLE EQUIPPED", 1200);
  } else if (f.mag <= 0) startReload(f);

  const muzzleX = f.x + Math.cos(f.aim) * 26, muzzleY = f.y - 3 + Math.sin(f.aim) * 26;
  for (let i = 0; i < w.pellets; i++) {
    const angle = f.aim + (Math.random() - 0.5) * w.spread;
    spawnBulletLocal(f.id, key, muzzleX, muzzleY, angle, isAuthoritative);
    if (f.id === state.myId) sendEvent({ k: "s", w: key, x: Math.round(muzzleX), y: Math.round(muzzleY), a: Number(angle.toFixed(3)), p: i > 0 ? 1 : 0 });
  }
  f.vx -= Math.cos(f.aim) * (w.knock * 0.16);
  f.kick = 1;
  state.flashes.push({ x: muzzleX, y: muzzleY, a: f.aim, life: 0.05, color: w.color, big: w.explosive || w.pellets > 1 });
  if (!w.explosive) spawnShell(f);
  if (f.id === state.myId) {
    sfx.shoot(key);
    state.cam.shake = Math.max(state.cam.shake, w.explosive ? 6 : key === "sniper" ? 5 : 2);
  } else sfx.shoot(key, sfx.spatial(f.x, f.y) * 0.7);
  spawnParticles(muzzleX, muzzleY, w.color, 4, 160, 2.6);
}

function spawnBulletLocal(ownerId, weaponKey, x, y, angle, authoritative) {
  const w = WEAPONS[weaponKey] || WEAPONS.rifle;
  state.bullets.push({
    ownerId, weapon: weaponKey, x, y, px: x, py: y, vx: Math.cos(angle) * w.speed, vy: Math.sin(angle) * w.speed,
    dmg: w.dmg, color: w.color, radius: w.radius, knock: w.knock, explosive: w.explosive,
    life: weaponKey === "shotgun" ? 0.45 : 1.35, authoritative, trail: []
  });
}
function spawnGrenadeLocal(ownerId, x, y, vx, vy, authoritative) {
  state.grenades.push({ ownerId, x, y, vx, vy, fuse: 1.6, rot: 0, authoritative });
}

function triggerExplosion(x, y, radius, maxDmg, ownerId, weaponKey, authoritative) {
  const v = sfx.spatial(x, y);
  sfx.explosion(Math.max(0.25, v));
  const distToMe = state.me ? Math.hypot(state.me.x - x, state.me.y - y) : 9999;
  state.cam.shake = Math.max(state.cam.shake, 14 * Math.max(0.3, 1 - distToMe / 900));
  spawnParticles(x, y, "#fb923c", 30, 380, 5.5);
  spawnParticles(x, y, "#facc15", 18, 240, 4);
  spawnParticles(x, y, "#64748b", 12, 120, 7, -0.15);  // smoke drifts up
  state.rings.push({ x, y, r: 10, max: radius * 1.1, life: 0.35, maxLife: 0.35, color: "#fde68a" });
  state.flashes.push({ x, y, a: 0, life: 0.09, color: "#fff7ed", boom: radius });
  if (!authoritative) return;
  for (const t of getAllFighters()) {
    if (!t.alive) continue;
    const dist = Math.hypot(t.x - x, t.y - y);
    if (dist > radius) continue;
    // linear falloff: 100% at center → 35% at the edge
    const factor = 1 - (dist / radius) * 0.65;
    let dmg = Math.round(maxDmg * factor);
    if (t.id === ownerId) dmg = Math.round(dmg * 0.45); // rocket-jump friendly
    const ang = Math.atan2(t.y - y, t.x - x);
    deliverHit(ownerId, t, dmg, weaponKey, Math.cos(ang) * 520 * factor, Math.sin(ang) * 520 * factor - 140);
  }
}

function deliverHit(attackerId, target, dmg, weaponKey, kx, ky) {
  if (!target.alive || target.invuln > 0 || target.away) return;
  const attacker = getFighterById(attackerId);
  const attackerName = attacker ? attacker.name : "Enemy";
  if (attackerId === state.myId && target.id !== state.myId) {
    state.hitMarker = 0.16; sfx.hit();
    spawnFloatText(target.x, target.y - 30, `-${dmg}`, dmg >= 50 ? "#facc15" : "#fff", dmg >= 50);
  }
  if (target.id === state.myId) applyDamageToMe(dmg, attackerId, attackerName, weaponKey, kx, ky);
  else if (target.isBot) applyDamageToBot(target, dmg, attackerId, attackerName, weaponKey, kx, ky);
  else if (state.mode === "online" && FB) {
    FB.push(R(`rooms/${state.roomId}/hits/${target.id}`), {
      dmg, f: attackerId, fn: attackerName, w: weaponKey, kx: Math.round(kx), ky: Math.round(ky)
    }).catch(() => {});
  }
}

function weaponLabel(k) { return k === "grenade" ? "💣" : k === "melee" ? "👊" : (WEAPONS[k]?.name || "GUN"); }

function applyDamageToMe(dmg, fromId, fromName, weaponKey, kx, ky) {
  const m = state.me;
  if (!m || !m.alive || m.invuln > 0 || state.matchOver || document.hidden) return;
  m.vx += kx; m.vy += ky;
  state.cam.shake = Math.max(state.cam.shake, 5);
  spawnParticles(m.x, m.y, "#f43f5e", 8, 180, 3);
  ui.hurtFlash.style.opacity = 1; setTimeout(() => (ui.hurtFlash.style.opacity = 0), 90);
  buzz(25);
  sfx.hurt();
  let rem = dmg;
  if (m.shield > 0) { const a = Math.min(m.shield, rem); m.shield -= a; rem -= a; }
  m.hp -= rem;
  m.lastHitBy = fromId;
  spawnFloatText(m.x, m.y - 30, `-${dmg}`, "#fb7185");
  if (m.hp <= 0) killFighter(m, fromId, fromName, weaponKey);
  pushMyPlayerState(true);
}

function applyDamageToBot(bot, dmg, fromId, fromName, weaponKey, kx, ky) {
  if (!bot.alive || bot.invuln > 0 || state.matchOver) return;
  bot.vx += kx; bot.vy += ky;
  spawnParticles(bot.x, bot.y, bot.color, 7, 160, 3);
  let rem = dmg;
  if (bot.shield > 0) { const a = Math.min(bot.shield, rem); bot.shield -= a; rem -= a; }
  bot.hp -= rem;
  bot.aiTargetId = fromId; // bots fight back
  if (bot.hp <= 0) killFighter(bot, fromId, fromName, weaponKey);
}

// Shared death logic for me and bots (remote players handle their own deaths)
function killFighter(victim, fromId, fromName, weaponKey) {
  victim.hp = 0; victim.alive = false; victim.deaths++;
  const wasBounty = victim.streak >= 3;
  victim.streak = 0; victim.multi = 0; victim.respawnTimer = 3.0;
  spawnGibs(victim);
  spawnParticles(victim.x, victim.y, victim.color, 30, 300, 5);
  state.rings.push({ x: victim.x, y: victim.y, r: 8, max: 70, life: 0.3, maxLife: 0.3, color: victim.color });
  const isMe = victim.id === state.myId;
  if (isMe) {
    sfx.death(); buzz([60, 40, 140]);
    ui.respawnKiller.textContent = fromId === victim.id ? "Self-eliminated 🤦" : `Eliminated by ${fromName} [${weaponLabel(weaponKey)}]`;
    if (!state.matchOver) ui.respawnOverlay.classList.remove("hidden");
  } else sfx.death();

  if (!fromId || fromId === victim.id) {
    const msg = `${victim.name} blew themselves up 💥`;
    isMe ? sendFeed(msg, "#94a3b8") : addFeed(msg, "#94a3b8");
    return;
  }
  const bonus = wasBounty ? 2 : 1;
  const msg = `${fromName} [${weaponLabel(weaponKey)}] ${victim.name}${wasBounty ? "  +BOUNTY!" : ""}`;
  const col = fromId === state.myId ? "#38bdf8" : isMe ? "#f43f5e" : "#94a3b8";
  isMe ? sendFeed(msg, col) : addFeed(msg, col);

  if (fromId === state.myId) awardMyKill(bonus, victim.name);
  else if (state.mode === "online" && isMe && FB) {
    FB.push(R(`rooms/${state.roomId}/kills/${fromId}`), { b: bonus, v: victim.name, r: state.round }).catch(() => {});
  } else {
    const killer = getFighterById(fromId);
    if (killer && killer.isBot) { registerKill(killer, bonus); checkVictory(killer); }
  }
}

function registerKill(f, bonus) {
  const now = performance.now() / 1000;
  f.kills += bonus; f.streak++;
  f.multi = now - f.lastKillAt < MULTIKILL_WINDOW ? f.multi + 1 : 1;
  f.lastKillAt = now;
}

function awardMyKill(bonus, victimName) {
  const m = state.me;
  const totalBefore = getAllFighters().reduce((s, f) => s + f.kills, 0);
  registerKill(m, bonus);
  sfx.kill(); buzz(40);
  const names = { 2: "DOUBLE KILL", 3: "TRIPLE KILL", 4: "QUAD KILL", 5: "RAMPAGE!!" };
  if (m.multi >= 2) { announce(names[Math.min(5, m.multi)]); sfx.multikill(m.multi); }
  else if (!state.firstBlood && totalBefore === 0) { announce("FIRST BLOOD"); sfx.multikill(1); }
  state.firstBlood = true;
  if (m.streak === 3) showBanner("🔥 BOUNTY ON YOUR HEAD! (3 STREAK)");
  else if (m.streak >= 5 && m.streak % 5 === 0) showBanner(`⚡ UNSTOPPABLE — ${m.streak} STREAK`);
  else if (bonus > 1) showBanner(`💰 BOUNTY CLAIMED ON ${victimName}! (+2)`);
  pushMyPlayerState(true);
  checkVictory(m);
}

function checkVictory(f) {
  if (state.matchOver || f.kills < state.killTarget) return;
  if (state.mode === "online" && f.id !== state.myId && f.round !== state.round) return; // stale round data
  state.matchOver = true;
  state.slowmo = 1.2;   // dramatic slow-motion on the winning kill
  sfx.victory();
  ui.victoryWinner.textContent = `${f.name} DOMINATED THE ARENA (${f.kills} KILLS)`;
  const list = getAllFighters().sort((a, b) => b.kills - a.kills);
  ui.victoryScores.innerHTML = list.map((p, i) =>
    `<div style="display:flex;justify-content:space-between;animation-delay:${i * 0.08}s;border-left:3px solid ${p.color}">` +
    `<span>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "#" + (i + 1)} ${escapeHtml(p.name)}</span>` +
    `<span>${p.kills}K / ${p.deaths}D</span></div>`).join("");
  setTimeout(() => { ui.respawnOverlay.classList.add("hidden"); ui.victoryOverlay.classList.remove("hidden"); }, 900);
  setTimeout(() => {
    if (!state.running) return;
    state.matchOver = false; state.round++; state.firstBlood = false;
    ui.victoryOverlay.classList.add("hidden"); ui.respawnOverlay.classList.add("hidden");
    const resetF = (x) => {
      const sp = pickSpawn(x.id);
      Object.assign(x, { kills: 0, deaths: 0, streak: 0, multi: 0, hp: 100, shield: 0, fuel: 100, alive: true, weapon: "rifle",
        mag: WEAPONS.rifle.mag, reserve: Infinity, nades: 2, x: sp.x, y: sp.y, vx: 0, vy: 0, invuln: 1.5, round: state.round, reloadTimer: 0 });
    };
    resetF(state.me);
    state.bots.forEach(resetF);
    pushMyPlayerState(true);
    countdownIntro();
  }, 6500);
}
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ============================================================================
   9. PHYSICS, PICKUPS, PORTALS & BOT AI
   ============================================================================ */
function getAllFighters() {
  const list = [];
  if (state.me) list.push(state.me);
  for (const id in state.remotes) list.push(state.remotes[id]);
  for (const b of state.bots) list.push(b);
  return list;
}
function getFighterById(id) {
  if (state.me && state.me.id === id) return state.me;
  if (state.remotes[id]) return state.remotes[id];
  return state.bots.find((b) => b.id === id) || null;
}

function tickTimers(f, dt) {
  for (const k of ["fireCd", "dashCd", "meleeCd", "invuln", "overdrive", "portalCd", "padCd", "meleeAnim", "emoteT"]) if (f[k] > -1) f[k] -= dt;
  f.kick = Math.max(0, f.kick - dt * 10);
  if (f.emoteT <= 0) f.emote = null;
}

function updateFighterPhysics(f, dt, moveDir, thrusting, fastDrop) {
  tickTimers(f, dt);
  if (!f.alive) {
    f.respawnTimer -= dt;
    if (f.id === state.myId) ui.respawnTimer.textContent = Math.max(1, Math.ceil(f.respawnTimer));
    if (f.respawnTimer <= 0 && !state.matchOver) {
      const sp = pickSpawn(f.id);
      Object.assign(f, { x: sp.x, y: sp.y, vx: 0, vy: 0, hp: 100, shield: 0, fuel: 100, nades: 2, weapon: "rifle",
        mag: WEAPONS.rifle.mag, reserve: Infinity, invuln: 1.8, overdrive: 0, alive: true, reloadTimer: 0 });
      spawnParticles(f.x, f.y, f.color, 20, 200, 3.5);
      state.rings.push({ x: f.x, y: f.y, r: 40, max: 4, life: 0.35, maxLife: 0.35, color: f.color });
      if (f.id === state.myId) { ui.respawnOverlay.classList.add("hidden"); sfx.respawn(); pushMyPlayerState(true); }
    }
    return;
  }
  if (f.reloadTimer > 0) {
    f.reloadTimer -= dt;
    if (f.reloadTimer <= 0) {
      const w = WEAPONS[f.weapon];
      f.mag = f.reserve === Infinity ? w.mag : Math.min(w.mag, f.reserve);
      if (f.id === state.myId) sfx.reloadDone();
    }
  }

  // Horizontal movement — frame-rate independent damping: v *= k^dt
  const speedMult = f.overdrive > 0 ? 1.38 : 1;
  const maxSpeed = 400 * speedMult;
  const accel = f.grounded ? 2600 : 1750;
  if (Math.abs(moveDir) > 0.08) {
    const target = moveDir * maxSpeed;               // analog stick: half push = half speed
    if (Math.sign(f.vx) !== Math.sign(moveDir) || Math.abs(f.vx) < Math.abs(target)) {
      f.vx += moveDir * accel * dt;                  // accelerate up to the cap, never past it
      if (Math.sign(f.vx) === Math.sign(moveDir) && Math.abs(f.vx) > Math.abs(target)) f.vx = target;
    } else {
      f.vx += (target - f.vx) * Math.min(1, dt * 6);   // extra speed from dash/knockback bleeds off smoothly
    }
  } else {
    f.vx *= Math.pow(f.grounded ? 0.0005 : 0.14, dt);
  }

  // Jetpack & gravity
  f.thrust = false;
  if (thrusting && (f.fuel > 2 || f.overdrive > 0)) {
    f.vy -= JET_ACCEL * dt;
    if (f.vy < MAX_RISE) f.vy = MAX_RISE;
    if (f.overdrive <= 0) f.fuel = Math.max(0, f.fuel - 44 * dt);   // 100 fuel ≈ 2.3 s of flight
    f.thrust = true;
    if (Math.random() < 0.8) {
      const back = Math.cos(f.aim) >= 0 ? -1 : 1;
      state.particles.push({ x: f.x + back * 10 + rand(-3, 3), y: f.y + 14, vx: rand(-30, 30) + f.vx * 0.2, vy: rand(160, 280), life: 0.3, maxLife: 0.3,
        color: f.overdrive > 0 ? "#c084fc" : Math.random() < 0.5 ? "#fb923c" : "#fde047", size: rand(2.5, 4.5), grav: 0 });
    }
  } else {
    f.fuel = Math.min(100, f.fuel + (f.grounded ? 55 : 22) * dt);
  }
  f.vy += (GRAVITY + (fastDrop ? 750 : 0)) * dt;
  if (f.vy > MAX_FALL) f.vy = MAX_FALL;

  const hw = PLAYER_W / 2, hh = PLAYER_H / 2;
  const wasGrounded = f.grounded, fallSpeed = f.vy;
  // X axis: push out using the side the player's CENTER is on (works even when vx == 0 after knockback)
  f.x += f.vx * dt;
  for (const w of WALLS) {
    if (rectsOverlap(f.x - hw, f.y - hh, PLAYER_W, PLAYER_H, w.x, w.y, w.w, w.h)) {
      if (f.x < w.x + w.w / 2) f.x = w.x - hw; else f.x = w.x + w.w + hw;
      f.vx = 0;
    }
  }
  // Y axis
  f.y += f.vy * dt;
  f.grounded = false;
  for (const w of WALLS) {
    if (rectsOverlap(f.x - hw, f.y - hh, PLAYER_W, PLAYER_H, w.x, w.y, w.w, w.h)) {
      if (f.y < w.y + w.h / 2) { f.y = w.y - hh; f.grounded = true; } else f.y = w.y + w.h + hh;
      f.vy = 0;
    }
  }
  if (!wasGrounded && f.grounded && fallSpeed > 520) {
    spawnParticles(f.x, f.y + hh, "#94a3b8", 6, 120, 2.5);
    if (f.id === state.myId) sfx.noise(0.08, 0.08, 400);
  }
  if (f.grounded && Math.abs(f.vx) > 40) f.walkPhase += dt * Math.abs(f.vx) * 0.045;

  // Jump pads (cooldown stops double-triggering on consecutive frames)
  if (f.padCd <= 0) {
    for (const jp of JUMP_PADS) {
      if (rectsOverlap(f.x - hw, f.y - hh, PLAYER_W, PLAYER_H, jp.x, jp.y - 6, jp.w, jp.h + 8)) {
        f.vy = jp.power; f.grounded = false; f.padCd = 0.35;
        if (f.id === state.myId) sfx.jumpPad();
        spawnParticles(jp.x + jp.w / 2, jp.y, "#38bdf8", 14, 240, 3.5);
        state.rings.push({ x: jp.x + jp.w / 2, y: jp.y, r: 10, max: 60, life: 0.3, maxLife: 0.3, color: "#38bdf8" });
      }
    }
  }
  // Portals
  if (f.portalCd <= 0) {
    for (const p of PORTALS) {
      if (Math.hypot(f.x - p.x, f.y - p.y) < 34) {
        const dest = PORTALS[p.target];
        spawnParticles(f.x, f.y, p.color, 18, 220, 4);
        f.x = dest.x + (dest.x < WORLD_W / 2 ? 42 : -42); f.y = dest.y; f.portalCd = 2.6;
        spawnParticles(f.x, f.y, dest.color, 18, 220, 4);
        state.rings.push({ x: dest.x, y: dest.y, r: 4, max: 50, life: 0.35, maxLife: 0.35, color: dest.color });
        if (f.id === state.myId) sfx.portal();
        break;
      }
    }
  }
  // Pickups (remote players claim their own pickups on their own clients)
  if (!state.remotes[f.id]) {
    for (const id in state.pickups) {
      const pk = state.pickups[id];
      if (pk && pk.active && !pk.pending && Math.hypot(f.x - pk.x, f.y - pk.y) < 32) claimPickup(f, pk);
    }
  }
}

function applyPickup(f, type) {
  const mine = f.id === state.myId;
  if (WEAPONS[type]) {
    f.weapon = type; f.mag = WEAPONS[type].mag; f.reserve = WEAPONS[type].maxAmmo; f.reloadTimer = 0;
    if (mine) showBanner(`EQUIPPED ${WEAPONS[type].name}!`, 1500);
  } else if (type === "medkit") { f.hp = Math.min(f.maxHp, f.hp + 55); if (mine) spawnFloatText(f.x, f.y - 30, "+55 HP", "#22c55e", true); }
  else if (type === "shield") { f.shield = Math.min(75, f.shield + 60); if (mine) spawnFloatText(f.x, f.y - 30, "+60 SHIELD", "#38bdf8", true); }
  else if (type === "overdrive") { f.overdrive = 8.5; f.fuel = 100; if (mine) showBanner("⚡ OVERDRIVE: INFINITE JETPACK + SPEED!", 2000); }
  else if (type === "nades") { f.nades = Math.min(5, f.nades + 2); if (mine) spawnFloatText(f.x, f.y - 30, "+2 GRENADES", "#facc15", true); }
  if (mine) sfx.pickup();
}

function claimPickup(f, pk) {
  const respawnAt = serverNow() + PICKUP_RESPAWN_MS;
  const fx = () => {
    spawnParticles(pk.x, pk.y, "#facc15", 14, 180, 3.5);
    state.rings.push({ x: pk.x, y: pk.y, r: 8, max: 44, life: 0.3, maxLife: 0.3, color: "#facc15" });
  };
  if (state.mode !== "online" || !FB) {
    pk.active = false; pk.respawnAt = respawnAt; applyPickup(f, pk.type); fx(); return;
  }
  // Online: a transaction guarantees only ONE player gets each pickup, even if two touch it the same frame
  pk.pending = true;
  const type = pk.type;
  FB.runTransaction(R(`rooms/${state.roomId}/pickups/${pk.id}`), (cur) => {
    if (!cur || !cur.active) return; // abort — someone else got it
    return { ...cur, active: false, respawnAt };
  }).then((res) => {
    pk.pending = false;
    if (res.committed) { applyPickup(f, type); fx(); }
  }).catch(() => { pk.pending = false; });
}

function updatePickups() {
  const now = serverNow(), nowP = performance.now();
  for (const spot of PICKUP_SPOTS) {
    const pk = state.pickups[spot.id];
    if (!pk || pk.active || !pk.respawnAt || now < pk.respawnAt) continue;
    const newType = spot.pool[Math.floor(Math.random() * spot.pool.length)];
    if (state.mode !== "online" || !FB) { pk.active = true; pk.type = newType; pk.respawnAt = 0; continue; }
    if (pk.pending || nowP - (pk.lastTry || 0) < 1500) continue;
    pk.lastTry = nowP; pk.pending = true;
    // any player can bring it back (works even if the "host" phone is in the background)
    FB.runTransaction(R(`rooms/${state.roomId}/pickups/${pk.id}`), (cur) => {
      if (!cur) return { id: pk.id, x: pk.x, y: pk.y, type: newType, active: true, respawnAt: 0 };
      if (cur.active || serverNow() < (cur.respawnAt || 0)) return;
      return { ...cur, active: true, type: newType, respawnAt: 0 };
    }).then(() => { pk.pending = false; }).catch(() => { pk.pending = false; });
  }
}

const BOT_DIFF = {
  easy:   { jitter: 0.32, turn: 3.5, range: 560, react: 0.55, lead: 0,   nade: 0.4 },
  normal: { jitter: 0.14, turn: 8,   range: 760, react: 0.25, lead: 0.5, nade: 1 },
  hard:   { jitter: 0.06, turn: 14,  range: 900, react: 0.08, lead: 1,   nade: 1.5 }
};

function updateBotAI(bot, dt) {
  if (!bot.alive) { updateFighterPhysics(bot, dt, 0, false, false); return; }
  const P = BOT_DIFF[settings.botDiff] || BOT_DIFF.normal;
  bot.aiTimer -= dt; bot.aiNadeCd -= dt;
  if (bot.aiTimer <= 0) { bot.aiTimer = 0.7 + Math.random() * 1.1; bot.aiStrafe = Math.random() < 0.5 ? -1 : 1; }

  // Target: whoever shot us recently, else nearest visible, else nearest
  let target = null, bestScore = Infinity;
  for (const f of getAllFighters()) {
    if (f.id === bot.id || !f.alive) continue;
    let d = Math.hypot(f.x - bot.x, f.y - bot.y);
    if (f.id === bot.aiTargetId) d *= 0.6;
    if (f.streak >= 3) d *= 0.8;               // bounty hunters!
    if (d < bestScore) { bestScore = d; target = f; }
  }
  let moveDir = bot.aiStrafe, thrust = false;

  // Pickup-seeking when hurt or holding the basic rifle
  let goal = null;
  for (const id in state.pickups) {
    const pk = state.pickups[id];
    if (!pk.active) continue;
    const want = (bot.hp < 50 && (pk.type === "medkit" || pk.type === "shield")) || (bot.weapon === "rifle" && WEAPONS[pk.type]);
    const d = Math.hypot(pk.x - bot.x, pk.y - bot.y);
    if (want && d < 450 && (!goal || d < goal.d)) goal = { x: pk.x, y: pk.y, d };
  }

  if (target) {
    const dist = Math.hypot(target.x - bot.x, target.y - bot.y);
    const w = WEAPONS[bot.weapon];
    const tFlight = dist / w.speed;
    const px = target.x + target.vx * tFlight * P.lead, py = target.y + target.vy * tFlight * P.lead;
    const desiredAim = Math.atan2(py - (bot.y - 3), px - bot.x);
    const diff = angDiff(desiredAim, bot.aim);
    bot.aim += diff * Math.min(1, dt * P.turn);
    const ideal = bot.weapon === "shotgun" ? 150 : bot.weapon === "sniper" ? 560 : 340;
    if (dist > ideal + 80) moveDir = Math.sign(target.x - bot.x);
    else if (dist < ideal - 80) moveDir = -Math.sign(target.x - bot.x);
    if (target.y - bot.y < -75 && bot.fuel > 18) thrust = true;

    const los = !lineHitsWall(bot.x, bot.y, target.x, target.y);
    if (los) bot.aiSeen = (bot.aiSeen || 0) + dt; else bot.aiSeen = 0;
    if (dist < 64 && los) doMelee(bot, true);
    else if (dist < P.range && Math.abs(diff) < 0.35 && los && bot.aiSeen > P.react) {
      const real = bot.aim; bot.aim += (Math.random() - 0.5) * P.jitter;
      fireWeapon(bot, true); bot.aim = real;
      if (bot.aiNadeCd <= 0 && bot.nades > 0 && dist > 160 && dist < 480) {
        bot.nades--; bot.aiNadeCd = (5 + Math.random() * 4) / P.nade;
        spawnGrenadeLocal(bot.id, bot.x, bot.y - 6, Math.cos(bot.aim) * 600, Math.sin(bot.aim) * 600 - 150, true);
      }
    }
    // Dodge with a dash when low and under fire
    if (bot.hp < 35 && bot.dashCd <= 0 && Math.random() < dt * 2) {
      bot.dashCd = 3.2; bot.invuln = 0.28;
      const a = bot.aim + Math.PI + rand(-0.6, 0.6);
      bot.vx = Math.cos(a) * 900; bot.vy = Math.sin(a) * 600 - 200;
      for (let i = 0; i < 4; i++) state.afterimages.push({ x: bot.x, y: bot.y, color: bot.color, life: 0.28 - i * 0.04 });
    }
  }
  if (goal && (!target || bot.hp < 50 || Math.random() < 0.6)) {
    moveDir = Math.sign(goal.x - bot.x) || moveDir;
    if (goal.y < bot.y - 40 && bot.fuel > 15) thrust = true;
  }
  // Unstick: if barely moving horizontally for a while, fly and flip direction
  if (Math.abs(bot.vx) < 30) bot.aiStuck += dt; else bot.aiStuck = 0;
  if (bot.aiStuck > 0.5 && bot.fuel > 25) thrust = true;
  if (bot.aiStuck > 1.4) { bot.aiStrafe *= -1; bot.aiStuck = 0; }
  if (bot.reloadTimer <= 0 && bot.mag < WEAPONS[bot.weapon].mag * 0.25 && (!target || bestScore > 700)) startReload(bot);

  updateFighterPhysics(bot, dt, moveDir, thrust, false);
}

/* ============================================================================
   10. PROJECTILES & EFFECTS
   ============================================================================ */
function updateProjectiles(dt) {
  const fighters = getAllFighters();
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.trail.push(b.x, b.y); if (b.trail.length > 8) b.trail.splice(0, 2);
    b.px = b.x; b.py = b.y; b.life -= dt;
    if (b.life <= 0) { state.bullets.splice(i, 1); continue; }
    // sub-step so fast bullets (railgun 2400px/s = 40px/frame) can't tunnel through 22px walls
    const steps = Math.max(1, Math.ceil(Math.hypot(b.vx * dt, b.vy * dt) / 12));
    let hit = false;
    for (let s = 1; s <= steps && !hit; s++) {
      b.x = b.px + b.vx * dt * (s / steps); b.y = b.py + b.vy * dt * (s / steps);
      for (const w of WALLS) {
        if (b.x >= w.x && b.x <= w.x + w.w && b.y >= w.y && b.y <= w.y + w.h) {
          hit = true;
          if (b.explosive > 0) triggerExplosion(b.x, b.y, b.explosive, b.dmg, b.ownerId, b.weapon, b.authoritative);
          else spawnParticles(b.x, b.y, b.color, 5, 140, 2.5);
          break;
        }
      }
      if (hit) break;
      for (const f of fighters) {
        if (!f.alive || f.away || f.id === b.ownerId) continue;
        if (Math.abs(b.x - f.x) < 16 && Math.abs(b.y - f.y) < 22) {
          hit = true;
          if (b.explosive > 0) triggerExplosion(b.x, b.y, b.explosive, b.dmg, b.ownerId, b.weapon, b.authoritative);
          else {
            spawnParticles(b.x, b.y, b.color, 8, 170, 3);
            if (b.authoritative) {
              const ang = Math.atan2(b.vy, b.vx);
              // headshot bonus: top 10px of the hitbox = helmet
              const head = b.y < f.y - 12;
              const dmg = head ? Math.round(b.dmg * 1.5) : b.dmg;
              if (head && b.ownerId === state.myId) spawnFloatText(f.x, f.y - 48, "HEADSHOT", "#f43f5e", true);
              deliverHit(b.ownerId, f, dmg, b.weapon, Math.cos(ang) * b.knock, Math.sin(ang) * b.knock * 0.5);
            }
          }
          break;
        }
      }
    }
    if (hit) state.bullets.splice(i, 1);
  }

  for (let i = state.grenades.length - 1; i >= 0; i--) {
    const g = state.grenades[i];
    g.fuse -= dt; g.vy += GRAVITY * 0.85 * dt; g.rot += g.vx * dt * 0.05;
    g.x += g.vx * dt;
    for (const w of WALLS) if (rectsOverlap(g.x - 7, g.y - 7, 14, 14, w.x, w.y, w.w, w.h)) { g.x -= g.vx * dt; g.vx *= -0.58; }
    g.y += g.vy * dt;
    for (const w of WALLS) if (rectsOverlap(g.x - 7, g.y - 7, 14, 14, w.x, w.y, w.w, w.h)) {
      g.y -= g.vy * dt;
      if (Math.abs(g.vy) > 120 && sfx.spatial(g.x, g.y) > 0.1) sfx.tone(500, 380, 0.04, "triangle", 0.05);
      g.vy *= -0.52; g.vx *= 0.82;
    }
    let direct = false;
    for (const f of fighters) if (f.alive && f.id !== g.ownerId && Math.hypot(f.x - g.x, f.y - g.y) < 24) { direct = true; break; }
    if (g.fuse <= 0 || direct) { triggerExplosion(g.x, g.y, 155, 88, g.ownerId, "grenade", g.authoritative); state.grenades.splice(i, 1); }
  }
}

function updateEffects(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.grav) p.vy += GRAVITY * p.grav * dt;
    const damp = Math.pow(p.shell ? 0.6 : 0.03, dt);
    p.vx *= damp; if (!p.grav) p.vy *= damp;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.gibs.length - 1; i >= 0; i--) {
    const g = state.gibs[i];
    g.vy += GRAVITY * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.vr * dt; g.life -= dt;
    for (const w of WALLS) if (g.x > w.x && g.x < w.x + w.w && g.y > w.y && g.y < w.y + w.h) {
      g.y = g.vy > 0 ? w.y - 1 : w.y + w.h + 1; g.vy *= -0.4; g.vx *= 0.7; g.vr *= 0.6;
    }
    if (Math.random() < 0.3 && g.life > 2.4) state.particles.push({ x: g.x, y: g.y, vx: 0, vy: 0, life: 0.4, maxLife: 0.4, color: "#475569", size: 2.5, grav: 0 });
    if (g.life <= 0) state.gibs.splice(i, 1);
  }
  for (let i = state.floatTexts.length - 1; i >= 0; i--) {
    const t = state.floatTexts[i]; t.y += t.vy * dt; t.life -= dt;
    if (t.life <= 0) state.floatTexts.splice(i, 1);
  }
  for (const arr of [state.afterimages, state.rings, state.flashes]) {
    for (let i = arr.length - 1; i >= 0; i--) { arr[i].life -= dt; if (arr[i].life <= 0) arr.splice(i, 1); }
  }
  if (state.hitMarker > 0) state.hitMarker -= dt;
  if (state.cam.shake > 0) state.cam.shake = Math.max(0, state.cam.shake - dt * 28);
}

/* ============================================================================
   11. HUD
   ============================================================================ */
let hudCache = "";
function updateHUD() {
  const m = state.me; if (!m) return;
  ui.hpBar.style.width = `${Math.max(0, m.hp)}%`;
  ui.hpBar.classList.toggle("low", m.hp < 35);
  ui.hpText.textContent = Math.ceil(Math.max(0, m.hp));
  ui.vignette.classList.toggle("low", m.alive && m.hp < 30);
  ui.shieldGroup.style.display = m.shield > 0 ? "block" : "none";
  ui.shieldBar.style.width = `${Math.min(100, (m.shield / 75) * 100)}%`;
  ui.shieldText.textContent = Math.ceil(m.shield);
  ui.fuelBar.style.width = `${m.overdrive > 0 ? 100 : m.fuel}%`;
  ui.fuelBar.classList.toggle("od", m.overdrive > 0);
  ui.fuelText.textContent = m.overdrive > 0 ? `∞ ${m.overdrive.toFixed(1)}s` : `${Math.round(m.fuel)}%`;
  const w = WEAPONS[m.weapon];
  ui.weaponName.textContent = m.reloadTimer > 0 ? "RELOADING…" : w.name;
  ui.weaponName.style.color = w.color;
  ui.ammoText.textContent = `${m.mag} / ${m.reserve === Infinity ? "∞" : Math.max(0, m.reserve - m.mag)}`;
  ui.nadeText.textContent = `💣 ${m.nades}`;
  ui.touchNadeCount.textContent = m.nades;
  ui.dashText.textContent = m.dashCd <= 0 ? "⚡ READY" : `⚡ ${m.dashCd.toFixed(1)}s`;
  ui.meleeText.textContent = m.meleeCd <= 0 ? "👊 READY" : `👊 ${m.meleeCd.toFixed(1)}`;

  const all = getAllFighters().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  ui.hudPlayers.textContent = `👥 ${all.length}/${MAX_PLAYERS}`;
  const full = state.showFullBoard;
  const html = (full ? `<div class="board-row" style="background:none;color:#94a3b8"><span>PLAYER</span><span>K / D · STREAK</span></div>` : "") +
    all.slice(0, 6).map((p) =>
      `<div class="board-row ${p.id === state.myId ? "me" : ""}"><span><i class="dot" style="background:${p.color}"></i>${p.streak >= 3 ? "👑 " : ""}${escapeHtml(p.name)}</span>` +
      `<span>${full ? `${p.kills} / ${p.deaths} · ${p.streak}` : p.kills}</span></div>`).join("");
  if (html !== hudCache) { ui.scoreboard.innerHTML = html; hudCache = html; }
  ui.scoreboard.classList.toggle("expanded", full);
}

/* ============================================================================
   12. RENDERING — parallax sky, neon arena, animated soldiers, FX, minimap
   ============================================================================ */
const BG = (() => {
  const stars = Array.from({ length: 160 }, () => ({ x: Math.random() * WORLD_W, y: Math.random() * WORLD_H * 0.8, s: Math.random() * 1.6 + 0.3, tw: Math.random() * 6 }));
  const far = [], near = [];
  let x = -200; while (x < WORLD_W + 400) { const w = rand(60, 160); far.push({ x, w, h: rand(180, 420) }); x += w + rand(4, 30); }
  x = -200; while (x < WORLD_W + 400) { const w = rand(80, 200); near.push({ x, w, h: rand(120, 300), lights: Math.random() }); x += w + rand(10, 60); }
  const dust = Array.from({ length: 60 }, () => ({ x: Math.random() * WORLD_W, y: Math.random() * WORLD_H, v: rand(6, 20), s: rand(1, 2.5) }));
  return { stars, far, near, dust };
})();

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ui.canvas.width = Math.floor(window.innerWidth * dpr);
  ui.canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Fair field-of-view: every screen sees roughly the same world width (~1220px)
  state.cam.baseZoom = clamp(window.innerWidth / 1220, 0.55, 1.05);
}
window.addEventListener("resize", resizeCanvas);

function drawBackground(vw, vh, time) {
  const g = ctx.createLinearGradient(0, 0, 0, vh);
  g.addColorStop(0, "#050816"); g.addColorStop(0.55, "#0b1030"); g.addColorStop(1, "#1a0b2e");
  ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
  const z = state.cam.zoom;
  const layer = (factor, fn) => {
    ctx.save();
    ctx.translate(vw / 2, vh / 2); ctx.scale(z, z);
    ctx.translate(-state.cam.x * factor - WORLD_W / 2 * (1 - factor), -state.cam.y * factor - WORLD_H / 2 * (1 - factor));
    fn(); ctx.restore();
  };
  layer(0.15, () => {
    for (const s of BG.stars) {
      ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(time * 0.001 + s.tw));
      ctx.fillStyle = "#e0f2fe"; ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    // neon moon
    const mg = ctx.createRadialGradient(1700, 260, 10, 1700, 260, 160);
    mg.addColorStop(0, "rgba(244,63,94,0.55)"); mg.addColorStop(0.4, "rgba(192,132,252,0.18)"); mg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = mg; ctx.fillRect(1500, 60, 400, 400);
  });
  layer(0.35, () => {
    ctx.fillStyle = "#0d1430";
    for (const b of BG.far) ctx.fillRect(b.x, WORLD_H - b.h, b.w, b.h + 400);
  });
  layer(0.6, () => {
    for (const b of BG.near) {
      ctx.fillStyle = "#111a3a"; ctx.fillRect(b.x, WORLD_H - b.h + 60, b.w, b.h + 400);
      ctx.fillStyle = b.lights > 0.5 ? "rgba(56,189,248,0.25)" : "rgba(244,63,94,0.22)";
      for (let wy = WORLD_H - b.h + 80; wy < WORLD_H + 40; wy += 26)
        for (let wx = b.x + 10; wx < b.x + b.w - 10; wx += 22)
          if (((wx * 7 + wy * 3) | 0) % 5 < 2) ctx.fillRect(wx, wy, 8, 10);
    }
  });
}

function render(time) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const m = state.me; if (!m) return;
  drawBackground(vw, vh, time);
  const zoom = state.cam.zoom;
  const shakeX = (Math.random() - 0.5) * state.cam.shake * 2, shakeY = (Math.random() - 0.5) * state.cam.shake * 2;
  ctx.save();
  ctx.translate(vw / 2 + shakeX, vh / 2 + shakeY);
  ctx.scale(zoom, zoom);
  ctx.translate(-state.cam.x, -state.cam.y);

  // grid
  ctx.strokeStyle = "rgba(56, 189, 248, 0.045)"; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 80) { ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); }
  for (let y = 0; y <= WORLD_H; y += 80) { ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); }
  ctx.stroke();

  // floating dust
  ctx.fillStyle = "rgba(125,211,252,0.35)";
  for (const d of BG.dust) { const yy = (d.y - time * 0.001 * d.v * 3) % WORLD_H; ctx.fillRect(d.x + Math.sin(time * 0.0007 + d.y) * 20, yy < 0 ? yy + WORLD_H : yy, d.s, d.s); }

  // portals (swirling)
  for (const p of PORTALS) {
    const pulse = 26 + Math.sin(time * 0.006) * 4;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.shadowColor = p.color; ctx.shadowBlur = 20;
    ctx.fillStyle = p.color + "26";
    ctx.beginPath(); ctx.ellipse(0, 0, 18, pulse, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 10 - k * 3, pulse - 6 - k * 6, 0, time * 0.004 + k, time * 0.004 + k + 2.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // jump pads
  for (const jp of JUMP_PADS) {
    ctx.save();
    ctx.fillStyle = "#0ea5e9"; ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 14;
    ctx.fillRect(jp.x, jp.y, jp.w, jp.h);
    ctx.fillStyle = "#e0f2fe"; ctx.fillRect(jp.x + 8, jp.y + 3, jp.w - 16, 4);
    ctx.shadowBlur = 0;
    for (let k = 0; k < 3; k++) {
      const yy = jp.y - 10 - ((time * 0.06 + k * 20) % 60);
      ctx.globalAlpha = 1 - ((time * 0.06 + k * 20) % 60) / 60;
      ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(jp.x + jp.w / 2 - 12, yy + 8); ctx.lineTo(jp.x + jp.w / 2, yy); ctx.lineTo(jp.x + jp.w / 2 + 12, yy + 8); ctx.stroke();
    }
    ctx.restore();
  }

  // walls
  for (const w of WALLS) {
    const g = ctx.createLinearGradient(0, w.y, 0, w.y + w.h);
    g.addColorStop(0, "#16223c"); g.addColorStop(1, "#0c1426");
    ctx.fillStyle = g; ctx.fillRect(w.x, w.y, w.w, w.h);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)"; ctx.lineWidth = 2;
    ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    ctx.save(); ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 10;
    ctx.fillStyle = "rgba(56, 189, 248, 0.5)"; ctx.fillRect(w.x, w.y, w.w, 3);
    ctx.restore();
  }

  // pickups
  const pkIcons = {
    shotgun: ["SG", "#fb923c"], sniper: ["RAIL", "#e879f9"], rocket: ["RKT", "#f43f5e"], minigun: ["MINI", "#facc15"],
    laser: ["SMG", "#22d3ee"], medkit: ["+HP", "#22c55e"], shield: ["SHD", "#38bdf8"], overdrive: ["⚡OD", "#c084fc"], nades: ["💣+2", "#facc15"]
  };
  for (const id in state.pickups) {
    const pk = state.pickups[id];
    if (!pk) continue;
    if (!pk.active) {
      // respawn ring timer
      const left = clamp((pk.respawnAt - serverNow()) / PICKUP_RESPAWN_MS, 0, 1);
      ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pk.x, pk.y, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left)); ctx.stroke();
      continue;
    }
    const [label, color] = pkIcons[pk.type] || ["?", "#fff"];
    const bob = Math.sin(time * 0.005 + pk.x) * 5;
    ctx.save();
    ctx.translate(pk.x, pk.y + bob);
    ctx.rotate(Math.sin(time * 0.003 + pk.y) * 0.08);
    ctx.fillStyle = "#0f172a"; ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    ctx.shadowColor = color; ctx.shadowBlur = 14 + Math.sin(time * 0.008) * 6;
    ctx.beginPath(); ctx.roundRect(-19, -14, 38, 28, 6); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = color;
    ctx.font = "900 10px system-ui"; ctx.textAlign = "center"; ctx.fillText(label, 0, 4);
    ctx.restore();
  }

  // afterimages
  for (const a of state.afterimages) {
    ctx.save(); ctx.globalAlpha = Math.max(0, a.life * 2.2); ctx.fillStyle = a.color;
    ctx.beginPath(); ctx.roundRect(a.x - 12, a.y - 22, 24, 42, 8); ctx.fill(); ctx.restore();
  }

  // laser sight + sniper scope line
  if (m.alive) {
    ctx.save();
    const sniper = m.weapon === "sniper";
    ctx.strokeStyle = sniper ? "rgba(232, 121, 249, 0.55)" : "rgba(244, 63, 94, 0.3)";
    ctx.setLineDash(sniper ? [] : [6, 6]); ctx.lineWidth = sniper ? 1 : 1.5;
    ctx.beginPath(); ctx.moveTo(m.x, m.y - 3);
    const len = sniper ? 900 : 260;
    ctx.lineTo(m.x + Math.cos(m.aim) * len, m.y - 3 + Math.sin(m.aim) * len); ctx.stroke();
    if (input.kbAim) {
      const rx = m.x + Math.cos(m.aim) * 150, ry = m.y - 3 + Math.sin(m.aim) * 150;
      ctx.setLineDash([]); ctx.strokeStyle = state.hitMarker > 0 ? "#facc15" : "rgba(255,255,255,0.85)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(rx, ry, 9, 0, Math.PI * 2); ctx.moveTo(rx - 14, ry); ctx.lineTo(rx - 5, ry); ctx.moveTo(rx + 5, ry); ctx.lineTo(rx + 14, ry);
      ctx.moveTo(rx, ry - 14); ctx.lineTo(rx, ry - 5); ctx.moveTo(rx, ry + 5); ctx.lineTo(rx, ry + 14); ctx.stroke();
    }
    ctx.restore();
  }

  // gibs
  for (const g of state.gibs) {
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot);
    ctx.globalAlpha = Math.min(1, g.life);
    ctx.fillStyle = g.c;
    if (g.helmet) { ctx.beginPath(); ctx.arc(0, 0, 10, Math.PI, 0); ctx.fill(); ctx.fillStyle = "#0ea5e9"; ctx.fillRect(1, -5, 8, 4); }
    else ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
    ctx.restore();
  }

  for (const f of getAllFighters()) if (f.alive) drawFighter(f, time);

  // bullets with trails
  for (const b of state.bullets) {
    ctx.save();
    ctx.strokeStyle = b.color; ctx.lineCap = "round"; ctx.shadowColor = b.color; ctx.shadowBlur = 12;
    if (b.trail.length >= 4) {
      ctx.globalAlpha = 0.35; ctx.lineWidth = b.radius;
      ctx.beginPath(); ctx.moveTo(b.trail[0], b.trail[1]);
      for (let k = 2; k < b.trail.length; k += 2) ctx.lineTo(b.trail[k], b.trail[k + 1]);
      ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.lineWidth = b.radius * 1.4;
    ctx.beginPath(); ctx.moveTo(b.px, b.py); ctx.lineTo(b.x, b.y); ctx.stroke();
    if (b.explosive) { ctx.fillStyle = "#fde68a"; ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  // grenades
  for (const g of state.grenades) {
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot);
    const blink = g.fuse < 0.5 && Math.floor(time / 70) % 2;
    ctx.fillStyle = blink ? "#fff" : "#65a30d"; ctx.shadowColor = "#facc15"; ctx.shadowBlur = blink ? 20 : 8;
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#334155"; ctx.fillRect(-2, -10, 4, 4);
    ctx.restore();
  }

  // muzzle flashes & explosion flashes
  for (const fl of state.flashes) {
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    if (fl.boom) {
      const gr = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.boom);
      gr.addColorStop(0, "rgba(255,247,237,0.9)"); gr.addColorStop(0.4, "rgba(251,146,60,0.5)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(fl.x, fl.y, fl.boom, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.translate(fl.x, fl.y); ctx.rotate(fl.a);
      const s = fl.big ? 1.7 : 1;
      ctx.fillStyle = fl.color; ctx.shadowColor = fl.color; ctx.shadowBlur = 20;
      ctx.beginPath(); ctx.moveTo(0, -5 * s); ctx.lineTo(18 * s, 0); ctx.lineTo(0, 5 * s); ctx.lineTo(4, 0); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(2, 0, 3.5 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // shockwave rings
  for (const r of state.rings) {
    const t = 1 - r.life / r.maxLife;
    ctx.save(); ctx.globalAlpha = 1 - t; ctx.strokeStyle = r.color; ctx.lineWidth = 4 * (1 - t) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r + (r.max - r.r) * t, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }

  // particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    if (p.shell) ctx.fillRect(p.x - 2, p.y - 1, 4, 2);
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;

  // floating texts
  for (const t of state.floatTexts) {
    ctx.save(); ctx.globalAlpha = Math.min(1, t.life * 1.5);
    const sc = t.big ? 1 + Math.max(0, t.life - 0.6) * 2 : 1;
    ctx.translate(t.x, t.y); ctx.scale(sc, sc);
    ctx.font = `900 ${t.big ? 16 : 14}px system-ui`; ctx.textAlign = "center";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.strokeText(t.text, 0, 0);
    ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // screen-space crosshair (PC)
  if (input.usingMouse && m.alive) {
    const cx = input.mouseX, cy = input.mouseY;
    const spread = 6 + (WEAPONS[m.weapon].spread * 60) + m.kick * 6;
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 2;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath(); ctx.moveTo(cx + dx * spread, cy + dy * spread); ctx.lineTo(cx + dx * (spread + 7), cy + dy * (spread + 7)); ctx.stroke();
    }
    if (state.hitMarker > 0) {
      ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2.5;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath(); ctx.moveTo(cx + dx * 5, cy + dy * 5); ctx.lineTo(cx + dx * 12, cy + dy * 12); ctx.stroke();
      }
    }
    ctx.restore();
  } else if (state.hitMarker > 0) {
    ctx.save(); ctx.strokeStyle = "#facc15"; ctx.lineWidth = 3;
    const cx = vw / 2, cy = vh / 2;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.beginPath(); ctx.moveTo(cx + dx * 8, cy + dy * 8); ctx.lineTo(cx + dx * 16, cy + dy * 16); ctx.stroke(); }
    ctx.restore();
  }

  drawOffscreenIndicators(vw, vh);
  drawMinimap(vw, vh);
}

function drawFighter(f, time) {
  ctx.save();
  ctx.translate(f.x, f.y);
  const facing = Math.cos(f.aim) >= 0 ? 1 : -1;

  if (f.streak >= 3) {
    ctx.save(); ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2.5; ctx.shadowColor = "#facc15"; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(0, 0, 28 + Math.sin(time * 0.01) * 3, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  if (f.overdrive > 0) {
    ctx.save(); ctx.strokeStyle = "rgba(192,132,252,0.7)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 25, time * 0.01, time * 0.01 + 4); ctx.stroke(); ctx.restore();
  }
  if (f.shield > 0) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.75)"; ctx.fillStyle = "rgba(56, 189, 248, 0.12)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (f.invuln > 0) ctx.globalAlpha = 0.55 + Math.sin(time * 0.04) * 0.35;
  if (f.away) ctx.globalAlpha = 0.3;

  // tilt with horizontal velocity (feels great when flying)
  const tilt = clamp(f.vx / 1600, -0.22, 0.22);
  ctx.rotate(tilt);

  // jetpack + flame
  ctx.fillStyle = "#334155";
  ctx.beginPath(); ctx.roundRect(facing === 1 ? -17 : 8, -10, 9, 20, 3); ctx.fill();
  ctx.fillStyle = "#64748b"; ctx.fillRect(facing === 1 ? -16 : 9, -8, 7, 3);
  if (f.thrust) {
    const fl = 14 + Math.random() * 12;
    const jx = facing === 1 ? -12.5 : 12.5;
    const grad = ctx.createLinearGradient(0, 10, 0, 10 + fl);
    grad.addColorStop(0, "#fff"); grad.addColorStop(0.3, f.overdrive > 0 ? "#e879f9" : "#fde047"); grad.addColorStop(1, "rgba(251,146,60,0)");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.moveTo(jx - 4, 10); ctx.lineTo(jx + 4, 10); ctx.lineTo(jx, 10 + fl); ctx.fill();
  }

  // legs — walk cycle on ground, dangling in air
  ctx.fillStyle = "#1e293b";
  if (f.grounded) {
    const s = Math.sin(f.walkPhase) * 6;
    ctx.save(); ctx.translate(-4, 10); ctx.rotate(s * 0.06); ctx.fillRect(-3, 0, 6, 11); ctx.restore();
    ctx.save(); ctx.translate(4, 10); ctx.rotate(-s * 0.06); ctx.fillRect(-3, 0, 6, 11); ctx.restore();
  } else {
    const dangle = Math.sin(time * 0.012) * 0.2;
    ctx.save(); ctx.translate(-4, 10); ctx.rotate(0.25 + dangle); ctx.fillRect(-3, 0, 6, 11); ctx.restore();
    ctx.save(); ctx.translate(4, 10); ctx.rotate(-0.1 - dangle); ctx.fillRect(-3, 0, 6, 11); ctx.restore();
  }

  // body
  ctx.fillStyle = f.color;
  ctx.beginPath(); ctx.roundRect(-11, -10, 22, 22, 5); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.fillRect(-11, 3, 22, 3);
  ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.fillRect(-8, -7, 4, 8);

  // head + visor
  ctx.fillStyle = "#e2e8f0";
  ctx.beginPath(); ctx.arc(0, -15, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.color; ctx.fillRect(-10, -20, 20, 3);
  ctx.fillStyle = "#0ea5e9"; ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 8;
  ctx.fillRect(facing === 1 ? 1 : -9, -18, 8, 5);
  ctx.shadowBlur = 0;

  // arm + weapon (with recoil kick)
  ctx.save();
  ctx.rotate(-tilt);
  ctx.translate(0, -3); ctx.rotate(f.aim);
  if (f.meleeAnim > 0) {
    // punch: fist shoots forward
    const p = Math.sin((1 - f.meleeAnim / 0.25) * Math.PI);
    ctx.fillStyle = f.color; ctx.fillRect(4, -3, 10 + p * 18, 6);
    ctx.fillStyle = "#e2e8f0"; ctx.beginPath(); ctx.arc(16 + p * 18, 0, 6, 0, Math.PI * 2); ctx.fill();
    if (p > 0.5) { ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(14, 0, 30, -0.7, 0.7); ctx.stroke(); }
  } else {
    if (facing === -1) ctx.scale(1, -1);
    const k = -f.kick * 5;
    const w = WEAPONS[f.weapon] || WEAPONS.rifle;
    ctx.fillStyle = "#0f172a";
    const len = f.weapon === "sniper" ? 34 : f.weapon === "rocket" ? 30 : f.weapon === "shotgun" ? 24 : 24;
    const thick = f.weapon === "rocket" ? 10 : f.weapon === "minigun" ? 9 : 7;
    ctx.fillRect(4 + k, -thick / 2 - 1, len, thick);
    ctx.fillStyle = w.color; ctx.fillRect(10 + k, -2, len - 8, 3);
    if (f.weapon === "sniper") { ctx.fillStyle = "#475569"; ctx.fillRect(12 + k, -8, 10, 4); }
    if (f.weapon === "minigun") { ctx.fillStyle = "#475569"; for (let b = 0; b < 3; b++) ctx.fillRect(22 + k, -4 + b * 3, 10, 1.5); }
    ctx.fillStyle = f.color; ctx.fillRect(2 + k, -2, 7, 6); // hand
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.restore();

  // name, HP, reload ring, emote (not rotated)
  ctx.save(); ctx.translate(f.x, f.y);
  ctx.font = "800 11px system-ui"; ctx.textAlign = "center";
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.6)";
  const label = (f.away ? "💤 AFK · " : f.streak >= 3 ? "👑 " : "") + f.name;
  ctx.strokeText(label, 0, -40);
  ctx.fillStyle = f.streak >= 3 ? "#facc15" : f.id === state.myId ? "#7dd3fc" : "#fff";
  ctx.fillText(label, 0, -40);
  const bw = 38;
  ctx.fillStyle = "rgba(0,0,0,0.65)"; ctx.fillRect(-bw / 2, -35, bw, 5);
  ctx.fillStyle = f.hp > 60 ? "#22c55e" : f.hp > 30 ? "#facc15" : "#ef4444";
  ctx.fillRect(-bw / 2, -35, bw * clamp(f.hp / 100, 0, 1), 5);
  if (f.shield > 0) { ctx.fillStyle = "#38bdf8"; ctx.fillRect(-bw / 2, -38, bw * Math.min(1, f.shield / 75), 2.5); }
  if (f.reloadTimer > 0 && f.id === state.myId) {
    const w = WEAPONS[f.weapon];
    ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - f.reloadTimer / w.reload)); ctx.stroke();
  }
  if (f.emote) {
    const pop = Math.min(1, (2.2 - f.emoteT) * 6);
    ctx.translate(0, -62); ctx.scale(pop, pop);
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(-22, -14, 44, 26, 10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-5, 12); ctx.lineTo(0, 19); ctx.lineTo(5, 12); ctx.fill();
    ctx.fillStyle = "#0f172a"; ctx.font = "900 14px system-ui"; ctx.fillText(f.emote, 0, 5);
  }
  ctx.restore();
}

// Arrows at the screen edge pointing to enemies that are off-screen
function drawOffscreenIndicators(vw, vh) {
  const z = state.cam.zoom;
  for (const f of getAllFighters()) {
    if (f.id === state.myId || !f.alive) continue;
    const sx = vw / 2 + (f.x - state.cam.x) * z, sy = vh / 2 + (f.y - state.cam.y) * z;
    if (sx > 0 && sx < vw && sy > 0 && sy < vh) continue;
    const a = Math.atan2(sy - vh / 2, sx - vw / 2);
    const ex = clamp(sx, 26, vw - 26), ey = clamp(sy, 60, vh - 26);
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
    ctx.globalAlpha = 0.85; ctx.fillStyle = f.streak >= 3 ? "#facc15" : f.color;
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.fill();
    ctx.restore();
  }
}

function drawMinimap(vw, vh) {
  const touch = state.touchVisible;
  const mw = touch ? Math.min(120, vw * 0.15) : vw < 700 ? 116 : 164, mh = (mw / WORLD_W) * WORLD_H;
  const mx = touch ? (vw - mw) / 2 : vw - mw - 12, my = touch ? 6 : vh - mh - 14;
  const sx = mw / WORLD_W, sy = mh / WORLD_H;
  ctx.save(); ctx.translate(mx, my);
  ctx.fillStyle = "rgba(7, 11, 20, 0.78)"; ctx.strokeStyle = "rgba(56, 189, 248, 0.35)"; ctx.lineWidth = 1.5;
  ctx.fillRect(0, 0, mw, mh); ctx.strokeRect(0, 0, mw, mh);
  ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
  for (const w of WALLS) ctx.fillRect(w.x * sx, w.y * sy, w.w * sx, w.h * sy);
  ctx.fillStyle = "#facc15";
  for (const id in state.pickups) { const pk = state.pickups[id]; if (pk && pk.active) ctx.fillRect(pk.x * sx - 1.5, pk.y * sy - 1.5, 3, 3); }
  for (const f of getAllFighters()) {
    if (!f.alive) continue;
    ctx.fillStyle = f.id === state.myId ? "#22c55e" : f.streak >= 3 ? "#facc15" : f.color;
    ctx.beginPath(); ctx.arc(f.x * sx, f.y * sy, f.id === state.myId ? 3.5 : 2.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/* ============================================================================
   13. LOBBY BACKGROUND ANIMATION
   ============================================================================ */
(function lobbyAnim() {
  const c = ui.lobbyBg, lc = c.getContext("2d");
  const flyers = Array.from({ length: 7 }, (_, i) => ({ x: Math.random() * 1600, y: 100 + Math.random() * 600, v: rand(40, 110), col: COLORS[i % COLORS.length], ph: Math.random() * 6 }));
  const sparks = Array.from({ length: 90 }, () => ({ x: Math.random() * 1600, y: Math.random() * 900, v: rand(10, 50), s: rand(1, 2.4) }));
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (ui.lobby.classList.contains("hidden")) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const w = (c.width = innerWidth), h = (c.height = innerHeight);
    const g = lc.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#050816"); g.addColorStop(1, "#1a0b2e"); lc.fillStyle = g; lc.fillRect(0, 0, w, h);
    lc.strokeStyle = "rgba(56,189,248,0.07)";
    lc.beginPath();
    const off = (now * 0.02) % 60;
    for (let x = -60 + off; x < w; x += 60) { lc.moveTo(x, h * 0.6); lc.lineTo(w / 2 + (x - w / 2) * 3, h); }
    for (let y = h * 0.6; y < h; y += 24 + (y - h * 0.6) * 0.15) { lc.moveTo(0, y); lc.lineTo(w, y); }
    lc.stroke();
    for (const s of sparks) { s.y -= s.v * dt; if (s.y < 0) { s.y = h; s.x = Math.random() * w; } lc.fillStyle = "rgba(125,211,252,0.5)"; lc.fillRect(s.x % w, s.y, s.s, s.s); }
    for (const f of flyers) {
      f.x += f.v * dt; if (f.x > w + 40) { f.x = -40; f.y = 80 + Math.random() * (h * 0.55); }
      const y = f.y + Math.sin(now * 0.002 + f.ph) * 18;
      lc.save(); lc.translate(f.x, y); lc.globalAlpha = 0.55;
      lc.fillStyle = "#fde047"; lc.beginPath(); lc.moveTo(-12, 8); lc.lineTo(-6, 8); lc.lineTo(-9, 22 + Math.random() * 8); lc.fill();
      lc.fillStyle = f.col; lc.fillRect(-9, -8, 16, 16);
      lc.fillStyle = "#e2e8f0"; lc.beginPath(); lc.arc(0, -12, 7, 0, Math.PI * 2); lc.fill();
      lc.restore();
    }
  }
  requestAnimationFrame(frame);
})();

/* ============================================================================
   14. MASTER GAME LOOP
   ============================================================================ */
// Keyboard aim-assist: if an enemy is within ~20° of where you point (and visible), lock onto them
function aimAssist(m, ang) {
  let best = null, bestD = Infinity;
  for (const f of getAllFighters()) {
    if (f.id === m.id || !f.alive) continue;
    const d = Math.hypot(f.x - m.x, f.y - m.y);
    if (d > 800) continue;
    const a = Math.atan2(f.y - (m.y - 3), f.x - m.x);
    const off = Math.abs(angDiff(a, ang));
    if (off > 0.36) continue;
    if (lineHitsWall(m.x, m.y - 3, f.x, f.y)) continue;
    const score = off * 600 + d;
    if (score < bestD) { bestD = score; best = a; }
  }
  return best;
}

let lastTime = performance.now(), fpsEma = 1 / 60, slowFor = 0, lastSweep = 0;
function enableLowFx() {
  lowFx = true; maxParticles = 280;
  try { Object.defineProperty(ctx, "shadowBlur", { configurable: true, get: () => 0, set: () => {} }); } catch (_) {}
  showBanner("⚙️ LOW-POWER MODE: effects reduced for smoother play", 2200);
}
function tick(now) {
  requestAnimationFrame(tick);
  const rawDt = (now - lastTime) / 1000;
  const realDt = Math.min(rawDt, 0.05);
  lastTime = now;
  if (!state.running || !state.me) return;
  // Weak phone? If we average under ~35 fps for 3 s, switch off glow effects and cut particles
  fpsEma = fpsEma * 0.97 + rawDt * 0.03;
  if (!lowFx && fpsEma > 0.0285 && rawDt < 1) { slowFor += rawDt; if (slowFor > 3) enableLowFx(); } else slowFor = 0;
  // Remove players whose heartbeat stopped (app killed / lost signal) even if nobody else is sending updates
  if (state.mode === "online" && now - lastSweep > 2000) {
    lastSweep = now;
    for (const id of Object.keys(state.remotes)) {
      const r = state.remotes[id];
      if (r.lastHeard && now - r.lastHeard > STALE_MS + 5000) { addFeed(`${r.name} lost connection`, "#94a3b8"); delete state.remotes[id]; }
    }
  }

  if (state.slowmo > 0) { state.slowmo -= realDt; state.timeScale = 0.3; } else state.timeScale = 1;
  const dt = realDt * state.timeScale;
  const m = state.me;
  pollGamepad();
  const pad = input.pad;

  // Aim
  const ak = input.aimKeys;
  const kx = (ak.arrowright ? 1 : 0) - (ak.arrowleft ? 1 : 0), ky = (ak.arrowdown ? 1 : 0) - (ak.arrowup ? 1 : 0);
  if (kx || ky) {
    // arrows pick one of 8 directions; aim swings there quickly, then aim-assist fine-tunes onto enemies
    const target = Math.atan2(ky, kx);
    m.kbBase = m.kbBase === undefined ? m.aim : m.kbBase;
    m.kbBase += angDiff(target, m.kbBase) * Math.min(1, realDt * 16);
    const lock = aimAssist(m, m.kbBase);
    m.aim += angDiff(lock ?? m.kbBase, m.aim) * Math.min(1, realDt * (lock !== null ? 14 : 30));
  } else if (input.kbAim && input.keyFire) {
    const lock = aimAssist(m, m.aim);
    if (lock !== null) m.aim += angDiff(lock, m.aim) * Math.min(1, realDt * 12);
  } else if (input.kbAim) {
    m.kbBase = m.aim; // hold last direction
  } else if (input.usingMouse) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const wx = state.cam.x + (input.mouseX - vw / 2) / state.cam.zoom;
    const wy = state.cam.y + (input.mouseY - vh / 2) / state.cam.zoom;
    m.aim = Math.atan2(wy - (m.y - 3), wx - m.x);
  } else if (pad && pad.aim !== null) m.aim = pad.aim;
  else if (input.rightActive) m.aim = input.aimAngle;
  else if (Math.abs(m.vx) > 30 && !input.rightActive && !input.kbAim) m.aim = Math.cos(m.aim) * m.vx < 0 ? Math.PI - m.aim : m.aim; // face movement

  const moveDir = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0) + input.moveX + (pad ? pad.move : 0), -1, 1);
  const thrust = input.up || input.stickJet || input.btnJet || !!(pad && pad.jet);
  updateFighterPhysics(m, dt, moveDir, thrust, input.down || !!(pad && pad.down));
  sfx.jet(m.alive && m.thrust, m.overdrive > 0);
  if (m.alive && !state.matchOver && (input.fire || input.keyFire || input.rightFire || (pad && pad.fire))) fireWeapon(m, true);

  // footsteps & heartbeat
  if (m.alive && m.grounded && Math.abs(m.vx) > 80) { state.stepTimer -= dt; if (state.stepTimer <= 0) { sfx.step_(); state.stepTimer = 0.26; } }
  if (m.alive && m.hp < 30) { state.heartTimer -= realDt; if (state.heartTimer <= 0) { sfx.heartbeat(); state.heartTimer = 0.9; } }

  // Remote players: smooth interpolation toward network targets
  for (const id in state.remotes) {
    const r = state.remotes[id];
    tickTimers(r, dt);
    r.x += (r.tx - r.x) * Math.min(1, dt * 15);
    r.y += (r.ty - r.y) * Math.min(1, dt * 15);
    r.aim += angDiff(r.tAim, r.aim) * Math.min(1, dt * 16);
    r.grounded = Math.abs(r.vy) < 5;
    if (r.grounded && Math.abs(r.vx) > 40) r.walkPhase += dt * Math.abs(r.vx) * 0.045;
    if (r.alive && r.thrust && Math.random() < 0.6) {
      state.particles.push({ x: r.x + (Math.cos(r.aim) >= 0 ? -10 : 10), y: r.y + 14, vx: rand(-30, 30), vy: rand(160, 280), life: 0.3, maxLife: 0.3, color: r.overdrive ? "#c084fc" : "#fb923c", size: rand(2.5, 4.5), grav: 0 });
    }
  }
  for (const b of state.bots) updateBotAI(b, dt);
  updateProjectiles(dt);
  updatePickups();
  updateEffects(dt);
  pushMyPlayerState(false);

  // Camera: aim-lead like Mini Militia, sniper zooms out, clamp so we never see outside the world
  const sniper = m.weapon === "sniper" && m.alive;
  const targetZoom = state.cam.baseZoom * (sniper ? 0.8 : 1) * (state.slowmo > 0 ? 1.15 : 1);
  state.cam.zoom += (targetZoom - state.cam.zoom) * Math.min(1, realDt * 4);
  const lead = sniper ? 220 : 95;
  const halfW = window.innerWidth / 2 / state.cam.zoom, halfH = window.innerHeight / 2 / state.cam.zoom;
  const tcx = WORLD_W > halfW * 2 ? clamp(m.x + Math.cos(m.aim) * lead, halfW, WORLD_W - halfW) : WORLD_W / 2;
  const tcy = WORLD_H > halfH * 2 ? clamp(m.y + Math.sin(m.aim) * lead * 0.7, halfH, WORLD_H - halfH) : WORLD_H / 2;
  state.cam.x += (tcx - state.cam.x) * Math.min(1, realDt * 7);
  state.cam.y += (tcy - state.cam.y) * Math.min(1, realDt * 7);

  updateHUD();
  render(now);
}
requestAnimationFrame(tick);

// Expose a tiny debug handle (handy for testing from the browser console)
window.SKYRIOT = { state, settings, startMatch, leaveMatch, get lowFx() { return lowFx; } };
