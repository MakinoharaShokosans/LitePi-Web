import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { EngineeringCanvas } from "../../../primitives/index.ts";
import { useConsole } from "../../../state/console-store.tsx";
import styles from "./EmptySurveyCanvas.module.css";

export interface EmptySurveyCanvasProps {
	/** The workspace the canvas belongs to; nothing is drawn for a console with no project. */
	projectName?: string;
	/** The line of state under the starters: what is open, and why nothing is running. */
	children?: ReactNode;
}

/** Three first moves that need no typing: they fill the composer's draft. */
const STARTERS = [
	{ label: "探索项目结构", prompt: "先看看这个项目：列出目录结构，说明主要模块和它们的职责。" },
	{ label: "检查近期改动", prompt: "查看最近的 git 改动，总结改了什么、有没有明显风险。" },
	{ label: "定位并排查问题", prompt: "帮我定位一个问题：先跑测试和类型检查，找出失败点并说明原因。" },
] as const;

/** Idle state: a slow surveying reticle instead of a blank transcript. */
export function EmptySurveyCanvas({ projectName, children }: EmptySurveyCanvasProps) {
	const { state, setDraft } = useConsole();
	const pointerRef = useRef({ x: 0, y: 0 });

	useEffect(() => {
		const onMove = (event: PointerEvent) => {
			pointerRef.current = {
				x: (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 14,
				y: (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 14,
			};
		};
		window.addEventListener("pointermove", onMove, { passive: true });
		return () => window.removeEventListener("pointermove", onMove);
	}, []);

	const theme = state.theme;
	const draw = useCallback(
		(ctx: CanvasRenderingContext2D, width: number, height: number, timeMs: number) => {
			const ink = theme === "dark" ? "#F5F5F5" : "#0A0A0A";
			const faint = theme === "dark" ? "rgba(245,245,245,0.16)" : "rgba(10,10,10,0.12)";
			const mid = theme === "dark" ? "rgba(245,245,245,0.42)" : "rgba(10,10,10,0.4)";

			const cx = Math.round(width / 2 + pointerRef.current.x * 0.45) + 0.5;
			const cy = Math.round(height / 2 + pointerRef.current.y * 0.45) + 0.5;
			const t = timeMs * 0.0006;

			ctx.strokeStyle = faint;
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(0, cy);
			ctx.lineTo(width, cy);
			ctx.moveTo(cx, 0);
			ctx.lineTo(cx, height);
			ctx.stroke();

			ctx.strokeStyle = mid;
			ctx.setLineDash([4, 4]);
			ctx.beginPath();
			ctx.arc(cx, cy, 88, t, t + Math.PI * 1.65);
			ctx.stroke();

			ctx.setLineDash([2, 6]);
			ctx.beginPath();
			ctx.arc(cx, cy, 60, -t * 1.4, -t * 1.4 + Math.PI * 1.8);
			ctx.stroke();
			ctx.setLineDash([]);

			const radius = 36;
			const points: Array<[number, number]> = [];
			for (let index = 0; index < 6; index += 1) {
				const angle = t * 0.7 + (index * Math.PI) / 3;
				points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
			}

			ctx.strokeStyle = faint;
			ctx.beginPath();
			for (let index = 0; index < points.length; index += 1) {
				const from = points[index];
				const to = points[(index + 2) % points.length];
				if (!from || !to) continue;
				ctx.moveTo(from[0], from[1]);
				ctx.lineTo(to[0], to[1]);
			}
			ctx.stroke();

			ctx.strokeStyle = ink;
			ctx.lineWidth = 1.25;
			ctx.beginPath();
			points.forEach(([x, y], index) => {
				if (index === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			});
			ctx.closePath();
			ctx.stroke();

			ctx.fillStyle = ink;
			for (const [x, y] of points) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
			ctx.beginPath();
			ctx.arc(cx, cy, 3, 0, Math.PI * 2);
			ctx.stroke();
		},
		[theme],
	);

	return (
		<div
			style={{
				flex: 1,
				display: "flex",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				gap: "14px",
				minHeight: "260px",
				padding: "24px",
			}}
		>
			<EngineeringCanvas width={240} height={220} onDraw={draw} />
			{projectName === undefined ? null : (
				<span className={styles.projectHint}>当前工作区 · {projectName}</span>
			)}

			<div className={styles.starters}>
				{STARTERS.map((starter) => (
					<button
						key={starter.label}
						type="button"
						className={styles.starter}
						onClick={() => {
							setDraft(starter.prompt);
							// The composer owns the textarea; focus it so Enter sends right away.
							document.getElementById("litepi-composer")?.focus();
						}}
					>
						{starter.label}
					</button>
				))}
			</div>

			{children}
		</div>
	);
}
