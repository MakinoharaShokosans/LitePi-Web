# Visual Capture

该目录独立管理 UI 截图脚本及其产物，不依赖应用测试目录。

## 用法

```bash
node visual-capture/capture.mjs
```

脚本自行启动 Vite demo 和 headless Chrome，不启动 bridge，不修改项目配置。截图默认写入 `visual-capture/screenshots/<时间戳>/`，每次运行建立新目录，避免旧图混进本次结果；自定义输出路径时该目录必须为空：

```bash
CAPTURE_OUT=/tmp/litepi-shots CAPTURE_PORT=5274 node visual-capture/capture.mjs
```

需要本机安装 Google Chrome（或设置 `CHROME_BIN`）。脚本通过 Node 内置 WebSocket 与 Chrome DevTools Protocol 通信，不增加 npm 依赖。

## 目录

- `capture.mjs`：启动、交互、滚动分屏、截图及清理。
- `screenshots/<时间戳>/`：一次运行生成的截图和 manifest。

每次运行建立新输出目录；脚本不覆盖旧截图。设置长内容逐屏采集；浮层需通过界面实际打开并校验后截图。manifest 会列出该次所有 PNG，并记录演示数据无法安全触发的状态。
