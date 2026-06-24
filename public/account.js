const els = {
  authCard: document.querySelector("#authCard"), profileCard: document.querySelector("#profileCard"),
  loginForm: document.querySelector("#loginForm"), setupForm: document.querySelector("#setupForm"),
  profileName: document.querySelector("#profileName"), profileAvatar: document.querySelector("#profileAvatar"),
  profileRole: document.querySelector("#profileRole"), adminEntry: document.querySelector("#adminEntry"),
  saveList: document.querySelector("#saveList"), saveCount: document.querySelector("#saveCount"),
  logout: document.querySelector("#logoutButton"), brandName: document.querySelector("#accountBrandName"),
  accountBack: document.querySelector("#accountBack")
};

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "操作失败，请稍后再试");
  return payload;
}

async function renderProfile(user) {
  els.authCard.hidden = true;
  els.profileCard.hidden = false;
  els.accountBack.hidden = false;
  els.profileName.textContent = user.username;
  els.profileRole.textContent = user.role === "admin" ? "网站管理员" : "普通玩家";
  els.adminEntry.hidden = user.role !== "admin";
  els.profileAvatar.textContent = [...user.username].slice(0, 2).join("").toUpperCase();
  const { saves } = await api("/api/saves");
  els.saveCount.textContent = `${saves.length} 个`;
  els.saveList.replaceChildren();
  if (!saves.length) {
    const empty = document.createElement("p");
    empty.className = "save-empty";
    empty.textContent = "还没有云存档，打开游戏玩一会儿就会出现在这里。";
    els.saveList.append(empty);
    return;
  }
  saves.forEach(save => {
    const item = document.createElement("a");
    item.className = "save-item";
    item.href = `/play.html?id=${encodeURIComponent(save.gameId)}`;
    item.innerHTML = `<span>${save.platformLabel}</span><div><strong>${save.title}</strong><small>${new Date(save.updatedAt).toLocaleString("zh-CN")} · ${formatBytes(save.size)}</small></div><b>继续 →</b>`;
    els.saveList.append(item);
  });
}

async function submit(form, endpoint) {
  const message = form.querySelector(".form-message");
  const button = form.querySelector("button[type=submit]");
  message.textContent = "";
  if (form.elements.confirmPassword && form.elements.password.value !== form.elements.confirmPassword.value) {
    message.textContent = "两次输入的密码不一致";
    return;
  }
  button.disabled = true;
  button.textContent = endpoint === "setup" ? "正在创建管理员…" : "正在登录…";
  try {
    await api(`/api/auth/${endpoint}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: form.elements.username.value, password: form.elements.password.value })
    });
    const next = new URLSearchParams(location.search).get("next");
    location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  } catch (error) { message.textContent = error.message; }
  finally {
    button.disabled = false;
    button.innerHTML = endpoint === "setup" ? "创建管理员 <span>→</span>" : "登录账号 <span>→</span>";
  }
}

els.loginForm.addEventListener("submit", event => { event.preventDefault(); submit(els.loginForm, "login"); });
els.setupForm.addEventListener("submit", event => { event.preventDefault(); submit(els.setupForm, "setup"); });
els.logout.addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" });
  location.href = "/account.html";
});

(async () => {
  try {
    const [auth, config] = await Promise.all([api("/api/auth/me"), api("/api/config")]);
    els.brandName.textContent = config.brandName;
    document.title = `账号登录 · ${config.brandName}`;
    if (auth.user) return renderProfile(auth.user);
    if (auth.needsSetup || config.needsSetup) {
      els.loginForm.hidden = true;
      els.setupForm.hidden = false;
      document.querySelector(".auth-note").textContent = "创建完成后，初始化入口会自动永久关闭";
    }
  } catch (error) {
    els.loginForm.querySelector(".form-message").textContent = error.message;
  }
})();
