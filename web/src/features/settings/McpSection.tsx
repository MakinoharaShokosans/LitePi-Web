/**
 * The MCP pane: which servers pi would load for this project, and why it skips the rest.
 *
 * One list, because the pane is a subject and the rail beside it is the navigation. A row
 * carries what decides whether the operator cares — name, scope, state, transport — and the
 * meaning of a server lives in the line it was declared on: the exact command line or url
 * and the faults that keep pi from starting it. That belongs in a dialog over the list, not
 * in a second column that squeezes the rows to fit beside it.
 *
 * Both `mcp.json` files are hand-edited, so every fault is shown as its own line on the
 * server it belongs to and nothing here writes. The data is the snapshot 项目文件 also
 * reads, so the two panes cannot disagree about trust: a project declaration is listed even
 * when the gate is closed, but it is listed as not loaded, never as something pi would start.
 */

import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { McpServerView, ProjectConfigSnapshot } from "../../api/types.ts";
import { BlueprintModal, EmptyHint, SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./McpSection.module.css";

/**
 * The same words 项目文件 uses for `trust.json`, kept in step by hand because that table is
 * private to its module: the two panes must give one answer about the same directory.
 */
const TRUST_TEXT: Record<ProjectConfigSnapshot["trust"], { label: string; detail: string }> = {
	trusted: { label: "已信任", detail: "pi 会加载这个目录的 .pi 设置、MCP 服务器和扩展。" },
	declined: { label: "已拒绝", detail: "pi 跳过这个目录的受保护资源，只读 AGENTS.md 这类上下文文件。" },
	undecided: { label: "未决定", detail: "没有保存过的决定：交互模式下 pi 会问，控制台里则按默认策略跳过。" },
};

/** One scope as a row shows it: the file it comes from, and whether it travels with pi. */
const SCOPE_TEXT: Record<McpServerView["source"], { badge: string; file: string }> = {
	agent: { badge: "agent", file: "mcp.json（用户级，每个目录都生效）" },
	project: { badge: "项目", file: ".pi/mcp.json（项目级，只在这个目录生效）" },
};

/** What a closed trust gate means for the project's declarations, in one sentence. */
const TRUST_GATE = "这个目录没有被 pi 信任，`.pi/mcp.json` 里声明的服务器不会被加载。";

/**
 * The header's numbers. `gated` is read off the rows: only a project declaration waits for
 * trust, so an unloaded project row is the gate showing from the data the pane has.
 */
export function describeServers(
	servers: McpServerView[],
): { loaded: number; declared: number; gated: boolean } {
	let loaded = 0;
	let gated = false;
	for (const server of servers) {
		if (server.loaded) {
			loaded += 1;
		} else if (server.source === "project") {
			gated = true;
		}
	}
	return { loaded, declared: servers.length, gated };
}

/**
 * How a row states itself. The third word is not "broken": a project declaration behind a
 * closed gate is exactly the server pi was told not to load, so the row names the gate
 * rather than blaming the declaration. `tone` picks the badge's colour, and nothing else.
 */
export function serverState(
	server: McpServerView,
	trust: ProjectConfigSnapshot["trust"],
): { label: string; tone: "loaded" | "blocked" } {
	if (server.loaded) return { label: "已加载", tone: "loaded" };
	const gated = server.source === "project" && trust !== "trusted";
	return { label: gated ? "被信任门挡住" : "未加载", tone: "blocked" };
}

/** Names repeat across the two files, so a row is identified by where it was declared. */
function keyOf(server: McpServerView): string {
	return `${server.source}:${server.name}`;
}

/** Everything that stops a server from loading, one sentence per line. */
function problemsOf(
	server: McpServerView,
	trust: ProjectConfigSnapshot["trust"],
): string[] {
	const lines = [...server.problems];
	// A project entry is read only after trust is granted; that is the one reason this pane
	// can state on its own, without guessing from the row's problems.
	if (server.source === "project" && trust !== "trusted") lines.push(TRUST_GATE);
	if (lines.length === 0) {
		lines.push("行上没有记录原因；`enabled: false` 或 `extensions` 里的 `-builtin:mcp` 会让 pi 跳过它。");
	}
	return lines;
}

/** The declared line of one server, read at a size a command line can be copied from. */
function ServerDialog({
	server,
	trust,
	onClose,
}: {
	server: McpServerView;
	trust: ProjectConfigSnapshot["trust"];
	onClose: () => void;
}): ReactElement {
	const scope = SCOPE_TEXT[server.source];
	const state = serverState(server, trust);
	const spec: { label: string; value: ReactElement }[] = [
		{ label: "声明于", value: <span className={styles.muted}>{scope.file}</span> },
		{
			label: "传输",
			value: (
				<>
					<code className={styles.code}>{server.transport}</code>
					{server.transport === "unknown" ? (
						<span className={styles.muted}>：这一行既没有 command 也没有 url</span>
					) : null}
				</>
			),
		},
	];
	if (server.command !== undefined) {
		spec.push({
			label: "命令（command + args）",
			value: <pre className={styles.line}>{server.command}</pre>,
		});
	}
	if (server.url !== undefined) {
		spec.push({ label: "地址", value: <pre className={styles.line}>{server.url}</pre> });
	}

	return (
		<BlueprintModal
			open
			onClose={onClose}
			title={server.name}
			codeTag="MCP"
			// No fixed height: a server's detail is four short rows, and a 420px sheet around
			// them is an empty box with a border.
			maxWidth={680}
		>
			<div className={styles.dialogBody}>
				<div className={styles.dialogHead}>
					<SvgIcon name="plug" size={14} />
					<span className={styles.badge}>{scope.badge}</span>
					<span className={styles.badge} data-state={state.tone}>
						{state.label}
					</span>
				</div>

				<dl className={styles.spec}>
					{spec.map((line) => (
						<div key={line.label} className={styles.specRow}>
							<dt className={styles.specLabel}>{line.label}</dt>
							<dd className={styles.specValue}>{line.value}</dd>
						</div>
					))}
				</dl>

				{server.loaded ? null : (
					<section className={styles.block}>
						<h4 className={styles.blockTitle}>为什么不加载</h4>
						<ul className={styles.reasonList}>
							{problemsOf(server, trust).map((problem, index) => (
								<li key={`${index}:${problem}`}>
									<SvgIcon name="warning" size={11} />
									<span>{problem}</span>
								</li>
							))}
						</ul>
					</section>
				)}
			</div>
		</BlueprintModal>
	);
}

export function McpSection(): ReactElement {
	const { projectConfig } = useConsole();
	const [snapshot, setSnapshot] = useState<ProjectConfigSnapshot | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [selected, setSelected] = useState<string | null>(null);

	const load = useCallback(async () => {
		try {
			setSnapshot(await projectConfig());
			setError(null);
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "读取 MCP 服务器失败");
		}
	}, [projectConfig]);

	useEffect(() => {
		void load();
	}, [load]);

	if (error !== null) {
		return (
			<div className={styles.section}>
				<p className={styles.errorText}>{error}</p>
				<button type="button" className={styles.retryButton} onClick={() => void load()}>
					重试
				</button>
			</div>
		);
	}

	if (snapshot === null) return <p className={styles.state}>正在读取 MCP 服务器…</p>;

	const servers = snapshot.mcp;
	if (servers.length === 0) {
		// Two different nothings: a directory that declares nothing, and one that declares
		// servers pi refuses to read because the project is not trusted yet. Saying the
		// first while the second is true sends the operator to look for a file they already wrote.
		const declared = snapshot.files.some((file) => file.name === "mcp.json" && file.exists);
		return (
			<div className={styles.section}>
				{declared ? (
					<EmptyHint
						icon="plug"
						title="声明了，但 pi 没有读"
						hint=".pi/mcp.json 里写了服务器，但这个目录还没有被 pi 信任，所以一个都没加载。信任这个目录之后重启 pi。"
					/>
				) : (
					<EmptyHint
						icon="plug"
						title="没有声明 MCP 服务器"
						hint="在用户级 mcp.json 或这个项目的 .pi/mcp.json 里加一个，重启 pi 后它才会生效。"
					/>
				)}
			</div>
		);
	}

	const counts = describeServers(servers);
	const trust = TRUST_TEXT[snapshot.trust];
	// A selection is only kept while its row is still in the snapshot: a reload that drops
	// the server closes the dialog instead of leaving it over a row that no longer exists.
	const shown = servers.find((server) => keyOf(server) === selected) ?? null;

	return (
		<div className={styles.section}>
			<header className={styles.header}>
				<div className={styles.headerLine}>
					<SvgIcon name="plug" size={13} className={styles.headerIcon} />
					<span className={styles.count}>
						已加载 {counts.loaded} / {counts.declared}
					</span>
					<span className={styles.badge} data-state={snapshot.trust}>
						{trust.label}
					</span>
					<span className={styles.headerHint}>{trust.detail}</span>
				</div>
				{counts.gated ? (
					<p className={styles.gateNote}>
						{snapshot.trust === "trusted"
							? "信任已经给了，这些项目级服务器仍没有被加载：原因在 `enabled`，或 `extensions` 里的 `-builtin:mcp`。"
							: TRUST_GATE}
					</p>
				) : null}
			</header>

			<ul className={styles.list} aria-label="MCP 服务器列表">
				{servers.map((server) => {
					const scope = SCOPE_TEXT[server.source];
					const state = serverState(server, snapshot.trust);
					return (
						<li key={keyOf(server)}>
							<button type="button" className={styles.row} onClick={() => setSelected(keyOf(server))}>
								<span className={styles.rowName}>{server.name}</span>
								<span className={styles.transport}>{server.transport}</span>
								<span className={styles.badge}>{scope.badge}</span>
								<span className={styles.badge} data-state={state.tone}>
									{state.label}
								</span>
								<svg
									className={styles.rowChevron}
									width={14}
									height={14}
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth={1.75}
									strokeLinecap="round"
									strokeLinejoin="round"
									aria-hidden="true"
								>
									<polyline points="9 18 15 12 9 6" />
								</svg>
							</button>
						</li>
					);
				})}
			</ul>

			{shown === null ? null : (
				<ServerDialog server={shown} trust={snapshot.trust} onClose={() => setSelected(null)} />
			)}
		</div>
	);
}
