#!/usr/bin/env node
/**
 * Browser capture harness kept outside the app and its test suite.
 * Uses Chrome DevTools Protocol directly: no npm dependency or app-side instrumentation.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const output = resolve(process.env.CAPTURE_OUT ?? join(import.meta.dirname, "screenshots", new Date().toISOString().replaceAll(":", "-")));
const port = Number(process.env.CAPTURE_PORT ?? 5174);
const chrome = process.env.CHROME_BIN ?? "/usr/bin/google-chrome";
const viewport = { width: 1440, height: 1000, deviceScaleFactor: 1 };
const temp = await mkdtemp(join(tmpdir(), "litepi-capture-"));
const children = [];
const captures = [];
let socket;
let messageId = 0;
const pending = new Map();
const pageEvents = [];

function launch(name, command, args, env = process.env) {
	const child = spawn(command, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
	children.push({ name, child });
	child.stdout.on("data", (chunk) => process.stdout.write(`[${name}] ${chunk}`));
	child.stderr.on("data", (chunk) => process.stderr.write(`[${name}] ${chunk}`));
	child.on("exit", (code) => {
		if (code && !stopping) process.stderr.write(`[capture] ${name} exited (${code})\n`);
	});
	return child;
}
let stopping = false;
async function stop() {
	if (stopping) return;
	stopping = true;
	socket?.close();
	for (const { child } of children) child.kill("SIGTERM");
	await delay(200);
	for (const { child } of children) if (child.exitCode === null) child.kill("SIGKILL");
	await rm(temp, { recursive: true, force: true });
}
process.on("SIGINT", () => void stop().then(() => process.exit(130)));
process.on("SIGTERM", () => void stop().then(() => process.exit(143)));

async function waitFor(url, label, child) {
	for (let i = 0; i < 100; i++) {
		if (child.exitCode !== null || child.signalCode !== null) throw new Error(`${label} process exited before becoming ready`);
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(500) });
			if (response.ok) return response;
		} catch {}
		await delay(200);
	}
	throw new Error(`Timed out waiting for ${label}: ${url}`);
}

function call(method, params = {}) {
	const id = ++messageId;
	return new Promise((resolvePromise, reject) => {
		const timer = setTimeout(() => {
			pending.delete(id);
			reject(new Error(`CDP timeout: ${method}`));
		}, 10_000);
		pending.set(id, { resolve: resolvePromise, reject, timer });
		socket.send(JSON.stringify({ id, method, params }));
	});
}

async function evaluate(expression, awaitPromise = true) {
	const result = await call("Runtime.evaluate", {
		expression,
		awaitPromise,
		returnByValue: true,
		userGesture: true,
	});
	if (result.exceptionDetails) {
		throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
	}
	return result.result?.value;
}

async function pause(ms = 350) { await delay(ms); }
async function screenshot(path) {
	const data = await call("Page.captureScreenshot", { format: "png", fromSurface: true });
	await writeFile(path, Buffer.from(data.data, "base64"));
	captures.push(path.slice(output.length + 1));
}
async function viewportShot(relative) {
	await pause();
	await screenshot(join(output, relative));
}
async function clickTab(label) {
	return evaluate(`(() => {
	 const tab=[...document.querySelectorAll('[role="tab"]')].find(el => el.innerText.includes(${JSON.stringify(label)}));
	 if (!tab) return false; tab.click(); return true;
 })()`);
}
async function clickButton(label) {
	return evaluate(`(() => {
	 const button=[...document.querySelectorAll('button')].find(el => el.innerText.trim() === ${JSON.stringify(label)} || el.getAttribute('aria-label') === ${JSON.stringify(label)} || (${JSON.stringify(label)} === '搜索项目与会话 (Ctrl+K)' && el.getAttribute('aria-label') === '筛选项目与会话 (Ctrl+K)'));
	 if (!button) return false; button.click(); return true;
 })()`);
}
async function requireButton(label) {
	if (!(await clickButton(label))) throw new Error(`Required button not found: ${label}`);
}
async function closeTopDialog() {
	const closed = await evaluate(`(() => { const button=[...document.querySelectorAll('button[aria-label="关闭弹窗"]')].at(-1); if (!button) return false; button.click(); return true; })()`);
	if (!closed) throw new Error("Top dialog close button not found");
}
async function captureOverlay(path, selector, label) {
	if (!(await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`))) throw new Error(`${label} did not open`);
	await viewportShot(path);
}
async function scrollShots(folder, selector) {
	const query = JSON.stringify(selector);
	const scrollable = `(() => { const host=document.querySelector(${query}) || document; return [host,...host.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible').sort((a,b) => b.clientHeight-a.clientHeight)[0] || host; })()`;
	await evaluate(`(() => { const e=${scrollable}; e.scrollTop=0; })()`);
	await pause(250);
	const total = await evaluate(`(() => { const e=${scrollable}; return Math.max(e.scrollHeight,e.clientHeight); })()`);
	const height = await evaluate(`(() => Math.max(1,(${scrollable}).clientHeight))()`);
	const count = Math.max(1, Math.ceil(total / height));
	for (let i = 0; i < count; i++) {
		await evaluate(`(() => { const e=${scrollable}; e.scrollTop=${i * height}; })()`);
		await pause(180);
		await screenshot(join(output, folder, `${String(i + 1).padStart(2, "0")}.png`));
	}
}

try {
	await mkdir(output, { recursive: true });
	if ((await readdir(output)).length !== 0) throw new Error(`Output directory must be empty: ${output}`);
	const vite = join(root, "node_modules/vite/bin/vite.js");
	const viteChild = launch("vite", process.execPath, [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
		...process.env,
		VITE_DEMO_ONLY: "1",
	});
	await new Promise((resolvePromise, reject) => {
		const timer = setTimeout(() => reject(new Error("Vite startup timed out")), 20_000);
		viteChild.stdout.on("data", (chunk) => {
			if (chunk.toString().includes("Local:")) { clearTimeout(timer); resolvePromise(); }
		});
		viteChild.once("exit", () => { clearTimeout(timer); reject(new Error("Vite exited before becoming ready; port may be in use")); });
		viteChild.once("error", reject);
	});
	await waitFor(`http://127.0.0.1:${port}/`, "Vite demo UI", viteChild);
	process.stdout.write("[capture] Vite ready\n");
	const chromeChild = launch("chrome", chrome, [
		"--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
		"--remote-debugging-port=0", `--user-data-dir=${join(temp, "profile")}`,
		"about:blank",
	]);
	let debugPort;
	for (let i = 0; i < 100; i++) {
		if (chromeChild.exitCode !== null || chromeChild.signalCode !== null) throw new Error("Chrome exited before becoming ready");
		try { debugPort = Number((await readFile(join(temp, "profile", "DevToolsActivePort"), "utf8")).split("\n")[0]); break; } catch { await pause(200); }
	}
	if (!debugPort) throw new Error("Chrome did not create DevToolsActivePort");
	const targetsResponse = await waitFor(`http://127.0.0.1:${debugPort}/json/list`, "Chrome page target", chromeChild);
	const targets = await targetsResponse.json();
	const page = targets.find((target) => target.type === "page");
	if (page === undefined) throw new Error("Chrome did not expose a page target");
	const { webSocketDebuggerUrl } = page;
	socket = new WebSocket(webSocketDebuggerUrl);
	await new Promise((resolvePromise, reject) => {
		socket.addEventListener("open", resolvePromise, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		if (message.method) pageEvents.push(message);
		if (!message.id) return;
		const task = pending.get(message.id);
		if (!task) return;
		clearTimeout(task.timer);
		pending.delete(message.id);
		if (message.error) task.reject(new Error(`${message.method ?? "CDP"}: ${message.error.message}: ${JSON.stringify(message.error.data ?? {}).slice(0, 500)}`));
		else task.resolve(message.result);
	});
	await call("Page.enable");
	await call("Runtime.enable");
	await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
	await call("Page.navigate", { url: `http://127.0.0.1:${port}/` });
	await pause(1800);
	await mkdir(join(output, "home"), { recursive: true });
	await mkdir(join(output, "settings"), { recursive: true });
	await mkdir(join(output, "overlays"), { recursive: true });
	await mkdir(join(output, "components"), { recursive: true });
	const startupLayout = await evaluate(`(() => ({
		left: Boolean(document.querySelector('aside[data-collapsed="false"]')),
		right: Boolean(document.querySelector('aside[aria-label="项目目录"][data-open="true"]')),
		actions: ['复制根路径', '在系统文件管理器中打开项目目录'].every(label => document.querySelector('button[aria-label="'+label+'"] svg')),
	}))()`);
	if (!Object.values(startupLayout).every(Boolean)) throw new Error(`Unexpected desktop startup: ${JSON.stringify(startupLayout)}`);
	await viewportShot("home/console.png");
	const filesButton = '[aria-label="项目目录：查看并引用工作区文件"]';
	const tipPosition = await evaluate(`(() => {
		const rect = document.querySelector(${JSON.stringify(filesButton)}).getBoundingClientRect();
		return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
	})()`);
	await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...tipPosition });
	await pause();
	const tip = await evaluate(`(() => {
		const tag = document.querySelector('[class*="tagBox"]');
		if (!tag) return null;
		const rect = tag.getBoundingClientRect();
		return { text: tag.textContent, background: getComputedStyle(tag).backgroundColor,
			fits: rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight };
	})()`);
	if (!tip?.text.includes("给下一条消息带上一条 @路径") || !tip.fits || !tip.background.startsWith("color(srgb")) {
		throw new Error(`Unexpected SVG tooltip: ${JSON.stringify(tip)}`);
	}
	await viewportShot("overlays/warm-svg-tip.png");
	await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
	await evaluate(`(() => {
		const viewport = document.querySelector('[class*="scrollHost"] [class*="viewport"]');
		if (viewport) {
			viewport.scrollTop = 0;
			viewport.dispatchEvent(new Event('scroll'));
		}
	})()`);
	await pause(150);
	const turnJump = await evaluate(`(() => {
		const host = document.querySelector('[class*="scrollHost"]');
		const viewport = host?.querySelector('[class*="viewport"]');
		const node = [...(host?.querySelectorAll('button[aria-label^="跳转到第"]') ?? [])].find(button => button.dataset.active !== 'true');
		if (!viewport || !node) return null;
		const before = viewport.scrollTop;
		node.click();
		return { before, target: node.getAttribute('aria-label') };
	})()`);
	if (turnJump === null) throw new Error("No non-active turn node found");
	await pause(800);
	const jumped = await evaluate(`(() => {
		const viewport = document.querySelector('[class*="scrollHost"] [class*="viewport"]');
		return {
			active: [...document.querySelectorAll('button[aria-label^="跳转到第"]')].some(button => button.dataset.active === 'true' && button.getAttribute('aria-label') === ${JSON.stringify(turnJump.target)}),
			viewportTop: viewport?.scrollTop,
		};
	})()`);
	if (!jumped.active || jumped.viewportTop <= turnJump.before) throw new Error(`Turn node did not navigate smoothly: ${JSON.stringify({ turnJump, jumped })}`);
	await viewportShot("home/turn-node-jump.png");
	await requireButton("跟随最新输出");
	await pause(500);
	const followed = await evaluate(`document.querySelector('[class*="scrollHost"] [class*="viewport"]')?.scrollTop`);
	if (followed <= jumped.viewportTop) throw new Error(`Follow latest did not reach the tail: ${JSON.stringify({ jumped, followed })}`);
	const sidebarMetrics = await evaluate(`(() => ({projects:[...document.querySelectorAll('[class*="wsGroup"]')].map(group=>({name:group.querySelector('[class*="wsName"]')?.textContent, top:group.getBoundingClientRect().top, sessions:[...group.querySelectorAll('[class*="sessionTitle"]')].map(row=>({name:row.textContent,top:row.getBoundingClientRect().top}))}))}))()`);
	const switched = await evaluate(`(() => { const row=[...document.querySelectorAll('button')].find(button => button.closest('[class*="sessionRow"]') && button.querySelector('[class*="sessionTitle"]')?.textContent.includes('thinking 级别')); if (!row) return false; row.click(); return true; })()`);
	if (switched) {
		await pause(700);
		const afterSwitch = await evaluate(`(() => [...document.querySelectorAll('[class*="wsGroup"]')].map(group=>({name:group.querySelector('[class*="wsName"]')?.textContent,top:group.getBoundingClientRect().top,sessions:[...group.querySelectorAll('[class*="sessionTitle"]')].map(row=>({name:row.textContent,top:row.getBoundingClientRect().top}))})) )()`);
		if (JSON.stringify(sidebarMetrics.projects) !== JSON.stringify(afterSwitch)) throw new Error(`Sidebar rows moved after switching sessions: ${JSON.stringify({ before: sidebarMetrics.projects, after: afterSwitch })}`);
		await viewportShot("home/session-switched.png");
	}
	await requireButton("收起会话目录 (Ctrl+B)");
	await viewportShot("home/sidebar-collapsed.png");
	await requireButton("展开会话目录 (Ctrl+B)");
	await requireButton("关闭右侧抽屉");
	await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
	await call("Page.reload");
	await pause(1800);
	if (!(await evaluate(`Boolean(document.querySelector('aside[data-collapsed="true"]')) && !document.querySelector('aside[data-open="true"]')`))) throw new Error("Mobile startup obscures the transcript");
	await viewportShot("home/mobile.png");
	await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
	await call("Page.reload");
	await pause(1800);
	await requireButton("关闭右侧抽屉");

	// Every settings pane, captured in successive viewport-sized scroll slices.
	await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:',',ctrlKey:true,bubbles:true}))");
	await pause();
	const settingsSections = ["会话", "Skills", "MCP", "API 端点", "外观", "项目", "账户"];
	for (const [index, name] of settingsSections.entries()) {
		if (!(await clickTab(name))) throw new Error(`Settings tab not found: ${name}`);
		await pause(500);
		const safe = ["session", "skills", "mcp", "endpoints", "appearance", "project", "account"][index];
		await mkdir(join(output, "settings", safe), { recursive: true });
		await scrollShots(`settings/${safe}`, '[role="tabpanel"]');
		if (name === "项目") {
			const projectSummary = await evaluate(`(() => ({
				text: document.querySelector('[role="tabpanel"]')?.textContent ?? '',
				activeColor: getComputedStyle(document.querySelector('[role="tab"][aria-selected="true"]')).backgroundColor,
			}))()`);
			if (["MCP 服务器", "全局提示词与资源", "这一页只读", ".pi/mcp.json"].some(text => projectSummary.text.includes(text))) {
				throw new Error(`Project settings contain duplicate or irrelevant text: ${projectSummary.text}`);
			}
			if (projectSummary.activeColor === "rgba(0, 0, 0, 0)") throw new Error("Selected settings tab has no themed background");
		}
	}

	await mkdir(join(output, "overlays"), { recursive: true });
	if (!(await clickTab("API 端点"))) throw new Error("API endpoints settings tab not found");
	await requireButton("添加供应商");
	await pause(350);
	if (!(await evaluate('Boolean(document.querySelector(\'[data-editing="true"]\'))'))) throw new Error("Provider editor did not open");
	const formatPicker = `document.querySelector('[role="combobox"][aria-label="API 请求格式"]')`;
	if (!(await evaluate(`(() => { const picker = ${formatPicker}; picker?.focus(); picker?.click(); return picker?.readOnly; })()`))) throw new Error("API format is editable");
	await pause();
	const formatOptions = `${formatPicker}.parentElement.querySelectorAll('[role="option"]')`;
	const formats = await evaluate(`[...${formatOptions}].map(option => option.textContent.trim())`);
	if (formats.length !== 10) throw new Error(`Expected 10 built-in API formats, got ${JSON.stringify(formats)}`);
	await captureOverlay("overlays/provider-api-formats.png", '[data-editing="true"] [role="listbox"]', "API formats");
	await evaluate(`[...${formatOptions}].find(option => option.textContent.trim() === 'pi-messages').click()`);
	if ((await evaluate(`${formatPicker}.value`)) !== "pi-messages") throw new Error("API selection did not update");
	await evaluate(`(() => {
		const add = [...document.querySelectorAll('button')].find(button => button.innerText.trim() === '添加模型');
		if (!add) throw new Error('Add model button not found');
		add.click();
		return true;
	})()`);
	await pause(100);
	for (let i = 0; i < 5; i += 1) {
		await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(button => button.innerText.trim() === '添加模型'); if (!button) throw new Error('Add model button disappeared'); button.click(); return true; })()`);
		await pause(100);
	}
	await evaluate(`(() => {
		const values = [
			['gpt-6-astra', 'OpenAI: GPT-6 Astra', '128000'],
			['gpt-6-sol', 'OpenAI: GPT-6 Sol', '128000'],
			['gpt-6.1-sol', 'OpenAI: GPT-6.1 Sol', '128000'],
			['codex-auto-review', 'Codex Auto Review', '128000'],
			['gpt-6.1-terra', 'OpenAI: GPT-6.1 Terra', '252000'],
			['gpt-6.2-sol', 'OpenAI: GPT-6.2 Sol', '128000'],
			['gpt-6.2-astra', 'OpenAI: GPT-6.2 Astra', '128000'],
		];
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
		for (const [index, row] of [...document.querySelectorAll('[class*="modelRow"]')].entries()) {
			for (const [column, value] of values[index].entries()) {
				const input = row.querySelectorAll('input')[column];
				setter.call(input, value);
				input.dispatchEvent(new Event('input', { bubbles: true }));
				input.dispatchEvent(new Event('change', { bubbles: true }));
			}
		}
		return true;
	})()`);
	await pause(350);
	await captureOverlay("overlays/provider-editor.png", '[data-editing="true"]', "Provider editor");
	await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
	await pause(250);
	await captureOverlay("overlays/mobile-provider-editor.png", '[data-editing="true"]', "Mobile provider editor");
	const mobileModels = await evaluate(`(() => {
		const editor = document.querySelector('[data-editing="true"]');
		const rows = [...editor.querySelectorAll('[class*="modelRow"]')];
		const last = rows.at(-1);
		if (!last) return null;
		editor.scrollTop = editor.scrollHeight;
		const bounds = last.getBoundingClientRect();
		const viewport = editor.getBoundingClientRect();
		return { rows: rows.length, scrolled: editor.scrollTop > 0,
			lastVisible: bounds.top >= viewport.top && bounds.bottom <= viewport.bottom,
			fits: editor.scrollWidth <= editor.clientWidth,
		};
	})()`);
	if (mobileModels?.rows !== 7 || !mobileModels.scrolled || !mobileModels.lastVisible || !mobileModels.fits) {
		throw new Error(`Mobile model list does not fit: ${JSON.stringify(mobileModels)}`);
	}
	await viewportShot("overlays/mobile-provider-models-bottom.png");
	await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
	await closeTopDialog();
	await pause(350);

	// Add-project directory browser (read-only navigation; never registers a real directory).
	await requireButton("添加项目：只登记目录，不启动 pi");
	await captureOverlay("overlays/add-project.png", 'input[placeholder="/home/you/projects/thing"]', "Add-project dialog");
	await pause(400);
	await captureOverlay("overlays/directory-picker.png", '[aria-label="目录列表"]', "Directory picker");
	await closeTopDialog();
	await pause(350);

	// Sidebar search input and inspector drawers expose read-only demo state only.
	await requireButton("搜索项目与会话 (Ctrl+K)");
	await captureOverlay("overlays/sidebar-search.png", 'input[placeholder="搜索项目或会话..."]', "Sidebar search");
	await requireButton("关闭右侧抽屉");
	await requireButton("会话信息：身份、上下文占用、用量与队列 (Ctrl+I)");
	await captureOverlay("overlays/inspector-session.png", '[aria-label="会话检视"][data-open="true"]', "Session inspector");
	await requireButton("项目目录：查看并引用工作区文件");
	await captureOverlay("overlays/inspector-files.png", '[aria-label="项目目录"][data-open="true"]', "Files inspector");
	await requireButton("在系统文件管理器中打开项目目录");
	await pause();
	if (!(await evaluate(`document.querySelector('[aria-label="项目目录"] [role="status"]')?.textContent.includes('演示模式')`))) {
		throw new Error("File manager did not report the demo restriction");
	}
	await requireButton("关闭右侧抽屉");

	// The inspector floats above the app on phones; capture both actual panels at their target width.
	await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
	await requireButton("会话信息：身份、上下文占用、用量与队列 (Ctrl+I)");
	await captureOverlay("overlays/mobile-inspector-session.png", '[aria-label="会话检视"][data-open="true"]', "Mobile session inspector");
	await requireButton("项目目录：查看并引用工作区文件");
	await captureOverlay("overlays/mobile-inspector-files.png", '[aria-label="项目目录"][data-open="true"]', "Mobile files inspector");
	await requireButton("关闭右侧抽屉");
	await call("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
	await requireButton("会话信息：身份、上下文占用、用量与队列 (Ctrl+I)");
	await captureOverlay("overlays/mobile-small-inspector-session.png", '[aria-label="会话检视"][data-open="true"]', "Small-phone session inspector");
	const sessionBounds = await evaluate(`(() => { const r=document.querySelector('[aria-label="会话检视"]').firstElementChild.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`);
	if (!sessionBounds) throw new Error("Session inspector exceeds the small-phone viewport");
	await requireButton("项目目录：查看并引用工作区文件");
	await captureOverlay("overlays/mobile-small-inspector-files.png", '[aria-label="项目目录"][data-open="true"]', "Small-phone files inspector");
	const filesBounds = await evaluate(`(() => { const r=document.querySelector('[aria-label="项目目录"]').firstElementChild.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`);
	if (!filesBounds) throw new Error("Files inspector exceeds the small-phone viewport");
	await requireButton("关闭右侧抽屉");
	await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

	// A component gallery records real in-app states; no mock markup is injected.
	await mkdir(join(output, "components"), { recursive: true });
	await viewportShot("components/console-state.png");
	const omissions = [];
	const diffAvailable = await evaluate("[...document.querySelectorAll('button')].some(button => button.innerText.trim() === '查看 diff')");
	if (diffAvailable) {
		await requireButton("查看 diff");
		await captureOverlay("overlays/diff.png", '[role="dialog"]', "Diff dialog");
		await closeTopDialog();
	} else omissions.push({ scenario: "diff dialog", reason: "demo transcript contains no changed-file action" });
	const settingsStillOpen = await evaluate("Boolean(document.querySelector('[role=tablist][aria-label=\"设置分区\"]'))");
	if (settingsStillOpen) await closeTopDialog();
	const screenshotPaths = [];
	async function walk(directory) {
		for (const entry of await readdir(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (entry.isDirectory()) await walk(path);
			else if (entry.name.endsWith(".png")) screenshotPaths.push(path.slice(output.length + 1));
		}
	}
	await walk(output);
	const expected = [...captures].sort();
	if (JSON.stringify(screenshotPaths.sort()) !== JSON.stringify(expected)) throw new Error("PNG inventory does not match capture manifest");
	const manifest = {
		generatedAt: new Date().toISOString(),
		viewport,
		baseUrl: `http://127.0.0.1:${port}/`,
		settings: settingsSections,
		captures: screenshotPaths,
		omissions: [
			{ scenario: "diff dialog", reason: "demo transcript contains no changed-file action" },
			{ scenario: "rename/delete/stop confirmations", reason: "would mutate demo state; not part of the read-only capture flow" },
			{ scenario: "extension prompt and extension inspector", reason: "demo fixtures do not emit extension UI requests" },
		],
		note: "The manifest inventories every PNG generated in this run; omissions list UI states without safe demo triggers.",
	};
	await writeFile(join(output, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	process.stdout.write(`[capture] screenshots saved to ${output}\n`);
} catch (error) {
	process.stderr.write(`[capture] ${error instanceof Error ? error.stack : String(error)}\n`);
	process.exitCode = 1;
} finally {
	await stop();
}
