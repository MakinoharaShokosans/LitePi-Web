/**
 * The connection half of the paint commands: what the bridge reports, and how a tab finds it
 * again after a login, a dropped link or a pruned project.
 *
 * Nothing here decides which conversation is on screen: a repaint paints what the bridge
 * reports and stops there. Starting pi is a separate click.
 */

import { connectedStatus } from "../../model/bridge-gate.ts";
import type { BootstrapPayload, ProjectSessions } from "../../../api/types.ts";
import type { ConsoleActions } from "../../console-store.tsx";
import type { PaintWiring } from "./session.ts";

/** The wiring a connection command needs: the transport, plus a stream it may have to rebuild. */
export interface ConnectionWiring extends PaintWiring {
	/** Rebuilds the event stream: `reconnect` may be talking to a different transport now. */
	readonly rebuildStream: () => void;
}

export interface ConnectionPaint {
	readonly commands: Pick<
		ConsoleActions,
		"reconnect" | "retryBootstrap" | "checkPreflight" | "refreshStats" | "refreshSessions"
	>;
	/** The bootstrap call a tab makes for "whatever project it was on". */
	readonly bootstrapOrAnyProject: () => Promise<BootstrapPayload>;
	/** Repaints from whatever transport answers now: a login, a deleted project, a retry. */
	readonly reloadFromBridge: () => Promise<void>;
}

/** Builds the connection commands. */
export function createConnectionPaint({ client, dispatch, rebuildStream }: ConnectionWiring): ConnectionPaint {
	// ---------------------------------------------------------------------------
	// What the bridge reports
	// ---------------------------------------------------------------------------

	const refreshStats = async (): Promise<void> => {
		if (client.mode !== "bridge") return;
		const live = await client.liveState();
		dispatch({ type: "set_stats", stats: live.stats });
	};

	const refreshSessions = async (): Promise<ProjectSessions[]> => {
		const projects = await client.sessions();
		dispatch({ type: "set_projects", projects });
		return projects;
	};

	/**
	 * The startup check: what the bridge found, and what it changed on disk while starting.
	 *
	 * Nothing awaits it, so a slow or silent bridge delays no paint; a report that never
	 * arrives leaves the strip absent rather than the console broken.
	 */
	const checkPreflight = async (refresh?: boolean): Promise<void> => {
		try {
			const report = await client.preflight(refresh);
			// The flag says who asked: a re-check is the operator asking to see the strip again.
			dispatch({ type: "set_preflight", report, refresh: refresh === true });
		} catch {
			// The report is machine state, not console state: a failed check is worth no bar.
		}
	};

	/**
	 * The bootstrap call a tab makes for "whatever project it was on".
	 *
	 * The startup check may have pruned the directory this tab remembered — a project that
	 * was deleted while the tab sat open, an unmounted drive, a folder renamed in a shell.
	 * Asking for it again can only answer `404 no such directory`, so the second attempt
	 * forgets the workspace and takes the bridge's own choice: a row that is gone should not
	 * leave a tab stuck on an error, and the sidebar it repaints no longer offers the row.
	 */
	const bootstrapOrAnyProject = async (): Promise<BootstrapPayload> => {
		try {
			return await client.bootstrap();
		} catch (error) {
			if (!(error instanceof Error) || !/no such directory/.test(error.message)) throw error;
			client.setWorkspace(null);
			return client.bootstrap();
		}
	};

	/**
	 * Repaints from whatever transport answers now.
	 *
	 * Used after a login, after a project is deleted, and by the demo banner's retry: in
	 * every case the transport may have changed since the last paint.
	 */
	const reloadFromBridge = async (): Promise<void> => {
		try {
			const auth = await client.auth();
			dispatch({ type: "set_auth", auth });
			if (auth.required && !auth.authenticated) return;
		} catch {
			// A bridge that cannot answer `/api/auth/status` is not a bridge this tab can use.
		}
		const payload = await bootstrapOrAnyProject();
		client.setWorkspace(payload.project.cwd);
		// A repaint starts nothing: a login and a retry usually follow a load that painted a file,
		// and a deleted project lands on whatever is left — neither is a click on a conversation.
		dispatch({ type: "hydrate", payload });
		// A repaint is the one moment the transport may have changed under this tab (a login, a
		// retry that found the bridge), so the link status is restated from the transport itself.
		dispatch({ type: "set_connection", connection: connectedStatus(client.mode) });
		// A repaint is the one moment a mounted drive or a pruned project can have changed.
		void checkPreflight();
	};

	/**
	 * #25: one action behind both banners. Forgetting the transport choice is what lets a tab
	 * that fell back to the demo find the bridge again; the new epoch rebuilds the stream.
	 */
	const retryBootstrap = async (): Promise<void> => {
		client.reset();
		await reloadFromBridge();
		rebuildStream();
	};

	const commands: ConnectionPaint["commands"] = {
		// --- the bridge repaint (#25) ---
		reconnect: retryBootstrap,
		retryBootstrap,
		checkPreflight,
		refreshStats,
		refreshSessions,
	};

	return { commands, bootstrapOrAnyProject, reloadFromBridge };
}
