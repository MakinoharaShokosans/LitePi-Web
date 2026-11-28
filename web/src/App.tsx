import { useEffect, useRef } from "react";
import styles from "./App.module.css";
import { ExtensionPrompt } from "./features/extension/ExtensionPrompt.tsx";
import { InspectorDrawer } from "./features/inspector/InspectorDrawer.tsx";
import { WorkspaceSidebar } from "./features/sidebar/WorkspaceSidebar.tsx";
import { InferenceStream } from "./features/stream/InferenceStream.tsx";
import { TopTelemetryBar } from "./features/telemetry/TopTelemetryBar.tsx";
import { GlobalLeadTipsProvider, PrecisionCursor } from "./primitives/index.ts";
import { ConsoleProvider, useConsole } from "./state/console-store.tsx";

function ConsoleShell() {
	const { state, setSidebarCollapsed, setInspectorOpen, abortRun, newSession } = useConsole();
	const searchInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey;
			if (mod && event.key.toLowerCase() === "b") {
				event.preventDefault();
				setSidebarCollapsed(!state.sidebarCollapsed);
			} else if (mod && event.key.toLowerCase() === "i") {
				event.preventDefault();
				setInspectorOpen(!state.inspectorOpen);
			} else if (mod && event.key.toLowerCase() === "n") {
				// New session lives here and in the sidebar, never on the composer's + button.
				event.preventDefault();
				void newSession();
			} else if (mod && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setSidebarCollapsed(false);
				window.setTimeout(() => searchInputRef.current?.focus(), 60);
			} else if (
				event.key === "Escape" &&
				(state.running || state.session?.isCompacting === true) &&
				state.extensions.length === 0 &&
				!event.defaultPrevented
			) {
				void abortRun();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		abortRun,
		newSession,
		setInspectorOpen,
		setSidebarCollapsed,
		state.extensions.length,
		state.running,
		state.session?.isCompacting,
		state.sidebarCollapsed,
	]);

	return (
		<div className={styles.shell}>
			<WorkspaceSidebar searchInputRef={searchInputRef} />
			<div className={styles.centerCol}>
				<TopTelemetryBar />
				<InferenceStream />
			</div>
			<InspectorDrawer />
			<ExtensionPrompt />
			<PrecisionCursor enabled={state.precisionCursor} />
		</div>
	);
}

export function App() {
	return (
		<GlobalLeadTipsProvider>
			<ConsoleProvider>
				<ConsoleShell />
			</ConsoleProvider>
		</GlobalLeadTipsProvider>
	);
}
