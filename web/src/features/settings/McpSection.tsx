/**
 * The MCP pane: which servers pi would load for this project, and why it skips the rest.
 *
 * Master-detail, because a row is short — name, scope, transport — while the meaning of a
 * server lives in the line it was declared on: the exact command line, or the url, and the
 * faults that keep pi from starting it. Both `mcp.json` files are hand-edited, so every
 * fault is shown as a line on the server it belongs to and nothing here writes.
 *
 * The data is the snapshot 项目文件 also reads, so the two panes cannot disagree about
 * trust: a project declaration is listed even when the gate is closed, but it is listed as
 * not loaded, never as something pi would start.
 */

import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { McpServerView, ProjectConfigSnapshot } from "../../api/types.ts";
import { SvgIcon } from "../../primitives/index.ts";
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

/** Names repeat across the two files, so a row is identified by where it was declared. */
function keyOf(server: McpServerView): string {
	return `${server.source}:${server.name}`;
}

/** One server's declaration: what pi would run, and everything that stops it. */
function ServerDetail({
	server,
	trust,
}: {
	server: McpServerView;
	trust: ProjectConfigSnapshot["trust"];
}): ReactElement {
	const scope = SCOPE_TEXT[server.source];
	// A project entry is read only after trust is granted; that is the one reason this pane
	// can state on its own, without guessing from the row's problems.
	const trustGated = !server.loaded && server.source === "project" && trust !== "trusted";
	const spec: { label: string; value: ReactElement }[] = [
		{ label: "范围", value: <span className={styles.muted}>{scope.file}</span> },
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
			value: <code className={styles.code}>{server.command}</code>,
		});
	}
	if (server.url !== undefined) {
		spec.push({ label: "地址", value: <code className={styles.code}>{server.url}</code> });
	}

	return (
		<article className={styles.detail}>
			<div className={styles.detailHead}>
				<SvgIcon name="plug" size={15} />
				<h3 className={styles.detailName}>{server.name}</h3>
				<span className={styles.badge}>{scope.badge}</span>
				<span className={styles.badge} data-state={server.loaded ? "loaded" : "blocked"}>
					{server.loaded ? "已加载" : "未加载"}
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
						{server.problems.map((problem, index) => (
							<li key={`${index}:${problem}`}>
								<SvgIcon name="warning" size={11} />
								<span>{problem}</span>
							</li>
						))}
						{trustGated ? (
							<li key="trust">
								<SvgIcon name="warning" size={11} />
								<span>{TRUST_GATE}</span>
							</li>
						) : null}
						{server.problems.length === 0 && !trustGated ? (
							<li key="unstated">
								<SvgIcon name="warning" size={11} />
								<span>行上没有记录原因；`enabled: false` 或 `extensions` 里的 `-builtin:mcp` 会让 pi 跳过它。</span>
							</li>
						) : null}
					</ul>
				</section>
			)}
		</article>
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
		return (
			<p className={styles.state}>
				没有声明 MCP 服务器：<code className={styles.code}>&lt;agent&gt;/mcp.json</code> 或{" "}
				<code className={styles.code}>.pi/mcp.json</code> 里加一个
			</p>
		);
	}

	const counts = describeServers(servers);
	const trust = TRUST_TEXT[snapshot.trust];
	// A selection is only kept while its row is still in the snapshot; the first row stands in.
	const shown = servers.find((server) => keyOf(server) === selected) ?? servers[0];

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

			<div className={styles.columns}>
				<div className={styles.list}>
					{servers.map((server) => {
						const active = keyOf(server) === keyOf(shown);
						return (
							<button
								key={keyOf(server)}
								type="button"
								className={styles.row}
								data-active={active}
								aria-current={active ? "true" : undefined}
								onClick={() => setSelected(keyOf(server))}
							>
								<span className={styles.rowIcon}>
									<SvgIcon name="plug" size={13} />
								</span>
								<span className={styles.rowName}>{server.name}</span>
								<span className={styles.rowMeta}>
									<span className={styles.badge}>{SCOPE_TEXT[server.source].badge}</span>
									<span className={styles.transport}>{server.transport}</span>
									<span className={styles.badge} data-state={server.loaded ? "loaded" : "blocked"}>
										{server.loaded ? "已加载" : "未加载"}
									</span>
								</span>
							</button>
						);
					})}
				</div>
				<ServerDetail server={shown} trust={snapshot.trust} />
			</div>
		</div>
	);
}
