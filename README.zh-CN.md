# LitePi-Web

[English](README.md) · [中文](README.zh-CN.md)

**pi** 编程 agent 的浏览器控制台。一个会话一个真实的 `pi --mode rpc` 进程，所以你在读另一个
会话时，这边的回合照旧在跑 —— 笔记本上是这样，兜里的手机上也是这样。没有任何人替你托管：
bridge 你自己起。

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%BC%94%E7%A4%BA-%E7%9B%B4%E6%8E%A5%E6%89%93%E5%BC%80-2b6cb0.svg)](https://makinoharashokosans.github.io/LitePi-Web/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.22-informational.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-1305-brightgreen.svg)](test/)

![真实会话：工具调用折成单行，右侧抽屉打开着项目目录](docs/screenshot.png)

_一个会话正在做一件长活：每个工具调用一行，带耗时；带它走到那一步的思考已折叠；右侧打开着
项目目录。上面那个链接跑的是同一套控制台，只是会话是脚本化的 —— 先点开玩，再决定要不要装。_

## 试一下

- **[打开在线演示 →](https://makinoharashokosans.github.io/LitePi-Web/)** —— 不用装任何
  东西。它就是这套控制台，只是把传输层换成了内置样例：会话、工具卡、收拢、设置左栏、右侧抽屉
  都是真的，回答是脚本，页面顶部的横条也是这么说的。
- **接你自己的 pi** —— 三条命令，见下。

## 为什么有它

TUI 是一个终端里的一个会话。这个项目要解决的是那个窗口装不下的部分：

- **一个会话一个进程。** 切会话只是切换"视图和哪个 `pi --mode rpc` 进程说话"，所以正在跑的
  回合不会被打断，也不会从磁盘重读一遍。同一个项目的两个会话除了目录之外不共享任何东西。
- **不是 fork。** bridge 不重新实现 agent：模型、工具、skills、MCP、provider key 全是你
  pi 里已有的那一套。它读的是 pi 自己读的 `settings.json`、`models.json`、`auth.json`，
  推给浏览器的也是 pi 自己的会话事件。
- **为工具输出而做，不是为聊天。** 只读调用折成一行，`edit` 出 diff，`bash` 出命令与退出
  码，超长输出在固定高度里滚动，ANSI 变成能读的颜色，失败是一张带下一步动作的卡。

| | pi 的 TUI | LitePi-Web |
| --- | --- | --- |
| 同时多个对话 | 一个终端一个 | 每个一个独立进程，一次点击之间 |
| 手机上用 | — | 可以（放进 Tailscale 或反代 TLS；口令走的是明文 HTTP） |
| 看一个你没在跑的会话 | 再开一个终端 | 侧栏，直接读 pi 的会话目录 |
| 很长的对话 | 往上滚 | 更早的回合收拢成一张卡，点开即还原 |
| provider key、skills、MCP | 磁盘上的文件 | 一个对话框；key 只写不读 |
| 需要装什么 | pi | pi，以及 Node ≥ 22.22 |

## 安装

**前提。** Node ≥ 22.22（bridge 是 Node 直接跑的 TypeScript，服务端没有构建步骤），以及一个
能用的 pi：`pi` 在 `PATH` 上、agent 目录在 `~/.pi/agent`、至少配好一个 provider。对着
`@earendil-works/pi-coding-agent` 1.7.0 开发与验证。运行时依赖：四个（`react`、
`react-dom`、`marked`、`dompurify`）。

```bash
pnpm install                                       # pnpm-lock.yaml 是唯一锁文件
pnpm newstart                                      # 先构建再启动：bridge + UI 在 :4319
pnpm run build                                     # 只产出 dist/web
pnpm start                                         # 启动已有的 dist/web
./bin/litepi-web doctor                            # 启动自检：只报告，不启动任何东西
```

想用文件而不是环境变量来配 `host`、`port`、`password` 和三个行为开关，就把
`litepi.config.example.json` 复制成 `litepi.config.json` —— 示例只监听回环、不设口令，并且
这个文件被 gitignore 掉了（写了口令它就是密钥）。临时跑一次则让环境变量赢：
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start`。

**口令。** 绑在 `0.0.0.0` 上的 bridge 必须有口令 —— 它握着你的 shell 和 provider key，所以
`litepi-web` 拒绝在通配地址上无口令启动。四到八位字母数字（手机键盘得打得动）；浏览器问一次，
然后留 30 天的 cookie。

**从源码部署（不提供打包产物）。** GitHub 仓库只保存源码；`dist/` 和 `node_modules/` 被忽略，不会提交构建结果或依赖目录。请在实际运行 bridge 的机器上安装依赖并本机构建：

```bash
# 1. 安装 Node.js 22.22.2+ 和 pnpm 12.9.1（可用 Corepack 管理 pnpm）
corepack enable

# 2. 安装 pi，并按 pi 的常规方式配置至少一个 provider
#    确认 pi 可运行，且 ~/.pi/agent 目录存在

# 3. 在需要运行服务的机器上拉取源码
git clone https://github.com/MakinoharaShokosans/LitePi-Web.git
cd LitePi-Web
pnpm install --frozen-lockfile

# 4. 从源码构建网页，再启动 Node bridge
pnpm run build
pnpm start
```

打开 `http://127.0.0.1:4319`，使用期间保持服务进程运行。`pnpm start` 提供本机生成的 `dist/web`，不会下载预编译包；也可以用 `pnpm newstart` 一条命令完成构建和启动。只检查启动条件、不启动服务：`./bin/litepi-web doctor`。bridge 等 HTTP 真正监听后才报告地址；启动检查和 Pi 会话状态分开报告，默认按需启动 Pi。

**配置。** 可选地从仓库自带的示例复制配置：

```bash
cp litepi.config.example.json litepi.config.json
```

配置文件放在仓库根目录，可设置 `host`、`port`、`password`、`startup.openSession`、`session.idleTimeoutMs` 和 `allowOrigins`；环境变量优先于文件。仅本机使用时默认监听回环地址，不必设置口令。需要远程访问时，必须配置 4–8 位字母数字口令，并使用可信的私有网络或 TLS 反向代理：

```bash
LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=Abcd12 pnpm start
```

不要将 bridge 直接暴露到公网：没有 TLS 时，浏览器口令以 HTTP 传输。反向代理须保留 SSE 流，尤其不要缓冲 `/api/events`，并且不要缓存 `/api` 响应。优先让 bridge 只监听本机，由 Tailscale 或 TLS 代理提供远程入口。常见覆盖项包括 `LITEPI_PORT`、`LITEPI_CWD`、`LITEPI_PI_BIN`、`PI_CODING_AGENT_DIR` 和 `LITEPI_STATE_FILE`，完整列表见下文。

**持续运行。** 个人使用可在终端或 `tmux` 中运行 `pnpm start`。服务器上可交给 systemd 等系统服务管理器：工作目录设为源码仓库，使用拥有 pi agent 目录的普通用户运行 `pnpm start`，并通过服务管理器的受保护环境配置提供环境变量。更新源码后先运行 `pnpm run build`，再重启服务。不要用 root 运行，也不要提交 `litepi.config.json`、`.env`、pi 凭据、会话数据或本机生成的 `dist/`。

**开发与检查。** `pnpm dev` 同时启动 Vite 和 bridge，访问 `http://127.0.0.1:5174`；`pnpm test`、`pnpm run check`、`pnpm run build` 分别验证测试、边界／目录／类型，以及生产 UI 构建。GitHub Pages 上的演示是独立静态构建，不能连接你本机的 bridge。

## 控制台

<details>
<summary><b>会话与进程</b></summary>

一个会话文件一个 pi 进程。切会话只换"视图和谁说话"，所以什么都不会被中断，也不会重读磁盘；
bridge 从不给 pi 发 `switch_session`。在别处跑着的会话，它那一行会转圈；跑完的会话留一个点，
直到你打开它。空闲一小时后进程被停掉，下次点击时从它的文件重新起来。

`＋`、`Ctrl+N` 或 `/new` 会在第一条消息之前就把 pi 起起来，所以模型和思考级别菜单立刻可用，
不必等一个回合。别的都不会：加载控制台、切换项目、登录、删除会话都只是把磁盘上的内容画出来，
第一条消息会把 pi 起起来 —— 想先要菜单，就点会话那一行。离开一个空会话就把它删掉，除非有回合、
排队消息或压缩正在进行；删掉眼前这个会话，留下的是"项目开着、什么都没打开"，而不是顺手把下一个
会话起起来。
</details>

<details>
<summary><b>对话区</b></summary>

一个回合一块：你问的、pi 做的、它答的。只读工具调用折成一行；`edit` 出 diff，`bash` 出命令、
退出码和输出；失败是带重试的卡。

两种收拢，两个尺度。一段很长的连续工作只留最新五步，其余收进一行
（`共 48 步 · 思考 24 · 执行 24`），因为那些卡正是你会滚过去的部分。而超过四轮的对话，最新三轮
完整保留，更早的全部收进一张卡：`以上 3 轮已收拢 #1–#3`，并且在侧边轨上占一个自己的节点，
这样被收拢的对话不会被悄悄改写成"只有三轮"。上下文压缩留下的接缝画在折叠发生的位置，连续多次
折叠只占一行，而且接缝本身永远不会被折掉。

正文列占面板宽度的 70%、居中，和输入框、代码块同宽。
</details>

<details>
<summary><b>输入区</b></summary>

`Enter` 发送，`Shift+Enter` 换行，`Esc` 两下停止正在跑的回合。左侧是模型和思考级别；`＋`
打开的是文字菜单（附加图片 / 引用工作区文件 / 快捷指令 / 压缩上下文）而不是直接发送。`/`
补全 pi 的命令与 skills，`@` 补全文件路径 —— `Tab` 把引用当文本插入，`Shift+Tab` 把文件内容
内联进去。回合进行中，一条提问要么立即插入，要么排到回合结束时发送。

从按下发送到 pi 的第一帧之间，列表自己会说话：上一轮下面一条虚线加
`正在准备这一轮… 0.4s`，因为那段空白原本看起来就像已经停了。
</details>

<details>
<summary><b>抽屉、设置、键盘</b></summary>

两个只读面板，顶栏各一个按钮：会话检视（`Ctrl+I`）给出会话 id、日志路径、token 明细和上下文
仪表；项目目录是工作区树，点一下就把它对应的 `@path` 追加到输入框。桌面默认展开左侧会话栏和右侧项目目录。
目录工具栏可以复制项目根路径，也可以在运行 Bridge 的机器上打开文件管理器；远程访问不会打开浏览器所在电脑的目录，且 Bridge 主机需要运行桌面会话。

设置（`Ctrl+,`）是一个左栏，一行一个主题，因为每保存一次要付的代价不同：**会话**（运行中的 pi
当场就接的开关）、**Skills** 与 **MCP**（各是一张列表 —— 每个 pi 会在这里广播的 skill 连同它
靠什么路由的描述，每个 `mcp.json` 声明的服务器连同它是否被信任启动的判定；点一行打开文件或它
真正跑的命令）、**API 端点**（默认模型，以及 provider 本身）、**外观**、**项目**、**账户**。

按键：`Ctrl+B` 侧栏 · `Ctrl+I` 会话面板 · `Ctrl+N` 新建会话 · `Ctrl+K` 搜索 ·
`Ctrl+,` 设置 · `Esc` 停止（两下）。窄于 1100px 侧栏变成抽屉、右侧抽屉变成浮层；窄于 700px
顶栏退成图标，让四个控件挤在一行里。

![设置对话框：左栏七个主题，Skills 是一张列表](docs/settings.png)
更多：[项目目录](docs/drawer-files.png) · [会话检视](docs/drawer-session.png) ·
[手机](docs/narrow.png)。
</details>

## Bridge

<details>
<summary><b>两半怎么说话</b></summary>

```text
浏览器 ──HTTP + SSE──> bridge (node) ──stdio 上的 JSONL──> pi --mode rpc（每个会话一个）
```

`/api` 下面除了 `/api/events` 都是 JSON；`/api/events` 是 SSE，携带着 pi 的会话事件，并带上
它们来自的 `workspace` 和 `session` —— 每个标签页都收到每一帧，只画自己那一份，所以在后台跑的
agent 污染不了你眼前的对话。请求自己说明工作区（GET 用 `?cwd=`，POST 用 body 里的 `cwd`）和
会话（`X-Pi-Session` 头，百分号编码）；会话 id 就是文件路径。错误是 `{error}` 加一个能解释它的
状态码：`400` body 不可用，`403` 路径在工作区外，`404` 不存在，`409` 过期，`413` 超限，
`502` 背后的 pi 失败了。

`/api/bootstrap` · `/api/state` · `/api/messages` · `/api/files` · `/api/preflight` ·
`/api/workspaces` · `/api/sessions` · `/api/auth` · `/api/session/{new,open,stop,rename,delete,fork}` ·
`/api/workspace/{close,forget,delete}` · `/api/prompt` · `/api/abort` · `/api/queue/clear` ·
`/api/model` · `/api/thinking` · `/api/compact` · `/api/providers{,/key,/probe,/remove,signout}` ·
`/api/models/reload` · `/api/diff` · `/api/revert`

路由表在 `server/http/routes.ts`；线路契约在 `shared/types.ts`，是两边都会 import 的那一个文件，
所以浏览器不可能和 bridge 互相说错话。
</details>

<details>
<summary><b>Provider 与 key</b></summary>

插头按钮编辑 pi 用来访问模型的那两个文件：`models.json`（provider 的 `baseUrl`、`api`、
`models[]`）和 `auth.json`（`pi auth login` 存下的 key）。key 只写不读 —— bridge 永远不把它
发回来，只说它来自哪。保存会重启该工作区的 pi，因为 pi 在启动时读这两个文件；有回合在跑时，
面板改成提供"重载 pi"并说明原因。测试连接只对 provider 的模型列表发一个只读 `GET`，所以填错
URL 花不掉钱。

同一个面板也够得到 `models.json` 的其余部分：`headers`（名字读得回来，值只写）、`compat`、
`authHeader`、`oauth: "radius"`、逐模型的 `cost` 与 `samplingParams`，以及给 pi 已自带模型用的
`modelOverrides` —— 按字段合并，所以只写 `cost.input` 的覆盖会保住这个模型其它价格。
</details>

<details>
<summary><b>启动自检、配置、安全</b></summary>

在开始监听之前，bridge 先检查它即将跑在上面的这台机器：Node、`pi` 二进制、agent 目录与它的
`sessions/`、pi 启动时读的五个文件的语法、构建好的 UI、空余磁盘（低于 200 MB 警告）、cookie
密钥、记住的项目。目录已经不在但父目录还在的项目会被摘掉，它的会话文件夹被**移动**到
`<agentDir>/litepi-web/trash/<timestamp>/` 并附一份 `manifest.json` —— 从不删除。
`litepi-web doctor` 打印同一份报告。

| 变量 | 默认 | 含义 |
| --- | --- | --- |
| `LITEPI_HOST` | `127.0.0.1` | bridge 绑定地址 |
| `LITEPI_PORT` | `4319` | bridge 端口 |
| `LITEPI_CWD` | `process.cwd()` | 先打开的工作区，也是没写 `cwd` 的请求的默认值 |
| `LITEPI_PI_BIN` | `pi` | pi 可执行文件 |
| `LITEPI_PI_ARGS` | 空 | 加在每个会话的 `--session <file>` 和 `--mode rpc` 之前的额外参数 |
| `LITEPI_PASSWORD` | 取自配置文件 | 登录口令；`host` 是通配地址时必填 |
| `LITEPI_STARTUP_OPEN` | `0` | `1` 表示启动时就恢复上次工作区的 pi 进程 |
| `LITEPI_IDLE_TIMEOUT_MS` | `3600000` | 进程空闲多久被回收；`0` 表示永不回收 |
| `LITEPI_OPEN` | `0` | `1` 让 `bin/litepi-web` 顺便用浏览器打开 URL |
| `LITEPI_ALLOW_ORIGINS` | 空 | 额外允许的 Origin，逗号分隔（`pnpm dev` 会带上 Vite 那个） |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | 会话从这个目录列出来 |
| `LITEPI_STATE_FILE` | `<agentDir>/litepi-web/workspaces.json` | 记住的工作区和上次活跃的那个 |

每次启动 Bridge 都会替换状态文件旁的 `startup.log`（默认 `~/.pi/agent/litepi-web/startup.log`）。
日志按行异步写入 JSON，记录本次运行的启动检查、接口结果和 Pi 进程／RPC 耗时，不写入请求体、提示词、凭据或 Pi 原始输出。`doctor` 不会替换日志。

`litepi.config.json` 不是合法 JSON 是致命的 —— bridge 直接停下，而不是让每一项都跑默认值。
写错的值或未知的键只警告，并点出那个键名。

Markdown 用 DOMPurify 清洗；模型输出里的远程图片显示成占位符加链接，不会去加载 —— 因为图片是
markdown 唯一能让浏览器在不点击的情况下发出请求的东西。带外来 `Origin` 的请求，或者 `Host` 不是
这个 bridge 应答的请求都会被拒 —— 脚本和 `curl` 两个都不带，所以这道闸门只挡你访问的页面。
</details>

## 工程

这个仓库里的数字是检查，不是宣传：

- **1295 个测试，99 个文件**（`pnpm test`），覆盖 reducer 的状态迁移、线路契约、从磁盘分页读
  会话、接缝落点、两种收拢，以及每个样式表必须定义的类名。
- **最长文件 472 行。** 一个零依赖脚本挂在 `pnpm run check` 上：超过 500 行拒绝，超过 400 行
  警告，被豁免的文件只许变短不许变长 —— 棘轮只往一个方向转。九个千行文件已经降到零。
- **四个运行时依赖**，其中一个是 markdown 消毒器。
- **边界是闸门。** `scripts/check-boundaries.mjs` 会在浏览器 import 服务端、服务端 import
  浏览器、feature 互相 import，或者状态 reducer import React 时让构建失败。没有 linter：一个
  脚本、不装依赖树，重要的规则是那些一旦破坏就真的会坏掉分层的规则。
- **决定带着理由。** `docs/architecture.md` 是地图；[`docs/adr/`](docs/adr/) 收着五个"不给
  理由就显得随意"的选择。
- **CI** 在每次 push 和 PR 上跑类型检查、测试和构建，Node 22.22 与 24 各一遍。

## 说明

- 1.0 之前（`0.1.x`）。bridge 的 API 和 `litepi.config.json` 在小版本之间仍可能变；对话、工作区
  和设置能跨版本活下来，因为它们存在 pi 的 agent 目录里，不在这个应用里。
- 非官方项目。与 pi 的作者无关，也未获其背书。
- 界面文案目前是中文；代码、注释和这份文档是英文。
- 每个控件都自己报名：悬停或聚焦时出现一条引导（`新建会话 · Ctrl+N`），点击即消失，3.5 秒后
  超时。

## 许可

MIT —— 见 [LICENSE](LICENSE)。安全模型与漏洞上报方式：[SECURITY.md](SECURITY.md)。
参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)。
