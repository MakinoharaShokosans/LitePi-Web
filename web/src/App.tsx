import { Suspense, lazy, useEffect, useRef, useState } from "react";
import styles from "./App.module.css";
import { BootScreen } from "./features/auth/BootScreen.tsx";
import { LoginPage } from "./features/auth/LoginPage.tsx";
import { useBootGate } from "./features/auth/useBootGate.ts";
import { DemoRibbon } from "./features/demo/DemoRibbon.tsx";
import { ExtensionPrompt } from "./features/extension/ExtensionPrompt.tsx";
import { InspectorDrawer } from "./features/inspector/InspectorDrawer.tsx";
const SettingsDialog = lazy(() => import("./features/settings/SettingsDialog.tsx").then((module) => ({ default: module.SettingsDialog })));
import { PreflightBar } from "./features/preflight/PreflightBar.tsx";
import { AbortHint } from "./features/stream/AbortHint.tsx";
import { WorkspaceSidebar } from "./features/sidebar/WorkspaceSidebar.tsx";
import { InferenceStream } from "./features/stream/InferenceStream.tsx";
import { TopTelemetryBar } from "./features/telemetry/TopTelemetryBar.tsx";
import { GlobalLeadTipsProvider } from "./primitives/index.ts";
import { ConsoleProvider, useConsole } from "./state/console-store.tsx";

/** How long the first Esc keeps the console armed. */
const ESC_ARM_MS = 2000;

/**
 * True while a dialog or an open menu owns the keyboard: its own Esc handler closes it.
 * Menus listen on `window` too, and this one is attached first, so the guard has to be
 * a DOM question rather than `event.defaultPrevented`.
 */
function overlayOpen(): boolean {
	return document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"]') !== null;
}

function ConsoleShell() {
	const { state, setSidebarCollapsed, setInspector, setSettingsOpen, abortRun, newSession } = useConsole();
	/** The entrance stays up until the payload that carries the last conversation has landed. */
	const boot = useBootGate(state);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	/** Esc is a two-step control: the first press asks, the second one stops. */
	const [escArmed, setEscArmed] = useState(false);
	const armedRef = useRef(false);
	const armTimerRef = useRef<number | null>(null);

	const disarmEsc = () => {
		armedRef.current = false;
		setEscArmed(false);
		if (armTimerRef.current !== null) {
			window.clearTimeout(armTimerRef.current);
			armTimerRef.current = null;
		}
	};

	/** A session switch makes an armed hint point at a turn that is no longer on screen. */
	const paintedSession = state.session?.sessionFile ?? null;

	useEffect(() => {
		disarmEsc();
	}, [paintedSession]);

	useEffect(() => {
		const armOrAbort = () => {
			if (armedRef.current) {
				// Second press inside the window: this is the deliberate one.
				disarmEsc();
				void abortRun();
				return;
			}
			armedRef.current = true;
			setEscArmed(true);
			armTimerRef.current = window.setTimeout(() => {
				armedRef.current = false;
				setEscArmed(false);
				armTimerRef.current = null;
			}, ESC_ARM_MS);
		};

		const onEscape = () => {
			if (state.running || state.session?.isCompacting === true) {
				armOrAbort();
				return;
			}
			disarmEsc();
		};

		const onKeyDown = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey;
			if (mod && event.key.toLowerCase() === "b") {
				event.preventDefault();
				setSidebarCollapsed(!state.sidebarCollapsed);
			} else if (mod && event.key.toLowerCase() === "i") {
				// Ctrl+I is the session monitor, whichever panel is open: the same key twice closes it.
				event.preventDefault();
				setInspector(state.inspector === "session" ? null : "session");
			} else if (mod && event.key === ",") {
				// The conventional settings key, next to the two panels it is not.
				event.preventDefault();
				setSettingsOpen(!state.settingsOpen);
			} else if (mod && event.key.toLowerCase() === "n") {
				// New session lives here and in the sidebar, never on the composer's + button.
				event.preventDefault();
				disarmEsc();
				void newSession();
			} else if (mod && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setSidebarCollapsed(false);
				window.setTimeout(() => searchInputRef.current?.focus(), 60);
			} else if (event.key === "Escape") {
				// A completion list, a menu or a dialog closes on the first Esc and says so by
				// consuming the key; only a bare transcript Esc can reach the turn.
				if (event.defaultPrevented || overlayOpen()) return;
				event.preventDefault();
				onEscape();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		abortRun,
		newSession,
		setInspector,
		setSidebarCollapsed,
		state.inspector,
		state.running,
		state.session?.isCompacting,
		state.settingsOpen,
		state.sidebarCollapsed,
	]);

	// Nothing is painted until the bridge says whether it wants a password: a console drawn
	// first would fire every call into a 401 and only then be replaced by the login page.
	if (!state.authKnown) {
		return <BootScreen phase={boot.phase} leaving={boot.leaving} slowWait={boot.slowWait} onEnter={boot.enter} />;
	}
	if (state.auth.required && !state.auth.authenticated) return <LoginPage />;

	// The demo build has no bridge to talk to, so it wears a strip that says so.
	const demo = import.meta.env.VITE_DEMO_ONLY === "1";

	return (
		<div className={styles.page}>
			{demo ? <DemoRibbon /> : null}
			{/* Inert while the frame is up: nothing behind an opaque overlay should take a Tab stop. */}
			<div className={styles.shell} inert={boot.show}>
				<WorkspaceSidebar searchInputRef={searchInputRef} />
				<div className={styles.centerCol}>
					<TopTelemetryBar />
					{/* Above the transcript, so it spans the whole conversation area. */}
					<PreflightBar />
					<InferenceStream />
				</div>
				<InspectorDrawer />
				{state.settingsOpen ? (
					<Suspense fallback={null}>
						<SettingsDialog />
					</Suspense>
				) : null}
				<ExtensionPrompt />
				<AbortHint open={escArmed} compacting={state.session?.isCompacting === true} />
			</div>
			{/* Painted over the shell, not instead of it: the frame fades out onto a conversation
			    that is already there, and nothing arrives behind the fade. */}
			{boot.show ? (
				<BootScreen phase={boot.phase} leaving={boot.leaving} slowWait={boot.slowWait} onEnter={boot.enter} />
			) : null}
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
