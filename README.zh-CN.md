# LitePi-Web

[English](README.md) · 中文

[![CI](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml/badge.svg)](https://github.com/MakinoharaShokosans/LitePi-Web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.18-informational.svg)](package.json)

面向 **pi** 编程 agent 的浏览器控制台：它通过一个小的 HTTP 桥接驱动真实的
`pi --mode rpc` 进程，并把它们做的事画成一台工程仪器的样子。

![控制台在一个活跃会话上：工具调用在对话流里折叠成单行，项目目录在右侧抽屉中打开](docs/screenshot.png)

_一个会话正在处理一个长任务：每个工具调用都是一行，带着它的耗时；引出它的思考会
折叠收起；项目目录开在右边。更多截图：[会话检视](docs/drawer-session.png) ·
[项目目录](docs/drawer-files.png) · [一部手机](docs/narrow.png)。_

它是给 TUI 没有的那块屏幕做的：一页上多个对话，你读另一个时其中一个仍在跑，pi
知道的每个项目都在同一条侧栏里，手机上也是同一个控制台。没有任何托管——
桥接由你自己启动。

- **每个对话一个进程。** 切换会话只改变视图对着哪个进程说话，所以进行中的回合
  会继续跑。
- **为工具输出而建的对话流。** 只读调用折叠成一行，`edit` 显示 diff，长输出在
  有界框里滚动，ANSI 颜色变成可读的颜色，失败则是一张写着下一步动作的卡片。
- **控件都有名字的输入框。** 模型与思考级别、引导还是追问、图片、`@file`、
  `/` 命令——是词，不是符号。
- **pi 自己的会话。** 侧栏是 pi 会话目录之上的项目树；右侧抽屉读会话和工作区树。
- **不是 fork。** 桥接从不重新实现 agent：模型、工具、技能、扩展和供应商密钥
  都是你装好的 pi 本来就有的。

```text
browser ──HTTP+SSE──> bridge (node) ──JSONL──> pi --mode rpc (one per session)
```

> **非官方。** 与 pi 作者无从属关系，也未获其认可。
> **界面文案目前是中文**；代码与注释是英文。

## 目录

- **从这里开始** — [安装](#安装) · [密码](#密码) · [开发](#开发)。
- **控制台** — [会话与进程](#会话与进程) · [输入框](#输入框) ·
  [对话流](#对话流) · [右侧抽屉](#右侧抽屉) ·
  [运行控制](#运行控制) · [键盘](#键盘) · [窄屏](#窄屏)。
- **桥接层** — [供应商与密钥](#供应商与密钥) · [启动检查](#启动检查) ·
  [配置](#配置) · [Bridge API](#bridge-api) · [代码结构](#代码结构)。
- **另外** — [说明](#说明) · [许可证](#许可证)。

## 安装

- **Node ≥ 22.18** — 桥接是直接由 Node 运行（原生类型擦除）的 TypeScript，所以
  服务端没有构建步骤。Node 20 会因语法报错。
- **pi 已安装并配置好** — `pi` 在 `PATH` 上（或 `LITEPI_PI_BIN`），agent 目录在
  `~/.pi/agent`（或 `PI_CODING_AGENT_DIR`），以及至少一个供应商密钥。针对
  `@earendil-works/pi-coding-agent` 1.7.0 构建并测试。
- 没有别的：4 个运行时依赖（react、react-dom、marked、dompurify）。

```bash
pnpm install                                       # from the repo root; pnpm is the package
                                                   # manager (pnpm-lock.yaml, packageManager)
cp litepi.config.example.json litepi.config.json   # optional: the defaults already work
pnpm run build                                     # dist/web
pnpm start                                         # bridge + built UI on http://127.0.0.1:4319
./bin/litepi-web doctor                            # startup check: reports, starts nothing
```

与本文件同级的 `litepi.config.json` 持有 `host`、`port`、`password` 和三个行为开关
（`startup.openSession`、`session.idleTimeoutMs`、`allowOrigins`——只有开发代理才需要
的一份 origin 列表）。示例默认只监听回环地址、不带密码；文件本身被 gitignore，因为
一旦装着密码它就是机密。一次性运行仍然让环境变量胜出：
`LITEPI_HOST=0.0.0.0 LITEPI_PASSWORD=... pnpm start` 会带着一道密码门把它暴露到
网络上。

`./bin/litepi-web` 是启动器：一段 POSIX `sh` 脚本，它解析自己的路径（穿过符号链接），
从 `litepi.config.json` 读取 `port`，探测 `/api/health`，使得启动两次只打印 URL，
然后 `exec` 桥接。它先于一切检查 Node 下限（`>= 22.18`），若解释器更旧，就以找到的
版本退出 1。`./bin/litepi-web doctor` 跑启动检查然后退出，不提供服务；它从不启动
桥接、探测端口或打开浏览器——见 [启动检查](#启动检查)。

### 密码

监听 `0.0.0.0` 的桥接必须有密码：它握着你的 shell 和你的供应商密钥，所以
`litepi-web` 在没有密码时拒绝在通配地址上启动。示例配置留在回环地址上，不需要密码；
要从手机访问控制台，就在 `litepi.config.json` 里设 `"host": "0.0.0.0"` 和一个
`password`（或 `LITEPI_PASSWORD`）——4 到 8 个字母和数字，这是手机键盘能忍受的，
也是 `litepi-web` 会接受的。浏览器问一次，然后保留 30 天的 cookie；cookie 是对
一份持久化在状态文件旁边的密钥做的 HMAC，所以重启桥接不会把每台设备都登出。

`/api/health`、`/api/auth` 和 `/api/auth/status` 是仅有的无需 cookie 即可到达的端点；
`/api/health` 只回答 `{"ok": true}`，别的什么都不说，而 auth 那一对的存在是为了让
登录页能问一个它暂时还不被允许回答的问题。其他每个 `/api/*` 调用，包括事件流，都
需要 cookie。密码在纯 HTTP 上以明文传输：在不被信任的网络上，把桥接放到 TLS 或私有
覆盖网络后面，而不是只信任密码。

### 开发

```bash
pnpm dev                    # bridge on :4319 and Vite on :5174, together
pnpm test                   # vitest, server and web logic
pnpm run check              # type check + provider table is current
```

`pnpm dev` 同时启动两半，因为它们是同一个页面：Vite 提供 UI 并把 `/api` 代理到桥接，
所以没有桥接的 Vite 服务器会用 `ECONNREFUSED` 回答每个请求，控制台看着像坏了而不是
没启动。Ctrl-C 停掉两者，且任一方退出时另一方也被停掉，而不是留着它去提供代理错误。
两半仍然可以用 `pnpm dev:web` 和 `pnpm dev:server` 单独跑；代理像桥接一样读
`LITEPI_PORT` 和 `litepi.config.json`，所以挪过的桥接不需要在这里再改一次。它还在
`LITEPI_ALLOW_ORIGINS` 里写明自己的 origin，因为页面来自 Vite 的端口而 `/api` 落在
桥接的端口上——没有这一点，请求守卫会看到 `Origin` 与 `Host` 不一致，从而拒绝每个
POST，而登录尝试和第一次打开会话正是 POST。

没有桥接时，UI 回落到浏览器内的演示传输层（`web/src/api/mock-transport.ts`），这样
布局离线也能浏览；那时顶栏显示 `DEMO TRANSPORT`。那就是单独一个 `vite` 服务器看起来
的样子，它侧栏里的 fixture 路径（`/home/dev/…`）是演示数据，不是你磁盘上的东西。

## 控制台

### 会话与进程

一个会话就是一个 pi 进程。在侧栏切换会话只改变视图与哪个进程对话，所以在某个会话里
启动的回合会在你阅读另一个会话时继续跑——没有任何东西被中止，也没有任何东西被重新
从磁盘读取。另一种做法是 pi 自己的 `switch_session` RPC，它在一个进程内部替换会话并
中止出局的回合，所以 bridge 从不发送它。

同一目录下的会话除了目录本身不共享任何东西：其中两个可以同时运行，在本标签页或另一个
标签页；在别处运行的会话在自己的行上转圈，已结束的会话留下一个圆点，分组折叠时圆点
也显示在项目行上。项目行从不显示运行状态：一个目录可以容纳许多会话，放在那里的转圈
无法说明是哪一个在工作。bridge 不限制同时运行的数量；每个会话消耗一个 node 进程的
内存，闲置一小时的会话会被停止，并在下次点击时从其文件重新启动。

新对话从点击开始（`＋`、`Ctrl+N` 或 `/new`）：pi 在第一条消息之前就已运行，所以模型
与推理强度菜单从一开始就可用，而不是耗掉一个回合之后才解锁。空会话在屏幕上时再次
提问就是同一次点击：它复用该会话，而不是留下第二个进程和第二行。

离开一个空对话就会删除它——切换到另一个会话、另一个项目、新建一个——而
`丢弃这个空会话` 做同样的事且不必离开。进行中的回合、待发送的消息或一次压缩都
不是“空”：那些是磁盘上的文件尚未显示的内容，所以单看消息数量无法判定。没人说过话
的对话，是控制台可以再次请求的那种对话，侧栏与会话树因此不会留下从未承载过内容的行。

会话在第一条消息之前没有 `.jsonl`，所以一个进程就是你刚创建的会话的唯一痕迹：侧栏
仍然列出它（时间取自进程启动时刻），这让它保持可达——且可停止——而不是隐身运行。
顶栏为每个不在画面中的会话增加一条 `BG` 读数（数量、token、费用），否则它们的花费
只会在你打开它们时才出现。工作区上次停留在哪个会话记录在 `localStorage` 中，所以
回到某个项目时落在你离开的那个会话上，而不是最新的那个。

停止按会话（会话 `⋯` 菜单里的 `■ 停止这个会话的 pi 进程`）也按项目；两者都先询问，
且都不动会话文件。

侧栏是一棵项目树：每个目录一行，无论 bridge 为它持有进程还是只在磁盘上找到了会话。
区块标题里的 `＋` 添加任何已存在的目录（允许 `~`）；项目行在箭头下携带它的会话，
悬停操作是 `＋`（在此新建会话）与 `⋯`（复制路径、停止进程，或从列表中移除该项目）。

目录列表位于 `<agentDir>/litepi-web/workspaces.json`（它自己的目录：bridge 从不触碰 pi 的
设置、模型或会话）。重启 bridge 会恢复你上次所在的目录，落在其最新的会话上；其余目录
以记住的条目返回、没有进程，点击时才启动一个。移除被有意拆成两半：`关闭 pi 进程`
停止该目录的进程并保留条目，`从侧栏移除` 把已停止的条目从列表中移除。仍有会话文件的
项目无论哪种方式都保持可见，因为树由两个来源共同构建。


### 输入框

- `Enter` 发送，`Shift+Enter` 加一行，`Esc` 停止正在运行的回合。停止是两步式按键：
  第一次按下弹出 `再按一次 Esc 中止当前回合` 并说明代价，两秒内的第二次按下才停止
  回合。点击 中止 不需要确认——点击是有意的，而紧邻其他每次按键的那个键不是。
- 模型与推理强度在输入框的左角；当模型只有单一档位时，`THINK` 显示一个锁定标签，
  而不是只有一项的菜单。
- 右侧的 `＋` 打开带文字的菜单（附加图片 / 引用工作区文件 / 快捷指令 /
  压缩上下文），而不是发送草稿；新建会话在侧栏里，也在 `Ctrl+N` 上。这一行只有三个
  控件，所以没有哪个图形需要猜。
- `/` 补全命令：本地的 `new` / `compact` / `clear` 加上 pi 自有的命令与技能。发往 pi
  的命令在对话流里保有自己的行，尽管 pi 用技能或模板展开后的文本作答；bridge 拒绝的
  命令会把那一行收回。
- `@` 补全工作区里的文件路径（`node_modules` 这类重型目录会被跳过）。`Tab` 把 `@path`
  作为文本插入，与 TUI 完全一致；`Shift+Tab`（或该行上的 `内联` 按钮）改为附加文件
  内容——输入框下方的提示说的是 把文件内容附进消息，而不是点明机制——bridge 在消息
  发出时读取它。文本域上方的标签显示已附加的内容，而拒绝——过大、二进制、在工作区
  之外——出现在输入上方而不是对话流里。
- 图片：粘贴、拖入或选择文件。每条提问最多 8 张，以带缩略图和移除按钮的标签显示。


### 对话流

一个回合渲染为一个块：你问的、pi 做了什么，以及它回答了什么。这一列占面板的 70% 并
居中（1200px 以下 84%，900px 以下 96%），输入框与 思考 控件使用同一宽度，于是输入域、
代码块与回答共享两条边，而不是拉伸到窗口宽度。

- **工具调用折叠。** 一串只读调用（`read`、`grep`、`find`、`ls`）变成一行——
  `已检查 读取 4 个文件 · 搜索 2 次`——展开即为各个调用。其他任何东西（文本、思考、
  `edit`、`bash`）都打断这一串。
- **`edit` 显示 diff。** 被替换的行来自 `edits[].oldText`，新的行来自 `newText`；
  `write` 显示它写了什么，`bash` 显示其命令、退出状态与输出。其余工具回退为参数
  JSON 加输出。
- **输出有界。** 工具与终端输出在 320px 的框内滚动，所以构建日志不会把对话流拉长。
  ANSI 颜色代码被解析成可读的颜色，而不是作为转义序列打印：16 种基本色跟随主题，
  256 色立方与真彩（`38;5;n`、`38;2;r;g;b`）保留其精确值。
- **回合以它改了什么收尾**：`本轮改动 3 个文件` 加上路径，每个都可点击复制。已结束的
  回合还提供 复制提问 / 编辑重发 / 复制回答 / 重新生成。
- **失败是卡片。** 消息被压缩成一个标题（`请求被供应商拒绝 (400)`），URL 变成真正的
  链接，`查看原始错误` 展开原始文本，重试 / 换个模型重试 只需一次点击。压缩失败会去掉
  这两个动作：没有可重发的提问。
- **压缩留下接缝。** `以上对话已压缩为摘要 · N → M tokens（点击查看）` 展开 pi 用来
  替代先前回合的摘要。压缩不是一个回合——手动 `/compact` 在空闲会话上运行，阈值检查
  在下次提问前折叠上下文——所以接缝落在最后一个回合上，或落在没有回合的会话里独立
  的一行上。接缝也会从会话文件回来：每次 bootstrap 把它们重放到消息历史上，所以
  重载不会悄悄丢掉上下文被截断的位置。进行中的压缩在对话流里显示为 `上下文压缩中…`，
  在状态胶囊里显示为 压缩中；中止它（按两次 `Esc`，或 中止）会把两者替换为
  `压缩已中止` 并且不画接缝，因为先前的回合仍然在那里。
- **正文里的文件路径是复制目标**：点击标出文件的内联 `code` 片段即可复制它并显示 已复制。
- **流式保持廉价。** 消息增长时，其 Markdown 最多每 60ms 重新解析一次，而不是每 token
  一次；每个回合以自身的对象做记忆化，所以新的增量从不重渲染它上方的回合。bridge 事件
  被排队，并按动画帧应用一次，而不是每个 token 一次；侧栏的项目行按它们读取的状态做
  记忆化，所以一次增量只重绘对话流与计数——而不是项目树、输入框或右侧抽屉。


### 右侧抽屉

两个只读面板共用一个抽屉，各在顶栏有自己的按钮：

- **会话检视**（`Ctrl+I`）：会话 id 与日志路径（都是复制目标）、消息与回合计数、
  作为仪表的上下文占用、token 明细，以及队列深度。
- **项目目录**：与 `@` 菜单同一次有界列举得到的工作区树——跳过构建与 VCS 目录、有
  上限、被截断的列举会明说。目录是可展开项；点击文件会把它的 `@path` 引用追加到
  输入框，过滤器把树变成匹配路径的平铺列表。切换项目会重新拉取树：一小时前绘制的
  列举不是 agent 刚刚改动的内容。

哪个面板在前台位于控制台状态里，而不在抽屉里，所以顶栏的两个按钮与侧栏的 检视 开关
都能说明自己是不是当前面板，同一按钮的第二次点击关闭它，另一个按钮切换其内容而不是打开
第二个抽屉。只有打开的面板内容被绘制；切换会重放一段简短的入场，而不是把一个面板的
数字硬塞进另一个面板的框里。

抽屉双向移动。在桌面上它是一次 296px 的宽度过渡，所以面板离开时对话流拿回自己的列，
而内容保持自身宽度、由一次擦除揭开；1100px 以下它是在遮罩上的 `transform` 滑动，
合成器执行它而不触碰布局。关闭时外壳以零宽度保持挂载——一个插入时已经打开的元素
没有可供过渡的先前样式——而 `prefers-reduced-motion` 把整件事缩减为一帧。

![会话检视面板：会话 id 与日志路径带复制按钮，上下文占用仪表，token 明细，队列深度](docs/drawer-session.png)

_会话检视：会话标识与日志路径（都是复制目标）、作为仪表的上下文占用、token 明细，
以及队列里等待的内容。_

![项目目录面板：展开 server 的工作区树，上方一个过滤字段，页脚统计条目数](docs/drawer-files.png)

_项目目录：与 `@` 菜单同一次遍历得到的工作区树，可过滤，一个目录已展开，条目数在页脚。_


### 运行控制

- 回合运行时发送按钮变成 中止（或按两次 `Esc`），压缩期间同一个控件出现在顶栏。对于
  被中断的工具，pi 不发送结果，所以卡片以 `已手动中止` 关闭，而不是永远转圈，回合
  标题也这么说。
- 回合中发出的消息要么是 **立即插入**（steer：pi 把它插入正在运行的回合），要么是
  **等本轮结束**（follow-up）。输入框上方的队列条列出每条排队消息并一次清空；选择
  是同一条上的开关。
- `CTX` 在窗口的 70% 变琥珀色、85% 变红色，原因在其工具提示里。
- 若到 bridge 的流中断，出现一条带 重连 的 `LINK LOST` 横条；浏览器自身的重试会在
  连接恢复时从 bridge 重绘，所以重启过的进程不会留下过期对话流。在另一个工作区运行
  的会话在侧栏转圈，已结束的会话留下绿（或红）点，直到你打开它。


### 键盘

`Ctrl+B` 切换侧栏，`Ctrl+I` 切换 会话检视 面板（默认关闭：它是只读监视器，宽度留给
对话流），`Ctrl+N` 新建会话，`Ctrl+K` 聚焦侧栏的搜索，`Esc` 在询问一次后停止正在
运行的回合。菜单或对话框会把第一次 `Esc` 留给自己。顶栏的两个抽屉按钮不需要按键：
同一按钮的第二次点击关闭它，另一个按钮切换面板。思考 的显示模式在对话流上方，
不在抽屉里。


### 窄屏

1100px 以下侧栏是一个抽屉：折叠时保留自己的 48px 列，对话流因此从不被盖住；展开时
浮在遮罩后的内容之上。700px 以下顶栏把工作区胶囊与供应商标签降为一个图形，模型名
去掉 `MODEL:` 前缀并截断而不是换行，键盘提示行与 CTX/USD 仪表消失，控件增大到拇指
尺寸（32px 图标按钮、36px 行、32px 回合动作、34px 表单字段）。按钮保留图形并在
700px 以下丢掉文字——回合动作、侧栏页脚开关与停止控件都只有图标，于是四个控件能排在
一行，而四个两词标签会换行。右侧抽屉变成一个 `min(320px, 86vw)`、位于自身遮罩后的
覆盖层，而不是把对话流挤成一列换行的文本；供应商表单降为每行一个字段：输入无法缩到
固有宽度以下，那曾把模型字段挤出对话框。

`interactive-widget=resizes-content` 加上 `100dvh` 让输入框保持在屏上键盘之上，
`viewport-fit=cover` 与 `env(safe-area-inset-*)` 在页面被添加到主屏时让外壳避开刘海
与手势条。

<p>
<img src="docs/narrow.png" width="360" alt="手机宽度的控制台：侧栏折叠为 48px 的图形列，模型与思考选择器在输入框上">
<img src="docs/narrow-drawer.png" width="360" alt="右侧抽屉作为覆盖层盖在对话流上，侧栏仍在遮罩后可见">
</p>

_700px 以下：图形代替文字，输入框仍然携带模型与思考。
1100px 以下：抽屉浮在对话流之上，而不是挤压它。_
## 桥接层

### 供应商与密钥

顶栏的插头按钮用于编辑 pi 读取模型访问的两个文件：

- `models.json` —— 供应商（`baseUrl`、`api`、`models[]`）以及可选的对应密钥。
  在这里添加一项，就是把控制台指向一个兼容 OpenAI 的端点。
- `auth.json` —— `pi auth login` 存下的密钥，每个供应商一条 `{type: "api_key", key}`。
  面板也能写入这些内容，对象是内置供应商或你手输的任意 id。

密钥是**只写**的：bridge 保存它们，从不把密钥回传给浏览器，因此已保存的密钥只显示为说明
其来源的文字（`密钥 · models.json`、`密钥 · auth.json`、`密钥 · 环境变量 NAME`、
`账号已登录 · auth.json`）。省略表示“保持不变”，留空表示“清除”。文件以 `0600` 权限原子写入。

面板是一个列表，而不是每个文件一个标签页：pi 能用的每个供应商只出现一次，无论它来自
`models.json`、`auth.json` 里的密钥，还是环境变量。正常工作时行是安静的，只有需要决策时
才给状态着色（`未配置密钥`、`pi 没有加载它，配置可能有误`）。其操作有 编辑、设置/更新密钥、
移除密钥、注销账号，以及移除 `models.json` 条目。内置供应商粘贴一个密钥即可添加——
不需要 `models.json` 条目。

表单就地校验：id 为空或格式不对、`baseUrl` 不是 `http(s)://`、`api` 为空、model id 缺失或
重复，都会在字段旁说明原因并阻止保存；保存仍可点击，正因为按下它才会显出这些提示。

编辑供应商只重写面板显示的字段：已有条目保留其 `headers`、`compat`、`modelOverrides`，以及
同一 model id 下的逐模型元数据（`cost`、`inputLimits`、……）。删掉的 model id 会失去它的行。

pi 只在启动时读取这些文件一次，因此保存会重启工作区的进程：bridge 停掉它、重新启动，并切回
同一个会话、模型和思考级别。别的东西不会丢——会话都在磁盘上。有回合正在运行时，重启会中断它，
所以面板只提供 **重载 pi** 按钮，并说明原因。手工编辑的文件由列表底部的 **重新读取配置** 读取，
它不写任何东西，只重启 pi。

pi 的应答不能证明端点可用，所以面板有 **测试连接**：bridge 用配置好的密钥向供应商的模型列表
发一个 `GET`（OpenAI 风格 API 用 `/models`，Anthropic 和 Mistral 用 `/v1/models`，Google 用
`?key=`），并报告状态、模型数量或原因（连接被拒、DNS 失败、证书过期、HTTP 响应体）。
它不认识的 `api` 值会直接说明，而不是猜测。该请求只读，所以错误的 URL 也发不出计费请求。
探测永远不会执行 `!command` 形式的密钥。

`oauth` 凭据不在此处被覆盖；bridge 会拒绝，并提示先运行 `pi auth logout <provider>`。


### 启动检查

bridge 在开始监听之前，会针对自己即将运行的这台机器做一次检查，项目列表的清理也在这里进行。
检查项有：启动时所用的 Node 版本、`pi` 可执行文件（可运行，且能应答 `--version`）、agent 目录
及其 `sessions/` 文件夹、pi 启动时读取的五个文件的语法（`settings.json`、`models.json`、
`models-store.json`、`auth.json`、`trust.json`）、`dist/web` 下已构建的界面、agent 目录所在卷的
空闲空间（低于 200 MB 告警）、cookie secret，以及磁盘上的项目——既包括控制台记住的项目，
也包括只有会话树里还留着的项目（从终端跑一次 pi 就会在那里留下一个）。正常的检查保持安静，
所以健康的启动只打印两行检查结果，而不是一屏绿；完整报告是 `GET /api/preflight`。

只会改动四件事，且仅在可证明安全时才改：

- **目录已消失的项目**会从列表里移除——但仅当其**父目录仍然存在**。父目录缺失，正是未挂载的
  磁盘、断开的共享和未就绪的卷共同的样子，因此这类项目只在 `unmounted` 下报告，保持原样。
  会话树按同样方式检查，因为侧栏就来自它：状态文件从未记录过的死项目只会留在那里，
  而移除条目却不移动其文件夹，会留下一行打不开的记录。其文件夹是**移动，从不删除**——移到
  `<agentDir>/litepi-web/trash/<timestamp>/`，旁边放一个记录每次移动的 `manifest.json`——且仅当
  该文件夹里的每个会话都属于已死项目时：pi 按项目命名文件夹，但并不保证如此，与活项目共享的
  文件夹原地不动。那个回收站文件夹是这些转录的唯一副本，所以恢复就是把 `mv` 回 `sessions/`，
  再用侧栏的 `＋` 重新添加该目录。
- **完全空的会话文件夹**——被删除的会话留下的——会被移除，因为删除空目录不会删掉任何转录；
  只有列举结果为空之后才移除文件夹。
- **其他用户可读的 cookie secret**会被设为 `0600`，短于 32 个字符的会被替换——这会让所有设备
  登出。
- **不是 JSON 的 `workspaces.json`**会被重命名为 `workspaces.json.corrupt-<stamp>`，而不是被覆盖，
  于是控制台以零项目启动，旧文件仍在，可供查看。

其余一切只报告、不修复：`pi` 缺失或不响应、agent 目录不可读、pi 无法解析的 `*.json`、界面
未构建、磁盘将满，各自都会说明该怎么处理。此处修不了的文件绝不触碰：坏掉的 `settings.json`
是 pi 的文件，不是控制台的。

`litepi-web doctor` 按需运行同一套检查并完整打印：每项检查一行，细节缩进在其下，然后是
`changes` 段（以 `would …` 行表示，此模式下不重命名、不写入、不改权限），接着是未挂载的
路径，最后是结论。有错误时退出码为 1，否则为 0，因此可用于脚本。`GET /api/preflight` 以
JSON 返回报告，和其他 API 调用一样需要 cookie；`?refresh=1` 会重新检查——挂载磁盘或修好
`settings.json` 不该需要重启。

报告也是 `litepi.config.json` 里拼写错误暴露的地方：未知的键和 bridge 无法使用的值会被列出并
点名该键，而不是悄悄回退到默认值。完全不是合法 JSON 的文件是致命错误，见
[配置](#配置)。


### 配置

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `LITEPI_HOST` | `127.0.0.1` | bridge 监听地址 |
| `LITEPI_PORT` | `4319` | bridge 端口 |
| `LITEPI_CWD` | `process.cwd()` | 首先打开的工作区，也是不带 `cwd` 的请求所用的默认值 |
| `LITEPI_PI_BIN` | `pi` | pi 可执行文件 |
| `LITEPI_PI_ARGS` | 空 | 在每个会话的 `--session <file>` 和 `--mode rpc` 之前的额外参数 |
| `LITEPI_PASSWORD` | 取自文件 | 登录密码；当 `host` 是通配地址（`0.0.0.0` 或 `::`）时必填 |
| `LITEPI_STARTUP_OPEN` | `0` | `1` 在启动时就启动上次停留工作区的 pi 进程 |
| `LITEPI_IDLE_TIMEOUT_MS` | `3600000` | 进程被停止前的空闲预算；`0` 表示从不回收 |
| `LITEPI_OPEN` | `0` | `1` 让 `bin/litepi-web` 在浏览器中打开 URL |
| `LITEPI_ALLOW_ORIGINS` | 空 | 除 bridge 自身之外允许的来源，逗号分隔；`pnpm dev` 会设置 Vite 来源 |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | 从何处列举会话 |
| `LITEPI_STATE_FILE` | `<agentDir>/litepi-web/workspaces.json` | 记住的工作区以及最后活跃的那个 |

`litepi.config.json` 只在启动时读取一次，先于其他一切。不是合法 JSON 的文件是**致命**的：
bridge 拒绝启动并打印解析错误，因为那样每个设置都会悄悄回退到默认值——而一个看似有密码
保护、实际却在 `0.0.0.0` 上无密码监听的控制台，比一个直接停下的更糟。值写错
（`"port": "4319"`）或 bridge 不认识的键并不致命：会被忽略并给出点名它的警告，这样拼写错误
会暴露出来，而不是被悄悄丢弃。`litepi-web doctor` 不启动 bridge 也能列出这两种。


### Bridge API

所有响应都是 JSON；`/api/events` 是 SSE，承载 pi 的会话事件，每一帧都标注了它来自的
`workspace` 和 `session`。每个请求都指明自己的工作区——GET 用 `?cwd=`，POST 用 JSON 体里的
`cwd`，省略则指 bridge 的当前工作区（上次停留的那个，或设置过的 `LITEPI_CWD`）——以及它作用的
会话，在 `X-Pi-Session` 头里。头部的值是百分号编码，因为头部的值只能是 ISO-8859-1，而会话
路径可能含有文件系统允许的任何 Unicode（pi 按工作目录命名其会话目录）。没有该头部时，
bridge 使用该目录最新的会话，仅在其没有会话时才新建一个。

失败的请求会说明是谁的错：`400` 表示 bridge 无法使用的请求体，`403` 表示工作区或会话树之外
的路径，`404` 表示不存在的名字，`409` 表示过期的那个，`413` 表示超出上限的负载，`502` 表示
请求背后的 pi 进程失败。错误体始终是 `{error}`。

#### 读取

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/bootstrap` | 项目、工作区、项目列表、会话状态、模型、思考级别、命令、统计、消息。从不启动 pi 进程：没有进程的会话从其文件读取 |
| GET | `/api/workspaces` | 工作区：`running`、`busy` 及其在跑的 `sessions[]`，再加上 `running: false` 的已记住工作区 |
| GET | `/api/sessions` | 从会话目录读取的项目/会话列表 |
| GET | `/api/state` | 当前状态以及统计 |
| GET | `/api/messages` | `?before=&limit=`：所绘制会话的更早一页，从其文件读取（默认 30 条消息，最多 100） |
| GET | `/api/files` | 该工作区的 `@` 补全列表（`{files, truncated}`） |
| GET | `/api/preflight` | 最近一次启动检查：`{ok, ranAt, durationMs, checks[], changes[], unmounted[]}`；`?refresh=1` 会再跑一次 |
| GET | `/api/events` | SSE：pi 的会话事件，加上下面描述的两个 bridge 帧 |
| GET | `/api/health` | 仅 `{ok: true}`；最廉价的端点，也是三个无需 cookie 即可访问的端点之一 |

#### 认证

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth` | `{password}`：设置会话 cookie |
| GET | `/api/auth/status` | `{required, authenticated}` |
| POST | `/api/auth/logout` | 丢弃此浏览器的 cookie |
| POST | `/api/auth/logout-all` | 轮换 cookie secret：所有设备都被登出 |

#### 工作区

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/workspace` | `{path}`：校验目录，加入侧栏，返回其 bootstrap（不启动进程） |
| POST | `/api/workspace/register` | `{path}`：把目录加入侧栏，不启动任何东西 |
| POST | `/api/workspace/close` | `{cwd}`：停掉该工作区的所有进程，保留在列表中 |
| POST | `/api/workspace/forget` | `{cwd}`：停掉它并从列表中移除 |
| POST | `/api/workspace/delete` | `{cwd, confirm: true}`：停掉其进程，并删除其下所有会话文件 |
| POST | `/api/workspaces/stop-all` | 停掉所有进程；对话保留 |

#### 会话

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/session/new` | `{cwd}`：新对话，拥有自己的进程 |
| POST | `/api/session/open` | `{path}`：启动某个会话的 pi 进程（选择会话时做的就是这件事） |
| POST | `/api/session/stop` | `{path}`：停掉那个会话的进程，保留文件 |
| POST | `/api/session/rename` | `{path, name}` |
| POST | `/api/session/delete` | `{path}` |
| POST | `/api/session/fork` | `{dropTurns}`：把会话复制到最后一个 `dropTurns` 回合之前，做成新会话并启动它，再把原会话重命名为 `(已分叉)` |

#### 回合

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/prompt` | `{message, images?, files?, behavior?}`（`behavior` = `steer` \| `followUp`） |
| POST | `/api/abort` | |
| POST | `/api/queue/clear` | 丢弃所有已排队的 steer 与 follow-up 消息（`clear_queue`） |
| POST | `/api/model` | `{provider, id}` |
| POST | `/api/thinking` | `{level}` |
| POST | `/api/compact` | |

#### 供应商

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/providers` | `models.json` 中的供应商、它们的凭据来源，以及 `catalog`：所有内置供应商 |
| POST | `/api/providers` | `{id, name?, baseUrl, api, apiKey?, models[]}`：插入或更新一个供应商 |
| POST | `/api/providers/remove` | `{id}`：从 `models.json` 中删除它 |
| POST | `/api/providers/key` | `{provider, key}` 或 `{provider, clear: true}`：写入或清除 `auth.json` 中的密钥 |
| POST | `/api/providers/signout` | `{provider}`：删除该供应商的 `auth.json` 条目，包括 OAuth 登录 |
| POST | `/api/providers/probe` | `{provider}`：对该供应商的模型列表发一个只读 `GET` |
| POST | `/api/models/reload` | 重启该会话的 pi 以重读两个文件；返回其 bootstrap |

#### 文件与对话框

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/diff` | `{paths[]}`：某回合文件的统一 diff，以及它们能否回滚 |
| POST | `/api/revert` | `{paths[]}`：对受跟踪的那些执行 `git restore` |
| POST | `/api/extension-ui` | `{id, value?, confirmed?, cancelled?, session?}` |

`images` 是 pi 的 `ImageContent` 去掉 `type` 字段：`{data: <base64>, mimeType}`。输入区在发送前
把长边缩到 1568px，并原样转发 base64，因此到达模型的就是你附加时看到的。每个 prompt 最多
八张图；一次粘贴更多会说明丢弃了几张。

`files` 是一组工作区相对路径。bridge 逐个读取，并以 `<file name="/abs/path">…</file>` 的形式
附加到消息后，与 pi CLI 处理 `@file` 参数时的形状相同，因此模型看到的始终是一种格式。
文本文件上限 200 KB，看起来是二进制的会被拒绝；图片文件按魔数识别，改为以图像内容发送，
上限 4 MB。路径被限制在工作区内：`..` 与符号链接逃逸会被拒绝，而不是被读取。

`/api/events` 还承载两个 bridge 帧，使多个标签页不会各自漂移：会话被创建、重命名或删除时的
`{type: "sessions_changed", workspace}`（标签页会重新拉取每个工作区的列表，若它正在绘制的
会话已消失则另选一个），以及进程列表变化时的 `{type: "workspaces_changed"}`（标签页重新拉取
该列表，在另一个标签页里运行的会话也正是靠它得到自己的圆点、花费和运行状态）。

扩展对话框会指明发起它的会话：`pi` 只发一次请求，因此来自标签页并未绘制的会话的 `confirm`
仍会排队，并在它原本所属的会话上应答（`/api/extension-ui` 体中的 `session`），而不是让那个
回合永远卡住。

该会话有进程时，重命名经由 `set_session_name`；否则追加一条 `session_info` 条目。删除会话
会先停掉其进程。bridge 自己读取会话目录（`server/sessions.ts`），因此从不引入 coding-agent
的内部实现。


### 代码结构

```text
shared/types.ts        wire contract shared by the bridge and the browser
server/               bridge: config, workspace pool, pi child process, provider and
                      key files, file listing, session listing, routes, http
web/src/api/          browser client, demo transport, view types
web/src/state/        reducer that turns pi events into turns and timeline entries,
                      plus pure helpers for tool arguments, failures and file paths
web/src/primitives/   design-system pieces (modals, dropdowns, tip layer)
web/src/features/     sidebar, telemetry bar, stream, composer, drawer, extension prompts
web/src/tokens/       design tokens and global resets
```


## 说明

- 1.0 之前（`0.1.x`）。bridge API 与 `litepi.config.json` 仍可能在小版本之间变化；
  对话、工作区与设置可跨升级保留，因为它们存放在 pi 的 agent 目录中，而非本应用内。
- SSE 推送每个工作区；浏览器丢弃未在展示的工作区的帧，因此在后台运行的
  agent 无法污染正在绘制的会话。
- `＋` 在首条消息之前就启动 pi 进程，因为模型与推理菜单是对该进程的 RPC 调用：
  可直接配置的新会话，而不是要跑完一轮才解锁的草稿。
- 每个控件都自报名称：引导提示（`新建会话 · Ctrl+N`）在悬停或聚焦时出现，
  点击即隐藏，3.5 秒后过期，因此标签不会悬在它自己刚点开的面板之上。
- 编辑重发走分叉而非追加。分叉自成一个会话文件——头部通过 `parentSession` 指回源会话，
  被丢弃的那一轮直接不复制——因此原会话保留它已给出的每个回答，两个对话此后
  各自继续。只有源会话的标题变化，变为 `(已分叉)`。
- 携带外来 `Origin` 的请求一律拒绝，GET 与 POST 皆然；指向本 bridge 不应答的 `Host`
  的请求同样拒绝。脚本或 `curl` 两者都不发送，因此这道防护只拦你访问的浏览器页面
  改写配置。
- Markdown 用 DOMPurify 净化。模型输出中的远程图片显示为带链接的占位符，不会加载：
  图片是 markdown 唯一能让浏览器不经点击就发起的请求，那会告诉发送方控制台正开着。
- provider 表（`server/catalog.generated.ts`）由 pi 自带的 provider 定义生成，携带
  显示名与 OAuth 支持，再加上 pi 的环境变量查找，因此这里的提示不可能与 pi 实际读取
  的内容不一致。`pnpm run generate-catalog` 重写它，`pnpm run check` 过期即失败；
  bridge 仍然不导入 pi。
- `pnpm run check` 运行类型检查与 provider 表检查（未安装本地 pi 时跳过该项并说明）。
  `pnpm test` 运行 vitest 套件：请求守卫与状态码、会话栅栏与摘要缓存、文件内联、
  markdown 净化、ANSI 颜色解析、模态框焦点陷阱、帧合并事件队列、侧栏的项目行及其
  对无文件会话的行合并、新建会话点击与空会话的销毁、文件面板树、提示层的驻留、
  自适应客户端的传输转发、provider 列表对照 pi 的模型目录、会话池对照替身 pi
  （每个会话一个进程，绝不 `switch_session`）、会话头往返，以及把事件转成转录的
  reducer。

## 许可证

MIT —— 见 [LICENSE](LICENSE)。安全模型与问题报告方式：
[SECURITY.md](SECURITY.md)。参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)。
