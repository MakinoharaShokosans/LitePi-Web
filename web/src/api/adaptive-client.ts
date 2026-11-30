/**
 * Choosing a transport: the local bridge when it answers, the in-browser demo otherwise.
 *
 * The choice is made by the first call and kept until `reset()`, so a console tab runs one
 * transport for its whole life.
 */

import { UnauthorizedError } from "./errors.ts";
import type { ConsoleApi } from "./client.ts";
import type { AuthState } from "./types.ts";

/** The transport members the adaptive client forwards; the rest it implements itself. */
type ForwardedMember = Exclude<keyof ConsoleApi, "mode" | "setWorkspace" | "setSession" | "subscribe">;

/** What the app needs from a transport: the console API plus the ability to re-probe. */
export interface ConsoleTransport extends ConsoleApi {
	/** Forgets the transport choice, so the next call looks for the bridge again. */
	reset(): void;
}

/**
 * The demo transport, or a factory that loads it. The app passes a factory, so the
 * scripted session is a separate chunk that only a bridge-less tab downloads; a test
 * passes the transport it holds and inspects.
 */
export type DemoTransport = ConsoleApi | (() => Promise<ConsoleApi>);

/**
 * Talks to the local bridge when it answers and to the demo transport otherwise. The
 * choice is made by the first call and kept until `reset()`.
 *
 * The transports are parameters so the forwarding can be tested without a server.
 */
export interface AdaptiveOptions {
	/**
	 * The demo site's build: there is no bridge to find, so probing one would only fill the
	 * console with failed requests behind a transcript that was never going to connect.
	 */
	demoOnly?: boolean;
}

export function createAdaptiveClient(
	bridge: ConsoleApi,
	demo: DemoTransport,
	options: AdaptiveOptions = {},
): ConsoleTransport {
	let active: ConsoleApi | null = null;
	/** The demo, once loaded. Kept across `reset()` so its scripted state is not rebuilt. */
	let demoTransport: ConsoleApi | null = null;
	/** The in-flight load, so concurrent first calls await one import instead of two. */
	let demoLoad: Promise<ConsoleApi> | null = null;
	/**
	 * Once a tab has talked to a real bridge, it never falls back to the demo: a transcript
	 * that mixes real turns with scripted ones is worse than a visible link error.
	 */
	let everBridge = false;

	const loadDemo = async (): Promise<ConsoleApi> => {
		if (demoTransport === null) {
			demoLoad ??= typeof demo === "function" ? demo() : Promise.resolve(demo);
			demoTransport = await demoLoad;
		}
		return demoTransport;
	};

	/** The bridge answers a cheap GET when it is up; otherwise the demo takes over. */
	const resolve = async (): Promise<ConsoleApi> => {
		if (active !== null) return active;
		if (options.demoOnly === true) {
			active = await loadDemo();
			return active;
		}
		try {
			await bridge.workspaces();
			active = bridge;
			everBridge = true;
		} catch (error) {
			// A 401 proves the bridge is there and wants a password: falling back to the demo
			// would hide the login screen behind a convincing transcript of nothing.
			if (error instanceof UnauthorizedError) {
				active = bridge;
				everBridge = true;
				throw error;
			}
			if (everBridge) throw error;
			active = await loadDemo();
		}
		return active;
	};

	/** One forwarding member: resolve the transport, then call the same member on it. */
	const forward = <M extends ForwardedMember>(member: M): ConsoleApi[M] => {
		const call = async (...args: unknown[]): Promise<unknown> => {
			const transport = await resolve();
			// The member is chosen at runtime, so its signature is checked at the call sites
			// of `forward` below, not here.
			const method = transport[member] as (...callArgs: unknown[]) => unknown;
			return method.apply(transport, args);
		};
		return call as ConsoleApi[M];
	};

	return {
		get mode(): "bridge" | "demo" {
			return demoTransport !== null && active === demoTransport ? "demo" : "bridge";
		},
		reset(): void {
			active = null;
		},
		// The bridge keeps the workspace and the session so its calls can target both.
		setWorkspace(cwd: string | null): void {
			bridge.setWorkspace(cwd);
		},
		setSession(sessionFile: string | null): void {
			bridge.setSession(sessionFile);
		},
		subscribe(onEvent, onLink) {
			if (options.demoOnly === true) {
				// Subscribed before the transport exists: hold the callbacks until it does.
				let stop: (() => void) | null = null;
				let closed = false;
				void resolve().then((transport) => {
					if (!closed) stop = transport.subscribe(onEvent, onLink);
				});
				return () => {
					closed = true;
					stop?.();
				};
			}
			return (active ?? bridge).subscribe(onEvent, onLink);
		},
		bootstrap: forward("bootstrap"),
		workspaces: forward("workspaces"),
		openWorkspace: forward("openWorkspace"),
		registerWorkspace: forward("registerWorkspace"),
		deleteWorkspace: forward("deleteWorkspace"),
		openSession: forward("openSession"),
		stopAll: forward("stopAll"),
		messagePage: forward("messagePage"),
		preflight: forward("preflight"),
		diff: forward("diff"),
		revert: forward("revert"),
		/**
		 * The password gate answers before a transport is chosen. Probing first would send
		 * `/api/workspaces` into a 401 and leave the console rendering instead of the login page.
		 */
		async auth(): Promise<AuthState> {
			// The demo build has nothing to ask: probing would leave a 404 behind the ribbon.
			if (options.demoOnly === true) {
				const transport = await resolve();
				return transport.auth();
			}
			const state = await bridge.auth();
			// A bridge that answered its auth status is the transport this tab talks to.
			active = bridge;
			everBridge = true;
			return state;
		},
		async login(password: string): Promise<void> {
			if (options.demoOnly === true) {
				const transport = await resolve();
				await transport.login(password);
				return;
			}
			await bridge.login(password);
			active = bridge;
			everBridge = true;
		},
		async logout(): Promise<void> {
			if (options.demoOnly === true) {
				const transport = await resolve();
				await transport.logout();
				return;
			}
			await bridge.logout();
		},
		closeWorkspace: forward("closeWorkspace"),
		forgetWorkspace: forward("forgetWorkspace"),
		files: forward("files"),
		sessions: forward("sessions"),
		prompt: forward("prompt"),
		abort: forward("abort"),
		setModel: forward("setModel"),
		setThinking: forward("setThinking"),
		compact: forward("compact"),
		setAutoCompaction: forward("setAutoCompaction"),
		setAutoRetry: forward("setAutoRetry"),
		abortRetry: forward("abortRetry"),
		setSteeringMode: forward("setSteeringMode"),
		setFollowUpMode: forward("setFollowUpMode"),
		clearQueue: forward("clearQueue"),
		providers: forward("providers"),
		saveProvider: forward("saveProvider"),
		probeProvider: forward("probeProvider"),
		removeProvider: forward("removeProvider"),
		setProviderKey: forward("setProviderKey"),
		signOutProvider: forward("signOutProvider"),
		reloadModels: forward("reloadModels"),
		settings: forward("settings"),
		saveSettings: forward("saveSettings"),
		projectConfig: forward("projectConfig"),
		projectFile: forward("projectFile"),
		skills: forward("skills"),
		skill: forward("skill"),
		browse: forward("browse"),
		liveState: forward("liveState"),
		newSession: forward("newSession"),
		forkSession: forward("forkSession"),
		stopSession: forward("stopSession"),
		renameSession: forward("renameSession"),
		deleteSession: forward("deleteSession"),
		respondExtension: forward("respondExtension"),
	};
}
