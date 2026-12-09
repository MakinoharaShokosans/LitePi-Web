/**
 * A stand-in for `pi --mode rpc`, used by the session-pool tests.
 *
 * It speaks just enough of the protocol: `get_state` reports the session file it was
 * started with (or a new one), `prompt` runs a fake turn that streams for a while, and
 * every command it receives is appended to `$FAKE_PI_LOG` so a test can prove which
 * commands the bridge did and did not send.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = process.argv.slice(2);
const sessionIndex = argv.indexOf("--session");
const sessionFile = sessionIndex >= 0 ? argv[sessionIndex + 1] : undefined;
// The scratch directory, never the current one: a fixture started by hand — or by a bridge
// whose agent dir nobody set — used to drop `<pid>.identity` beside the repo it was run from.
const dir = process.env.FAKE_PI_DIR ?? tmpdir();
const log = process.env.FAKE_PI_LOG;

mkdirSync(dir, { recursive: true });
// A session the fixture invents lives where real pi puts one: `<agentDir>/sessions/<project>/`,
// which is the tree the bridge fences every other write to. Passing a `FAKE_PI_DIR` root means
// "an agent directory", not "a directory of session files".
const sessionRoot = join(dir, "sessions", "fixture");
mkdirSync(sessionRoot, { recursive: true });
const session = sessionFile ?? join(sessionRoot, `${process.pid}.jsonl`);
// The real pi learns its session file at startup and reports it; a test needs the same.
writeFileSync(join(dir, `${process.pid}.identity`), session);

let streaming = false;
let timers = [];
let compactionTimer = null;
/**
 * The conversation as pi holds it in memory, which is not the same thing as the session
 * file: the assistant message being written is in here before `message_end` puts it on
 * disk. A console that repaints a running session reads this, so the fixture has to model
 * it or a repaint mid-turn looks like a turn that never happened.
 */
const messages = [];
// A process started with `--session` resumes that conversation, exactly as pi does: without
// this, reopening a session looked empty to the console and the fixture's own auto-delete
// (a real feature: an empty conversation is thrown away when you leave it) removed it.
if (sessionFile !== undefined) {
	try {
		for (const line of readFileSync(sessionFile, "utf8").split("\n")) {
			if (line.trim().length === 0) continue;
			const entry = JSON.parse(line);
			if (entry.type === "message" && entry.message !== undefined) messages.push(entry.message);
		}
	} catch {
		// No file yet: a fresh session, which is what the rest of the fixture models.
	}
}

function record(command) {
	if (log !== undefined) appendFileSync(log, `${command}\n`);
}

function emit(event) {
	process.stdout.write(`${JSON.stringify(event)}\n`);
}

function reply(id, command, data) {
	process.stdout.write(`${JSON.stringify({ type: "response", id, command, success: true, data })}\n`);
}

/** A turn that keeps emitting until it ends, so a switch can be tested mid-flight. */
function startTurn() {
	if (streaming) return;
	streaming = true;
	emit({ type: "agent_start" });
	const words = ["alpha", "beta", "gamma", "delta", "epsilon"];
	const partial = { role: "assistant", content: [{ type: "text", text: "" }], timestamp: Date.now() };
	messages.push(partial);
	let index = 0;
	const tick = setInterval(() => {
		if (index >= words.length) {
			clearInterval(tick);
			streaming = false;
			emit({ type: "agent_settled", aborted: false });
			return;
		}
		partial.content[0].text += (index === 0 ? "" : " ") + words[index];
		emit({
			type: "message_update",
			usage: { input: 0, output: index + 1, cacheRead: 0, cacheWrite: 0, total: index + 1, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: (index === 0 ? "" : " ") + words[index] },
		});
		index += 1;
	}, Number.parseInt(process.env.FAKE_PI_TICK_MS ?? "40", 10));
	timers.push(tick);
}

function stopTurn() {
	for (const timer of timers) clearInterval(timer);
	timers = [];
	streaming = false;
}

/**
 * A cold start costs what a real one costs: pi boots its own runtime and every MCP server
 * before the first answer. `FAKE_PI_BOOT_MS` makes the fixture pay a boot too, so a console
 * that blocks on the start can be measured rather than guessed at.
 */
const bootMs = Number.parseInt(process.env.FAKE_PI_BOOT_MS ?? "0", 10);
const booted = bootMs > 0 ? new Promise((resolve) => setTimeout(resolve, bootMs)) : Promise.resolve();

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", async (line) => {
	const trimmed = line.trim();
	if (trimmed.length === 0) return;
	await booted;
	const command = JSON.parse(trimmed);
	record(String(command.type));

	switch (command.type) {
		case "get_state":
			reply(command.id, "get_state", {
				sessionFile: session,
				sessionId: process.pid,
				thinkingLevel: "off",
				isStreaming: streaming,
				isCompacting: false,
				autoCompactionEnabled: true,
				messageCount: messages.length,
				pendingMessageCount: 0,
			});
			break;
		case "get_messages": {
			// Includes the in-flight assistant message: that is the one the disk does not have.
			// A `folded` file in the agent dir stands in for a compaction: the live list keeps only
			// the messages the fold preserved, while the entry log below still holds all of them.
			const folded = existsSync(join(dir, "folded"));
			reply(command.id, "get_messages", { messages: folded ? messages.slice(-2) : messages });
			break;
		}
		case "get_available_models":
			reply(command.id, "get_available_models", { models: [] });
			break;
		case "get_available_thinking_levels":
			reply(command.id, "get_available_thinking_levels", { levels: ["off"] });
			break;
		case "get_commands":
			reply(command.id, "get_commands", {
				commands: [{ name: "demo", description: "fixture command", source: "extension" }],
			});
			break;
		case "get_entries": {
			// The entry log is the conversation's whole history — the messages a fold replaced are
			// still here, which is what makes it the list a page is cut from. One compaction seam,
			// so a reloaded session still shows where context was cut.
			const entries = messages.map((message) => ({ type: "message", message }));
			if (process.env.FAKE_PI_COMPACTION === "1") {
				entries.push({
					type: "compaction",
					id: "c1",
					parentId: null,
					timestamp: new Date(Date.now() - 60_000).toISOString(),
					summary: "## 摘要\n\n早先的对话已折叠。",
					firstKeptEntryId: "c1",
					tokensBefore: 1200,
				});
			}
			reply(command.id, "get_entries", { entries, leafId: null });
			break;
		}
		case "get_session_stats":
			reply(command.id, "get_session_stats", {
				sessionFile: session,
				sessionId: process.pid,
				userMessages: 0,
				assistantMessages: 0,
				toolCalls: 0,
				toolResults: 0,
				totalMessages: 0,
				tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				cost: 0,
			});
			break;
		case "prompt":
			reply(command.id, "prompt", { ok: true });
			// Real pi opens a turn with the user message; a console that never sees one would
			// paint no turn at all, so the fixture has to echo it too.
			messages.push({ role: "user", content: command.message, timestamp: Date.now() });
			emit({ type: "message_start", message: { role: "user", content: command.message, timestamp: Date.now() } });
			emit({ type: "message_end", message: { role: "user", content: command.message, timestamp: Date.now() } });
			// A real extension blocks its turn on a dialog; FAKE_PI_ASK reproduces that so a
			// test can prove the answer reaches the session that asked, not the one on screen.
			if (process.env.FAKE_PI_NOTIFY_FIRST === "1") {
				// pi-web-access and pi-subagents notify before they ask; a toast that arrived
				// first must not be the thing on screen while pi waits for an answer behind it.
				emit({ type: "extension_ui_request", id: "note-1", method: "notify", message: "先到的通知", notifyType: "info" });
			}
			if (process.env.FAKE_PI_ASK === "1") {
				// pi-subagents asks with a timeout in RPC mode (60 s) and resolves the default
				// itself, writing nothing back: a console that keeps the dialog has to expire it.
				const timeout = Number(process.env.FAKE_PI_ASK_TIMEOUT ?? 0);
				emit({
					type: "extension_ui_request",
					id: "ask-1",
					method: "confirm",
					title: "Proceed?",
					message: `from ${session}`,
					...(timeout > 0 ? { timeout } : {}),
				});
			}
			startTurn();
			break;
		case "extension_ui_response":
			// Logged with its verdict so a test can prove which process answered.
			record(`extension_ui_response:${session}:${JSON.stringify(command.confirmed ?? command.cancelled ?? command.value)}`);
			break;
		case "abort":
			// pi's abort stops a compaction as well as a turn; each reports its own end.
			if (compactionTimer !== null) {
				clearTimeout(compactionTimer);
				compactionTimer = null;
				emit({
					type: "compaction_end",
					reason: "manual",
					aborted: true,
					willRetry: false,
				});
			}
			stopTurn();
			emit({ type: "agent_settled", aborted: true });
			reply(command.id, "abort", { ok: true });
			break;
		case "compact": {
			// Compaction runs between turns, with no turn of its own: the console has to put
			// the seam somewhere on its own.
			reply(command.id, "compact", { ok: true });
			emit({ type: "compaction_start", reason: "manual" });
			compactionTimer = setTimeout(() => {
				compactionTimer = null;
				emit({
					type: "compaction_end",
					reason: "manual",
					result: { tokensBefore: 1200, tokensAfter: 300, summary: "## 摘要\n\n早先的对话已折叠。" },
					aborted: false,
					willRetry: false,
				});
			}, Number.parseInt(process.env.FAKE_PI_COMPACT_MS ?? "60", 10));
			break;
		}
		case "exit":
			reply(command.id, "exit", { ok: true });
			process.exit(0);
			break;
		default:
			reply(command.id, String(command.type), { ok: true });
	}
});

for (const signal of ["SIGTERM", "SIGINT"]) {
	process.on(signal, () => {
		stopTurn();
		process.exit(0);
	});
}
