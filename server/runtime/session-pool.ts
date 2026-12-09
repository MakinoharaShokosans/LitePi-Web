/**
 * One pi child process per session file, plus the directories the console has used.
 *
 * A browser binds to a session, never to a directory: opening another session only
 * changes which process a view talks to, so a turn running in the session you left
 * keeps running. pi has one active session per process (`switch_session` aborts the
 * outgoing turn), which is why the process, not the directory, is the unit here.
 *
 * A session with a process is reached through `open`; the state file remembers the
 * directories so they survive a restart, and an idle process is stopped after
 * IDLE_TTL_MS. Stopping one loses nothing: the next `open` starts pi with
 * `--session <file>` and pi reads the conversation back from disk.
 */

import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, resolve, sep } from "node:path";
import type { BridgeEvent, SessionUsage, WorkspaceInfo } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { PiProcess, type PiEvent } from "./pi-process.ts";
import { latestSession } from "../sessions/index.ts";
import { readState, writeState, type BridgeState } from "../store.ts";

const DEFAULT_IDLE_TTL_MS = 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
/**
 * How many pi processes may be alive at once.
 *
 * Each one is a full pi with its extensions, measured at 195–456 MB on this machine, and the
 * idle budget alone would let a person open a dozen sessions in an hour and keep them all.
 * Six is more than a working set and far less than a memory leak. A busy process is never a
 * candidate: stopping one would kill a turn, and a turn is the one thing no fold may drop.
 */
export const DEFAULT_MAX_LIVE = 6;

export interface SessionPoolOptions {
	piBin: string;
	piArgs: string[];
	/** Bridge state file; the pool owns reading and writing it. */
	stateFile: string;
	/** pi's agent directory, so the pool can find the newest session of a directory. */
	agentDir: string;
	/** Idle milliseconds before a session's process is stopped; 0 never reclaims. */
	idleTimeoutMs?: number;
	/** Live processes allowed at once; the idle ones beyond it are stopped, oldest first. */
	maxLive?: number;
}

/** One running pi process and the session it has loaded. */
export interface SessionEntry {
	/** Absolute session file; the key of this entry and the identity pi reports. */
	sessionFile: string;
	cwd: string;
	pi: PiProcess;
	busy: boolean;
	lastUsed: number;
	/** Wall clock start, so a session with no file yet still has a row timestamp. */
	startedAt: number;
	/** Spend so far, refreshed when a turn ends; absent until pi reported it once. */
	usage?: SessionUsage;
}

interface RawStats {
	tokens: { total: number };
	cost: number;
}

/** The sidebar's view of one live process. */
function liveSessionOf(entry: SessionEntry): {
	path: string;
	busy: boolean;
	startedAt: number;
	usage?: SessionUsage;
} {
	return {
		path: entry.sessionFile,
		busy: entry.busy,
		startedAt: entry.startedAt,
		...(entry.usage !== undefined ? { usage: entry.usage } : {}),
	};
}

async function isDirectory(path: string): Promise<boolean> {
	const info = await stat(path).catch(() => null);
	return info?.isDirectory() ?? false;
}

/** Expands `~`, requires an existing directory, and returns an absolute path. */
export async function resolveWorkspacePath(input: string): Promise<string> {
	const trimmed = input.trim();
	if (trimmed.length === 0) throw HttpError.badRequest("a directory path is required");
	const expanded = trimmed === "~" || trimmed.startsWith("~/") ? homedir() + trimmed.slice(1) : trimmed;
	const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(process.cwd(), expanded);
	const info = await stat(absolute).catch(() => null);
	if (info === null) throw HttpError.notFound(`no such directory: ${absolute}`);
	if (!info.isDirectory()) throw HttpError.badRequest(`not a directory: ${absolute}`);
	return absolute;
}

/**
 * A session file the console names must live where pi keeps sessions.
 *
 * The path arrives in a header or a body, and every other use of it is fenced before a read or
 * a write — only this one reached `pi --session` as argv, where a path outside the session root
 * would have pi read and append to any file the bridge can reach. Lexical on purpose: the file
 * may not exist yet (a session named before its first message), so `realpath` has nothing to
 * answer for.
 */
function refuseForeignSession(agentDir: string, sessionFile: string): void {
	const root = resolve(agentDir, "sessions");
	const target = resolve(sessionFile);
	if (!target.startsWith(root + sep) || !target.endsWith(".jsonl")) {
		throw HttpError.refused(`not a session file: ${sessionFile}`);
	}
}

export class SessionPool {
	private readonly options: SessionPoolOptions;
	private readonly entries = new Map<string, SessionEntry>();
	/** Opens in progress, so a second caller waits on the first spawn instead of starting another. */
	private readonly opening = new Map<string, Promise<SessionEntry>>();
	private readonly listeners = new Set<(session: SessionEntry, event: PiEvent) => void>();
	private readonly bridgeListeners = new Set<(event: BridgeEvent) => void>();
	/** Undefined when reaping is off, so a disabled idle budget schedules no sweep at all. */
	private readonly sweeper: NodeJS.Timeout | undefined;
	/** Directories from an earlier run, newest last. */
	private remembered: string[] = [];
	/** The session file the console painted last in each directory. */
	private lastSessions: Record<string, string> = {};
	private active: string | undefined;
	private writing: Promise<void> = Promise.resolve();

	constructor(options: SessionPoolOptions) {
		this.options = options;
		const ttl = this.options.idleTimeoutMs;
		if (ttl === undefined || ttl > 0) {
			this.sweeper = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
			this.sweeper.unref();
		}
	}

	/** Idle budget of one process; `0` (or negative) disables reaping. */
	private get idleTtlMs(): number {
		return this.options.idleTimeoutMs ?? DEFAULT_IDLE_TTL_MS;
	}

	/**
	 * Records a directory for the sidebar without starting a process.
	 *
	 * "Add a project" and "resume its newest conversation" are different intents, and the
	 * console must be able to do the first without doing the second.
	 */
	async register(cwd: string): Promise<void> {
		const normalized = await resolveWorkspacePath(cwd);
		await this.remember(normalized);
		this.notify({ type: "workspaces_changed" });
	}

	/**
	 * Loads the state file and picks the workspace to resume.
	 *
	 * `resume` decides which candidate wins when both exist: `"stored"` continues the
	 * workspace the console last used, `"cwd"` honours the directory the caller passed.
	 *
	 * The remembered list is taken as written. Deciding that a project is gone belongs to
	 * the startup check, which can tell a deleted directory from an unmounted one and moves
	 * the transcripts aside; dropping an entry here would silently lose a project on a drive
	 * that was simply not mounted yet. Only the *resumed* workspace has to be a real
	 * directory, because that one is about to be painted.
	 */
	async init(fallbackCwd: string, resume: "stored" | "cwd"): Promise<string> {
		const state = await readState(this.options.stateFile);
		this.remembered = [...state.workspaces];
		this.lastSessions = { ...state.lastSession };

		const preferred = resume === "stored"
			? [state.active, ...state.workspaces, fallbackCwd]
			: [fallbackCwd, state.active, ...state.workspaces];
		for (const candidate of preferred) {
			if (candidate !== undefined && (await isDirectory(candidate))) {
				this.active = candidate;
				break;
			}
		}
		if (this.active === undefined) this.active = fallbackCwd;
		return this.active;
	}

	/**
	 * The session file the console painted last in `cwd`, if any.
	 *
	 * Read-only paints use it so a reload or a restart lands on the session the operator
	 * left, not on whichever one is newest on disk.
	 */
	lastSessionFor(cwd: string): string | undefined {
		return this.lastSessions[cwd];
	}

	/** Records the session the console painted in `cwd`; only a change reaches the disk. */
	async rememberSession(cwd: string, sessionFile: string): Promise<void> {
		if (sessionFile.length === 0 || this.lastSessions[cwd] === sessionFile) return;
		this.lastSessions[cwd] = sessionFile;
		await this.persist();
	}

	/** Subscribes to every process's events; the listener receives the session entry. */
	onEvent(listener: (session: SessionEntry, event: PiEvent) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Subscribes to bridge-level events (session-list changes, workspace list changes). */
	onBridgeEvent(listener: (event: BridgeEvent) => void): () => void {
		this.bridgeListeners.add(listener);
		return () => this.bridgeListeners.delete(listener);
	}

	/** Announces a bridge-level change to every connected browser. */
	notify(event: BridgeEvent): void {
		for (const listener of [...this.bridgeListeners]) listener(event);
	}

	/** Running workspaces first, then remembered ones that have no process. */
	list(): WorkspaceInfo[] {
		const live = new Map<string, WorkspaceInfo>();
		for (const entry of this.entries.values()) {
			const known = live.get(entry.cwd);
			if (known === undefined) {
				live.set(entry.cwd, {
					cwd: entry.cwd,
					name: basename(entry.cwd) || entry.cwd,
					busy: entry.busy,
					running: true,
					sessions: [liveSessionOf(entry)],
				});
				continue;
			}
			known.busy ||= entry.busy;
			known.sessions.push(liveSessionOf(entry));
		}
		const idle = this.remembered
			.filter((cwd) => !live.has(cwd))
			.map((cwd) => ({ cwd, name: basename(cwd) || cwd, busy: false, running: false, sessions: [] }));
		return [...live.values(), ...idle];
	}

	/**
	 * The process for one session, started on first use.
	 *
	 * Without a session file this continues the newest session of `cwd` — the one already
	 * running there if any, because a session pi has not written to disk yet is still the
	 * newest one. A directory with no session at all starts a new conversation.
	 */
	async open(cwd: string, sessionFile?: string): Promise<SessionEntry> {
		if (sessionFile !== undefined) {
			const existing = this.entries.get(sessionFile);
			if (existing !== undefined) {
				existing.lastUsed = Date.now();
				return existing;
			}
		}
		/**
		 * Two clicks on one session are one process, not two.
		 *
		 * The "already open" check above runs before three awaits, and `spawn` registers the
		 * entry only at its end, so without this map a double-click — or two tabs opening the
		 * same session at once — started two pi processes on one session file, each writing the
		 * same transcript. The key includes the target because `cwd` alone answers a different
		 * question: with no session file, `open` resumes the newest one, and that is stable.
		 */
		const resolved = await resolveWorkspacePath(cwd);
		const key = `${resolved}\u0000${sessionFile ?? ""}`;
		const inFlight = this.opening.get(key);
		if (inFlight !== undefined) return inFlight;
		const started = this.openOnce(cwd, sessionFile).finally(() => this.opening.delete(key));
		this.opening.set(key, started);
		return started;
	}

	private async openOnce(cwd: string, sessionFile?: string): Promise<SessionEntry> {
		if (sessionFile !== undefined) refuseForeignSession(this.options.agentDir, sessionFile);

		const normalized = await resolveWorkspacePath(cwd);
		await this.remember(normalized);

		const live = [...this.entries.values()]
			.filter((entry) => entry.cwd === normalized)
			.sort((left, right) => right.lastUsed - left.lastUsed);
		const resumed = sessionFile === undefined ? live[0] : undefined;
		if (resumed !== undefined) {
			resumed.lastUsed = Date.now();
			return resumed;
		}

		const target = sessionFile ?? (await latestSession(this.options.agentDir, normalized));
		return this.spawn(normalized, target);
	}

	/** Starts a new conversation in its own process, leaving every other session running. */
	async fresh(cwd: string): Promise<SessionEntry> {
		const normalized = await resolveWorkspacePath(cwd);
		await this.remember(normalized);
		return this.spawn(normalized, undefined);
	}

	/** The running process for `sessionFile`, without starting anything. */
	get(sessionFile: string | undefined): SessionEntry | undefined {
		return sessionFile === undefined ? undefined : this.entries.get(sessionFile);
	}

	/**
	 * The running process of one directory, most recently used first, without starting one.
	 *
	 * A page refresh names no session, but the operator may still be sitting in front of a
	 * conversation whose process is alive: the console must find it instead of painting the
	 * same session from disk as "stopped".
	 */
	liveIn(cwd: string): SessionEntry | undefined {
		let found: SessionEntry | undefined;
		for (const entry of this.entries.values()) {
			if (entry.cwd !== cwd) continue;
			if (found === undefined || entry.lastUsed > found.lastUsed) found = entry;
		}
		return found;
	}

	/** Stops one session's process. The session file stays on disk. */
	async close(sessionFile: string): Promise<void> {
		const entry = this.entries.get(sessionFile);
		if (entry === undefined) return;
		this.entries.delete(sessionFile);
		await entry.pi.stop();
		this.notify({ type: "workspaces_changed" });
	}

	/** Stops every process of one directory; the directory stays in the list. */
	async closeWorkspace(cwd: string): Promise<void> {
		for (const entry of [...this.entries.values()]) {
			if (entry.cwd === cwd) await this.close(entry.sessionFile);
		}
	}

	/** Drops a workspace from the list entirely, stopping its processes first. */
	async forget(cwd: string): Promise<void> {
		await this.closeWorkspace(cwd);
		this.remembered = this.remembered.filter((candidate) => candidate !== cwd);
		delete this.lastSessions[cwd];
		if (this.active === cwd) {
			const remaining = this.remembered.at(-1);
			this.active = remaining;
		}
		await this.persist();
		this.notify({ type: "workspaces_changed" });
	}

	async closeAll(): Promise<void> {
		clearInterval(this.sweeper);
		for (const sessionFile of [...this.entries.keys()]) {
			await this.close(sessionFile);
		}
	}

	/**
	 * Starts one pi process and registers it under the session file pi reports.
	 *
	 * `target` pins the session (`--session`); without it pi creates a new one. The
	 * reported identity is compared with `target` because two processes on one session
	 * file would append to the same log.
	 */
	private async spawn(cwd: string, target: string | undefined): Promise<SessionEntry> {
		const args = target === undefined ? this.options.piArgs : [...this.options.piArgs, "--session", target];
		const pi = new PiProcess({ bin: this.options.piBin, args, cwd });
		const entry: SessionEntry = {
			sessionFile: target ?? "",
			cwd,
			pi,
			busy: false,
			lastUsed: Date.now(),
			startedAt: Date.now(),
		};

		await pi.ensureStarted();
		const state = await pi.send<{ sessionFile?: string }>({ type: "get_state" });
		const sessionFile = state.sessionFile;
		if (sessionFile === undefined) {
			await pi.stop();
			throw new Error(`pi reported no session file after starting in ${cwd}`);
		}
		if (target !== undefined && sessionFile !== target) {
			await pi.stop();
			throw new Error(`pi opened ${sessionFile} instead of the requested ${target}`);
		}
		entry.sessionFile = sessionFile;

		pi.onEvent((event) => {
			entry.lastUsed = Date.now();
			// Busy drives the sidebar's background-work dot in every other tab, so a turn
			// starting or ending is a workspace-list change worth announcing.
			if (event.type === "agent_start" && !entry.busy) {
				entry.busy = true;
				this.notify({ type: "workspaces_changed" });
			} else if (event.type === "agent_settled" && entry.busy) {
				entry.busy = false;
				// A background session's spend is invisible otherwise: read it once per turn.
				void this.refreshUsage(entry).finally(() => this.notify({ type: "workspaces_changed" }));
			}
			for (const listener of [...this.listeners]) listener(entry, event);
		});
		pi.onExit(() => {
			// A crashed process must not stay in the map: its entry could only answer with errors.
			if (this.entries.get(sessionFile) !== entry) return;
			this.entries.delete(sessionFile);
			this.notify({ type: "workspaces_changed" });
		});

		this.entries.set(sessionFile, entry);
		void this.evictBeyondLimit(sessionFile);
		// Other tabs must see the new process; the caller already gets it in its payload.
		void this.refreshUsage(entry).finally(() => this.notify({ type: "workspaces_changed" }));
		return entry;
	}

	/**
	 * Stops the least recently used idle processes until the count fits.
	 *
	 * `keep` is the one just started, and a process in use is never a candidate: the point is
	 * to bound idle memory, not to interrupt work. If everything alive is busy, the limit is
	 * exceeded rather than obeyed — a stopped process costs a restart, a killed turn costs work.
	 */
	private async evictBeyondLimit(keep: string): Promise<void> {
		const limit = this.options.maxLive ?? DEFAULT_MAX_LIVE;
		while (this.entries.size > limit) {
			const candidates = [...this.entries.values()]
				.filter((entry) => entry.sessionFile !== keep && !entry.busy)
				.sort((left, right) => left.lastUsed - right.lastUsed);
			const victim = candidates[0];
			if (victim === undefined) return;
			process.stderr.write(`[bridge] stopping idle ${basename(victim.cwd)} to stay under ${limit} processes\n`);
			await this.close(victim.sessionFile).catch(() => undefined);
		}
	}

	/** Reads one process's spend; a failure leaves the previous numbers in place. */
	private async refreshUsage(entry: SessionEntry): Promise<void> {
		const stats = await entry.pi.send<RawStats>({ type: "get_session_stats" }).catch(() => null);
		if (stats === null) return;
		entry.usage = { tokens: stats.tokens.total, cost: stats.cost };
	}

	/** Records `cwd` as the workspace in use, writing the state file only when that changed. */
	private async remember(cwd: string): Promise<void> {
		if (this.active === cwd && this.remembered.at(-1) === cwd) return;
		this.remembered = [...this.remembered.filter((candidate) => candidate !== cwd), cwd];
		this.active = cwd;
		await this.persist();
	}

	private persist(): Promise<void> {
		const state: BridgeState = {
			workspaces: this.remembered,
			...(this.active !== undefined ? { active: this.active } : {}),
			...(Object.keys(this.lastSessions).length > 0 ? { lastSession: this.lastSessions } : {}),
		};
		// Serialize writes: two openings at once must not interleave the file.
		this.writing = this.writing.then(() => writeState(this.options.stateFile, state)).catch((error: unknown) => {
			process.stderr.write(`[bridge] cannot write ${this.options.stateFile}: ${String(error)}\n`);
		});
		return this.writing;
	}

	private async sweep(): Promise<void> {
		const ttl = this.idleTtlMs;
		if (ttl <= 0) return;
		const now = Date.now();
		for (const entry of [...this.entries.values()]) {
			if (entry.busy) continue;
			if (now - entry.lastUsed < ttl) continue;
			await this.close(entry.sessionFile);
		}
	}
}
