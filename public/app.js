const state = {
  games: [],
  platform: "all",
  mode: "all",
  query: "",
  favorites: new Set(JSON.parse(localStorage.getItem("time-arcade-favorites") || "[]"))
};

const platformColors = ["#6d3df5", "#e85f8f", "#ff9d16", "#2dc48d", "#3785e8", "#b94ed4"];
const platformGlyphs = { nes: "8-BIT", snes: "16-BIT", n64: "64", gb: "GB", gba: "GBA", nds: "DS", psx: "PS", psp: "PSP", segaMD: "MD", arcade: "ARCADE" };

const els = {
  brandName: document.querySelector("#brandName"), tagline: document.querySelector("#tagline"),
  gameCount: document.querySelector("#gameCount"), platformCount: document.querySelector("#platformCount"),
  platformGrid: document.querySelector("#platformGrid"), gameGrid: document.querySelector("#gameGrid"),
  emptyState: document.querySelector("#emptyState"), resultCount: document.querySelector("#resultCount"),
  libraryTitle: document.querySelector("#libraryTitle"), searchInput: document.querySelector("#searchInput"),
  template: document.querySelector("#gameCardTemplate"), favoriteFilter: document.querySelector("#favoriteFilter"),
  themeToggle: document.querySelector("#themeToggle"), menuToggle: document.querySelector("#menuToggle"),
  nav: document.querySelector(".main-nav")
};

function bytesToSize(bytes) {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** power).toFixed(power > 1 ? 1 : 0)} ${units[power]}`;
}

function saveFavorites() {
  localStorage.setItem("time-arcade-favorites", JSON.stringify([...state.favorites]));
}

function renderPlatforms() {
  const counts = new Map();
  state.games.forEach(game => counts.set(game.platform, (counts.get(game.platform) || 0) + 1));
  const labels = new Map(state.games.map(game => [game.platform, game.platformLabel]));
  els.platformGrid.replaceChildren();

  [...counts.entries()].sort((a, b) => b[1] - a[1]).forEach(([platform, count], index) => {
    const button = document.createElement("button");
    button.className = `platform-card${state.platform === platform ? " active" : ""}`;
    button.type = "button";
    button.style.setProperty("--accent", platformColors[index % platformColors.length]);
    button.innerHTML = `<span class="platform-icon">${platformGlyphs[platform] || platform.slice(0, 5).toUpperCase()}</span><strong>${labels.get(platform)}</strong><small>${count} 款游戏</small>`;
    button.addEventListener("click", () => {
      state.platform = state.platform === platform ? "all" : platform;
      state.mode = "all";
      document.querySelectorAll(".chip").forEach(chip => chip.classList.toggle("active", chip.dataset.filter === "all"));
      renderPlatforms();
      renderGames();
      document.querySelector("#games").scrollIntoView({ behavior: "smooth" });
    });
    els.platformGrid.append(button);
  });
}

function filteredGames() {
  const query = state.query.toLocaleLowerCase("zh-CN").trim();
  return state.games.filter(game => {
    if (state.platform !== "all" && game.platform !== state.platform) return false;
    if (state.mode === "featured" && !game.featured) return false;
    if (state.mode === "favorites" && !state.favorites.has(game.id)) return false;
    if (!query) return true;
    return [game.title, game.platformLabel, game.description, ...(game.tags || [])].join(" ").toLocaleLowerCase("zh-CN").includes(query);
  });
}

function renderGames() {
  const games = filteredGames();
  els.gameGrid.replaceChildren();
  els.emptyState.hidden = games.length !== 0;
  els.resultCount.textContent = `${games.length} 个结果`;
  const currentPlatform = state.games.find(game => game.platform === state.platform)?.platformLabel;
  els.libraryTitle.textContent = state.mode === "favorites" ? "我的收藏" : currentPlatform || (state.mode === "featured" ? "精选游戏" : "全部游戏");

  games.forEach(game => {
    const card = els.template.content.firstElementChild.cloneNode(true);
    const link = card.querySelector(".game-cover-link");
    link.href = `/play.html?id=${encodeURIComponent(game.id)}`;
    const image = card.querySelector("img");
    image.src = game.cover;
    image.alt = `${game.title} 封面`;
    image.addEventListener("error", () => { image.src = "/placeholder.svg"; }, { once: true });
    card.querySelector(".platform-badge").textContent = game.platformLabel;
    card.querySelector(".game-year").textContent = game.year;
    card.querySelector(".game-size").textContent = bytesToSize(game.size);
    card.querySelector("h3").textContent = game.title;
    card.querySelector(".game-info > p").textContent = game.description;
    card.querySelector(".player-count").textContent = `${game.players} 人游戏 · ${game.language}`;
    const favorite = card.querySelector(".favorite-button");
    favorite.textContent = state.favorites.has(game.id) ? "♥" : "♡";
    favorite.classList.toggle("active", state.favorites.has(game.id));
    favorite.addEventListener("click", () => {
      if (state.favorites.has(game.id)) state.favorites.delete(game.id); else state.favorites.add(game.id);
      saveFavorites();
      renderGames();
    });
    els.gameGrid.append(card);
  });
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".chip").forEach(chip => chip.classList.toggle("active", chip.dataset.filter === mode));
  renderGames();
}

function initializeTheme() {
  const saved = localStorage.getItem("time-arcade-theme");
  const theme = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = theme;
}

async function init() {
  initializeTheme();
  try {
    const [catalogResponse, configResponse, authResponse] = await Promise.all([fetch("/api/games"), fetch("/api/config"), fetch("/api/auth/me")]);
    if (!catalogResponse.ok || !configResponse.ok || !authResponse.ok) throw new Error("游戏库接口不可用");
    const catalog = await catalogResponse.json();
    const config = await configResponse.json();
    const auth = await authResponse.json();
    if (!auth.user) return location.href = `/account.html?next=${encodeURIComponent(location.pathname)}`;
    state.games = catalog.games || [];
    els.brandName.textContent = config.brandName;
    els.tagline.textContent = `${config.tagline}。支持电脑、手机、手柄与本地存档。`;
    document.title = config.brandName;
    els.gameCount.textContent = state.games.length;
    els.platformCount.textContent = new Set(state.games.map(game => game.platform)).size;
    const accountLink = document.querySelector("#accountLink");
    accountLink.textContent = `◉ ${auth.user.username}`;
    accountLink.classList.add("signed-in");
    document.querySelector("#adminLink").hidden = auth.user.role !== "admin";
    document.querySelectorAll("[data-local-rom-link]").forEach(link => { link.hidden = !config.allowLocalRoms; });
    renderPlatforms();
    renderGames();
  } catch (error) {
    els.emptyState.hidden = false;
    els.emptyState.querySelector("h3").textContent = "游戏库暂时无法读取";
    els.emptyState.querySelector("p").textContent = error.message;
  }
}

els.searchInput.addEventListener("input", event => { state.query = event.target.value; renderGames(); });
document.querySelectorAll(".chip").forEach(chip => chip.addEventListener("click", () => setMode(chip.dataset.filter)));
els.favoriteFilter.addEventListener("click", () => { setMode("favorites"); document.querySelector("#games").scrollIntoView({ behavior: "smooth" }); });
els.themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("time-arcade-theme", next);
});
els.menuToggle.addEventListener("click", () => els.nav.classList.toggle("open"));
els.nav.addEventListener("click", event => { if (event.target.closest("a,button")) els.nav.classList.remove("open"); });

init();
