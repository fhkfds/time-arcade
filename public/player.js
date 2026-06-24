const params = new URLSearchParams(location.search);
const gameId = params.get("id");
const localMode = params.get("local") === "1";

const els = {
  game: document.querySelector("#game"), loading: document.querySelector("#playerLoading"),
  loadingTitle: document.querySelector("#loadingTitle"), loadingText: document.querySelector("#loadingText"),
  drop: document.querySelector("#romDrop"), input: document.querySelector("#romInput"),
  error: document.querySelector("#playerError"), errorText: document.querySelector("#errorText"),
  title: document.querySelector("#playerTitle"), platform: document.querySelector("#playerPlatform"),
  sideTitle: document.querySelector("#sideTitle"), description: document.querySelector("#sideDescription"),
  sidePlatform: document.querySelector("#sidePlatform"), language: document.querySelector("#sideLanguage"),
  players: document.querySelector("#sidePlayers"), help: document.querySelector("#helpButton"),
  dialog: document.querySelector("#helpDialog"), closeHelp: document.querySelector("#closeHelp"),
  cloudStatus: document.querySelector("#cloudStatus"),
  screenSizeButton: document.querySelector("#screenSizeButton"), screenSizeDialog: document.querySelector("#screenSizeDialog"),
  closeScreenSize: document.querySelector("#closeScreenSize"), screenSizeRange: document.querySelector("#screenSizeRange"),
  screenSizeValue: document.querySelector("#screenSizeValue"), emulatorShell: document.querySelector(".emulator-shell"),
  gameSettingsButton: document.querySelector("#gameSettingsButton"), gameSettingsOverlay: document.querySelector("#gameSettingsOverlay"),
  gameSettingsHost: document.querySelector("#gameSettingsHost"), closeGameSettings: document.querySelector("#closeGameSettings"),
  saveManagerButton: document.querySelector("#saveManagerButton"), saveManagerPanel: document.querySelector("#saveManagerPanel"),
  closeSaveManager: document.querySelector("#closeSaveManager"), saveSlotList: document.querySelector("#saveSlotList"),
  saveManagerEmpty: document.querySelector("#saveManagerEmpty"), saveNowButton: document.querySelector("#saveNowButton"),
  stateImportInput: document.querySelector("#stateImportInput"), showAutoStates: document.querySelector("#showAutoStates"),
  saveManagerFootnote: document.querySelector("#saveManagerFootnote"), saveToast: document.querySelector("#saveToast"),
  saveNowTitle: document.querySelector("#saveNowTitle")
};

let screenSizeStorageKey = "time-arcade-screen-size-guest";
let activeStateContext = { user: null, gameId: null, localKey: null, title: "游戏", cover: "/placeholder.svg" };
let emulatorReady = false;
let automaticStateTimer = null;
let toastTimer = null;
let stateDatabasePromise = null;
let nextManualSlot = "1";
let settingsTranslationObserver = null;

const extensionCore = {
  nes: "nes", fds: "nes", unf: "nes", unif: "nes",
  sfc: "snes", smc: "snes", fig: "snes",
  n64: "n64", z64: "n64", v64: "n64",
  gb: "gb", gbc: "gb", gba: "gba", nds: "nds",
  md: "segaMD", gen: "segaMD", smd: "segaMD", sms: "segaMS", gg: "segaGG", "32x": "sega32x",
  cue: "psx", chd: "psx", pbp: "psx", iso: "psp", cso: "psp",
  zip: "arcade", a26: "atari2600", a78: "atari7800", pce: "pce",
  ngp: "ngp", ngc: "ngp", ws: "ws", wsc: "ws", col: "coleco", d64: "vice_x64sc"
};

const emulatorSettingsTranslations = {
  "Graphics Settings": "画面设置",
  "Screen Capture": "截图与录屏",
  "Speed Options": "速度设置",
  "Input Options": "输入设置",
  "Save States": "模拟器状态存档",
  "Virtual Gamepad": "虚拟手柄",
  "Backend Core Options": "核心高级选项",
  "RetroArch Options (Requires restart)": "RetroArch 高级选项（重启游戏后生效）",
  "Core (Requires restart)": "模拟器核心（重启游戏后生效）",
  "Requires restart": "重启游戏后生效",
  "Threads": "多线程",
  "WebGL2 (Requires restart)": "WebGL2（重启游戏后生效）",
  "FPS": "帧率显示",
  "VSync": "垂直同步",
  "Video Rotation": "画面旋转",
  "Screenshot Source": "截图来源",
  "Screenshot Format": "截图格式",
  "Screenshot Upscale": "截图放大倍数",
  "Screen Recording FPS": "录屏帧率",
  "Screen Recording Format": "录屏格式",
  "Screen Recording Upscale": "录屏放大倍数",
  "Screen Recording Video Bitrate": "录屏视频码率",
  "Screen Recording Audio Bitrate": "录屏音频码率",
  "Fast Forward": "快进",
  "Fast Forward Ratio": "快进倍速",
  "Slow Motion": "慢动作",
  "Slow Motion Ratio": "慢动作倍速",
  "Rewind Enabled (Requires restart)": "启用倒带（重启游戏后生效）",
  "Rewind Granularity": "倒带粒度",
  "Menubar Mouse Trigger": "菜单栏鼠标触发方式",
  "Downward Movement": "向下移动时显示",
  "Movement Anywhere": "任意移动时显示",
  "Direct Keyboard Input": "键盘直通输入",
  "Forward Alt key": "转发 Alt 键",
  "Lock Mouse": "锁定鼠标",
  "Save State Slot": "模拟器状态槽位",
  "Save State Location": "模拟器状态保存位置",
  "System Save interval": "系统存档间隔",
  "Menu Bar Button": "菜单栏按钮",
  "Left Handed Mode": "左手模式",
  "Audio Latency": "音频延迟",
  "Enabled": "启用",
  "Disabled": "关闭",
  "visible": "显示",
  "hidden": "隐藏",
  "show": "显示",
  "hide": "隐藏",
  "canvas": "网页游戏画面",
  "retroarch": "模拟器原始画面",
  "native": "原始大小",
  "unlimited": "无限制",
  "30 seconds": "30 秒",
  "1 minute": "1 分钟",
  "5 minutes": "5 分钟",
  "10 minutes": "10 分钟",
  "15 minutes": "15 分钟",
  "30 minutes": "30 分钟"
};

function translateEmulatorSettings(root) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    const source = root.nodeValue.trim();
    const translated = emulatorSettingsTranslations[source];
    if (translated) root.nodeValue = root.nodeValue.replace(source, translated);
    return;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const source = node.nodeValue.trim();
    const translated = emulatorSettingsTranslations[source];
    if (translated) node.nodeValue = node.nodeValue.replace(source, translated);
  }
}

function emulatorSettingsButton() {
  const settingsGroup = window.EJS_emulator?.elements?.bottomBar?.settings?.[0];
  return Array.isArray(settingsGroup) ? settingsGroup[0] : settingsGroup;
}

function prepareGameSettingsModal() {
  const emulator = window.EJS_emulator;
  const settingsMenu = emulator?.settingsMenu;
  if (!settingsMenu) return false;
  Object.assign(emulator.config.langJson ||= {}, emulatorSettingsTranslations);
  if (settingsMenu.parentElement !== els.gameSettingsHost) els.gameSettingsHost.append(settingsMenu);
  translateEmulatorSettings(settingsMenu);
  settingsTranslationObserver?.disconnect();
  settingsTranslationObserver = new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === "characterData") translateEmulatorSettings(mutation.target.parentElement);
      mutation.addedNodes.forEach(node => translateEmulatorSettings(node));
    }
  });
  settingsTranslationObserver.observe(settingsMenu, { subtree: true, childList: true, characterData: true });
  return true;
}

function closeGameSettingsModal() {
  const emulator = window.EJS_emulator;
  if (emulator?.settingsMenuOpen) emulator.closeSettingsMenu?.();
  els.gameSettingsOverlay.hidden = true;
  els.gameSettingsButton.setAttribute("aria-expanded", "false");
  document.body.classList.remove("game-settings-open");
}

function openGameSettingsModal() {
  const emulator = window.EJS_emulator;
  const settingsButton = emulatorSettingsButton();
  if (!prepareGameSettingsModal() || !(settingsButton instanceof HTMLElement)) throw new Error("找不到模拟器设置菜单");
  if (!emulator.settingsMenuOpen) settingsButton.click();
  translateEmulatorSettings(emulator.settingsMenu);
  els.gameSettingsOverlay.hidden = false;
  els.gameSettingsButton.setAttribute("aria-expanded", "true");
  document.body.classList.add("game-settings-open");
  setTimeout(() => els.closeGameSettings.focus(), 0);
}

function showError(message) {
  els.loading.hidden = true;
  els.drop.hidden = true;
  els.error.hidden = false;
  els.errorText.textContent = message;
}

function updateDetails(game) {
  els.title.textContent = game.title;
  els.platform.textContent = game.platformLabel || game.platform;
  els.sideTitle.textContent = game.title;
  els.description.textContent = game.description || "本地游戏";
  els.sidePlatform.textContent = game.platformLabel || game.platform;
  els.language.textContent = game.language || "未知";
  els.players.textContent = `${game.players || 1} 人`;
  document.title = `${game.title} · 时光游戏厅`;
}

function setCloudStatus(kind, title, text) {
  els.cloudStatus.className = `cloud-status ${kind || ""}`.trim();
  els.cloudStatus.querySelector("strong").textContent = title;
  els.cloudStatus.querySelector("p").textContent = text;
}

function numericGameId(userId, libraryGameId) {
  let hash = 2166136261;
  for (const character of `${userId}:${libraryGameId}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash | 0) || 1;
}

function applyScreenSize(value, persist = true) {
  const size = Math.min(100, Math.max(45, Number(value) || 78));
  els.emulatorShell.style.setProperty("--game-screen-size", `${size}%`);
  els.screenSizeRange.value = String(size);
  els.screenSizeValue.textContent = `${size}%`;
  document.querySelectorAll("[data-screen-size]").forEach(button => button.classList.toggle("active", Number(button.dataset.screenSize) === size));
  if (persist) localStorage.setItem(screenSizeStorageKey, String(size));
}

function configureScreenSize(user) {
  screenSizeStorageKey = `time-arcade-screen-size-${user?.id || "guest"}`;
  applyScreenSize(localStorage.getItem(screenSizeStorageKey) || 78, false);
}

function openStateDatabase() {
  if (stateDatabasePromise) return stateDatabasePromise;
  stateDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("time-arcade-external-states", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("states")) request.result.createObjectStore("states", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return stateDatabasePromise;
}

async function browserStateGet(key) {
  const database = await openStateDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("states", "readonly").objectStore("states").get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function browserStatePut(record) {
  const database = await openStateDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("states", "readwrite").objectStore("states").put(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(request.error);
  });
}

async function browserStateDelete(key) {
  const database = await openStateDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("states", "readwrite").objectStore("states").delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function browserStateList() {
  const database = await openStateDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("states", "readonly").objectStore("states").getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function compactBrowserManualStates() {
  const owner = activeStateContext.user?.id || "guest";
  const game = activeStateContext.gameId || activeStateContext.localKey || "unknown";
  const prefix = `${owner}:${game}:`;
  const candidates = (await browserStateList()).filter(record => {
    if (!record.key.startsWith(prefix)) return false;
    const slot = record.key.slice(prefix.length);
    return slot === "manual" || /^[1-9]\d*$/.test(slot);
  });
  const selected = new Map();
  for (const record of candidates) {
    const rawSlot = record.key.slice(prefix.length);
    const slot = rawSlot === "manual" ? "1" : rawSlot;
    if (!selected.has(slot) || rawSlot !== "manual") selected.set(slot, record);
  }
  const ordered = [...selected.entries()]
    .sort((a, b) => BigInt(a[0]) < BigInt(b[0]) ? -1 : 1)
    .map(([, record]) => record);
  for (const record of candidates) await browserStateDelete(record.key);
  for (let index = 0; index < ordered.length; index += 1) {
    await browserStatePut({ ...ordered[index], key: `${prefix}${index + 1}` });
  }
}

function usesServerStates() {
  return Boolean(activeStateContext.user && activeStateContext.gameId);
}

function browserStateKey(slot) {
  const owner = activeStateContext.user?.id || "guest";
  const game = activeStateContext.gameId || activeStateContext.localKey || "unknown";
  return `${owner}:${game}:${slot}`;
}

function stateApiUrl(slot) {
  return `/api/states/${encodeURIComponent(activeStateContext.gameId)}?slot=${encodeURIComponent(slot)}`;
}

async function listStateMetadata() {
  if (usesServerStates()) {
    const response = await fetch(`/api/states/${encodeURIComponent(activeStateContext.gameId)}/list`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "无法读取服务器槽位列表");
    return Array.isArray(payload.states) ? payload.states : [];
  }

  const owner = activeStateContext.user?.id || "guest";
  const game = activeStateContext.gameId || activeStateContext.localKey || "unknown";
  const prefix = `${owner}:${game}:`;
  const found = new Map();
  for (const record of await browserStateList()) {
    if (!record.key.startsWith(prefix)) continue;
    let slot = record.key.slice(prefix.length);
    if (slot === "manual") slot = "1";
    if (slot !== "auto" && !/^[1-9]\d*$/.test(slot)) continue;
    const metadata = { slot, updatedAt: record.updatedAt, size: record.data?.byteLength || 0 };
    if (!found.has(slot) || !record.key.endsWith(":manual")) found.set(slot, metadata);
  }
  return [...found.values()];
}

async function getStateMetadata(slot) {
  if (usesServerStates()) {
    const response = await fetch(stateApiUrl(slot), { method: "HEAD" });
    if (response.status === 204 || response.status === 404) return null;
    if (!response.ok) throw new Error("无法读取服务器存档信息");
    return { slot, updatedAt: response.headers.get("Last-Modified"), size: Number(response.headers.get("Content-Length") || 0) };
  }
  let record = await browserStateGet(browserStateKey(slot));
  if (!record && slot === "1") record = await browserStateGet(browserStateKey("manual"));
  return record ? { slot, updatedAt: record.updatedAt, size: record.data?.byteLength || 0 } : null;
}

async function readStateBytes(slot) {
  if (usesServerStates()) {
    const response = await fetch(stateApiUrl(slot));
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("服务器状态存档读取失败");
    return new Uint8Array(await response.arrayBuffer());
  }
  let record = await browserStateGet(browserStateKey(slot));
  if (!record && slot === "1") record = await browserStateGet(browserStateKey("manual"));
  return record?.data ? new Uint8Array(record.data) : null;
}

async function writeStateBytes(slot, bytes) {
  const updatedAt = new Date().toISOString();
  if (usesServerStates()) {
    const response = await fetch(stateApiUrl(slot), {
      method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: bytes
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "状态存档上传失败");
    return payload;
  }
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  await browserStatePut({ key: browserStateKey(slot), data, updatedAt });
  return { ok: true, slot, size: bytes.byteLength, updatedAt };
}

async function deleteStateBytes(slot) {
  if (usesServerStates()) {
    const response = await fetch(stateApiUrl(slot), { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "服务器存档删除失败");
    return;
  }
  await browserStateDelete(browserStateKey(slot));
  if (slot === "1") await browserStateDelete(browserStateKey("manual"));
  if (slot !== "auto") await compactBrowserManualStates();
}

function formatStateSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function showSaveToast(message, type = "success") {
  clearTimeout(toastTimer);
  els.saveToast.textContent = message;
  els.saveToast.className = `save-toast ${type}`;
  els.saveToast.hidden = false;
  toastTimer = setTimeout(() => { els.saveToast.hidden = true; }, 2600);
}

function createSaveSlot(metadata) {
  const row = document.createElement("article");
  row.className = "save-slot";
  const image = document.createElement("img");
  image.src = activeStateContext.cover || "/placeholder.svg";
  image.alt = "游戏存档封面";
  image.addEventListener("error", () => { image.src = "/placeholder.svg"; }, { once: true });

  const info = document.createElement("div");
  info.className = "save-slot-info";
  const name = document.createElement("strong");
  name.textContent = metadata.slot === "auto" ? "自动保存" : `手动存档槽位 ${metadata.slot}`;
  const date = document.createElement("span");
  date.textContent = metadata.updatedAt ? new Date(metadata.updatedAt).toLocaleString("zh-CN") : "时间未知";
  const size = document.createElement("small");
  size.textContent = `${activeStateContext.title} · ${formatStateSize(metadata.size)}`;
  info.append(name, date, size);

  const actions = document.createElement("div");
  actions.className = "save-slot-actions";
  const exportButton = document.createElement("button");
  exportButton.type = "button";
  exportButton.textContent = "导出";
  exportButton.addEventListener("click", () => exportStateSlot(metadata.slot));
  const loadButton = document.createElement("button");
  loadButton.type = "button";
  loadButton.textContent = "加载";
  loadButton.addEventListener("click", () => loadStateSlot(metadata.slot));
  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "delete-state-button";
  deleteButton.textContent = "删除";
  deleteButton.addEventListener("click", () => deleteStateSlot(metadata.slot));
  actions.append(exportButton, loadButton, deleteButton);
  row.append(image, info, actions);
  return row;
}

async function renderSaveManager() {
  if (!activeStateContext.gameId && !activeStateContext.localKey) return;
  try {
    const allStates = await listStateMetadata();
    const manualSlots = allStates
      .filter(metadata => metadata.slot !== "auto")
      .sort((a, b) => BigInt(a.slot) < BigInt(b.slot) ? -1 : (BigInt(a.slot) > BigInt(b.slot) ? 1 : 0));
    const automatic = allStates.find(metadata => metadata.slot === "auto") || null;
    const visible = [...manualSlots, els.showAutoStates.checked ? automatic : null].filter(Boolean);
    nextManualSlot = manualSlots.length ? (BigInt(manualSlots.at(-1).slot) + 1n).toString() : "1";
    els.saveNowTitle.textContent = `保存为槽位 ${nextManualSlot}`;
    els.saveSlotList.replaceChildren(...visible.map(createSaveSlot));
    els.saveManagerEmpty.hidden = visible.length > 0;
    els.saveManagerFootnote.textContent = usesServerStates()
      ? "保存进度会直接写入当前账号的服务器空间；只有“导出”会下载文件。"
      : "当前为本地模式，进度保存在这个浏览器中。登录并从游戏库启动后可保存到服务器。";
  } catch (error) {
    showSaveToast(error.message, "error");
  }
}

async function saveCurrentState(slot = "manual", silent = false) {
  if (!emulatorReady || !window.EJS_emulator?.gameManager) {
    if (!silent) showSaveToast("游戏尚未启动完成", "error");
    return;
  }
  els.saveNowButton.disabled = true;
  try {
    const state = window.EJS_emulator.gameManager.getState();
    if (!state?.length) throw new Error("这个模拟器核心没有生成状态快照");
    await writeStateBytes(slot, state instanceof Uint8Array ? state : new Uint8Array(state));
    if (!silent) showSaveToast(usesServerStates() ? "进度已保存到服务器" : "进度已保存在当前浏览器");
    if (!els.saveManagerPanel.hidden) await renderSaveManager();
  } catch (error) {
    if (!silent) showSaveToast(error.message || "保存失败", "error");
    else console.error("自动保存失败", error);
  } finally { els.saveNowButton.disabled = false; }
}

async function loadStateSlot(slot) {
  if (!emulatorReady) return showSaveToast("游戏尚未启动完成", "error");
  try {
    const state = await readStateBytes(slot);
    if (!state?.length) throw new Error("没有找到这个进度快照");
    window.EJS_emulator.gameManager.loadState(state);
    showSaveToast(slot === "manual" ? "已加载手动保存的进度" : "已加载自动保存的进度");
    els.saveManagerPanel.hidden = true;
    els.saveManagerButton.setAttribute("aria-expanded", "false");
  } catch (error) { showSaveToast(error.message || "加载失败", "error"); }
}

async function exportStateSlot(slot) {
  try {
    const state = await readStateBytes(slot);
    if (!state?.length) throw new Error("没有找到可以导出的进度");
    const url = URL.createObjectURL(new Blob([state], { type: "application/octet-stream" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${activeStateContext.title}-${slot}.state`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showSaveToast(error.message || "导出失败", "error"); }
}

async function deleteStateSlot(slot) {
  const label = slot === "auto" ? "自动存档" : `槽位 ${slot}`;
  if (!window.confirm(`确定删除${label}吗？删除后无法恢复。`)) return;
  try {
    await deleteStateBytes(slot);
    await renderSaveManager();
    showSaveToast(`${label}已删除`);
  } catch (error) { showSaveToast(error.message || "删除失败", "error"); }
}

function startAutomaticStates() {
  clearInterval(automaticStateTimer);
  automaticStateTimer = setInterval(() => saveCurrentState("auto", true), 60_000);
}

async function loadCloudSave(user, libraryGameId) {
  if (!user || !libraryGameId) return null;
  setCloudStatus("syncing", `${user.username} · 云存档`, "正在检查服务器存档…");
  const response = await fetch(`/api/saves/${encodeURIComponent(libraryGameId)}`);
  if (response.status === 204 || response.status === 404) {
    setCloudStatus("ready", `${user.username} · 新存档`, "首次游玩，进度将自动保存到 NAS");
    return null;
  }
  if (!response.ok) throw new Error("云存档读取失败");
  const data = new Uint8Array(await response.arrayBuffer());
  setCloudStatus("ready", `${user.username} · 云存档`, "已载入服务器上的游戏进度");
  return data;
}

async function startEmulator({ title, core, url, user = null, libraryGameId = null, cover = "/placeholder.svg", localKey = null }) {
  const configResponse = await fetch("/api/config");
  if (!configResponse.ok) throw new Error("无法读取模拟器配置");
  const config = await configResponse.json();
  const dataPath = config.emulatorDataPath.endsWith("/") ? config.emulatorDataPath : `${config.emulatorDataPath}/`;
  activeStateContext = { user, gameId: libraryGameId, localKey, title, cover };
  let cloudSave = null;
  if (user && libraryGameId) {
    try { cloudSave = await loadCloudSave(user, libraryGameId); }
    catch (error) { setCloudStatus("error", `${user.username} · 同步异常`, "本次仍可游玩，但请检查 NAS 数据目录"); console.error(error); }
  } else if (user) {
    setCloudStatus("ready", `${user.username} · 本地 ROM`, "本地进度按当前账号隔离保存在这个浏览器中");
  } else {
    throw new Error("登录状态已失效，请重新登录");
  }

  window.EJS_player = "#game";
  const accountNamespace = user && libraryGameId ? numericGameId(user.id, libraryGameId) : null;
  window.EJS_gameName = accountNamespace ? `${title}__player_${accountNamespace}` : title;
  window.EJS_gameUrl = url;
  window.EJS_core = core;
  window.EJS_pathtodata = dataPath;
  window.EJS_startOnLoaded = true;
  window.EJS_language = "zh-CN";
  window.EJS_color = "#6d3df5";
  window.EJS_backgroundColor = "#090b13";
  window.EJS_threads = Boolean(config.isolation);
  window.EJS_askBeforeExit = true;
  window.EJS_gameID = accountNamespace || undefined;
  window.EJS_fixedSaveInterval = 30_000;
  window.EJS_Buttons = {
    settings: false,
    saveState: false,
    loadState: false,
    saveSavFiles: false,
    loadSavFiles: false,
    quickSave: false,
    quickLoad: false
  };
  window.EJS_onSaveUpdate = user && libraryGameId ? async event => {
    if (!event?.save?.length) return;
    setCloudStatus("syncing", `${user.username} · 正在同步`, "正在写入 NAS…");
    try {
      const response = await fetch(`/api/saves/${encodeURIComponent(libraryGameId)}`, {
        method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: event.save
      });
      if (!response.ok) throw new Error("存档上传失败");
      setCloudStatus("ready", `${user.username} · 已同步`, `最近保存：${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`);
    } catch (error) {
      setCloudStatus("error", `${user.username} · 同步失败`, "请检查网络和 data 目录写入权限");
      console.error(error);
    }
  } : undefined;
  window.EJS_onGameStart = () => {
    els.loading.hidden = true;
    els.drop.hidden = true;
    emulatorReady = true;
    els.saveManagerButton.disabled = false;
    els.gameSettingsButton.disabled = false;
    prepareGameSettingsModal();
    startAutomaticStates();
    if (user && libraryGameId && cloudSave?.length) {
      try {
        const manager = window.EJS_emulator.gameManager;
        const path = manager.getSaveFilePath();
        manager.FS.writeFile(path, cloudSave);
        manager.loadSaveFiles();
        setCloudStatus("ready", `${user.username} · 云存档`, "已载入服务器上的游戏进度");
      } catch (error) {
        setCloudStatus("error", `${user.username} · 载入失败`, "未能把云存档写入模拟器");
        console.error("云存档载入失败", error);
      }
    }
  };
  window.EJS_onLoadState = () => { els.loading.hidden = true; };

  const script = document.createElement("script");
  script.src = `${dataPath}loader.js`;
  script.async = true;
  script.onerror = () => showError("模拟器文件下载失败。请检查网络，或把 EJS_DATA_PATH 改成你自托管的 EmulatorJS data 目录。");
  document.body.append(script);

  setTimeout(() => {
    if (!els.loading.hidden && els.game.childElementCount > 0) els.loading.hidden = true;
  }, 5000);
}

async function startLibraryGame() {
  if (!gameId) return showError("链接中缺少游戏编号。");
  try {
    const [response, authResponse] = await Promise.all([fetch("/api/games"), fetch("/api/auth/me")]);
    if (!response.ok || !authResponse.ok) throw new Error("无法读取游戏列表");
    const catalog = await response.json();
    const auth = await authResponse.json();
    if (!auth.user) return location.href = `/account.html?next=${encodeURIComponent(location.pathname + location.search)}`;
    configureScreenSize(auth.user);
    const game = catalog.games.find(item => item.id === gameId);
    if (!game) throw new Error("没有找到这个游戏，ROM 可能已被移动或重命名。");
    updateDetails(game);
    const extension = game.file.split(".").pop().toLowerCase();
    const userRomUrl = auth.user
      ? `/api/user-rom/${encodeURIComponent(game.id)}/player-${numericGameId(auth.user.id, game.id)}.${encodeURIComponent(extension)}`
      : game.romUrl;
    await startEmulator({ title: game.title, core: game.platform, url: userRomUrl, user: auth.user, libraryGameId: game.id, cover: game.cover });
  } catch (error) { showError(error.message); }
}

async function openLocalFile(file, user) {
  const extension = file.name.split(".").pop().toLowerCase();
  const core = extensionCore[extension];
  if (!core) return showError(`暂时无法识别 .${extension} 格式。可以把压缩包解压后再试。`);
  const title = file.name.replace(/\.[^.]+$/, "").replace(/[._-]+/g, " ");
  const game = { title, platform: core, platformLabel: core.toUpperCase(), description: "从本机临时打开，不会上传到服务器。", language: "本地文件", players: "1" };
  updateDetails(game);
  els.drop.hidden = true;
  els.loading.hidden = false;
  els.loadingTitle.textContent = "正在读取本地 ROM";
  els.loadingText.textContent = "文件只保留在当前标签页中。";
  try { await startEmulator({ title, core, url: file, user, localKey: `local:${user.id}:${file.name}`, cover: "/placeholder.svg" }); } catch (error) { showError(error.message); }
}

async function initializeLocalMode() {
  els.loading.hidden = true;
  els.drop.hidden = false;
  els.title.textContent = "我的 ROM";
  els.platform.textContent = "本地文件";
  els.sideTitle.textContent = "打开本地游戏";
  els.description.textContent = "ROM 不会离开你的设备。关闭页面后需要重新选择。";
  try {
    const [authResponse, configResponse] = await Promise.all([fetch("/api/auth/me"), fetch("/api/config")]);
    const auth = authResponse.ok ? await authResponse.json() : { user: null };
    const config = configResponse.ok ? await configResponse.json() : { allowLocalRoms: false };
    if (!auth.user) return location.href = `/account.html?next=${encodeURIComponent(location.pathname + location.search)}`;
    if (!config.allowLocalRoms) return showError("管理员已关闭打开本地 ROM 的功能。");
    configureScreenSize(auth.user);
    els.input.addEventListener("change", () => { if (els.input.files[0]) openLocalFile(els.input.files[0], auth.user); });
    ["dragenter", "dragover"].forEach(type => els.drop.addEventListener(type, event => { event.preventDefault(); els.drop.classList.add("dragging"); }));
    ["dragleave", "drop"].forEach(type => els.drop.addEventListener(type, event => { event.preventDefault(); els.drop.classList.remove("dragging"); }));
    els.drop.addEventListener("drop", event => { if (event.dataTransfer.files[0]) openLocalFile(event.dataTransfer.files[0], auth.user); });
  } catch { showError("无法验证登录状态，请重新登录后再试。"); }
}

els.help.addEventListener("click", () => els.dialog.showModal());
els.closeHelp.addEventListener("click", () => els.dialog.close());
els.dialog.addEventListener("click", event => { if (event.target === els.dialog) els.dialog.close(); });
els.screenSizeButton.addEventListener("click", () => els.screenSizeDialog.showModal());
els.closeScreenSize.addEventListener("click", () => els.screenSizeDialog.close());
els.screenSizeDialog.addEventListener("click", event => { if (event.target === els.screenSizeDialog) els.screenSizeDialog.close(); });
els.screenSizeRange.addEventListener("input", event => applyScreenSize(event.target.value));
document.querySelectorAll("[data-screen-size]").forEach(button => button.addEventListener("click", () => applyScreenSize(button.dataset.screenSize)));
els.gameSettingsButton.addEventListener("click", () => {
  if (!emulatorReady || !window.EJS_emulator) return showSaveToast("游戏尚未启动完成", "error");
  try {
    if (els.gameSettingsOverlay.hidden) openGameSettingsModal();
    else closeGameSettingsModal();
  } catch (error) {
    console.error("模拟器设置打开失败", error);
    showSaveToast("暂时无法打开模拟器设置", "error");
  }
});
els.closeGameSettings.addEventListener("click", closeGameSettingsModal);
els.gameSettingsOverlay.addEventListener("click", event => {
  if (event.target === els.gameSettingsOverlay) closeGameSettingsModal();
});
els.saveManagerButton.addEventListener("click", async () => {
  const willOpen = els.saveManagerPanel.hidden;
  els.saveManagerPanel.hidden = !willOpen;
  els.saveManagerButton.setAttribute("aria-expanded", String(willOpen));
  if (willOpen) await renderSaveManager();
});
els.closeSaveManager.addEventListener("click", () => {
  els.saveManagerPanel.hidden = true;
  els.saveManagerButton.setAttribute("aria-expanded", "false");
});
els.saveNowButton.addEventListener("click", () => saveCurrentState(nextManualSlot));
els.showAutoStates.checked = localStorage.getItem("time-arcade-show-auto-states") !== "false";
els.showAutoStates.addEventListener("change", () => {
  localStorage.setItem("time-arcade-show-auto-states", String(els.showAutoStates.checked));
  renderSaveManager();
});
els.stateImportInput.addEventListener("change", async () => {
  const file = els.stateImportInput.files[0];
  if (!file || !emulatorReady) return;
  try {
    const state = new Uint8Array(await file.arrayBuffer());
    window.EJS_emulator.gameManager.loadState(state);
    await writeStateBytes(nextManualSlot, state);
    await renderSaveManager();
    showSaveToast(usesServerStates() ? "存档已导入并保存到服务器" : "存档已导入当前浏览器");
  } catch (error) { showSaveToast(error.message || "导入失败", "error"); }
  finally { els.stateImportInput.value = ""; }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !els.gameSettingsOverlay.hidden) {
    closeGameSettingsModal();
    return;
  }
  if (event.key === "Escape" && !els.saveManagerPanel.hidden) {
    els.saveManagerPanel.hidden = true;
    els.saveManagerButton.setAttribute("aria-expanded", "false");
  }
});
window.addEventListener("beforeunload", () => {
  clearInterval(automaticStateTimer);
  settingsTranslationObserver?.disconnect();
});

configureScreenSize(null);

if (localMode) initializeLocalMode(); else startLibraryGame();
