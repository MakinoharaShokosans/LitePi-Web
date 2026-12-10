/**
 * The two confirmations a provider write can raise: removing a provider from `models.json`
 * and signing out of a provider's account.
 *
 * They are destructive and irreversible from the panel's side, so each names what it deletes
 * and what it leaves alone. They lived at the bottom of `ProvidersPanel.tsx`, which is how a
 * 400-line file ends up holding both a form and two dialogs.
 */

import type { ProviderView } from "../../api/types.ts";
import { BlueprintConfirmModal } from "../../primitives/index.ts";

export function ProviderDialogs({
	removing,
	signingOut,
	onDrop,
	onCancelDrop,
	onSignOut,
	onCancelSignOut,
}: {
	removing: ProviderView | null;
	signingOut: ProviderView | null;
	onDrop: () => void;
	onCancelDrop: () => void;
	onSignOut: () => void;
	onCancelSignOut: () => void;
}) {
	return (
		<>
			<BlueprintConfirmModal
				open={removing !== null}
				title="移除供应商"
				message="从 models.json 中删除这个供应商。磁盘上的会话和历史不受影响。"
				targetDetail={removing?.id ?? ""}
				confirmLabel="移除"
				onConfirm={onDrop}
				onCancel={onCancelDrop}
			/>

			<BlueprintConfirmModal
				open={signingOut !== null}
				title="注销账号"
				message="删除 auth.json 里这个供应商的登录凭据。环境变量和 models.json 不受影响。"
				targetDetail={signingOut?.name ?? signingOut?.id ?? ""}
				confirmLabel="注销"
				onConfirm={onSignOut}
				onCancel={onCancelSignOut}
			/>
		</>
	);
}
