"use strict";
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
// Folder penyimpanan. Di Render, arahkan DATA_DIR ke Persistent Disk agar save tidak hilang.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "save.json");

const PLOT_COUNT = 16;
const MAX_PLAYERS = 12;
const WORLD_LIMIT = 17;

const CROPS = {
  wheat:     { name: "Gandum",         emoji: "🌾", cost: 5,  reward: 14,  growMs: 45000 },
  carrot:    { name: "Wortel",         emoji: "🥕", cost: 8,  reward: 22,  growMs: 65000 },
  potato:    { name: "Kentang",        emoji: "🥔", cost: 10, reward: 28,  growMs: 75000 },
  sunflower: { name: "Bunga Matahari", emoji: "🌻", cost: 12, reward: 36,  growMs: 85000 },
  tomato:    { name: "Tomat",          emoji: "🍅", cost: 15, reward: 46,  growMs: 100000 },
  corn:      { name: "Jagung",         emoji: "🌽", cost: 20, reward: 62,  growMs: 120000 },
  strawberry:{ name: "Stroberi",       emoji: "🍓", cost: 28, reward: 90,  growMs: 150000 },
  pumpkin:   { name: "Labu",           emoji: "🎃", cost: 40, reward: 140, growMs: 190000 }
};

app.use(express.json({ limit: "32kb" }));
app.get("/health", (_, res) => res.json({ ok: true, players: online.size }));

/* ---------- Penyimpanan permanen (file JSON) ---------- */
let db = { profiles: {}, rooms: {}, users: {}, sessions: {} };
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    const loaded = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    db.profiles = loaded.profiles || {};
    db.rooms = loaded.rooms || {};
    db.users = loaded.users || {};
    db.sessions = loaded.sessions || {};
  }
} catch (err) {
  console.error("Gagal membaca save:", err.message);
}
const COOKIE_NAME = "farm_session";
const hashToken = token => crypto.createHash("sha256").update(token).digest("hex");
function cookieValue(header, key) {
  const item = (header || "").split(";").map(v => v.trim()).find(v => v.startsWith(key + "="));
  return item ? decodeURIComponent(item.slice(key.length + 1)) : "";
}
function accountFromCookie(header) {
  const token = cookieValue(header, COOKIE_NAME);
  if (!token) return null;
  const session = db.sessions[hashToken(token)];
  if (!session || session.expiresAt < Date.now()) return null;
  const user = db.users[session.userId];
  return user ? { id: session.userId, profileId: user.profileId, name: user.name, email: user.email } : null;
}
function requireAccount(req, res, next) {
  const account = accountFromCookie(req.headers.cookie);
  if (!account) return res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
  req.account = account; next();
}
function setSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[hashToken(token)] = { userId, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 };
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}`);
  markDirty();
}
function passwordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}
app.post("/api/register", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const name = cleanStr(req.body?.name, 16);
  if (!/^.{2,16}$/.test(name)) return res.status(400).json({ error: "Nama petani harus 2–16 karakter." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return res.status(400).json({ error: "Format email tidak valid." });
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: "Password harus 8–128 karakter." });
  if (Object.values(db.users).some(u => u.email === email)) return res.status(409).json({ error: "Email sudah terdaftar. Silakan masuk." });
  const id = crypto.randomUUID(); const salt = crypto.randomBytes(16).toString("hex");
  db.users[id] = { email, name, profileId: crypto.randomUUID(), salt, passwordHash: passwordHash(password, salt), createdAt: Date.now() };
  setSession(res, id); flush(); res.status(201).json({ ok: true, user: { name, email } });
});
app.post("/api/login", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const entry = Object.entries(db.users).find(([, u]) => u.email === email);
  if (!entry) return res.status(401).json({ error: "Email atau password salah." });
  const [id, user] = entry; const actual = Buffer.from(passwordHash(password, user.salt), "hex");
  const expected = Buffer.from(user.passwordHash, "hex");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return res.status(401).json({ error: "Email atau password salah." });
  setSession(res, id); flush(); res.json({ ok: true, user: { name: user.name, email: user.email } });
});
app.get("/api/me", requireAccount, (req, res) => res.json({ user: { name: req.account.name, email: req.account.email } }));
app.post("/api/logout", (req, res) => {
  const token = cookieValue(req.headers.cookie, COOKIE_NAME);
  if (token) delete db.sessions[hashToken(token)];
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
  markDirty(); flush(); res.json({ ok: true });
});
app.get("/game.html", requireAccount, (req, res) => res.sendFile(path.join(__dirname, "views", "game-app.html")));
app.use(express.static(path.join(__dirname, "public")));
let dirty = false;
const markDirty = () => { dirty = true; };
function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    const tmp = DB_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    dirty = true;
    console.error("Gagal menyimpan:", err.message);
  }
}
setInterval(flush, 5000);
function shutdown() {
  for (const o of online.values()) { o.profile.x = o.x; o.profile.z = o.z; }
  dirty = true; flush(); process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

/* ---------- Helper ---------- */
const online = new Map(); // socket.id -> { socketId, pid, tabId, room, x, z, profile }
const COLORS = ["#e76f51", "#457b9d", "#9b5de5", "#2a9d8f", "#f4a261", "#e63946"];
const clampNum = (v, lo, hi, def = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);
const cleanStr = (s, max) => (typeof s === "string" ? s.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "");
const cleanId = s => (typeof s === "string" && /^[A-Za-z0-9-]{8,64}$/.test(s) ? s : null);
const cleanRoom = s => (typeof s === "string" && /^[A-Za-z0-9]{4,8}$/.test(s.trim()) ? s.trim().toUpperCase() : null);
const cleanColor = (s, def) => (typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s) ? s : def);
const levelOf = p => 1 + Math.floor((p.harvested || 0) / 5);

function makePlots() {
  return Array.from({ length: PLOT_COUNT }, (_, id) => ({ id, crop: null, stage: 0, watered: false, plantedAt: 0 }));
}
function genRoomCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code;
  do { code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(""); }
  while (db.rooms[code]);
  return code;
}
function cleanCard(c, base) {
  c = c && typeof c === "object" ? c : {};
  return {
    title: cleanStr(c.title, 24) || base.title,
    farm: cleanStr(c.farm, 28) || base.farm,
    motto: cleanStr(c.motto, 60) || base.motto,
    favorite: CROPS[c.favorite] ? c.favorite : base.favorite
  };
}
function newProfile(name, backup) {
  const nm = cleanStr(name, 16) || "Petani";
  const p = {
    name: nm,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    money: 80,
    seeds: { wheat: 3, carrot: 1 },
    harvested: 0,
    card: { title: "Petani Pemula", farm: "Kebun " + nm, motto: "Rajin menanam, pangkal kaya!", favorite: "wheat" },
    x: null, z: null, lastRoom: null, createdAt: Date.now()
  };
  // Cadangan dari browser (dipakai hanya jika server tidak punya save pemain ini, misal setelah server di-reset)
  if (backup && typeof backup === "object") {
    p.money = clampNum(backup.money, 0, 1000000, p.money);
    p.harvested = clampNum(backup.harvested, 0, 100000, 0) | 0;
    if (backup.seeds && typeof backup.seeds === "object") {
      p.seeds = {};
      for (const k of Object.keys(CROPS)) { const n = clampNum(backup.seeds[k], 0, 999, 0) | 0; if (n) p.seeds[k] = n; }
    }
    p.color = cleanColor(backup.color, p.color);
    p.card = cleanCard(backup.card, p.card);
    p.name = cleanStr(backup.name, 16) || p.name;
  }
  return p;
}
const roomPlayers = code => Array.from(online.values()).filter(o => o.room === code);
const publicPlayer = o => ({
  id: o.socketId, name: o.profile.name, x: o.x, z: o.z, color: o.profile.color,
  level: levelOf(o.profile), harvested: o.profile.harvested, card: o.profile.card
});
const privateProfile = o => {
  const p = o.profile;
  return { name: p.name, color: p.color, money: p.money, seeds: p.seeds, harvested: p.harvested, level: levelOf(p), card: p.card };
};
function stateFor(o, players) {
  return { players, plots: db.rooms[o.room].plots, me: privateProfile(o), now: Date.now() };
}
function sendState(code) {
  const list = roomPlayers(code);
  if (!list.length) return;
  const players = list.map(publicPlayer);
  for (const o of list) io.to(o.socketId).emit("worldState", stateFor(o, players));
}
function calcStage(plot) {
  const c = CROPS[plot.crop];
  const need = c.growMs * (plot.watered ? 1 : 1.8);
  const r = (Date.now() - plot.plantedAt) / need;
  return r >= 1 ? 3 : r >= 0.5 ? 2 : 1;
}
function updateGrowth(code) {
  let changed = false;
  for (const plot of db.rooms[code].plots) {
    if (!plot.crop || plot.stage >= 3) continue;
    const s = calcStage(plot);
    if (s !== plot.stage) { plot.stage = s; changed = true; markDirty(); }
  }
  return changed;
}
function removePlayer(o) {
  if (!online.delete(o.socketId)) return;
  o.profile.x = o.x; o.profile.z = o.z;
  markDirty();
  const s = io.sockets.sockets.get(o.socketId);
  if (s) s.leave(o.room);
  sendState(o.room);
  flush();
}

/* ---------- Socket ---------- */
io.on("connection", socket => {
  const me = () => online.get(socket.id);
  const fail = (code, message) => socket.emit("joinError", { code, message });

  socket.on("join", d => {
    if (online.has(socket.id)) return;
    d = d && typeof d === "object" ? d : {};
    const account = accountFromCookie(socket.handshake.headers.cookie);
    if (!account) return fail("auth", "Sesi login tidak ditemukan. Silakan masuk kembali.");
    const pid = account.profileId, tabId = cleanId(d.tabId);
    if (!pid) return fail("bad", "ID akun tidak valid. Silakan masuk kembali.");

    for (const other of online.values()) {
      if (other.pid !== pid) continue;
      if (other.tabId && other.tabId === tabId) {
        removePlayer(other);
        const old = io.sockets.sockets.get(other.socketId);
        if (old) old.disconnect(true);
      } else {
        return fail("pid_busy", "Profil ini sedang dipakai di tab/perangkat lain.");
      }
    }

    let code = cleanRoom(d.room);
    if (d.create && !code) {
      code = genRoomCode();
      db.rooms[code] = { plots: makePlots(), createdAt: Date.now() };
    } else if (!code) {
      return fail("no_room", "Masukkan kode dunia.");
    } else if (!db.rooms[code]) {
      if (d.resume) db.rooms[code] = { plots: makePlots(), createdAt: Date.now() }; // pulihkan dunia lama
      else return fail("not_found", `Dunia "${code}" tidak ditemukan. Periksa kodenya.`);
    }
    if (roomPlayers(code).length >= MAX_PLAYERS) return fail("full", "Dunia ini sudah penuh (maks. " + MAX_PLAYERS + " pemain).");

    let profile = db.profiles[pid];
    if (!profile) profile = db.profiles[pid] = newProfile(account.name, null);
    profile.name = account.name;
    profile.lastRoom = code;

    const o = {
      socketId: socket.id, pid, tabId, room: code, profile,
      x: clampNum(profile.x ?? Math.random() * 4 - 2, -WORLD_LIMIT, WORLD_LIMIT),
      z: clampNum(profile.z ?? 7 + Math.random() * 2, -WORLD_LIMIT, WORLD_LIMIT)
    };
    online.set(socket.id, o);
    socket.join(code);
    updateGrowth(code);
    markDirty();

    const players = roomPlayers(code).map(publicPlayer);
    socket.emit("welcome", { id: socket.id, room: code, crops: CROPS, spawn: { x: o.x, z: o.z }, state: stateFor(o, players) });
    socket.emit("notice", `Selamat datang, ${profile.name}!`);
    sendState(code);
  });

  socket.on("move", pos => {
    const o = me();
    if (!o || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    o.x = clampNum(pos.x, -WORLD_LIMIT, WORLD_LIMIT);
    o.z = clampNum(pos.z, -WORLD_LIMIT, WORLD_LIMIT);
    socket.to(o.room).emit("playerMoved", { id: socket.id, x: o.x, z: o.z });
  });

  socket.on("buySeed", crop => {
    const o = me(); if (!o) return;
    const c = CROPS[crop], p = o.profile;
    if (!c) return;
    if (p.money < c.cost) return socket.emit("notice", "Uang tidak cukup.");
    if ((p.seeds[crop] || 0) >= 99) return socket.emit("notice", "Stok benih maksimal 99.");
    p.money -= c.cost;
    p.seeds[crop] = (p.seeds[crop] || 0) + 1;
    markDirty();
    socket.emit("notice", `Membeli 1 benih ${c.name} (-$${c.cost}).`);
    sendState(o.room);
  });

  const getPlot = (o, id) => {
    const n = Number(id);
    return Number.isInteger(n) ? db.rooms[o.room].plots[n] : null;
  };

  socket.on("plant", ({ plotId, crop } = {}) => {
    const o = me(); if (!o) return;
    const plot = getPlot(o, plotId), c = CROPS[crop], p = o.profile;
    if (!plot || !c) return;
    if (plot.crop) return socket.emit("notice", "Petak ini sudah ditanami.");
    if ((p.seeds[crop] || 0) < 1) return socket.emit("notice", `Benih ${c.name} habis. Beli dulu di toko benih.`);
    p.seeds[crop]--;
    if (!p.seeds[crop]) delete p.seeds[crop];
    Object.assign(plot, { crop, stage: 1, watered: false, plantedAt: Date.now() });
    markDirty();
    socket.emit("notice", `${c.emoji} ${c.name} berhasil ditanam.`);
    sendState(o.room);
  });

  socket.on("water", ({ plotId } = {}) => {
    const o = me(); if (!o) return;
    const plot = getPlot(o, plotId);
    if (!plot) return;
    if (!plot.crop) return socket.emit("notice", "Petak ini masih kosong.");
    if (plot.watered) return socket.emit("notice", "Tanaman sudah disiram.");
    plot.watered = true;
    updateGrowth(o.room);
    markDirty();
    socket.emit("notice", "💧 Tanaman berhasil disiram. Tumbuh lebih cepat!");
    sendState(o.room);
  });

  socket.on("harvest", ({ plotId } = {}) => {
    const o = me(); if (!o) return;
    const plot = getPlot(o, plotId), p = o.profile;
    if (!plot) return;
    if (!plot.crop) return socket.emit("notice", "Petak ini masih kosong.");
    if (plot.stage < 3) return socket.emit("notice", "Tanaman belum siap dipanen.");
    const c = CROPS[plot.crop];
    const before = levelOf(p);
    const gain = Math.round(c.reward * (1 + 0.05 * (before - 1)));
    p.money += gain;
    p.harvested = (p.harvested || 0) + 1;
    Object.assign(plot, { crop: null, stage: 0, watered: false, plantedAt: 0 });
    markDirty();
    socket.emit("notice", `🧺 Panen ${c.name}! Kamu mendapat $${gain}.`);
    if (levelOf(p) > before) socket.emit("notice", `🎉 Naik ke level ${levelOf(p)}! Bonus panen bertambah.`);
    sendState(o.room);
  });

  socket.on("saveCard", data => {
    const o = me(); if (!o || !data || typeof data !== "object") return;
    const p = o.profile;
    p.name = cleanStr(data.name, 16) || p.name;
    p.color = cleanColor(data.color, p.color);
    p.card = cleanCard(data, p.card);
    markDirty(); flush();
    socket.emit("notice", "🪪 Kartu nama tersimpan.");
    sendState(o.room);
  });

  socket.on("save", () => {
    const o = me(); if (!o) return;
    o.profile.x = o.x; o.profile.z = o.z;
    markDirty(); flush();
    socket.emit("saved", { at: Date.now() });
  });

  socket.on("leaveRoom", ack => {
    const o = me();
    if (o) removePlayer(o);
    if (typeof ack === "function") ack();
  });

  socket.on("disconnect", () => { const o = me(); if (o) removePlayer(o); });
});

// Pertumbuhan tanaman dihitung di server supaya semua pemain melihat kondisi yang sama.
setInterval(() => {
  const rooms = new Set(Array.from(online.values()).map(o => o.room));
  for (const code of rooms) if (updateGrowth(code)) sendState(code);
}, 3000);

server.listen(PORT, () => console.log(`Farm Simulator berjalan di port ${PORT} (save: ${DB_FILE})`));
