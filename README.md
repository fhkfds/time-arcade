# 时光游戏厅

一个适合家庭网络或个人服务器的在线模拟器游戏库。界面参考了 `zaixianwan.app` 的紧凑分类导航与 `oldgame.io` 的卡片式游戏首页，但品牌、样式与代码均为独立实现。

项目使用原生 Node.js 提供游戏目录、权限管理和大文件分段读取，前端使用 EmulatorJS 启动模拟器。无需外部数据库；账号、权限、网站设置和存档都保存在挂载到宿主机的 `data` 目录中。

## 立即启动

默认 Compose 会直接从 Docker Hub 拉取公开镜像 [`fhkfds/time-arcade:latest`](https://hub.docker.com/r/fhkfds/time-arcade)，NAS 不需要安装 Node.js，也不需要在本地构建镜像。

把 `docker-compose.yml`、`data` 和 `library` 放在同一个目录，例如：

```text
/vol1/docker/time-arcade/
├── docker-compose.yml
├── data/
└── library/
    ├── games.json
    ├── covers/
    └── roms/
```

在飞牛的 Docker Compose / 项目功能中选择该目录里的 `docker-compose.yml` 并启动。Compose 会把 `library` 以只读方式挂载到容器，把 `data` 以可写方式挂载到容器：

- `library` 保存 ROM、封面和游戏资料；
- `data` 保存管理员、玩家账号、网站设置、日志和全部存档。

也可以在 NAS 终端进入项目目录后执行：

```bash
docker compose pull
docker compose up -d
```

局域网浏览器打开：`http://飞牛NAS的IP:8090`

停止服务：

```bash
docker compose down
```

### 更新镜像

发布新版本后，在 Compose 目录执行：

```bash
docker compose pull
docker compose up -d --force-recreate
```

更新只替换容器和镜像，不会覆盖宿主机上的 `data` 与 `library`。不要删除这两个目录，也不要随意修改它们的挂载路径。

如果开发者需要从源码本地构建，可以改用：

```bash
docker compose -f docker-compose.build.yml up -d --build
```

项目自带一个完全自制的 `霓虹方块` NES 演示 ROM，用于确认模拟器链路是否正常，不包含商业游戏内容。

## 管理员、玩家账号与云存档

本站采用管理员邀请制，不开放公开注册。已有安装升级后，`users.json` 中最早创建的账号会自动成为唯一管理员，其余账号成为普通玩家；全新安装第一次打开网站时，会显示一次性的管理员初始化界面。

管理员登录后可从「管理后台」：

- 创建普通玩家账号；
- 重置玩家密码；
- 停用或恢复玩家账号，停用不会删除存档；
- 修改网站名称、首页标语、账号上限和 EmulatorJS 地址；
- 控制登录玩家能否打开本地 ROM，以及跨域隔离模式。

普通玩家只能进入游戏库、游玩游戏并管理自己的存档。未登录访问首页或播放器会自动跳转到登录页，游戏列表、服务器 ROM 和本地 ROM 功能也无法使用。

每个玩家账号拥有独立的：

- 服务器云存档；
- 模拟器本地存档命名空间；
- 游戏设置和按键配置命名空间。

播放器右上角的「画面大小」可以在 45%–100% 之间调整，默认是 78%。设置会按账号保存在当前浏览器中；模拟器全屏模式不受该比例限制。

播放器右下角提供站点自己的「存档管理」：

- 手动存档槽位数量不固定，每次保存都会按顺序自动创建下一个编号；
- 「保存当前进度」直接上传到新槽位，不会触发浏览器下载；
- 点击任意存档行上的「加载」，即可从服务器读取对应槽位并立即恢复；
- 每个槽位都提供「删除」按钮，确认后会从当前账号的服务器空间移除；
- 删除中间槽位后，后续槽位会自动向前补位并连续编号；
- 每 60 秒覆盖一份独立的自动存档；
- 只有明确点击「导出」才会下载 `.state` 文件；
- EmulatorJS 内置的保存、加载、快速保存和存档文件按钮已隐藏，避免与服务器存档混淆。

模拟器每 30 秒检查一次游戏内存档变化，有变化时自动写入 NAS 的 `data/saves`。再次进入游戏时，会先读取当前账号对应的云存档。同一浏览器切换账号也不会串档。

账号密码使用随机盐和 `scrypt` 哈希保存，登录凭证使用 HttpOnly Cookie。外网访问必须配置 HTTPS。

账号及存档数据位于：

```text
data/
├── users.json
├── settings.json
├── session-secret
├── saves/
├── states/
└── logs/
```

请把整个 `data` 文件夹加入 NAS 的定期备份。不要单独删除 `session-secret`，否则已有账号会被强制退出登录。

账号数量上限默认是 100，可直接在管理后台修改，无需调整代码或重启容器。公开注册接口始终关闭，只有管理员能够创建普通玩家账号。

### 忘记密码

在 Compose 项目目录执行：

```bash
docker compose exec -it time-arcade node scripts/reset-password.js "用户名"
docker compose restart time-arcade
```

按照提示输入两次新密码。输入内容只显示为 `*`。重置不会删除该账号的云存档，但会让之前的登录状态失效，需要使用新密码重新登录。

## 系统日志

服务会把启动、登录成功或失败、账号管理、网站设置和请求错误写入两处：

- Docker 标准输出：在飞牛 Docker 容器日志中查看，或执行 `docker compose logs -f time-arcade`；
- 持久化日志：`data/logs/app.log`，也可以在管理员后台的「系统日志」面板查看、搜索、筛选和清空。

网页日志接口只允许管理员访问，普通玩家会得到 `403`。日志不会记录密码、登录 Cookie 或 ROM 内容。Compose 已限制 Docker 日志为每个 10 MB、最多保留 3 个文件；应用日志达到 5 MB 后也会自动轮转。

## 加入自己的游戏

1. 把你合法拥有或获授权的 ROM 放入 `library/roms`。可以建立子文件夹。
2. 刷新网页。系统会按扩展名自动识别平台并显示游戏。
3. 如需中文名称、封面和简介，编辑 `library/games.json`。

封面放在 `library/covers`。推荐使用 `16:10` 或 `8:5` 的 JPG、PNG、WebP、SVG 图片。

封面支持按文件名自动匹配。例如：

```text
library/roms/gba/宝可梦/口袋妖怪绿宝石.gba
library/covers/gba/宝可梦/口袋妖怪绿宝石.jpg
```

即使封面没有放在相同子目录，只要整个 `covers` 中只有一张同名图片，也可以自动匹配。支持 `.jpg`、`.jpeg`、`.png`、`.webp`、`.svg` 和 `.avif`。

匹配顺序为：`games.json` 明确指定的封面 → 相同子目录的同名封面 → `covers` 中唯一的同名封面 → 默认占位图。如果不同目录存在多张同名封面，建议保持对应的子目录结构或在 `games.json` 中明确指定。

元数据示例：

```json
{
  "id": "my-game",
  "title": "我的游戏",
  "file": "nes/my-game.nes",
  "platform": "nes",
  "cover": "my-game.webp",
  "description": "游戏简介",
  "year": "1990",
  "players": "2",
  "language": "中文",
  "tags": ["动作", "双人"],
  "featured": true
}
```

常用平台值：

| 平台 | `platform` | 常见格式 |
|---|---|---|
| 红白机 / NES | `nes` | `.nes` `.fds` |
| 超级任天堂 | `snes` | `.sfc` `.smc` |
| Nintendo 64 | `n64` | `.n64` `.z64` |
| Game Boy | `gb` | `.gb` `.gbc` |
| Game Boy Advance | `gba` | `.gba` |
| Nintendo DS | `nds` | `.nds` |
| 世嘉 MD | `segaMD` | `.md` `.gen` `.smd` |
| PlayStation | `psx` | `.cue` `.chd` `.pbp` |
| PSP | `psp` | `.iso` `.cso` |
| 街机 | `arcade` | `.zip` |

光盘游戏建议转换成单个 `.chd` 文件。`.cue + .bin` 多文件组合需要额外整理，不建议只放 `.cue`。

## 模拟器文件来源

默认配置使用 EmulatorJS 官方稳定版 CDN：

```yaml
EJS_DATA_PATH: "https://cdn.emulatorjs.org/stable/data/"
```

因此第一次打开某个平台时，访问设备需要能连接该地址。游戏 ROM 仍然只从你的服务器读取。

如果需要完全离线运行，可从 [EmulatorJS 官方发布页](https://github.com/EmulatorJS/EmulatorJS/releases)下载稳定版，将其中包含 `loader.js` 的 `data` 目录放到 `emulatorjs/data`，然后在 `docker-compose.yml` 中增加：

```yaml
environment:
  EJS_DATA_PATH: "/emulatorjs/data/"
  ENABLE_CROSS_ORIGIN_ISOLATION: "true"
volumes:
  - ./library:/app/library:ro
  - ./emulatorjs:/app/public/emulatorjs:ro
```

完整发布包较大，所以没有直接放进本项目镜像。

## 外网反向代理

服务映射到宿主机 `8090` 端口，容器内部仍监听 `8080`。外网访问建议绑定域名并启用 HTTPS。

- Nginx 示例：[proxy/nginx.conf.example](proxy/nginx.conf.example)
- Caddy 示例：[proxy/Caddyfile.example](proxy/Caddyfile.example)

反代后测试以下地址：

- `https://你的域名/api/health` 应显示 `{"ok":true}`
- 首页封面正常显示
- 演示游戏能够启动
- 模拟器菜单可保存和读取存档

如果代理服务器和 Docker 不在同一台机器，把示例中的 `127.0.0.1:8090` 改成 Docker 主机的局域网地址。

## 可调整的环境变量

| 变量 | 默认值 | 用途 |
|---|---|---|
| `PORT` | `8080` | 容器监听端口 |
| `BRAND_NAME` | `时光游戏厅` | 顶部网站名称 |
| `LIBRARY_PATH` | `/app/library` | 游戏库目录 |
| `EJS_DATA_PATH` | 官方稳定版 CDN | EmulatorJS 的 `data` 目录 |
| `ENABLE_CROSS_ORIGIN_ISOLATION` | `false` | 自托管模拟器时为 PSP 等线程核心开启隔离标头 |
| `MAX_USERS` | `100` | 最多允许的账号数量 |
| `DATA_PATH` | `/app/data` | 账号和云存档目录 |

## 数据与版权说明

本项目不提供商业 ROM、BIOS、游戏封面包或下载源。请只发布你自己制作、进入公有领域，或你明确获权使用的内容。面向公网开放前，也应确认所在地法律以及域名、主机服务商的相关要求。

收藏仍保存在玩家浏览器中；已登录用户的游戏内存档和站点即时状态槽位会同步到 NAS。部分模拟器核心设置仍可能只保留在浏览器中。
