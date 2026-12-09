import { useEffect, useState } from "react";
import type { ExtensionRequest } from "../../api/types.ts";
import type { ExtensionNotice } from "../../state/model/types.ts";
import { BlueprintModal, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { type ConsoleState, useConsole } from "../../state/console-store.tsx";
import styles from "./ExtensionPrompt.module.css";
import { expiryOf } from "./queue.ts";

function SelectPrompt({ request }: { request: Extract<ExtensionRequest, { method: "select" }> }) {
	const { state, respondExtension } = useConsole();
	const cancelTip = useLeadTip("取消该扩展请求", "Esc");
	return (
		<>
			<div className={styles.promptBody}>
				<span className={styles.promptTitle}>{request.title}</span>
				<div className={styles.optionList}>
					{request.options.map((option) => (
						<button
							key={option}
							type="button"
							className={styles.optionBtn}
							disabled={state.connection === "demo"}
							onClick={() => void respondExtension({ id: request.id, value: option })}
						>
							{option}
						</button>
					))}
				</div>
			</div>
			<div className={styles.promptFooter}>
				<button
					type="button"
					className="eng-icon-btn"
					onClick={() => void respondExtension({ id: request.id, cancelled: true })}
					{...cancelTip}
				>
					<SvgIcon name="close" size={14} />
				</button>
			</div>
		</>
	);
}

function ConfirmPrompt({ request }: { request: Extract<ExtensionRequest, { method: "confirm" }> }) {
	const { respondExtension } = useConsole();
	const cancelTip = useLeadTip("取消", "Esc");
	const confirmTip = useLeadTip("确认", "Enter");
	return (
		<>
			<div className={styles.promptBody}>
				<span className={styles.promptTitle}>{request.title}</span>
				<span className={styles.promptMessage}>{request.message}</span>
			</div>
			<div className={styles.promptFooter}>
				<button
					type="button"
					className="eng-icon-btn"
					onClick={() => void respondExtension({ id: request.id, confirmed: false })}
					{...cancelTip}
				>
					<SvgIcon name="close" size={14} />
				</button>
				<button
					type="button"
					className="eng-icon-btn"
					data-active="true"
					onClick={() => void respondExtension({ id: request.id, confirmed: true })}
					{...confirmTip}
				>
					<SvgIcon name="check" size={14} />
				</button>
			</div>
		</>
	);
}

function TextPrompt({ request }: { request: Extract<ExtensionRequest, { method: "input" | "editor" }> }) {
	const { respondExtension } = useConsole();
	const [value, setValue] = useState(request.method === "editor" ? (request.prefill ?? "") : "");
	const cancelTip = useLeadTip("取消", "Esc");
	// Enter submits a one-line input. In the editor it only opens a new line, so the tip must
	// not promise a key that does nothing there.
	const confirmTip = useLeadTip("提交", request.method === "input" ? "Enter" : undefined);

	const submit = () => {
		if (value.trim().length > 0) void respondExtension({ id: request.id, value });
	};

	return (
		<>
			<div className={styles.promptBody}>
				<span className={styles.promptTitle}>{request.title}</span>
				{request.method === "editor" ? (
					<textarea
						className={styles.promptTextarea}
						rows={6}
						value={value}
						onChange={(event) => setValue(event.target.value)}
					/>
				) : (
					<input
						className={styles.promptInput}
						placeholder={request.placeholder ?? ""}
						value={value}
						onChange={(event) => setValue(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter") submit();
						}}
					/>
				)}
			</div>
			<div className={styles.promptFooter}>
				<button
					type="button"
					className="eng-icon-btn"
					onClick={() => void respondExtension({ id: request.id, cancelled: true })}
					{...cancelTip}
				>
					<SvgIcon name="close" size={14} />
				</button>
				<button type="button" className="eng-icon-btn" data-active="true" onClick={submit} {...confirmTip}>
					<SvgIcon name="check" size={14} />
				</button>
			</div>
		</>
	);
}

/**
 * The session that raised a dialog, when it is not the one on screen: pi sends the
 * request once, so an answer has to say which session it belongs to, and so does the user.
 */
function requesterLabel(state: ConsoleState, session: string | undefined): string | null {
	if (session === undefined) return null;
	for (const project of state.projects) {
		for (const entry of project.sessions) {
			if (entry.path !== session) continue;
			return `${project.name} · ${entry.name ?? (entry.preview.trim() || "未命名会话")}`;
		}
	}
	return session.split("/").at(-1) ?? null;
}

/** How long an info notification stays: long enough to read, short enough to stay out of the way. */
const NOTICE_TTL_MS = 5000;

/** A toast that lets go of itself; a warning waits for the click, because it is the reason. */
function Notice({ notice }: { notice: ExtensionNotice }) {
	const { state, dismissNotice } = useConsole();
	const sticky = notice.notifyType === "warning" || notice.notifyType === "error";

	useEffect(() => {
		if (sticky) return;
		// A repeat restarts the clock: the row that just folded in is the news.
		const timer = setTimeout(() => dismissNotice(notice.id), NOTICE_TTL_MS);
		return () => clearTimeout(timer);
	}, [dismissNotice, notice.id, notice.count, sticky]);

	const requester = requesterLabel(state, notice.session);
	return (
		<div className={styles.toast} data-level={notice.notifyType ?? "info"}>
			<span>
				{requester === null ? "" : `${requester}: `}
				{notice.message}
				{notice.count > 1 ? <span className={styles.noticeCount}> ×{notice.count}</span> : null}
			</span>
			<button
				type="button"
				className="eng-icon-btn"
				onClick={() => dismissNotice(notice.id)}
				aria-label="关闭通知"
			>
				<SvgIcon name="close" size={12} />
			</button>
		</div>
	);
}

export function ExtensionPrompt() {
	const { state, respondExtension, dismissExtension } = useConsole();
	const request = state.extensions[0];

	// pi resolves a timed request by itself and writes nothing back, so the dialog is dropped on
	// the same clock: no answer is sent, because by then there is nothing left to answer.
	useEffect(() => {
		if (!request) return;
		const expiry = expiryOf(request);
		if (expiry === null) return;
		const timer = setTimeout(() => dismissExtension(request.id), expiry);
		return () => clearTimeout(timer);
	}, [request, dismissExtension]);

	if (!request) {
		return state.notices.length === 0 ? null : <NoticeStack notices={state.notices} />;
	}
	const requester = requesterLabel(state, request.session);

	const codeTag =
		request.method === "select"
			? "SELECT"
			: request.method === "confirm"
				? "CONFIRM"
				: request.method === "editor"
					? "EDITOR"
					: "INPUT";

	const dialog = (
		<BlueprintModal
			open
			onClose={() => void respondExtension({ id: request.id, cancelled: true })}
			title={requester === null ? "扩展请求" : `扩展请求 · ${requester}`}
			codeTag={codeTag}
			maxWidth={460}
			footer={<></>}
		>
			{request.method === "select" ? <SelectPrompt request={request} /> : null}
			{request.method === "confirm" ? <ConfirmPrompt request={request} /> : null}
			{request.method === "input" || request.method === "editor" ? <TextPrompt request={request} /> : null}
		</BlueprintModal>
	);
	return (
		<>
			{dialog}
			{state.notices.length > 0 ? <NoticeStack notices={state.notices} /> : null}
		</>
	);
}

/** The stack, oldest at the top: the newest notification is the one at the bottom of the group. */
function NoticeStack({ notices }: { notices: ExtensionNotice[] }) {
	return (
		<div className={styles.notices}>
			{notices.map((notice) => (
				<Notice key={notice.id} notice={notice} />
			))}
		</div>
	);
}
