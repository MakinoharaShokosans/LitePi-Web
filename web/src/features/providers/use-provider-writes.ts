/**
 * What the provider panel writes, and the state that surrounds a write.
 *
 * The panel used to hold all of this inline — twelve `useState`s, the fetch-on-open effect,
 * the "pi only reads these files at startup" policy, save/remove/key/sign-out and the two
 * confirmation dialogs — in the same file as the markup, so reading the JSX meant scrolling
 * past a state machine. The state machine is here; the panel renders it.
 *
 * One rule shapes all of it: pi reads `models.json` and `auth.json` once, at startup, and a
 * restart aborts a running turn. So every write goes through `applyChange`, which either
 * reloads now or leaves the panel saying 配置待生效 until the turn ends.
 */

import { type RefObject, useEffect, useState } from "react";
import type { ProviderSnapshot, ProviderView } from "../../api/types.ts";
import type { ConsoleActions } from "../../state/console-store.tsx";
import type { ConsoleState } from "../../state/model/types.ts";
import { EMPTY_DRAFT, EMPTY_MODEL, type Draft, type ModelDraft, type OverrideDraft, draftFrom, problemsOf, toInput } from "./draft.ts";
import type { Probe } from "./ProviderEditor.tsx";

/** What a reload of pi takes effect on: every session holding a process, busy ones later. */
function effectOf(live: number, busy: number): string {
	if (live === 0) return "当前没有正在运行的会话，下次启动 pi 时会读到新配置";
	if (busy === 0) return `已对 ${live} 个会话生效`;
	return `已对 ${live} 个会话生效（${busy} 个将在回合结束后重载）`;
}

export function messageOf(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}

/** The bridge calls a write needs; the panel keeps the ref so a fetch runs once per opening. */
export type ProviderApi = Pick<
	ConsoleActions,
	"providers" | "saveProvider" | "removeProvider" | "setProviderKey" | "signOutProvider" | "reloadModels" | "probeProvider"
>;

export function useProviderWrites({
	api,
	open,
	state,
}: {
	api: RefObject<ProviderApi>;
	/** Embedded panels are always open: closing and reopening is not an event they have. */
	open: boolean;
	state: ConsoleState;
}) {
	const [snapshot, setSnapshot] = useState<ProviderSnapshot | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [touched, setTouched] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [needsReload, setNeedsReload] = useState(false);
	const [busy, setBusy] = useState(false);
	const [probe, setProbe] = useState<Probe>({ kind: "idle" });
	const [removing, setRemoving] = useState<ProviderView | null>(null);
	const [signingOut, setSigningOut] = useState<ProviderView | null>(null);
	/** Provider whose key is being replaced inline. */
	const [keyTarget, setKeyTarget] = useState<string | null>(null);
	const [keyValue, setKeyValue] = useState("");

	useEffect(() => {
		if (!open) return;
		setError(null);
		setNotice(null);
		setNeedsReload(false);
		setDraft(null);
		setProbe({ kind: "idle" });
		setKeyTarget(null);
		void api.current
			.providers()
			.then(setSnapshot)
			.catch((cause: unknown) => setError(messageOf(cause)));
	}, [open]);

	const run = async (action: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (cause) {
			setError(messageOf(cause));
		} finally {
			setBusy(false);
		}
	};

	/** What a reload takes effect on, and the reason it must wait while a turn runs. */
	const liveSessions = state.workspaces.reduce((total, workspace) => total + workspace.sessions.length, 0);
	const busySessions = state.workspaces.reduce(
		(total, workspace) => total + workspace.sessions.filter((session) => session.busy).length,
		0,
	);
	/** Written but not loaded by the running pi; the console's flag and this panel's agree. */
	const stale = state.configStale || needsReload;
	// One policy for both buttons: a reload restarts pi, which would abort the turn.
	const reloadBlocked = state.running;
	const reloadHint = reloadBlocked ? "当前回合运行中，结束后再重载" : "重启 pi，让它重新读取 models.json 和 auth.json";

	/** The one reload path: the stale bar, the footer button and a save all go through it. */
	const reloadPi = async (done?: string): Promise<void> => {
		await api.current.reloadModels();
		setSnapshot(await api.current.providers());
		setNeedsReload(false);
		setNotice(`${done ?? "pi 已重载"} · ${effectOf(liveSessions, busySessions)}`);
	};

	/**
	 * Applies a config write. pi only reads these files at startup, and a restart would
	 * abort a running turn, so that case waits for the turn to end (`done` names what was
	 * written).
	 */
	const applyChange = async (done: string) => {
		if (state.running) {
			setNeedsReload(true);
			setNotice(`${done}。当前回合运行中，回合结束后自动重载 pi。`);
			return;
		}
		try {
			await reloadPi(done);
		} catch (cause) {
			setNeedsReload(true);
			setNotice(`${done}。`);
			setError(`重载失败：${messageOf(cause)}`);
		}
	};

	const reload = () => run(() => reloadPi());

	const save = () => {
		if (draft === null) return;
		setTouched(true);
		if (Object.keys(problemsOf(draft)).length > 0) return;
		void run(async () => {
			setSnapshot(await api.current.saveProvider(toInput(draft)));
			setDraft({ ...draft, apiKey: "", apiKeyTouched: false, existing: true });
			setProbe({ kind: "idle" });
			await applyChange("已写入 models.json");
		});
	};

	const drop = () =>
		run(async () => {
			if (removing === null) return;
			setSnapshot(await api.current.removeProvider(removing.id));
			setDraft((current) => (current?.id === removing.id ? null : current));
			setRemoving(null);
			await applyChange(`已移除供应商 ${removing.id}`);
		});

	const writeKey = (provider: string, key: string) =>
		run(async () => {
			if (provider.trim().length === 0) throw new Error("先选一个供应商");
			setSnapshot(await api.current.setProviderKey(provider.trim(), key));
			setKeyTarget(null);
			setKeyValue("");
			await applyChange(`已保存 ${provider.trim()} 的密钥`);
		});

	const clearKey = (provider: string) =>
		run(async () => {
			setSnapshot(await api.current.setProviderKey(provider, null));
			await applyChange(`已移除 ${provider} 的密钥`);
		});

	const signOut = () =>
		run(async () => {
			if (signingOut === null) return;
			setSnapshot(await api.current.signOutProvider(signingOut.id));
			setSigningOut(null);
			await applyChange(`已注销 ${signingOut.name ?? signingOut.id} 的账号`);
		});

	const checkEndpoint = () => {
		if (draft === null) return;
		setProbe({ kind: "busy" });
		void api.current
			.probeProvider({
				provider: draft.id.trim() || "new-provider",
				baseUrl: draft.baseUrl,
				api: draft.api,
				apiKey: draft.apiKey,
			})
			.then((result) => {
				setProbe({ kind: "done", result });
				if (result.ok && result.models !== undefined) {
					setDraft((current) => current === null ? current : {
						...current,
						models: result.models!.map((model) => ({
							...EMPTY_MODEL,
							id: model.id,
							name: model.name ?? "",
							contextWindow: "",
							cost: { ...EMPTY_MODEL.cost },
						})),
					});
				}
			})
			.catch((cause: unknown) =>
				setProbe({ kind: "done", result: { ok: false, detail: messageOf(cause), ms: 0 } }),
			);
	};

	const edit = (provider: ProviderView) => {
		if (!provider.fromConfig) return;
		setDraft(draftFrom(provider));
		// An existing provider is already valid; no need to flag anything until it is edited.
		setTouched(false);
		setProbe({ kind: "idle" });
	};

	const addProvider = () => {
		setDraft({ ...EMPTY_DRAFT, models: [{ ...EMPTY_MODEL, cost: { ...EMPTY_MODEL.cost } }] });
		setTouched(false);
		setProbe({ kind: "idle" });
	};

	/** The inline key box: opening one clears the text another row may have left behind. */
	const startKey = (id: string) => {
		setKeyTarget(id);
		setKeyValue("");
	};
	const cancelKey = () => {
		setKeyTarget(null);
		setKeyValue("");
	};

	const patch = (changes: Partial<Draft>) =>
		setDraft((current) => (current === null ? current : { ...current, ...changes }));
	const patchModel = (index: number, changes: Partial<ModelDraft>) =>
		setDraft((current) =>
			current === null
				? current
				: {
						...current,
						models: current.models.map((model, at) => (at === index ? { ...model, ...changes } : model)),
					},
		);
	const patchOverride = (index: number, changes: Partial<OverrideDraft>) =>
		setDraft((current) =>
			current === null
				? current
				: {
						...current,
						modelOverrides: current.modelOverrides.map((override, at) =>
							at === index ? { ...override, ...changes } : override,
						),
					},
		);


	// An empty form is not an error yet: hints appear once a field was touched or 保存 was pressed.
	const problems = draft === null || !touched ? {} : problemsOf(draft);

	return {
		snapshot,
		draft,
		touched,
		error,
		notice,
		needsReload,
		busy,
		probe,
		removing,
		signingOut,
		keyTarget,
		keyValue,
		stale,
		reloadBlocked,
		reloadHint,
		problems,
		liveSessions,
		busySessions,
		setSnapshot,
		setError,
		setNotice,
		setDraft,
		setTouched,
		setProbe,
		setRemoving,
		setSigningOut,
		setKeyValue,
		reload,
		save,
		drop,
		writeKey,
		clearKey,
		signOut,
		checkEndpoint,
		edit,
		addProvider,
		startKey,
		cancelKey,
		patch,
		patchModel,
		patchOverride,
	};
}
