/**
 * Provider settings: one list of every provider pi can use, the models each one declares
 * and where its credential comes from.
 *
 * This file renders. The draft, the writes and the "pi only reads these files at startup"
 * policy live in `use-provider-writes.ts`; the two confirmation dialogs in
 * `ProviderDialogs.tsx`. What is left here is the rail, the editor and the copy around them.
 */

import { useEffect, useRef } from "react";
import type { ProviderSnapshot } from "../../api/types.ts";
import { BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { ProviderDialogs } from "./ProviderDialogs.tsx";
import { ProviderEditor } from "./ProviderEditor.tsx";
import { ProviderList } from "./ProviderList.tsx";
import styles from "./ProvidersPanel.module.css";
import { useProviderWrites } from "./use-provider-writes.ts";

export function ProvidersPanel({
	open = true,
	onClose = () => {},
	onSnapshotChange,
	embedded = false,
}: {
	/** Embedded sections are always open: there is no close button of their own. */
	open?: boolean;
	onClose?: () => void;
	/** Lets the parent display read-only paths without duplicating provider loading. */
	onSnapshotChange?: (snapshot: ProviderSnapshot) => void;
	/** Rendered as a section of another dialog: no frame, no title bar. */
	embedded?: boolean;
}) {
	const {
		state,
		providers,
		saveProvider,
		removeProvider,
		setProviderKey,
		signOutProvider,
		reloadModels,
		probeProvider,
	} = useConsole();
	// The console rebuilds these callbacks on every render; a ref keeps them out of
	// effect dependencies so the panel fetches once per opening instead of looping.
	const api = useRef({
		providers,
		saveProvider,
		removeProvider,
		setProviderKey,
		signOutProvider,
		reloadModels,
		probeProvider,
	});
	api.current = { providers, saveProvider, removeProvider, setProviderKey, signOutProvider, reloadModels, probeProvider };

	const {
		snapshot,
		draft,
		error,
		notice,
		busy,
		probe,
		removing,
		signingOut,
		stale,
		reloadBlocked,
		reloadHint,
		problems,
		setError,
		setNotice,
		setDraft,
		setRemoving,
		setSigningOut,
		reload,
		save,
		drop,
		signOut,
		checkEndpoint,
		edit,
		addProvider,
		patch,
		patchModel,
		patchOverride,
	} = useProviderWrites({ api, open, state });

	useEffect(() => {
		if (snapshot !== null) onSnapshotChange?.(snapshot);
	}, [onSnapshotChange, snapshot]);

	const reloadTip = useLeadTip("重新加载供应商配置");

	const panelBody = (
		<div className={styles.panel} data-embedded={embedded ? "true" : undefined}>
			{/* Written to disk, not yet loaded: a state, so it survives closing the panel. */}
			{stale ? (
				<div className={styles.staleBar} role="status">
					<span className={styles.staleTag}>配置待生效</span>
					<span className={styles.staleText}>
						{reloadBlocked ? "回合运行中，结束后再重载 pi（现在重载会丢弃未完成的输出）" : "pi 还在用旧配置"}
					</span>
					<button
						type="button"
						className={styles.staleAction}
						disabled={busy || reloadBlocked}
						title={reloadHint}
						onClick={() => void reload()}
					>
						现在重载
					</button>
				</div>
			) : null}

			{error !== null ? (
				<div className={styles.error}>
					<span>{error}</span>
					<button type="button" onClick={() => setError(null)} aria-label="关闭错误">
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			{notice !== null ? (
				<div className={styles.notice}>
					<span>{notice}</span>
					<button type="button" onClick={() => setNotice(null)} aria-label="关闭提示">
						<SvgIcon name="close" size={12} />
					</button>
				</div>
			) : null}

			<ProviderList
				providers={snapshot?.providers ?? []}
				loading={snapshot === null}
				activeId={draft?.id ?? null}
				onAdd={addProvider}
				onEdit={edit}
				onRemove={setRemoving}
			/>

			{draft === null ? null : (
				<BlueprintModal
					open
					onClose={() => setDraft(null)}
					title={draft.existing ? `编辑 ${draft.id}` : "接入新供应商"}
					codeTag="PROVIDER"
					maxWidth={760}
					minHeight={520}
					align="top"
				>
					<ProviderEditor
						draft={draft}
						problems={problems}
						busy={busy}
						probe={probe}
						catalog={snapshot?.catalog ?? []}
						onPatch={patch}
						onPatchModel={patchModel}
						onPatchOverride={patchOverride}
						onSave={save}
						onCancel={() => setDraft(null)}
						onProbe={checkEndpoint}
					/>
				</BlueprintModal>
			)}

			<div className={styles.files}>
				<button
					type="button"
					className={styles.reloadButton}
					onClick={() => void reload()}
					disabled={busy || reloadBlocked}
					title={reloadHint}
					{...reloadTip}
				>
					重新读取配置
				</button>
			</div>
		</div>
	);

	return (
		<>
			{/* Embedded, the panel is a section of the settings dialog and owns no frame. */}
			{embedded ? (
				panelBody
			) : (
				<BlueprintModal
					open={open}
					onClose={onClose}
					title="供应商与模型"
					codeTag="PROVIDERS"
					maxWidth={720}
					minHeight={440}
				>
					{panelBody}
				</BlueprintModal>
			)}

			<ProviderDialogs
				removing={removing}
				signingOut={signingOut}
				onDrop={() => void drop()}
				onCancelDrop={() => setRemoving(null)}
				onSignOut={() => void signOut()}
				onCancelSignOut={() => setSigningOut(null)}
			/>
		</>
	);
}
