import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CommandInfo, FileEntry, ImageAttachment, ThinkingLevel } from "../../api/types.ts";
import { HingeDropdown, type HingeOption, SendStopMorphIcon, SvgIcon, useLeadTip } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./EngineeringComposer.module.css";
import { QueueStrip } from "./QueueStrip.tsx";

interface SlashCandidate {
	key: string;
	label: string;
	description: string;
}

interface MentionCandidate {
	path: string;
	label: string;
	isDir: boolean;
}

const LOCAL_COMMANDS: CommandInfo[] = [
	{ name: "new", description: "新建会话", source: "prompt" },
	{ name: "compact", description: "压缩当前会话上下文", source: "prompt" },
	{ name: "clear", description: "清空输入框", source: "prompt" },
];

/** Long-edge cap for attached images: larger payloads cost tokens without adding detail. */
const MAX_IMAGE_EDGE = 1568;
const MAX_ATTACHMENTS = 8;
const FILE_CACHE_MS = 15_000;

const THINKING_LABELS: Record<ThinkingLevel, string> = {
	off: "OFF",
	minimal: "MIN",
	low: "LOW",
	medium: "MED",
	high: "HIGH",
	xhigh: "XHIGH",
	max: "MAX",
};

function slashQuery(draft: string): string | undefined {
	if (!draft.startsWith("/")) return undefined;
	const rest = draft.slice(1);
	return /\s/.test(rest) ? undefined : rest.toLowerCase();
}

/** The `@token` being typed at the end of the draft, if any. */
function mentionQuery(draft: string): string | undefined {
	const match = /(?:^|\s)@([^\s@]*)$/.exec(draft);
	return match?.[1]?.toLowerCase();
}

/** Matches a path by prefix on any segment, or by subsequence for short queries. */
function matchPath(path: string, query: string): boolean {
	if (query.length === 0) return true;
	const lower = path.toLowerCase();
	if (lower.includes(query)) return true;
	let cursor = 0;
	for (const character of lower) {
		if (character === query[cursor]) cursor += 1;
		if (cursor === query.length) return true;
	}
	return false;
}

/** Reads an image file into a base64 attachment, downscaled to MAX_IMAGE_EDGE. */
async function toAttachment(file: File): Promise<ImageAttachment> {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("this browser cannot draw to a canvas");
	const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
	// JPEG has no alpha, so transparent pixels would turn black without a white base.
	if (mimeType === "image/jpeg") {
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
	}
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const dataUrl = canvas.toDataURL(mimeType, 0.9);
	return { data: dataUrl.slice(dataUrl.indexOf(",") + 1), mimeType, name: file.name };
}

export function EngineeringComposer() {
	const {
		state,
		sendPrompt,
		abortRun,
		queueRemove,
		queueUpdate,
		queueClear,
		queueFlush,
		setDraft,
		setModel,
		setThinking,
		newSession,
		compact,
		listFiles,
	} = useConsole();
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [dismissed, setDismissed] = useState(false);
	const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
	/** Workspace-relative files the bridge reads and appends, same as `pi @file`. */
	const [inlined, setInlined] = useState<string[]>([]);
	const [notice, setNotice] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);
	const [files, setFiles] = useState<FileEntry[]>([]);
	const fileCache = useRef<{ cwd: string | null; at: number } | null>(null);
	const fileInput = useRef<HTMLInputElement | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	const [contextOpen, setContextOpen] = useState(false);
	/** How the next send behaves while a turn runs: queued locally (the default), or steered in. */
	const [queueMode, setQueueMode] = useState<"steer" | "followUp">("followUp");

	const sendTip = useLeadTip(state.running ? "中止当前回合" : "发送指令", state.running ? "Esc" : "Enter");
	const attachTip = useLeadTip("附加图片（也可粘贴或拖入）");
	const contextTip = useLeadTip("添加上下文或快捷指令");
	const inlineTip = useLeadTip("读取文件内容并附在这条消息里");
	const lockedThinkTip = useLeadTip("当前模型不支持切换推理强度");
	const lockedModelTip = useLeadTip(
		state.process === "running"
			? "这个 bridge 还没读到模型列表"
			: "会话进程未运行：点一下这个会话就会启动，模型菜单随即可用",
	);
	// The demo transport has no pi behind it: typing would suggest a message goes out.
	const demo = state.connection === "demo";
	const inputHint = demo ? "演示模式不能发送：未连接 bridge" : "输入任务，/ 触发命令 · @ 引用文件";

	const query = useMemo(() => slashQuery(state.draft), [state.draft]);
	const mention = useMemo(() => (query === undefined ? mentionQuery(state.draft) : undefined), [query, state.draft]);

	const candidates = useMemo<SlashCandidate[]>(() => {
		if (query === undefined || dismissed) return [];
		const local = LOCAL_COMMANDS.map((command) => ({
			key: command.name,
			label: `/${command.name}`,
			description: command.description ?? "",
		}));
		const remote = state.commands
			.filter((command) => !LOCAL_COMMANDS.some((local) => local.name === command.name))
			.map((command) => ({
				key: command.name,
				label: `/${command.name}`,
				description: `${command.description ?? ""}${command.source === "skill" ? " · skill" : ""}`,
			}));
		const all = [...local, ...remote];
		const filtered =
			query.length === 0
				? all
				: all.filter(
						(candidate) =>
							candidate.key.startsWith(query) ||
							candidate.description.toLowerCase().includes(query),
					);
		return filtered.slice(0, 7);
	}, [dismissed, query, state.commands]);

	const mentionCandidates = useMemo<MentionCandidate[]>(() => {
		if (mention === undefined || dismissed) return [];
		return files
			.filter((entry) => matchPath(entry.path, mention))
			.slice(0, 8)
			.map((entry) => ({
				path: entry.path,
				label: entry.isDir ? `@${entry.path}/` : `@${entry.path}`,
				isDir: entry.isDir,
			}));
	}, [dismissed, files, mention]);

	useEffect(() => {
		setSelectedIndex(0);
	}, [query, mention]);

	useEffect(() => {
		if (!contextOpen) return;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest("[data-context-menu='true']") || target?.closest("[data-context-trigger='true']")) return;
			setContextOpen(false);
		};
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// The console's Esc-to-abort checks for this: an open menu closes first.
			event.preventDefault();
			setContextOpen(false);
		};
		window.addEventListener("pointerdown", onPointerDown);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown);
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [contextOpen]);

	// The `@` list is fetched once per workspace and reused for the following keystrokes.
	useEffect(() => {
		if (mention === undefined) return;
		const cwd = state.project?.cwd ?? null;
		const cached = fileCache.current;
		if (cached !== null && cached.cwd === cwd && Date.now() - cached.at < FILE_CACHE_MS) return;
		let cancelled = false;
		void listFiles().then((listing) => {
			if (cancelled) return;
			fileCache.current = { cwd, at: Date.now() };
			setFiles(listing.files);
		});
		return () => {
			cancelled = true;
		};
	}, [listFiles, mention, state.project?.cwd]);

	const clamped = candidates.length > 0 ? Math.min(selectedIndex, candidates.length - 1) : 0;
	const mentionClamped = mentionCandidates.length > 0 ? Math.min(selectedIndex, mentionCandidates.length - 1) : 0;

	const addAttachments = async (incoming: File[]) => {
		const images = incoming.filter((file) => file.type.startsWith("image/"));
		if (images.length === 0) return;
		const read = await Promise.all(images.map((file) => toAttachment(file)));
		setAttachments((previous) => {
			const room = MAX_ATTACHMENTS - previous.length;
			if (read.length > room) setNotice(`最多 ${MAX_ATTACHMENTS} 张图片，已忽略 ${read.length - room} 张`);
			return [...previous, ...read].slice(0, MAX_ATTACHMENTS);
		});
	};

	/** Attaches a file's content and removes the `@token` it came from, so it is not sent twice. */
	const addInline = (path: string) => {
		setInlined((previous) => {
			if (previous.includes(path)) return previous;
			if (previous.length >= MAX_ATTACHMENTS) {
				setNotice(`最多内联 ${MAX_ATTACHMENTS} 个文件`);
				return previous;
			}
			return [...previous, path];
		});
		setDraft(state.draft.replace(/@([^\s@]*)$/, "").replace(/\s+$/, ""));
		setDismissed(true);
	};

	/** Appends `token` after a space so it starts a fresh command or mention. */
	const insertToken = (token: string) => {
		const draft = state.draft;
		const needsSpace = draft.length > 0 && !/\s$/.test(draft);
		setDraft(needsSpace ? `${draft} ${token}` : `${draft}${token}`);
		setDismissed(false);
		setContextOpen(false);
		textareaRef.current?.focus();
	};

	const runCommand = (name: string): boolean => {
		switch (name) {
			case "new":
				setDraft("");
				void newSession();
				return true;
			case "compact":
				setDraft("");
				void compact();
				return true;
			case "clear":
				setDraft("");
				return true;
			default:
				return false;
		}
	};

	const submit = () => {
		const text = state.draft.trim();
		if (text.length === 0 && attachments.length === 0 && inlined.length === 0) {
			if (state.running) void abortRun();
			return;
		}
		if (text.startsWith("/")) {
			const name = text.slice(1).split(/\s+/)[0] ?? "";
			if (runCommand(name)) return;
		}
		const sentImages = attachments;
		const sentFiles = inlined;
		setNotice(null);
		void sendPrompt(text, {
			images: sentImages,
			files: sentFiles,
			...(state.running ? { behavior: queueMode } : {}),
		}).catch((error: unknown) => {
			// The bridge reads inlined files, so its refusals arrive here and not in the transcript.
			setNotice(error instanceof Error ? error.message : String(error));
			setDraft(text);
			setAttachments(sentImages);
			setInlined(sentFiles);
		});
		setAttachments([]);
		setInlined([]);
	};

	const acceptCandidate = (index: number) => {
		const candidate = candidates[index];
		if (!candidate) return;
		if (!runCommand(candidate.key)) {
			setDraft(`/${candidate.key} `);
		}
	};

	const acceptMention = (index: number) => {
		const candidate = mentionCandidates[index];
		if (!candidate) return;
		const trailing = candidate.isDir ? "/" : " ";
		setDraft(state.draft.replace(/@([^\s@]*)$/, `@${candidate.path}${trailing}`));
	};

	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (mentionCandidates.length > 0) {
			if (event.key === "ArrowDown") {
				event.preventDefault();
				setSelectedIndex((previous) => (previous + 1) % mentionCandidates.length);
				return;
			}
			if (event.key === "ArrowUp") {
				event.preventDefault();
				setSelectedIndex((previous) => (previous - 1 + mentionCandidates.length) % mentionCandidates.length);
				return;
			}
			if (event.key === "Tab" && event.shiftKey) {
				event.preventDefault();
				const candidate = mentionCandidates[mentionClamped];
				if (candidate !== undefined && !candidate.isDir) addInline(candidate.path);
				return;
			}
			if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
				event.preventDefault();
				acceptMention(mentionClamped);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				setDismissed(true);
				return;
			}
		}

		if (candidates.length > 0) {
			if (event.key === "ArrowDown") {
				event.preventDefault();
				setSelectedIndex((previous) => (previous + 1) % candidates.length);
				return;
			}
			if (event.key === "ArrowUp") {
				event.preventDefault();
				setSelectedIndex((previous) => (previous - 1 + candidates.length) % candidates.length);
				return;
			}
			if (event.key === "Tab") {
				event.preventDefault();
				acceptCandidate(clamped);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				setDismissed(true);
				return;
			}
		}

		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			if (candidates.length > 0) {
				acceptCandidate(clamped);
				return;
			}
			submit();
		}
	};

	const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
		const pasted = [...event.clipboardData.files];
		if (pasted.some((file) => file.type.startsWith("image/"))) {
			event.preventDefault();
			void addAttachments(pasted);
		}
	};

	const onDrop = (event: DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setDragging(false);
		void addAttachments([...event.dataTransfer.files]);
	};

	const modelOptions: HingeOption<string>[] = state.models.map((model) => ({
		value: `${model.provider}/${model.id}`,
		label: model.name,
		meta: model.provider,
	}));
	const activeModel = state.session?.model;
	/** Switching is a call into the session's pi process, so there must be one to call. */
	const switchableModel = state.process === "running" && activeModel !== undefined && modelOptions.length > 0;
	const thinkingOptions: HingeOption<ThinkingLevel>[] = state.thinkingLevels.map((level) => ({
		value: level,
		label: THINKING_LABELS[level],
	}));

	return (
		// No lead tips in here: the toolbar sits under the field, so every bubble the
		// buttons raise would be drawn across the line the operator is typing. The buttons
		// keep the same words as aria-labels, and the row under the box spells the keys out.
		<div className={styles.composerWrap} data-lead-tip="off">
			{mentionCandidates.length > 0 ? (
				<div className={styles.completionPopover} role="listbox" aria-label="文件补全">
					{mentionCandidates.map((candidate, index) => (
						<div key={candidate.path} className={styles.completionRow} role="presentation">
							<button
								type="button"
								role="option"
								aria-selected={index === mentionClamped}
								data-active={index === mentionClamped ? "true" : "false"}
								className={styles.completionItem}
								onMouseDown={(event) => {
									event.preventDefault();
									acceptMention(index);
								}}
							>
								<span className={styles.completionTitle}>{candidate.label}</span>
								<span className={styles.completionDesc}>{candidate.isDir ? "目录" : "文件"}</span>
							</button>
							{candidate.isDir ? null : (
								<button
									type="button"
									className={styles.inlineButton}
									{...inlineTip}
									onMouseDown={(event) => {
										event.preventDefault();
										addInline(candidate.path);
									}}
								>
									内联
								</button>
							)}
						</div>
					))}
					<div className={styles.completionHint}>Tab 插入路径 · Shift+Tab 内联内容 · Esc 关闭</div>
				</div>
			) : candidates.length > 0 ? (
				<div className={styles.completionPopover} role="listbox" aria-label="命令补全">
					{candidates.map((candidate, index) => (
						<button
							key={candidate.key}
							type="button"
							role="option"
							aria-selected={index === clamped}
							data-active={index === clamped ? "true" : "false"}
							className={styles.completionItem}
							onMouseDown={(event) => {
								event.preventDefault();
								acceptCandidate(index);
							}}
						>
							<span className={styles.completionTitle}>{candidate.label}</span>
							<span className={styles.completionDesc}>{candidate.description}</span>
						</button>
					))}
				</div>
			) : null}

			{notice !== null ? (
				<div className={styles.noticeBar}>
					<span>· {notice}</span>
					<button type="button" className={styles.noticeDismiss} onClick={() => setNotice(null)} aria-label="关闭提示">
						<SvgIcon name="close" size={10} />
					</button>
				</div>
			) : null}

			<QueueStrip
				items={state.localQueue}
				running={state.running}
				mode={queueMode}
				onModeChange={setQueueMode}
				onRemove={queueRemove}
				onUpdate={queueUpdate}
				onClear={queueClear}
				onFlush={() => void queueFlush()}
			/>

			<div
				className={styles.box}
				data-dragging={dragging ? "true" : "false"}
				onDragOver={(event) => {
					event.preventDefault();
					setDragging(true);
				}}
				onDragLeave={() => setDragging(false)}
				onDrop={onDrop}
			>
				{inlined.length > 0 ? (
					<div className={styles.attachmentStrip}>
						{inlined.map((path) => (
							<div key={path} className={styles.fileChip}>
								<SvgIcon name="note" size={11} />
								<span className={styles.attachmentName}>{path}</span>
								<button
									type="button"
									className={styles.attachmentRemove}
									onClick={() => setInlined((previous) => previous.filter((candidate) => candidate !== path))}
									aria-label={`移除 ${path}`}
								>
									<SvgIcon name="close" size={10} />
								</button>
							</div>
						))}
						<span className={styles.fileChipHint}>发送时由桥读取内容</span>
					</div>
				) : null}

				{attachments.length > 0 ? (
					<div className={styles.attachmentStrip}>
						{attachments.map((attachment, index) => (
							<div key={`${attachment.name}_${index}`} className={styles.attachmentChip}>
								<img
									className={styles.attachmentThumb}
									src={`data:${attachment.mimeType};base64,${attachment.data}`}
									alt={attachment.name}
								/>
								<span className={styles.attachmentName}>{attachment.name}</span>
								<button
									type="button"
									className={styles.attachmentRemove}
									onClick={() =>
										setAttachments((previous) => previous.filter((_, position) => position !== index))
									}
									aria-label={`移除 ${attachment.name}`}
								>
									<SvgIcon name="close" size={10} />
								</button>
							</div>
						))}
					</div>
				) : null}

				<textarea
					ref={textareaRef}
					id="litepi-composer"
					className={styles.textarea}
					rows={2}
					placeholder={inputHint}
					value={state.draft}
					disabled={demo}
					onChange={(event) => {
						setDismissed(false);
						setDraft(event.target.value);
					}}
					onKeyDown={onKeyDown}
					onPaste={onPaste}
				/>

				<div className={styles.toolbar}>
					{/* Model and reasoning strength sit together: pick a model, then how hard it thinks.
					    Both are properties of the running process, so a stopped session shows what the
					    transcript recorded instead of a menu that would spawn pi behind the click. */}
					<div className={styles.toolbarLeft}>
						{switchableModel ? (
							<HingeDropdown
								id="litepi-model-trigger"
								value={`${activeModel?.provider}/${activeModel?.id}`}
								options={modelOptions}
								onChange={(value) => {
									const model = state.models.find(
										(candidate) => `${candidate.provider}/${candidate.id}` === value,
									);
									if (model) void setModel(model);
								}}
								dropUp
								prefix="MODEL"
								tipLabel="切换当前会话模型"
							/>
						) : activeModel ? (
							<span className={styles.lockedChip} {...lockedModelTip}>
								MODEL: {activeModel.provider}/{activeModel.id}
							</span>
						) : (
							<span className={styles.mutedLabel}>未连接模型</span>
						)}

						{thinkingOptions.length > 1 && activeModel && state.process === "running" ? (
							<HingeDropdown
								value={state.session?.thinkingLevel ?? "off"}
								options={thinkingOptions}
								onChange={(level) => void setThinking(level)}
								dropUp
								prefix="THINK"
								tipLabel="切换推理强度"
							/>
						) : (
							<span className={styles.lockedChip} {...lockedThinkTip}>
								THINK: {THINKING_LABELS[state.session?.thinkingLevel ?? "off"]}
							</span>
						)}
					</div>

					<div className={styles.rightTools}>
						<input
							ref={fileInput}
							type="file"
							accept="image/*"
							multiple
							hidden
							onChange={(event) => {
								void addAttachments([...(event.target.files ?? [])]);
								event.target.value = "";
							}}
						/>
						<button
							type="button"
							className="eng-icon-btn"
							data-active={attachments.length > 0 ? "true" : "false"}
							onClick={() => fileInput.current?.click()}
							{...attachTip}
						>
							<SvgIcon name="image" size={14} />
						</button>
						<button
							type="button"
							className="eng-icon-btn"
							data-context-trigger="true"
							data-active={contextOpen ? "true" : "false"}
							aria-expanded={contextOpen}
							onClick={() => setContextOpen((open) => !open)}
							{...contextTip}
						>
							<SvgIcon name="plus" size={14} />
						</button>

						{contextOpen ? (
							<div className={styles.contextMenu} data-context-menu="true" role="menu">
								<button
									type="button"
									role="menuitem"
									className={styles.contextItem}
									onClick={() => {
										setContextOpen(false);
										fileInput.current?.click();
									}}
								>
									<SvgIcon name="image" size={12} />
									<span>附加图片</span>
								</button>
								<button
									type="button"
									role="menuitem"
									className={styles.contextItem}
									onClick={() => insertToken("@")}
								>
									<SvgIcon name="note" size={12} />
									<span>引用工作区文件</span>
								</button>
								<button
									type="button"
									role="menuitem"
									className={styles.contextItem}
									onClick={() => insertToken("/")}
								>
									<SvgIcon name="terminal" size={12} />
									<span>快捷指令</span>
								</button>
								<button
									type="button"
									role="menuitem"
									className={styles.contextItem}
									disabled={state.running}
									onClick={() => {
										setContextOpen(false);
										void compact();
									}}
								>
									<SvgIcon name="compact" size={12} />
									<span>压缩上下文</span>
								</button>
							</div>
						) : null}

						<button
							type="button"
							className={`eng-icon-btn ${styles.sendButton}`}
							data-pending={state.pending ? "true" : "false"}
							data-active={
								state.pending ||
								state.running ||
								state.draft.trim().length > 0 ||
								attachments.length > 0 ||
								inlined.length > 0
									? "true"
									: "false"
							}
							// A send that pi has not acknowledged yet must not be sent twice.
							disabled={state.pending || demo}
							onClick={submit}
							{...sendTip}
						>
							<SendStopMorphIcon running={state.running && state.draft.trim().length === 0} size={14} />
							{state.pending ? <span className={styles.sendLabel}>发送中…</span> : null}
						</button>
					</div>
				</div>
			</div>

			{/* Shortcuts stay outside the field so the placeholder can stay short. */}
			<div className={styles.hints}>
				<span>Enter 发送</span>
				<span>Shift+Enter 换行</span>
				<span>Shift+Tab 把文件内容附进消息</span>
			</div>
		</div>
	);
}
