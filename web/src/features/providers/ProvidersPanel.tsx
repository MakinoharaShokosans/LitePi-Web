/**
 * Provider settings: one list of every provider pi can use, the models each one declares
 * and where its credential comes from.
 *
 * This file renders. The draft, the writes and the "pi only reads these files at startup"
 * policy live in `use-provider-writes.ts`; the two confirmation dialogs in
 * `ProviderDialogs.tsx`. What is left here is the rail, the editor and the copy around them.
 */

import { useRef } from "react";
import { BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import { ProviderDialogs } from "./ProviderDialogs.tsx";
import editorStyles from "./ProviderEditor.module.css";
import { ProviderEditor } from "./ProviderEditor.tsx";
import { ProviderList } from "./ProviderList.tsx";
import styles from "./ProvidersPanel.module.css";
import { useProviderWrites } from "./use-provider-writes.ts";

export function ProvidersPanel({
	open = true,
	onClose = () => {},
	embedded = false,
}: {
	/** Embedded sections are always open: there is no close button of their own. */
	open?: boolean;
	onClose?: () => void;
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
		keyTarget,
		keyValue,
		stale,
		reloadBlocked,
		reloadHint,
		problems,
		setError,
		setNotice,
		setDraft,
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
	} = useProviderWrites({ api, open, state });

	const reloadTip = useLeadTip("重启 pi，让它重新读取 models.json 和 auth.json");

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
				busy={busy}
				keyTarget={keyTarget}
				keyValue={keyValue}
				onAdd={addProvider}
				onEdit={edit}
				onRemove={setRemoving}
				onSignOut={setSigningOut}
				onStartKey={startKey}
				onKeyValue={setKeyValue}
				onCommitKey={(provider, key) => void writeKey(provider, key)}
				onCancelKey={cancelKey}
				onClearKey={(provider) => void clearKey(provider)}
			/>

			{draft === null ? null : (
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
			)}

			<div className={styles.files}>
				<button
					type="button"
					className={styles.textButton}
					onClick={() => void reload()}
					disabled={busy || reloadBlocked}
					title={reloadHint}
					{...reloadTip}
				>
					重新读取配置
				</button>
				<span className={editorStyles.fieldHint}>
					{reloadBlocked
						? "当前回合运行中，结束后再重载；现在重载会中止回合。"
						: "与「现在重载」是同一个动作：重启 pi，重新读取两个配置文件。"}
				</span>
				<details className={styles.pathsBox}>
					<summary className={styles.filesSummary}>本地配置文件</summary>
					<div className={styles.paths}>
						<span>
							<code>{snapshot?.modelsFile ?? "--"}</code> 供应商与模型
						</span>
						<span>
							<code>{snapshot?.authFile ?? "--"}</code> 密钥与登录态
						</span>
					</div>
					<span className={editorStyles.fieldHint}>写入按 0600 权限原子替换；密钥不会回传到浏览器。</span>
				</details>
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
