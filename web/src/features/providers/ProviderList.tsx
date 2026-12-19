import type { ProviderView } from "../../api/types.ts";
import { SvgIcon, useLeadTip } from "../../primitives/index.ts";
import styles from "./ProviderList.module.css";
import panelStyles from "./ProvidersPanel.module.css";

export interface ProviderListProps {
	providers: ProviderView[];
	loading: boolean;
	activeId: string | null;
	onAdd: () => void;
	onEdit: (provider: ProviderView) => void;
	onRemove: (provider: ProviderView) => void;
}

export function ProviderList({ providers, loading, activeId, onAdd, onEdit, onRemove }: ProviderListProps) {
	const addTip = useLeadTip("接入一个 OpenAI 兼容端点，或编辑已有供应商");

	return (
		<section className={panelStyles.section}>
			<div className={panelStyles.sectionHead}>
				<span className={panelStyles.sectionTitle}>
					供应商 <span className={panelStyles.sectionCount}>{providers.length}</span>
				</span>
				<button type="button" className={panelStyles.actionButton} onClick={onAdd} {...addTip}>
					<SvgIcon name="plus" size={12} />
					添加供应商
				</button>
			</div>

			{loading ? (
				<p className={styles.empty}>正在读取供应商配置…</p>
			) : providers.length === 0 ? (
				<p className={styles.empty}>还没有配置供应商。点击“添加供应商”接入一个 API 端点。</p>
			) : (
				<div className={styles.list}>
					{providers.map((provider) => (
						<div key={provider.id} className={styles.row} data-active={activeId === provider.id ? "true" : "false"}>
							<div className={styles.rowMain}>
								<span className={styles.rowName}>{provider.name ?? provider.id}</span>
								{provider.name ? <span className={styles.rowId}>{provider.id}</span> : null}
							</div>
							<div className={styles.rowActions}>
								<button type="button" className={panelStyles.textButton} onClick={() => onEdit(provider)}>
									编辑
								</button>
								{provider.fromConfig ? (
									<button type="button" className={styles.removeButton} aria-label={`移除 ${provider.id}`} onClick={() => onRemove(provider)}>
										<SvgIcon name="trash" size={14} />
									</button>
								) : null}
							</div>
						</div>
					))}
				</div>
			)}
		</section>
	);
}
