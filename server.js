import http from "node:http";
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const publicRoot = join(projectRoot, "public");
const libraryRoot = resolve(process.env.LIBRARY_PATH || join(projectRoot, "library"));
const romRoot = join(libraryRoot, "roms");
const coverRoot = join(libraryRoot, "covers");
const dataRoot = resolve(process.env.DATA_PATH || join(projectRoot, "data"));
const usersPath = join(dataRoot, "users.json");
const settingsPath = join(dataRoot, "settings.json");
const secretPath = join(dataRoot, "session-secret");
const savesRoot = join(dataRoot, "saves");
const statesRoot = join(dataRoot, "states");
const logsRoot = join(dataRoot, "logs");
const logPath = join(logsRoot, "app.log");
const port = Number(process.env.PORT || 8080);
const sessionCookie = "arcade_session";
const sessionMaxAge = 60 * 60 * 24 * 30;

mkdirSync(savesRoot, { recursive: true });
mkdirSync(statesRoot, { recursive: true });
mkdirSync(logsRoot, { recursive: true });
if (!existsSync(usersPath)) writeFileSync(usersPath, JSON.stringify({ users: [] }, null, 2));
if (!existsSync(secretPath)) writeFileSync(secretPath, randomBytes(48).toString("base64url"));
const sessionSecret = readFileSync(secretPath, "utf8").trim();
const logEntries = [];
loadLogHistory();
let usersDb = loadUsers();
migrateUsers();
let siteSettings = loadSettings();
const authAttempts = new Map();

function loadLogHistory() {
  if (!existsSync(logPath)) return;
  try {
    const lines = readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean).slice(-1000);
    for (const line of lines) {
      try { logEntries.push(JSON.parse(line)); } catch { /* Ignore old malformed lines. */ }
    }
  } catch (error) {
    console.error("日志文件读取失败：", error.message);
  }
}

function rotateLogIfNeeded() {
  if (!existsSync(logPath) || statSync(logPath).size < 5 * 1024 * 1024) return;
  const previous = `${logPath}.1`;
  if (existsSync(previous)) unlinkSync(previous);
  renameSync(logPath, previous);
}

function logEvent(level, category, message, details = {}) {
  const entry = {
    id: `${Date.now()}-${randomBytes(4).toString("hex")}`,
    timestamp: new Date().toISOString(),
    level: ["info", "warn", "error"].includes(level) ? level : "info",
    category: String(category || "system").slice(0, 40),
    message: String(message || "").slice(0, 500),
    details: details && typeof details === "object" ? details : {}
  };
  logEntries.push(entry);
  if (logEntries.length > 1000) logEntries.splice(0, logEntries.length - 1000);
  try {
    rotateLogIfNeeded();
    appendFileSync(logPath, `${JSON.stringify(entry)}\n`);
  } catch (error) {
    console.error("日志写入失败：", error.message);
  }
  const suffix = Object.keys(entry.details).length ? ` ${JSON.stringify(entry.details)}` : "";
  const output = `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.category}] ${entry.message}${suffix}`;
  if (entry.level === "error") console.error(output);
  else if (entry.level === "warn") console.warn(output);
  else console.log(output);
  return entry;
}

const ROM_PLATFORMS = {
  ".nes": "nes", ".fds": "nes", ".unf": "nes", ".unif": "nes",
  ".sfc": "snes", ".smc": "snes", ".fig": "snes",
  ".n64": "n64", ".z64": "n64", ".v64": "n64",
  ".gb": "gb", ".gbc": "gb", ".gba": "gba", ".nds": "nds",
  ".md": "segaMD", ".gen": "segaMD", ".smd": "segaMD",
  ".sms": "segaMS", ".gg": "segaGG", ".32x": "sega32x",
  ".cue": "psx", ".chd": "psx", ".pbp": "psx",
  ".iso": "psp", ".cso": "psp",
  ".zip": "arcade", ".a26": "atari2600", ".a78": "atari7800",
  ".pce": "pce", ".ngp": "ngp", ".ngc": "ngp", ".ws": "ws", ".wsc": "ws",
  ".col": "coleco", ".d64": "vice_x64sc"
};

const PLATFORM_LABELS = {
  nes: "红白机", snes: "超级任天堂", n64: "Nintendo 64", gb: "Game Boy",
  gba: "GBA", nds: "Nintendo DS", segaMD: "世嘉 MD", segaMS: "世嘉 SMS",
  segaGG: "Game Gear", sega32x: "Sega 32X", psx: "PlayStation", psp: "PSP",
  arcade: "街机", atari2600: "Atari 2600", atari7800: "Atari 7800",
  pce: "PC Engine", ngp: "Neo Geo Pocket", ws: "WonderSwan",
  coleco: "ColecoVision", vice_x64sc: "Commodore 64"
};

const COVER_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".svg", ".avif"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".zip": "application/zip", ".nes": "application/octet-stream",
  ".sfc": "application/octet-stream", ".smc": "application/octet-stream",
  ".gba": "application/octet-stream", ".gb": "application/octet-stream",
  ".gbc": "application/octet-stream", ".nds": "application/octet-stream",
  ".chd": "application/octet-stream", ".iso": "application/octet-stream"
};

function loadUsers() {
  try {
    const parsed = JSON.parse(readFileSync(usersPath, "utf8").replace(/^\uFEFF/, ""));
    return { users: Array.isArray(parsed.users) ? parsed.users : [] };
  } catch (error) {
    logEvent("error", "storage", "账号数据库读取失败", { error: error.message });
    return { users: [] };
  }
}

function atomicWrite(path, contents) {
  mkdirSync(resolve(path, ".."), { recursive: true });
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, contents);
  renameSync(temporary, path);
}

function saveUsers() {
  atomicWrite(usersPath, JSON.stringify(usersDb, null, 2));
}

function migrateUsers() {
  let changed = false;
  let adminFound = false;
  for (const user of usersDb.users) {
    const role = user.role === "admin" && !adminFound ? "admin" : "player";
    if (user.role !== role) { user.role = role; changed = true; }
    if (role === "admin") adminFound = true;
    if (typeof user.disabled !== "boolean") { user.disabled = false; changed = true; }
  }
  if (usersDb.users.length && !adminFound) {
    usersDb.users[0].role = "admin";
    changed = true;
    logEvent("info", "account", "现有账号已升级为管理员", { username: usersDb.users[0].username });
  }
  if (changed) saveUsers();
}

function defaultSettings() {
  const metadata = readMetadata();
  return {
    brandName: process.env.BRAND_NAME || metadata.site.brandName || "时光游戏厅",
    tagline: metadata.site.tagline || "把旧日快乐装进浏览器",
    emulatorDataPath: process.env.EJS_DATA_PATH || "https://cdn.emulatorjs.org/stable/data/",
    isolation: process.env.ENABLE_CROSS_ORIGIN_ISOLATION === "true",
    maxUsers: Math.max(1, Number(process.env.MAX_USERS || 100) || 100),
    allowLocalRoms: true
  };
}

function normalizeSettings(input = {}) {
  const defaults = defaultSettings();
  const maxUsers = Math.min(10000, Math.max(1, Number(input.maxUsers ?? defaults.maxUsers) || defaults.maxUsers));
  const emulatorDataPath = String(input.emulatorDataPath ?? defaults.emulatorDataPath).trim();
  return {
    brandName: String(input.brandName ?? defaults.brandName).trim().slice(0, 40) || defaults.brandName,
    tagline: String(input.tagline ?? defaults.tagline).trim().slice(0, 120) || defaults.tagline,
    emulatorDataPath: emulatorDataPath.slice(0, 500) || defaults.emulatorDataPath,
    isolation: typeof input.isolation === "boolean" ? input.isolation : defaults.isolation,
    maxUsers,
    allowLocalRoms: typeof input.allowLocalRoms === "boolean" ? input.allowLocalRoms : defaults.allowLocalRoms
  };
}

function loadSettings() {
  if (!existsSync(settingsPath)) return normalizeSettings();
  try {
    return normalizeSettings(JSON.parse(readFileSync(settingsPath, "utf8").replace(/^\uFEFF/, "")));
  } catch (error) {
    logEvent("error", "storage", "网站设置读取失败", { error: error.message });
    return normalizeSettings();
  }
}

function saveSettings() {
  atomicWrite(settingsPath, JSON.stringify(siteSettings, null, 2));
}

function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return result;
}

function encodeToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", sessionSecret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

function decodeToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, signature] = token.split(".");
  const expected = createHmac("sha256", sessionSecret).update(body).digest();
  let received;
  try { received = Buffer.from(signature, "base64url"); } catch { return null; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

function getCurrentUser(req) {
  const payload = decodeToken(parseCookies(req)[sessionCookie]);
  if (!payload) return null;
  const user = usersDb.users.find(item => item.id === payload.uid);
  if (!user || user.disabled || (payload.version || 1) !== (user.sessionVersion || 1)) return null;
  return user;
}

function publicUser(user) {
  return user ? { id: user.id, username: user.username, role: user.role || "player", createdAt: user.createdAt } : null;
}

function isAdmin(user) {
  return user?.role === "admin";
}

function sessionHeader(req, user, clear = false) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const secure = forwardedProto === "https" || Boolean(req.socket.encrypted);
  const value = clear ? "" : encodeToken({
    uid: user.id,
    version: user.sessionVersion || 1,
    exp: Math.floor(Date.now() / 1000) + sessionMaxAge
  });
  return `${sessionCookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : sessionMaxAge}${secure ? "; Secure" : ""}`;
}

function requestOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const expectedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    return new URL(origin).host === expectedHost;
  } catch { return false; }
}

function clientAddress(req) {
  return String(req.headers["x-real-ip"] || req.socket.remoteAddress || "unknown");
}

function authRateLimited(req) {
  const key = clientAddress(req);
  const now = Date.now();
  const entry = authAttempts.get(key) || { count: 0, resetAt: now + 10 * 60_000 };
  if (entry.resetAt < now) { entry.count = 0; entry.resetAt = now + 10 * 60_000; }
  entry.count += 1;
  authAttempts.set(key, entry);
  return entry.count > 20;
}

function hashPassword(password, salt = randomBytes(16)) {
  const saltBuffer = Buffer.isBuffer(salt) ? salt : Buffer.from(salt, "base64");
  return { salt: saltBuffer.toString("base64"), hash: scryptSync(password, saltBuffer, 64).toString("base64") };
}

function passwordMatches(password, user) {
  const calculated = scryptSync(password, Buffer.from(user.passwordSalt, "base64"), 64);
  const stored = Buffer.from(user.passwordHash, "base64");
  return calculated.length === stored.length && timingSafeEqual(calculated, stored);
}

function readBody(req, limit) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("请求内容过大"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const body = await readBody(req, 64 * 1024);
  try { return JSON.parse(body.toString("utf8")); }
  catch { throw Object.assign(new Error("请求格式不正确"), { statusCode: 400 }); }
}

function validUsername(username) {
  return typeof username === "string" && /^[\p{L}\p{N}_-]{3,24}$/u.test(username.trim());
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

function createAccount(username, password, role = "player") {
  const passwordData = hashPassword(password);
  return {
    id: randomUUID(), username, usernameKey: username.toLocaleLowerCase("zh-CN"), role,
    passwordSalt: passwordData.salt, passwordHash: passwordData.hash,
    disabled: false, sessionVersion: 1, createdAt: new Date().toISOString()
  };
}

function gameExists(gameId) {
  return loadCatalog().games.some(game => game.id === gameId);
}

function saveFilePath(userId, gameId) {
  const name = createHash("sha256").update(gameId).digest("hex");
  return join(savesRoot, userId, `${name}.sav`);
}

function stateFilePath(userId, gameId, slot) {
  const name = createHash("sha256").update(gameId).digest("hex");
  return join(statesRoot, userId, `${name}.${slot}.state`);
}

function compactStateSlots(userId, gameId) {
  const directory = join(statesRoot, userId);
  if (!existsSync(directory)) return [];
  const prefix = `${createHash("sha256").update(gameId).digest("hex")}.`;
  const candidates = readdirSync(directory).filter(file => {
    if (!file.startsWith(prefix) || !file.endsWith(".state")) return false;
    const slot = file.slice(prefix.length, -".state".length);
    return slot === "manual" || /^[1-9]\d*$/.test(slot);
  });

  const selected = new Map();
  for (const file of candidates) {
    const rawSlot = file.slice(prefix.length, -".state".length);
    const slot = rawSlot === "manual" ? "1" : rawSlot;
    if (!selected.has(slot) || rawSlot !== "manual") selected.set(slot, file);
  }
  const ordered = [...selected.entries()].sort((a, b) => BigInt(a[0]) < BigInt(b[0]) ? -1 : 1);
  const temporaryFiles = [];
  const selectedFiles = new Set(ordered.map(([, file]) => file));

  for (const file of candidates) {
    const source = join(directory, file);
    if (!selectedFiles.has(file)) unlinkSync(source);
  }
  for (const [, file] of ordered) {
    const source = join(directory, file);
    const temporary = join(directory, `${prefix}renumber-${randomUUID()}.tmp`);
    renameSync(source, temporary);
    temporaryFiles.push(temporary);
  }
  temporaryFiles.forEach((temporary, index) => renameSync(temporary, stateFilePath(userId, gameId, String(index + 1))));
  return temporaryFiles.map((_, index) => String(index + 1));
}

function userSaveList(userId) {
  return loadCatalog().games.flatMap(game => {
    const path = saveFilePath(userId, game.id);
    if (!existsSync(path)) return [];
    const stat = statSync(path);
    return [{ gameId: game.id, title: game.title, platformLabel: game.platformLabel, size: stat.size, updatedAt: stat.mtime.toISOString() }];
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function json(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

function safeJoin(root, requestPath) {
  let decoded;
  try { decoded = decodeURIComponent(requestPath); } catch { return null; }
  const target = resolve(root, `.${sep}${normalize(decoded).replace(/^([/\\])+/, "")}`);
  return target === root || target.startsWith(`${root}${sep}`) ? target : null;
}

function walkFiles(root, current = root) {
  if (!existsSync(current)) return [];
  const files = [];
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = join(current, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(root, fullPath));
    else files.push(relative(root, fullPath).split(sep).join("/"));
  }
  return files;
}

function slugify(input) {
  return input.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-").replace(/^-|-$/g, "") || "game";
}

function titleFromFile(file) {
  const name = file.split("/").pop().replace(/\.[^.]+$/, "");
  return name.replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
}

function withoutExtension(file) {
  const extension = extname(file);
  return extension ? file.slice(0, -extension.length) : file;
}

function createCoverIndex() {
  const files = walkFiles(coverRoot).filter(file => COVER_EXTENSIONS.has(extname(file).toLowerCase()));
  const byRelativeStem = new Map();
  const byFileStem = new Map();

  for (const file of files) {
    const relativeStem = withoutExtension(file).toLocaleLowerCase("zh-CN");
    byRelativeStem.set(relativeStem, file);
    const fileStem = relativeStem.split("/").pop();
    const matches = byFileStem.get(fileStem) || [];
    matches.push(file);
    byFileStem.set(fileStem, matches);
  }
  return { byRelativeStem, byFileStem };
}

function findAutomaticCover(romFile, coverIndex) {
  const relativeStem = withoutExtension(romFile).toLocaleLowerCase("zh-CN");
  const sameFolder = coverIndex.byRelativeStem.get(relativeStem);
  if (sameFolder) return sameFolder;
  const fileStem = relativeStem.split("/").pop();
  const matches = coverIndex.byFileStem.get(fileStem) || [];
  return matches.length === 1 ? matches[0] : null;
}

function readMetadata() {
  const metadataPath = join(libraryRoot, "games.json");
  if (!existsSync(metadataPath)) return { site: {}, games: [] };
  try {
    const parsed = JSON.parse(readFileSync(metadataPath, "utf8").replace(/^\uFEFF/, ""));
    return { site: parsed.site || {}, games: Array.isArray(parsed.games) ? parsed.games : [] };
  } catch (error) {
    logEvent("error", "library", "游戏元数据读取失败", { file: metadataPath, error: error.message });
    return { site: {}, games: [] };
  }
}

function loadCatalog() {
  const metadata = readMetadata();
  const coverIndex = createCoverIndex();
  const romFiles = walkFiles(romRoot).filter(file => ROM_PLATFORMS[extname(file).toLowerCase()]);
  const byFile = new Map(metadata.games.map(game => [String(game.file || "").split("\\").join("/"), game]));
  const usedIds = new Set();

  const games = romFiles.map((file, index) => {
    const data = byFile.get(file) || {};
    const ext = extname(file).toLowerCase();
    const platform = data.platform || ROM_PLATFORMS[ext];
    let id = String(data.id || slugify(file));
    while (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);
    const fullPath = safeJoin(romRoot, file);
    const size = fullPath && existsSync(fullPath) ? statSync(fullPath).size : 0;
    const cover = data.cover || findAutomaticCover(file, coverIndex);
    return {
      id,
      title: data.title || titleFromFile(file),
      file,
      romUrl: `/roms/${file.split("/").map(encodeURIComponent).join("/")}`,
      platform,
      platformLabel: data.platformLabel || PLATFORM_LABELS[platform] || platform,
      cover: cover ? `/covers/${String(cover).split("/").map(encodeURIComponent).join("/")}` : "/placeholder.svg",
      description: data.description || "已从游戏目录自动识别，可直接在浏览器中启动。",
      year: data.year || "经典",
      players: data.players || "1",
      language: data.language || "未知",
      tags: Array.isArray(data.tags) ? data.tags : [],
      featured: Boolean(data.featured),
      size
    };
  });

  return { site: metadata.site, games };
}

async function handleAuth(req, res, pathname) {
  if (pathname === "/api/auth/me" && req.method === "GET") {
    return json(res, 200, { user: publicUser(getCurrentUser(req)), needsSetup: usersDb.users.length === 0 });
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    if (!requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });
    const user = getCurrentUser(req);
    if (user) logEvent("info", "auth", "账号退出登录", { username: user.username });
    return json(res, 200, { ok: true }, { "Set-Cookie": sessionHeader(req, { id: "" }, true) });
  }

  if (pathname === "/api/auth/register") {
    logEvent("warn", "auth", "已拒绝公开注册请求", { address: clientAddress(req) });
    return json(res, 403, { error: "本站采用管理员邀请制，请联系管理员开设账号" });
  }
  if (!["/api/auth/login", "/api/auth/setup"].includes(pathname) || req.method !== "POST") return false;
  if (!requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });
  if (authRateLimited(req)) {
    logEvent("warn", "security", "登录尝试次数过多", { address: clientAddress(req) });
    return json(res, 429, { error: "尝试次数过多，请十分钟后再试" });
  }

  const body = await readJson(req);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const usernameKey = username.toLocaleLowerCase("zh-CN");

  if (pathname === "/api/auth/setup") {
    if (usersDb.users.length) return json(res, 403, { error: "管理员已经创建，初始化入口已关闭" });
    if (!validUsername(username)) return json(res, 400, { error: "用户名需为 3–24 个中文、字母、数字、下划线或短横线" });
    if (!validPassword(password)) return json(res, 400, { error: "密码长度需为 8–128 个字符" });
    const user = createAccount(username, password, "admin");
    usersDb.users.push(user);
    saveUsers();
    logEvent("info", "account", "首位网站管理员已创建", { username: user.username });
    return json(res, 201, { user: publicUser(user) }, { "Set-Cookie": sessionHeader(req, user) });
  }

  const user = usersDb.users.find(item => item.usernameKey === usernameKey);
  if (!user || !passwordMatches(password, user)) {
    logEvent("warn", "auth", "账号登录失败", { username: username || "(empty)", address: clientAddress(req) });
    return json(res, 401, { error: "用户名或密码错误" });
  }
  if (user.disabled) {
    logEvent("warn", "auth", "已停用账号尝试登录", { username: user.username, address: clientAddress(req) });
    return json(res, 403, { error: "账号已被管理员停用" });
  }
  logEvent("info", "auth", "账号登录成功", { username: user.username, role: user.role });
  return json(res, 200, { user: publicUser(user) }, { "Set-Cookie": sessionHeader(req, user) });
}

async function handleAdmin(req, res, pathname) {
  if (!pathname.startsWith("/api/admin")) return false;
  const admin = getCurrentUser(req);
  if (!admin) return json(res, 401, { error: "请先登录管理员账号" });
  if (!isAdmin(admin)) return json(res, 403, { error: "只有管理员可以执行此操作" });
  if (req.method !== "GET" && !requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });

  if (pathname === "/api/admin/logs" && req.method === "GET") {
    const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const limit = Math.min(500, Math.max(20, Number(requestUrl.searchParams.get("limit") || 200) || 200));
    const level = requestUrl.searchParams.get("level") || "all";
    const query = String(requestUrl.searchParams.get("query") || "").trim().toLocaleLowerCase("zh-CN");
    const entries = logEntries.filter(entry => {
      if (level !== "all" && entry.level !== level) return false;
      if (!query) return true;
      return `${entry.category} ${entry.message} ${JSON.stringify(entry.details)}`.toLocaleLowerCase("zh-CN").includes(query);
    }).slice(-limit).reverse();
    return json(res, 200, { entries, total: logEntries.length, logFile: "data/logs/app.log" });
  }

  if (pathname === "/api/admin/logs" && req.method === "DELETE") {
    logEntries.length = 0;
    writeFileSync(logPath, "");
    if (existsSync(`${logPath}.1`)) unlinkSync(`${logPath}.1`);
    logEvent("info", "audit", "管理员清空了系统日志", { administrator: admin.username });
    return json(res, 200, { ok: true });
  }

  if (pathname === "/api/admin/users" && req.method === "GET") {
    const users = usersDb.users.map(user => ({
      ...publicUser(user), disabled: Boolean(user.disabled), saveCount: userSaveList(user.id).length
    }));
    return json(res, 200, { users });
  }

  if (pathname === "/api/admin/users" && req.method === "POST") {
    const body = await readJson(req);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const usernameKey = username.toLocaleLowerCase("zh-CN");
    if (!validUsername(username)) return json(res, 400, { error: "用户名需为 3–24 个中文、字母、数字、下划线或短横线" });
    if (!validPassword(password)) return json(res, 400, { error: "密码长度需为 8–128 个字符" });
    if (usersDb.users.length >= siteSettings.maxUsers) return json(res, 403, { error: "账号数量已达到后台设置的上限" });
    if (usersDb.users.some(user => user.usernameKey === usernameKey)) return json(res, 409, { error: "这个用户名已被使用" });
    const user = createAccount(username, password, "player");
    usersDb.users.push(user);
    saveUsers();
    logEvent("info", "account", "管理员创建了玩家账号", { administrator: admin.username, username: user.username });
    return json(res, 201, { user: publicUser(user) });
  }

  const passwordMatch = /^\/api\/admin\/users\/([^/]+)\/password$/.exec(pathname);
  if (passwordMatch && req.method === "PUT") {
    const user = usersDb.users.find(item => item.id === passwordMatch[1]);
    if (!user) return json(res, 404, { error: "账号不存在" });
    const body = await readJson(req);
    if (!validPassword(body.password)) return json(res, 400, { error: "密码长度需为 8–128 个字符" });
    const passwordData = hashPassword(body.password);
    user.passwordSalt = passwordData.salt;
    user.passwordHash = passwordData.hash;
    user.sessionVersion = (user.sessionVersion || 1) + 1;
    saveUsers();
    logEvent("info", "account", "管理员重置了账号密码", { administrator: admin.username, username: user.username });
    const headers = user.id === admin.id ? { "Set-Cookie": sessionHeader(req, user) } : {};
    return json(res, 200, { ok: true }, headers);
  }

  const userMatch = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname);
  if (userMatch && req.method === "PATCH") {
    const user = usersDb.users.find(item => item.id === userMatch[1]);
    if (!user) return json(res, 404, { error: "账号不存在" });
    if (isAdmin(user)) return json(res, 403, { error: "管理员账号不能被停用" });
    const body = await readJson(req);
    if (typeof body.disabled !== "boolean") return json(res, 400, { error: "账号状态不正确" });
    user.disabled = body.disabled;
    user.sessionVersion = (user.sessionVersion || 1) + 1;
    saveUsers();
    logEvent("warn", "account", user.disabled ? "管理员停用了玩家账号" : "管理员恢复了玩家账号", { administrator: admin.username, username: user.username });
    return json(res, 200, { user: { ...publicUser(user), disabled: user.disabled } });
  }

  if (pathname === "/api/admin/settings" && req.method === "GET") {
    return json(res, 200, { settings: siteSettings });
  }

  if (pathname === "/api/admin/settings" && req.method === "PUT") {
    const body = await readJson(req);
    siteSettings = normalizeSettings({ ...siteSettings, ...body });
    if (siteSettings.maxUsers < usersDb.users.length) siteSettings.maxUsers = usersDb.users.length;
    saveSettings();
    logEvent("info", "settings", "管理员更新了网站设置", { administrator: admin.username });
    return json(res, 200, { settings: siteSettings });
  }

  return json(res, 404, { error: "管理接口不存在" });
}

async function handleSaves(req, res, pathname) {
  if (!pathname.startsWith("/api/saves")) return false;
  const user = getCurrentUser(req);
  if (!user) return json(res, 401, { error: "请先登录" });

  if (pathname === "/api/saves" && req.method === "GET") return json(res, 200, { saves: userSaveList(user.id) });

  const match = /^\/api\/saves\/([^/]+)$/.exec(pathname);
  if (!match) return json(res, 404, { error: "存档不存在" });
  let gameId;
  try { gameId = decodeURIComponent(match[1]); } catch { return json(res, 400, { error: "游戏编号不正确" }); }
  if (!gameExists(gameId)) return json(res, 404, { error: "游戏不存在" });
  const path = saveFilePath(user.id, gameId);

  if (req.method === "GET") {
    if (!existsSync(path)) {
      res.writeHead(204, { "Cache-Control": "no-store" });
      return res.end();
    }
    return serveFile(req, res, path, { cache: "no-store" });
  }

  if (req.method === "PUT") {
    if (!requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });
    const body = await readBody(req, 32 * 1024 * 1024);
    if (!body.length) return json(res, 400, { error: "存档内容为空" });
    mkdirSync(resolve(path, ".."), { recursive: true });
    atomicWrite(path, body);
    return json(res, 200, { ok: true, size: body.length, updatedAt: new Date().toISOString() });
  }

  return json(res, 405, { error: "不支持这个操作" }, { Allow: "GET, PUT" });
}

async function handleStates(req, res, pathname) {
  if (!pathname.startsWith("/api/states")) return false;
  const user = getCurrentUser(req);
  if (!user) return json(res, 401, { error: "请先登录" });

  const listMatch = /^\/api\/states\/([^/]+)\/list$/.exec(pathname);
  const match = /^\/api\/states\/([^/]+)$/.exec(pathname);
  if (!match && !listMatch) return json(res, 404, { error: "状态存档不存在" });
  let gameId;
  try { gameId = decodeURIComponent((listMatch || match)[1]); } catch { return json(res, 400, { error: "游戏编号不正确" }); }
  if (!gameExists(gameId)) return json(res, 404, { error: "游戏不存在" });

  if (listMatch) {
    if (req.method !== "GET") return json(res, 405, { error: "不支持这个操作" }, { Allow: "GET" });
    const directory = join(statesRoot, user.id);
    if (!existsSync(directory)) return json(res, 200, { states: [] });
    const prefix = `${createHash("sha256").update(gameId).digest("hex")}.`;
    const found = new Map();
    for (const file of readdirSync(directory)) {
      if (!file.startsWith(prefix) || !file.endsWith(".state")) continue;
      let slot = file.slice(prefix.length, -".state".length);
      if (slot === "manual") slot = "1";
      if (slot !== "auto" && !/^[1-9]\d*$/.test(slot)) continue;
      const stat = statSync(join(directory, file));
      const metadata = { slot, size: stat.size, updatedAt: stat.mtime.toISOString() };
      if (!found.has(slot) || file !== `${prefix}manual.state`) found.set(slot, metadata);
    }
    return json(res, 200, { states: [...found.values()] });
  }

  const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const slot = requestUrl.searchParams.get("slot") || "1";
  if (slot !== "auto" && (!/^[1-9]\d*$/.test(slot) || slot.length > 32)) return json(res, 400, { error: "存档槽位不正确" });
  const path = stateFilePath(user.id, gameId, slot);

  if (req.method === "GET" || req.method === "HEAD") {
    const legacyPath = slot === "1" ? stateFilePath(user.id, gameId, "manual") : null;
    const readablePath = existsSync(path) ? path : (legacyPath && existsSync(legacyPath) ? legacyPath : path);
    if (!existsSync(readablePath) && req.method === "HEAD") {
      res.writeHead(204, { "Cache-Control": "no-store" });
      return res.end();
    }
    if (!existsSync(readablePath)) return json(res, 404, { error: "尚无状态存档" });
    return serveFile(req, res, readablePath, { cache: "no-store" });
  }

  if (req.method === "PUT") {
    if (!requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });
    const body = await readBody(req, 96 * 1024 * 1024);
    if (!body.length) return json(res, 400, { error: "状态存档内容为空" });
    mkdirSync(resolve(path, ".."), { recursive: true });
    atomicWrite(path, body);
    return json(res, 200, { ok: true, slot, size: body.length, updatedAt: new Date().toISOString() });
  }

  if (req.method === "DELETE") {
    if (!requestOriginAllowed(req)) return json(res, 403, { error: "请求来源不被允许" });
    const paths = [path];
    if (slot === "1") paths.push(stateFilePath(user.id, gameId, "manual"));
    let deleted = false;
    for (const candidate of paths) {
      if (!existsSync(candidate)) continue;
      unlinkSync(candidate);
      deleted = true;
    }
    const slots = slot === "auto" ? null : compactStateSlots(user.id, gameId);
    return json(res, 200, { ok: true, deleted, slot, slots });
  }

  return json(res, 405, { error: "不支持这个操作" }, { Allow: "GET, HEAD, PUT, DELETE" });
}

function handleUserRom(req, res, pathname) {
  if (!pathname.startsWith("/api/user-rom/")) return false;
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "不支持这个操作" });
  const user = getCurrentUser(req);
  if (!user) return json(res, 401, { error: "请先登录" });
  const match = /^\/api\/user-rom\/([^/]+)\/[^/]+$/.exec(pathname);
  if (!match) return json(res, 404, { error: "游戏不存在" });
  let gameId;
  try { gameId = decodeURIComponent(match[1]); } catch { return json(res, 400, { error: "游戏编号不正确" }); }
  const game = loadCatalog().games.find(item => item.id === gameId);
  if (!game) return json(res, 404, { error: "游戏不存在" });
  const filePath = safeJoin(romRoot, game.file);
  if (!serveFile(req, res, filePath, { cache: "private, max-age=86400" })) return json(res, 404, { error: "ROM 文件不存在" });
}

function serveFile(req, res, filePath, options = {}) {
  if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) return false;
  const stat = statSync(filePath);
  const mime = MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
  const headers = {
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": options.cache || "public, max-age=3600",
    "Last-Modified": stat.mtime.toUTCString()
  };

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
        createReadStream(filePath, { start, end }).pipe(res);
        return true;
      }
    }
    res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
    res.end();
    return true;
  }

  res.writeHead(200, { ...headers, "Content-Length": stat.size });
  if (req.method === "HEAD") res.end();
  else createReadStream(filePath).pipe(res);
  return true;
}

function shouldLogRequest(req, pathname, url) {
  if (["/api/health", "/api/admin/logs"].includes(pathname)) return false;
  if (pathname.startsWith("/roms/") || pathname.startsWith("/covers/") || pathname.startsWith("/api/user-rom/")) return false;
  if (pathname.startsWith("/api/states") && url.searchParams.get("slot") === "auto") return false;
  if (req.method !== "GET" && req.method !== "HEAD") return true;
  if (pathname.startsWith("/api/")) return true;
  return ["/", "/index.html", "/account.html", "/admin.html", "/play.html"].includes(pathname);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    const requestStartedAt = Date.now();
    if (shouldLogRequest(req, pathname, url)) {
      res.once("finish", () => {
        const user = getCurrentUser(req);
        const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
        logEvent(level, "http", `${req.method} ${pathname}`, {
          status: res.statusCode,
          durationMs: Date.now() - requestStartedAt,
          username: user?.username || "anonymous",
          address: clientAddress(req)
        });
      });
    }

    if (siteSettings.isolation) {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    }
    res.setHeader("Referrer-Policy", "same-origin");

    if (pathname === "/api/health") return json(res, 200, { ok: true });
    if (pathname.startsWith("/api/auth/")) {
      const handled = await handleAuth(req, res, pathname);
      if (handled !== false) return;
    }
    if (pathname.startsWith("/api/admin")) {
      const handled = await handleAdmin(req, res, pathname);
      if (handled !== false) return;
    }
    if (pathname.startsWith("/api/saves")) {
      const handled = await handleSaves(req, res, pathname);
      if (handled !== false) return;
    }
    if (pathname.startsWith("/api/states")) {
      const handled = await handleStates(req, res, pathname);
      if (handled !== false) return;
    }
    if (pathname.startsWith("/api/user-rom/")) {
      const handled = handleUserRom(req, res, pathname);
      if (handled !== false) return;
    }
    if (pathname === "/api/config") {
      return json(res, 200, {
        brandName: siteSettings.brandName,
        tagline: siteSettings.tagline,
        emulatorDataPath: siteSettings.emulatorDataPath,
        isolation: siteSettings.isolation,
        allowLocalRoms: siteSettings.allowLocalRoms,
        registrationEnabled: false,
        needsSetup: usersDb.users.length === 0
      });
    }
    if (pathname === "/api/games") {
      if (!getCurrentUser(req)) return json(res, 401, { error: "请先登录" });
      return json(res, 200, loadCatalog());
    }

    if (pathname.startsWith("/roms/")) {
      if (!getCurrentUser(req)) return json(res, 401, { error: "请先登录" });
      const filePath = safeJoin(romRoot, pathname.slice(6));
      if (serveFile(req, res, filePath, { cache: "private, max-age=86400" })) return;
    }
    if (pathname.startsWith("/covers/")) {
      if (!getCurrentUser(req)) return json(res, 401, { error: "请先登录" });
      const filePath = safeJoin(coverRoot, pathname.slice(8));
      if (serveFile(req, res, filePath, { cache: "private, max-age=604800" })) return;
    }

    const currentUser = getCurrentUser(req);
    if (["/", "/index.html", "/play.html"].includes(pathname) && !currentUser) {
      const next = pathname === "/" ? "/" : `${pathname}${url.search}`;
      return redirect(res, `/account.html?next=${encodeURIComponent(next)}`);
    }
    if (pathname === "/admin.html") {
      if (!currentUser) return redirect(res, "/account.html?next=%2Fadmin.html");
      if (!isAdmin(currentUser)) return redirect(res, "/");
    }

    const requested = pathname === "/" ? "index.html" : pathname.slice(1);
    const staticPath = safeJoin(publicRoot, requested);
    const staticExtension = extname(requested).toLowerCase();
    const staticCache = [".html", ".css", ".js"].includes(staticExtension) ? "no-cache" : "public, max-age=86400";
    if (serveFile(req, res, staticPath, { cache: staticCache })) return;

    if (!extname(pathname)) {
      if (!currentUser) return redirect(res, `/account.html?next=${encodeURIComponent(pathname)}`);
      if (serveFile(req, res, join(publicRoot, "index.html"), { cache: "no-cache" })) return;
    }
    json(res, 404, { error: "Not found" });
  } catch (error) {
    logEvent("error", "server", "请求处理失败", { method: req.method, url: req.url, error: error.message });
    if (!res.headersSent && !res.destroyed) json(res, error.statusCode || 500, { error: error.statusCode ? error.message : "服务器内部错误" });
  }
});

server.listen(port, "0.0.0.0", () => {
  logEvent("info", "system", "时光游戏厅已启动", { port, gameLibrary: romRoot, dataDirectory: dataRoot });
});
