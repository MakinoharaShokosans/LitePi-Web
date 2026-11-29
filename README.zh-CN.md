# LitePi-Web

[English](README.md) · 中文

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-informational.svg)](package.json)

面向 **pi** 编程 agent 的浏览器控制台：它通过一个小的 HTTP 桥接驱动真实的
`pi --mode rpc` 进程，并把它们做的事画成一台工程仪器的样子。

![控制台在一个活跃会话上：工具调用在对话流里折叠成单行，项目目录开在右侧抽屉里](docs/screenshot.png)

_一个会话正在处理一个长任务：每个工具调用是一行、带着它的耗时，引出它的思考折叠收起，
项目目录开在右边。_

它是给 TUI 没有的那块屏幕做的：一页上多个对话，你读另一个时其中一个仍在跑，pi 知道的
每个项目都在同一条侧栏里，手机上也是同一个控制台。没有任何托管——桥接由你自己启动。

- **每个对话一个进程。** 切换会话只改变视图对着哪个进程说话，所以进行中的回合会继续跑。
- **为工具输出而建的对话流。** 只读调用折叠成一行，`edit` 显示 diff，长输出在有界框里
  滚动，ANSI 颜色变成可读的颜色，失败则是一张写着下一步动作的卡片。
- **控件都有名字的输入框。** 模型与思考级别、引导还是追问、图片、`@file`、`/` 命令——
  是词，不是符号。
- **pi 自己的会话。** 侧栏是 pi 会话目录之上的项目树；右侧抽屉读会话和工作区树。
- **不是 fork。** 桥接从不重新实现 agent：模型、工具、技能、扩展和供应商密钥都是你装好
  的 pi 本来就有的。

```text
browser ──HTTP+SSE──> bridge (node) ──JSONL──> pi --mode rpc (one per session)
```

> **非官方。** 与 pi 作者无从属关系，也未获其认可。
> **界面文案目前是中文**；代码与注释是英文。

## 安装

- **Node ≥ 22.18** —— 桥接是直接由 Node 跑（原生类型擦除）的 TypeScript，所以服务端没有
  构建步骤。Node 20 会因语法报错。
- **pi 已安装并配置好** —— `pi` 在 `PATH` 上（或 `LITEPI_PI_BIN`），agent 目录在
  `~/.pi/agent`（或 `PI_CODING_AGENT_DIR`），以及至少一个供应商密钥。针对
  `@earendil-works/pi-coding-agent` 1.7.0 构建并测试。
- 没有别的：4 个运行时依赖（react、react-dom、marked、dompurify）。

```bash
pnpm install                                       # pnpm-lock.yaml 是依赖的唯一出处
cp litepi.config.example.json litepi.config.json   # 可选：默认值已经能用
pnpm run build                                     # dist/web
pnpm start                                         # bridge + 已构建的界面，http://127.0.0.1:4319
./bin/litepi-web doctor                            # 启动检查：只报告，不启动任何东西
```

`litepi.config.json` 里有 `host`、`port`、`password` 和三个行为开关；示例只监听回环地址、
不带密码，且被 gitignore——一旦装着密码，它就是机密。一次性运行让环境变量胜出：
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start`。

### 密码

监听 `0.0.0.0` 的桥接必须有密码——它握着你的 shell 和供应商密钥，所以 `litepi-web` 在没有
密码时拒绝在通配地址上启动。4 到 8 个字母和数字（手机键盘得能敲）；浏览器问一次，之后
保留 30 天的 cookie。从手机访问请走 Tailscale 或 TLS 反代：密码是明文穿过 HTTP 的。

### 开发

```bash
pnpm dev       # 桥接 :4319 与 Vite :5174 一起跑
pnpm test      # vitest
pnpm run check # 类型检查 + 供应商表是否最新
```

没有桥接时，界面回落到浏览器内的演示传输层，顶栏显示 `DEMO TRANSPORT`。

## 控制台

**会话与进程。** 一个会话文件一个 pi 进程。切换会话只改变视图对着哪个进程说话，所以没有
东西被中止、也没有东西被重新从磁盘读取；桥接从不发送 pi 的 `switch_session`。同一目录下的
两个会话除了目录不共享任何东西，因此可以同时跑。在别处运行的会话在自己的行上转圈，已结束
的留下一个圆点直到你打开它。闲置一小时的会话会被停止，下次点击时从其文件重启。

**新对话从点击开始。** `＋`、`Ctrl+N` 或 `/new` 在第一条消息之前就启动 pi，所以模型与推理
菜单立即可用，而不是耗掉一个回合才解锁。离开一个空对话会删掉它（`丢弃这个空会话` 做同样的
事且不必离开）——除非有回合、排队的消息或压缩正在进行。

**输入框。** `Enter` 发送，`Shift+Enter` 加一行，`Esc` 按两次停止正在运行的回合。模型与推理
在左角；`＋` 打开带文字的菜单（附加图片 / 引用工作区文件 / 快捷指令 / 压缩上下文），而不是
发送。`/` 补全 pi 的命令与技能，`@` 补全文件路径——`Tab` 把引用作为文本插入，`Shift+Tab`
改为内联文件内容。回合运行时，发出的消息要么立即插入，要么排队到回合结束。

**对话流。** 一个回合一个块：你问的、pi 做了什么、它回答了什么。只读工具调用折叠成一行；
`edit` 显示 diff，`bash` 显示命令、退出状态与输出；失败是带重试的卡片。压缩留下一个可展开
的接缝。这一列占面板 70% 并居中，输入框与代码块共享同一条宽度。

**右侧抽屉。** 两个只读面板，在顶栏各有一个按钮：会话检视（`Ctrl+I`）显示会话 id、日志
路径、token 明细与上下文占用；项目目录显示工作区树，点击文件把它的 `@path` 追加到输入框。

![会话检视面板：会话 id 与日志路径带复制按钮，上下文占用仪表，token 明细](docs/drawer-session.png)

更多截图：[项目目录](docs/drawer-files.png) · [一部手机](docs/narrow.png)。

**设置。** 设置按钮在侧栏最下面（`Ctrl+,`），打开后左侧是一列主题，每个主题一行：保存的代价
各不相同，界面不该假装一样。

- **会话**——运行中的 pi 能立刻接受的通用开关：自动压缩、两种排队模式。不用重启。
  会话名不在这里改，它属于侧栏那一行（右键菜单）。
- **Skills**——pi 在这里会挂出的每个技能，只有一份列表，来自 agent 目录、`~/.agents` 和项目；
  每行给出它用来路由的 description 和来源标记，点一行弹出窗口看整份 `SKILL.md`。pi 会跳过的
  技能会写明原因；一个技能都没有时，中间是一个图标和一句怎么加。
- **MCP**——`mcp.json` 声明的服务器，同样只有一份列表：已加载还是被挡住、哪种传输方式，点一行
  弹出窗口看它实际跑的命令，以及决定它是否加载的那条项目信任。
- **API 端点**——默认模型（供应商、模型、思考级别，写进 `settings.json`）以及供应商本身：
  `models.json` 与 `auth.json`，密钥只写不读回。
- **外观**——纸面或蓝图，只影响这个浏览器。
- **项目**——这个目录带了什么（`.pi` 文件、MCP 声明、提示词文件）以及项目信任如何决定它们是否
  加载。只读。
- **账户**——bridge 要不要口令，以及退出登录。

![设置对话框：左侧一列主题，右边 Skills 只有一份列表](docs/settings.png)

**键盘。** `Ctrl+B` 侧栏，`Ctrl+I` 会话检视，`Ctrl+N` 新建会话，`Ctrl+K` 侧栏搜索，
`Ctrl+,` 设置，`Esc` 停止（两次）。1100px 以下侧栏变成抽屉、右侧抽屉变成覆盖层；700px 以下顶栏退为图形，所以
四个控件能排在一行。

**添加项目。** 添加项目打开的是目录浏览器，不再让用户手打路径：由桥接列出它自己那台机器的文件系统，
所以 Fedora（`/`、主目录、`/media` 与 `/run/media` 挂载点）和 Windows（每个盘符一个入口）表现一致，
`~`、上级按钮和筛选都在。路径不在浏览器里拼接——每一行显示的都是桥接拼好的绝对路径，
所以 `C:\Projects` 不会在传输中变成 `/Projects`。路径框仍然可以粘贴，已有会话的项目也照旧列出。

## 桥接层

### 供应商与密钥

插头按钮编辑 pi 读取模型访问的两个文件：`models.json`（带 `baseUrl`、`api`、`models[]` 的
供应商）和 `auth.json`（`pi auth login` 存下的密钥）。密钥是只写的——桥接从不回传密钥，
只说它来自哪里。保存会重启该工作区的 pi，因为 pi 只在启动时读这两个文件；有回合在跑时，
面板改为只提供 重载 pi 并说明原因。测试连接对供应商的模型列表发一次只读 `GET`，所以写错的
URL 也花不了钱。

同一个面板也覆盖 `models.json` 的其余字段：`headers`（只读出名字，值单向写入）、`compat`、
`authHeader`、`oauth: "radius"`、每个模型的 `cost` 与 `samplingParams`，以及给 pi 自带模型用的
`modelOverrides` —— 逐字段合并，所以只写了 `cost.input` 的覆盖不会动到这个模型别的价格。

### 启动检查

开始监听之前，桥接检查它即将运行的这台机器：Node、`pi` 可执行文件、agent 目录及其
`sessions/`、pi 读取的五个文件的语法、已构建的界面、空闲磁盘（低于 200 MB 告警）、cookie
secret，以及磁盘上的项目。目录已消失但父目录仍在的项目会被安静地移除——它的会话文件夹是
**移动**到 `<agentDir>/litepi-web/trash/<timestamp>/` 并附一份 `manifest.json`，从不删除。
`litepi-web doctor` 打印同一份报告，外加下次启动会做的改动。

### 配置

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `LITEPI_HOST` | `127.0.0.1` | bridge 监听地址 |
| `LITEPI_PORT` | `4319` | bridge 端口 |
| `LITEPI_CWD` | `process.cwd()` | 首先打开的工作区，也是不带 `cwd` 的请求所用的默认值 |
| `LITEPI_PI_BIN` | `pi` | pi 可执行文件 |
| `LITEPI_PI_ARGS` | 空 | 在每个会话的 `--session <file>` 和 `--mode rpc` 之前的额外参数 |
| `LITEPI_PASSWORD` | 取自文件 | 登录密码；当 `host` 是通配地址时必填 |
| `LITEPI_STARTUP_OPEN` | `0` | `1` 在启动时就启动上次停留工作区的 pi 进程 |
| `LITEPI_IDLE_TIMEOUT_MS` | `3600000` | 进程被停止前的空闲预算；`0` 表示从不回收 |
| `LITEPI_OPEN` | `0` | `1` 让 `bin/litepi-web` 在浏览器中打开 URL |
| `LITEPI_ALLOW_ORIGINS` | 空 | 额外允许的来源，逗号分隔（`pnpm dev` 会设置 Vite 来源） |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | 从何处列举会话 |
| `LITEPI_STATE_FILE` | `<agentDir>/litepi-web/workspaces.json` | 记住的工作区以及最后活跃的那个 |

不是合法 JSON 的 `litepi.config.json` 是致命的——桥接宁可停下，也不让每个设置悄悄回退到
默认值。写错的值或不认识的键只会告警，并点名那个键。

### API

`/api` 下除 `/api/events`（SSE，承载标注了 `workspace` 与 `session` 的 pi 会话事件）之外都是
JSON。请求指明工作区（GET 用 `?cwd=`，POST 用体内的 `cwd`）和会话（`X-Pi-Session` 头，
百分号编码），因为会话 id 就是文件路径。错误体是 `{error}`，状态码说明是谁的错：`400` 无法
使用的请求体、`403` 工作区之外的路径、`404` 不存在的名字、`409` 过期的那个、`413` 超出
上限、`502` 请求背后的 pi 失败。

`/api/bootstrap` · `/api/state` · `/api/messages` · `/api/files` · `/api/preflight` ·
`/api/workspaces` · `/api/sessions` · `/api/auth` · `/api/session/{new,open,stop,rename,delete,fork}` ·
`/api/workspace/{close,forget,delete}` · `/api/prompt` · `/api/abort` · `/api/queue/clear` ·
`/api/model` · `/api/thinking` · `/api/compact` · `/api/providers{,/key,/probe,/remove,signout}` ·
`/api/models/reload` · `/api/diff` · `/api/revert`

路由表在 `server/routes.ts`，线协议在 `shared/types.ts`——两边 import 同一个文件，所以浏览器
不可能与桥接不一致。

### 代码结构

```text
shared/types.ts        wire contract shared by the bridge and the browser
server/                config, workspace pool, pi child process, provider and key files,
                       file listing, session listing, routes, http
web/src/api/           browser client, demo transport, view types
web/src/state/         reducer that turns pi events into turns and timeline entries
web/src/primitives/    design-system pieces (modals, dropdowns, tip layer)
web/src/features/      sidebar, telemetry bar, stream, composer, drawer, extension prompts
web/src/tokens/        design tokens and global resets
```

## 说明

- 1.0 之前（`0.1.x`）。bridge API 与 `litepi.config.json` 仍可能在小版本之间变化；对话、
  工作区与设置可跨升级保留，因为它们存放在 pi 的 agent 目录中，而非本应用内。
- SSE 推送每个工作区；浏览器丢弃未在展示的会话的帧，因此在后台运行的 agent 无法污染正在
  绘制的会话。
- 每个控件都自报名称：引导提示（`新建会话 · Ctrl+N`）在悬停或聚焦时出现，点击即隐藏，
  3.5 秒后过期。
- Markdown 用 DOMPurify 净化。模型输出中的远程图片显示为带链接的占位符，不会加载：图片是
  markdown 唯一能让浏览器不经点击就发起的请求。
- 携带外来 `Origin` 的请求，以及指向本 bridge 不应答的 `Host` 的请求，一律拒绝。脚本或
  `curl` 两者都不发送，所以这道防护只拦你访问的页面。

## 许可证

MIT —— 见 [LICENSE](LICENSE)。安全模型与问题报告方式：[SECURITY.md](SECURITY.md)。
参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)。
