/**
 * JSONL RPC transport to a `pi --mode rpc` child process.
 *
 * Commands are correlated by id and resolve with the response payload; every
 * other line on stdout is a session event and is forwarded to subscribers.
 */

import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Diagnostic } from "../run-log.ts";

export type PiEvent = { type: string } & Record<string, unknown>;

export interface PiProcessOptions {
	bin: string;
	args: string[];
	cwd: string;
	record?: Diagnostic;
}

export interface PiResponse {
	type: "response";
	id?: string;
	command?: string;
	success: boolean;
	data?: unknown;
	error?: string;
}

const RESPONSE_TIMEOUT_MS = 120_000;
const STARTUP_GRACE_MS = 150;
const STDERR_TAIL_LINES = 20;

export class PiProcess {
	private readonly options: PiProcessOptions;
	private child: ChildProcess | null = null;
	private starting: Promise<void> | null = null;
	private requestSeq = 0;
	private readonly pending = new Map<
		string,
		{ resolve: (response: PiResponse) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
	>();
	private readonly listeners = new Set<(event: PiEvent) => void>();
	private readonly exitListeners = new Set<() => void>();
	private readonly stderrTail: string[] = [];

	constructor(options: PiProcessOptions) {
		this.options = options;
	}

	/** Starts the child once; later callers await the same promise. */
	async ensureStarted(): Promise<void> {
		if (this.child !== null) return;
		this.starting ??= this.startChild();
		try {
			await this.starting;
		} finally {
			this.starting = null;
		}
	}

	private async startChild(): Promise<void> {
		const child = spawn(this.options.bin, [...this.options.args, "--mode", "rpc"], {
			cwd: this.options.cwd,
			stdio: ["pipe", "pipe", "pipe"],
			env: process.env,
		});
		this.child = child;

		child.stderr?.setEncoding("utf8");
		child.stderr?.on("data", (chunk: string) => {
			for (const line of chunk.split("\n")) {
				if (line.trim().length === 0) continue;
				this.stderrTail.push(line);
				if (this.stderrTail.length > STDERR_TAIL_LINES) this.stderrTail.shift();
			}
			process.stderr.write(chunk);
		});

		if (child.stdout) {
			const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
			lines.on("line", (line) => this.handleLine(line));
		}

		child.once("spawn", () => this.options.record?.("pi.process.spawned", { pid: child.pid ?? null, cwd: this.options.cwd }));
		child.on("error", (error) => {
			this.options.record?.("pi.process.error", { pid: child.pid ?? null });
			this.failAll(new Error(`pi process error: ${error.message}`));
		});

		child.on("exit", (code, signal) => {
			this.child = null;
			// A process that dies on its own is a bug worth seeing: without this line the only
			// trace is a session that quietly falls back to "stopped". A stop the bridge asked
			// for is not one of those.
			const asked = signal === "SIGTERM" || signal === "SIGKILL";
			this.options.record?.("pi.process.exited", { pid: child.pid ?? null, code, signal });
			if (!asked && (code !== 0 || signal !== null)) {
				process.stderr.write(
					`[bridge] pi exited (code=${code ?? "null"} signal=${signal ?? "null"}): ${this.stderr() || "no stderr"}\n`,
				);
			}
			this.failAll(
				new Error(`pi process exited (code=${code ?? "null"} signal=${signal ?? "null"}): ${this.stderr()}`),
			);
			for (const listener of [...this.exitListeners]) listener();
		});

		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => {
				if (child.exitCode !== null) {
					reject(new Error(`pi exited during startup: ${this.stderr()}`));
					return;
				}
				resolve();
			}, STARTUP_GRACE_MS);
			child.once("exit", () => {
				clearTimeout(timer);
				reject(new Error(`pi exited during startup: ${this.stderr()}`));
			});
		});
	}

	private handleLine(line: string): void {
		const trimmed = line.trim();
		if (trimmed.length === 0) return;

		let parsed: unknown;
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			// Non-JSON output on stdout is a stray print from an extension, not a protocol message.
			return;
		}
		if (typeof parsed !== "object" || parsed === null) return;

		const message = parsed as PiEvent;
		if (message.type === "response") {
			// SAFETY: the RPC protocol carries no schema for a reply's payload — it is whatever
			// the command handler produced — so `pi.send<T>` is a promise the caller makes, not
			// something checkable here. Only `id`, `type` and `error` are read before handing the
			// payload back to the caller that named its shape.
			const response = message as unknown as PiResponse;
			if (response.id !== undefined) {
				const pending = this.pending.get(response.id);
				if (pending) {
					this.pending.delete(response.id);
					clearTimeout(pending.timer);
					pending.resolve(response);
				}
			}
			return;
		}

		for (const listener of [...this.listeners]) listener(message);
	}

	private failAll(error: Error): void {
		for (const [id, pending] of this.pending) {
			this.pending.delete(id);
			clearTimeout(pending.timer);
			pending.reject(error);
		}
	}

	private stderr(): string {
		return this.stderrTail.join("\n") || "(no stderr)";
	}

	/** Subscribes to session events; returns an unsubscribe function. */
	onEvent(listener: (event: PiEvent) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Subscribes to the child exiting, whether it was stopped or crashed. */
	onExit(listener: () => void): () => void {
		this.exitListeners.add(listener);
		return () => this.exitListeners.delete(listener);
	}

	/** Sends one command and resolves with its `data` payload. */
	async send<T>(command: Record<string, unknown>): Promise<T> {
		await this.ensureStarted();
		const child = this.child;
		if (child === null || child.stdin === null || child.stdin.destroyed) {
			throw new Error(`pi process is not writable: ${this.stderr()}`);
		}

		const id = `web_${++this.requestSeq}`;
		const metadata = { pid: child.pid ?? null, id, command: typeof command.type === "string" ? command.type : "unknown" };
		const startedAt = performance.now();
		this.options.record?.("pi.rpc.start", metadata);
		const payload = JSON.stringify({ ...command, id });

		const response = await new Promise<PiResponse>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`timed out waiting for "${String(command.type)}" response: ${this.stderr()}`));
			}, RESPONSE_TIMEOUT_MS);
			this.pending.set(id, { resolve, reject, timer });
			child.stdin?.write(`${payload}\n`);
		}).catch((error: unknown) => {
			this.options.record?.("pi.rpc.failed", { ...metadata, ms: Math.round(performance.now() - startedAt) });
			throw error;
		});

		this.options.record?.("pi.rpc.done", { ...metadata, ok: response.success, ms: Math.round(performance.now() - startedAt) });
		if (!response.success) throw new Error(response.error ?? "pi rejected the command");
		return response.data as T;
	}

	/**
	 * Writes a fire-and-forget command. Extension UI responses are answered with
	 * no `response` line, so they must not go through `send`.
	 */
	async write(command: Record<string, unknown>): Promise<void> {
		await this.ensureStarted();
		const stdin = this.child?.stdin;
		if (stdin === null || stdin === undefined || stdin.destroyed) {
			throw new Error(`pi process is not writable: ${this.stderr()}`);
		}
		stdin.write(`${JSON.stringify(command)}\n`);
	}

	/** Terminates the child, if it is running. */
	async stop(): Promise<void> {
		const child = this.child;
		if (child === null) return;
		this.child = null;
		child.kill("SIGTERM");
		await new Promise<void>((resolve) => {
			const timer = setTimeout(() => {
				child.kill("SIGKILL");
				resolve();
			}, 1500);
			child.once("exit", () => {
				clearTimeout(timer);
				resolve();
			});
		});
	}
}
