/**
 * The rail of providers: one row each, saying what the provider declares, where its
 * credential comes from and what still needs doing about it. Also the inline box that
 * replaces a stored key, which is the one place the panel writes a secret.
 *
 * Keys travel one way: they are written to disk and never sent back, so a stored key
 * shows as text and can only be replaced or removed.
 */

import type { CredentialSource, ProviderView } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import editorStyles from "./ProviderEditor.module.css";
import styles from "./ProviderList.module.css";
import panelStyles from "./ProvidersPanel.module.css";

/** The model names, how many there are, and the largest context window pi would use. */
function describeModels(models: ProviderView["models"]): string {
	const names = models.map((model) => model.name ?? model.id);
	const listed = names.slice(0, 2).join(" · ");
	const more = names.length > 2 ? ` 等 ${names.length} 个` : "";
	const largest = Math.max(...models.map((model) => model.contextWindow ?? 0));
	const window = largest > 0 ? ` · 最大 ${Math.round(largest / 1000)}k 上下文` : "";
	return `${listed}${more}${window}`;
}

/** One line naming where the credential comes from, never its value. */
function credentialLine(provider: ProviderView): string {
	if (provider.oauthCredential) return "账号已登录 · auth.json";
	if (provider.credential === "config") return "密钥 · models.json";
	if (provider.credential === "auth") return "密钥 · auth.json";
	if (provider.credential === "env") {
		return `密钥 · 环境变量 ${provider.env.join(" / ") || "（未命名）"}`;
	}
	return provider.oauth ? "未配置密钥，可粘贴密钥或用 pi auth login 登录" : "未配置密钥";
}

/** True when the row has to say something the user must act on. */
function needsAttention(credential: CredentialSource): boolean {
	return credential === null;
}

export interface ProviderListProps {
	/** Every provider pi knows, configured or not. */
	providers: ProviderView[];
	/** True until the first snapshot arrives: the empty state would be a guess before that. */
	loading: boolean;
	/** The provider the editor is open on: its row stays highlighted. */
	activeId: string | null;
	busy: boolean;
	/** Provider whose key is being replaced inline, and the text typed so far. */
	keyTarget: string | null;
	keyValue: string;
	onAdd: () => void;
	onEdit: (provider: ProviderView) => void;
	/** Asks for the confirmation the shell owns. */
	onRemove: (provider: ProviderView) => void;
	onSignOut: (provider: ProviderView) => void;
	onStartKey: (id: string) => void;
	onKeyValue: (value: string) => void;
	onCommitKey: (provider: string, key: string) => void;
	onCancelKey: () => void;
	onClearKey: (provider: string) => void;
}

export function ProviderList({
	providers,
	loading,
	activeId,
	busy,
	keyTarget,
	keyValue,
	onAdd,
	onEdit,
	onRemove,
	onSignOut,
	onStartKey,
	onKeyValue,
	onCommitKey,
	onCancelKey,
	onClearKey,
}: ProviderListProps) {
	const addTip = useLeadTip("接入一个 OpenAI 兼容端点，或给内置供应商填 baseUrl");

	/** Open only for one row at a time; the box is write-only, so it starts empty. */
	const keyEditor = (provider: ProviderView) =>
		keyTarget === provider.id ? (
			<div className={styles.keyEditor}>
				<input
					type="password"
					autoComplete="off"
					autoFocus
					aria-label={`${provider.id} 的 API 密钥`}
					placeholder="粘贴 API 密钥，或写 $ENV_VAR"
					value={keyValue}
					onChange={(event) => onKeyValue(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && keyValue.trim().length > 0) {
							onCommitKey(provider.id, keyValue.trim());
						} else if (event.key === "Escape") {
							onCancelKey();
						}
					}}
				/>
				<button
					type="button"
					className={panelStyles.textButton}
					disabled={busy || keyValue.trim().length === 0}
					onClick={() => onCommitKey(provider.id, keyValue.trim())}
				>
					保存密钥
				</button>
				<button type="button" className={panelStyles.textButton} onClick={onCancelKey}>
					取消
				</button>
			</div>
		) : null;

	return (
		<section className={panelStyles.section}>
			<div className={panelStyles.sectionHead}>
				<span className={panelStyles.sectionTitle}>
					供应商
					<span className={panelStyles.sectionCount}>{providers.length}</span>
				</span>
				<span className={panelStyles.sectionHint}>内置的和自定义的都在这里</span>
				<button type="button" className={panelStyles.actionButton} onClick={onAdd} {...addTip}>
					<SvgIcon name="plus" size={12} />
					添加供应商
				</button>
			</div>

			{loading ? (
				// The empty state used to stand in for the first frames of every opening, telling
				// the reader nothing was configured while the list was still on its way.
				<p className={styles.empty}>正在读取 models.json 和 auth.json…</p>
			) : providers.length === 0 ? (
				<p className={styles.empty}>
					还没有配置任何供应商。点「添加供应商」填一个 baseUrl 和模型 id，就能接入任何 OpenAI
					兼容端点；pi 内置的供应商只要粘一把密钥，不用新建。
				</p>
			) : (
				<div className={styles.list}>
					{providers.map((provider) => {
						const attention = needsAttention(provider.credential);
						return (
							<div
								key={provider.id}
								className={styles.row}
								data-active={activeId === provider.id ? "true" : "false"}
							>
								<div className={styles.rowMain}>
									<span className={styles.rowTitle}>
										<span className={styles.rowName}>{provider.name ?? provider.id}</span>
										{/* No name means the id is already the title. */}
										{provider.name === undefined ? null : (
											<span className={styles.rowId}>{provider.id}</span>
										)}
									</span>
									<span className={styles.rowMeta}>
										{provider.models.length === 0
											? "使用 pi 内置的模型定义"
											: describeModels(provider.models)}
									</span>
									<span className={styles.rowMeta} data-warn={attention ? "true" : "false"}>
										{credentialLine(provider)}
									</span>
									{/* A missing key already explains why nothing loaded, so only say it once. */}
									{!attention && provider.fromConfig && provider.liveModels === 0 ? (
										<span className={styles.rowMeta} data-warn="true">
											pi 没有加载它，配置可能有误
										</span>
									) : null}
									{keyEditor(provider)}
								</div>

								<div className={styles.rowActions}>
									{provider.fromConfig ? (
										<button type="button" className={panelStyles.textButton} onClick={() => onEdit(provider)}>
											编辑
										</button>
									) : null}
									{provider.oauthCredential ? (
										<button type="button" className={panelStyles.textButton} onClick={() => onSignOut(provider)}>
											注销账号
										</button>
									) : null}
									{provider.credential !== "env" && !provider.oauthCredential ? (
										<button
											type="button"
											className={panelStyles.textButton}
											onClick={() => onStartKey(provider.id)}
										>
											{provider.credential === null ? "设置密钥" : "更新密钥"}
										</button>
									) : null}
									{provider.credential === "auth" && !provider.oauthCredential ? (
										<button
											type="button"
											className={panelStyles.textButton}
											disabled={busy}
											onClick={() => onClearKey(provider.id)}
										>
											移除密钥
										</button>
									) : null}
									{provider.fromConfig ? (
										<button
											type="button"
											className={editorStyles.iconButton}
											aria-label={`移除 ${provider.id}`}
											onClick={() => onRemove(provider)}
										>
											<SvgIcon name="trash" size={12} />
										</button>
									) : null}
								</div>
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
}
