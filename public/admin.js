const els = {
  brandName: document.querySelector("#adminBrandName"), logout: document.querySelector("#adminLogout"),
  totalUsers: document.querySelector("#totalUsers"), activeUsers: document.querySelector("#activeUsers"),
  createForm: document.querySelector("#createUserForm"), settingsForm: document.querySelector("#settingsForm"),
  settingsSaved: document.querySelector("#settingsSaved"), userList: document.querySelector("#adminUserList"),
  refreshUsers: document.querySelector("#refreshUsers"), passwordDialog: document.querySelector("#passwordDialog"),
  closePasswordDialog: document.querySelector("#closePasswordDialog"), passwordForm: document.querySelector("#passwordForm"),
  passwordDialogUser: document.querySelector("#passwordDialogUser"), toast: document.querySelector("#adminToast"),
  logList: document.querySelector("#adminLogList"), logEmpty: document.querySelector("#adminLogEmpty"),
  logMeta: document.querySelector("#logMeta"), logFileLabel: document.querySelector("#logFileLabel"),
  logLevel: document.querySelector("#logLevel"), logQuery: document.querySelector("#logQuery"),
  autoRefreshLogs: document.querySelector("#autoRefreshLogs"), refreshLogs: document.querySelector("#refreshLogs"),
  clearLogs: document.querySelector("#clearLogs")
};

let currentUser = null;
let passwordTarget = null;
let toastTimer = null;
let logRefreshTimer = null;
let logSearchTimer = null;

const logCategoryLabels = {
  system: "系统", auth: "登录", account: "账号", settings: "设置", http: "请求",
  server: "服务", storage: "存储", audit: "审计", library: "游戏库", security: "安全"
};
const logDetailLabels = {
  administrator: "管理员", username: "用户名", role: "权限", address: "来源地址",
  status: "状态码", durationMs: "耗时(ms)", error: "错误", port: "端口",
  gameLibrary: "游戏目录", dataDirectory: "数据目录", file: "文件"
};

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) location.href = `/account.html?next=${encodeURIComponent(location.pathname)}`;
  if (!response.ok) throw new Error(payload.error || "操作失败，请稍后再试");
  return payload;
}

function showToast(message, error = false) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.toggle("error", error);
  els.toast.hidden = false;
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
}

function setMessage(form, message = "") {
  form.querySelector(".form-message").textContent = message;
}

function renderUsers(users) {
  els.totalUsers.textContent = users.length;
  els.activeUsers.textContent = users.filter(user => !user.disabled).length;
  els.userList.replaceChildren();
  users.forEach(user => {
    const item = document.createElement("article");
    item.className = `admin-user${user.disabled ? " disabled" : ""}`;

    const avatar = document.createElement("span");
    avatar.className = "admin-user-avatar";
    avatar.textContent = [...user.username].slice(0, 2).join("").toUpperCase();

    const details = document.createElement("div");
    details.className = "admin-user-details";
    const heading = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = user.username;
    const role = document.createElement("span");
    role.className = `role-pill ${user.role}`;
    role.textContent = user.role === "admin" ? "管理员" : "普通玩家";
    heading.append(name, role);
    const meta = document.createElement("small");
    meta.textContent = `${user.saveCount} 个云存档 · 创建于 ${new Date(user.createdAt).toLocaleDateString("zh-CN")}${user.disabled ? " · 已停用" : ""}`;
    details.append(heading, meta);

    const actions = document.createElement("div");
    actions.className = "admin-user-actions";
    const reset = document.createElement("button");
    reset.type = "button";
    reset.textContent = "重置密码";
    reset.addEventListener("click", () => openPasswordDialog(user));
    actions.append(reset);
    if (user.role !== "admin") {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = user.disabled ? "enable" : "danger";
      toggle.textContent = user.disabled ? "恢复账号" : "停用账号";
      toggle.addEventListener("click", () => setUserDisabled(user, !user.disabled));
      actions.append(toggle);
    }
    item.append(avatar, details, actions);
    els.userList.append(item);
  });
}

async function loadUsers() {
  const { users } = await api("/api/admin/users");
  renderUsers(users);
}

async function setUserDisabled(user, disabled) {
  const verb = disabled ? "停用" : "恢复";
  if (!confirm(`确定${verb}账号“${user.username}”吗？${disabled ? "该账号会立即退出登录，但存档不会删除。" : ""}`)) return;
  try {
    await api(`/api/admin/users/${encodeURIComponent(user.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ disabled })
    });
    await loadUsers();
    showToast(`账号已${verb}`);
  } catch (error) { showToast(error.message, true); }
}

function openPasswordDialog(user) {
  passwordTarget = user;
  els.passwordDialogUser.textContent = `为“${user.username}”设置新密码。保存后，该账号现有登录会立即失效。`;
  els.passwordForm.reset();
  setMessage(els.passwordForm);
  els.passwordDialog.showModal();
}

async function loadSettings() {
  const { settings } = await api("/api/admin/settings");
  for (const [key, value] of Object.entries(settings)) {
    const input = els.settingsForm.elements[key];
    if (!input) continue;
    if (input.type === "checkbox") input.checked = Boolean(value);
    else input.value = value;
  }
}

function formatLogDetails(details) {
  return Object.entries(details || {}).map(([key, value]) => `${logDetailLabels[key] || key}: ${typeof value === "object" ? JSON.stringify(value) : value}`).join(" · ");
}

function renderLogs(entries) {
  els.logList.replaceChildren();
  els.logEmpty.hidden = entries.length !== 0;
  for (const entry of entries) {
    const item = document.createElement("article");
    item.className = `admin-log-entry ${entry.level}`;

    const marker = document.createElement("span");
    marker.className = "log-level-marker";
    marker.textContent = entry.level === "error" ? "错误" : entry.level === "warn" ? "警告" : "信息";

    const content = document.createElement("div");
    const heading = document.createElement("div");
    const category = document.createElement("span");
    category.textContent = logCategoryLabels[entry.category] || entry.category;
    const message = document.createElement("strong");
    message.textContent = entry.message;
    heading.append(category, message);

    const details = document.createElement("small");
    details.textContent = formatLogDetails(entry.details);
    if (!details.textContent) details.hidden = true;
    content.append(heading, details);

    const time = document.createElement("time");
    time.dateTime = entry.timestamp;
    time.textContent = new Date(entry.timestamp).toLocaleString("zh-CN", { hour12: false });
    item.append(marker, content, time);
    els.logList.append(item);
  }
}

async function loadLogs() {
  const params = new URLSearchParams({ limit: "300", level: els.logLevel.value });
  const query = els.logQuery.value.trim();
  if (query) params.set("query", query);
  const { entries, total, logFile } = await api(`/api/admin/logs?${params}`);
  renderLogs(entries);
  els.logMeta.textContent = `显示 ${entries.length} 条 · 当前缓冲区共 ${total} 条 · 最新日志在最上方`;
  els.logFileLabel.textContent = logFile;
}

function configureLogAutoRefresh() {
  clearInterval(logRefreshTimer);
  if (els.autoRefreshLogs.checked) {
    logRefreshTimer = setInterval(() => {
      if (!document.hidden) loadLogs().catch(error => showToast(error.message, true));
    }, 5000);
  }
}

els.createForm.addEventListener("submit", async event => {
  event.preventDefault();
  setMessage(els.createForm);
  if (els.createForm.elements.password.value !== els.createForm.elements.confirmPassword.value) return setMessage(els.createForm, "两次输入的密码不一致");
  const button = els.createForm.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api("/api/admin/users", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: els.createForm.elements.username.value, password: els.createForm.elements.password.value })
    });
    els.createForm.reset();
    await loadUsers();
    showToast("普通玩家账号已创建");
  } catch (error) { setMessage(els.createForm, error.message); }
  finally { button.disabled = false; }
});

els.settingsForm.addEventListener("submit", async event => {
  event.preventDefault();
  setMessage(els.settingsForm);
  const button = els.settingsForm.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const payload = {
      brandName: els.settingsForm.elements.brandName.value,
      tagline: els.settingsForm.elements.tagline.value,
      emulatorDataPath: els.settingsForm.elements.emulatorDataPath.value,
      maxUsers: Number(els.settingsForm.elements.maxUsers.value),
      allowLocalRoms: els.settingsForm.elements.allowLocalRoms.checked,
      isolation: els.settingsForm.elements.isolation.checked
    };
    const { settings } = await api("/api/admin/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
    });
    els.brandName.textContent = settings.brandName;
    els.settingsSaved.textContent = "✓ 已保存";
    setTimeout(() => { els.settingsSaved.textContent = ""; }, 2400);
    showToast("网站设置已保存");
  } catch (error) { setMessage(els.settingsForm, error.message); }
  finally { button.disabled = false; }
});

els.passwordForm.addEventListener("submit", async event => {
  event.preventDefault();
  setMessage(els.passwordForm);
  if (!passwordTarget) return;
  if (els.passwordForm.elements.password.value !== els.passwordForm.elements.confirmPassword.value) return setMessage(els.passwordForm, "两次输入的密码不一致");
  const button = els.passwordForm.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api(`/api/admin/users/${encodeURIComponent(passwordTarget.id)}/password`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: els.passwordForm.elements.password.value })
    });
    els.passwordDialog.close();
    showToast("密码已重置");
  } catch (error) { setMessage(els.passwordForm, error.message); }
  finally { button.disabled = false; }
});

els.closePasswordDialog.addEventListener("click", () => els.passwordDialog.close());
els.passwordDialog.addEventListener("click", event => { if (event.target === els.passwordDialog) els.passwordDialog.close(); });
els.refreshUsers.addEventListener("click", () => loadUsers().catch(error => showToast(error.message, true)));
els.refreshLogs.addEventListener("click", () => loadLogs().catch(error => showToast(error.message, true)));
els.logLevel.addEventListener("change", () => loadLogs().catch(error => showToast(error.message, true)));
els.logQuery.addEventListener("input", () => {
  clearTimeout(logSearchTimer);
  logSearchTimer = setTimeout(() => loadLogs().catch(error => showToast(error.message, true)), 350);
});
els.autoRefreshLogs.addEventListener("change", configureLogAutoRefresh);
els.clearLogs.addEventListener("click", async () => {
  if (!confirm("确定清空系统日志吗？此操作不会影响账号、存档或网站设置。")) return;
  try {
    await api("/api/admin/logs", { method: "DELETE" });
    await loadLogs();
    showToast("系统日志已清空");
  } catch (error) { showToast(error.message, true); }
});
els.logout.addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }); location.href = "/account.html"; });
window.addEventListener("beforeunload", () => clearInterval(logRefreshTimer));

(async () => {
  try {
    const [auth, config] = await Promise.all([api("/api/auth/me"), api("/api/config")]);
    currentUser = auth.user;
    if (!currentUser || currentUser.role !== "admin") return location.href = "/";
    els.brandName.textContent = config.brandName;
    document.title = `管理后台 · ${config.brandName}`;
    await Promise.all([loadUsers(), loadSettings(), loadLogs()]);
    configureLogAutoRefresh();
  } catch (error) { showToast(error.message, true); }
})();
