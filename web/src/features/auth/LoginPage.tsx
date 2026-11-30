/**
 * The bridge's password gate: one field, a checkbox and the reason the last attempt failed.
 *
 * A bridge on a wildcard address always has a password (the bridge refuses to start
 * without one), a loopback bridge may have none — in that case `auth.required` is false
 * and this page never renders.
 */

import { useEffect, useRef, useState } from "react";
import { SvgIcon } from "../../primitives/index.ts";
import { useConsole } from "../../state/console-store.tsx";
import styles from "./LoginPage.module.css";

/** The bridge answers in English; the page says the same thing in one short line. */
function loginError(cause: unknown): string {
	const message = cause instanceof Error ? cause.message : String(cause);
	if (message.includes("password incorrect")) return "口令不正确";
	const wait = /wait (\d+)s/.exec(message);
	if (wait?.[1] !== undefined) return `尝试次数过多，${wait[1]} 秒后再试`;
	return message;
}

export function LoginPage() {
	const { login } = useConsole();
	const [password, setPassword] = useState("");
	/** Whether the browser may remember the field; the bridge's cookie lives 30 days either way. */
	const [remember, setRemember] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const inputRef = useRef<HTMLInputElement | null>(null);

	// The field is the only thing to do here, so it takes focus as soon as the page opens.
	useEffect(() => {
		inputRef.current?.focus();
	}, []);

	const submit = () => {
		if (busy || password.length === 0) return;
		setBusy(true);
		setError(null);
		// A correct password replaces this page with the console, so only failure needs a reset.
		void login(password).catch((cause: unknown) => {
			setError(loginError(cause));
			setBusy(false);
		});
	};

	return (
		<div className={styles.page}>
			<form className={`${styles.card} anim-blueprint-open`} onSubmit={submit}>
				<div className={styles.head}>
					<span className={styles.codeTag}>AUTH</span>
					<h1 className={styles.title}>LitePi-Web 需要口令</h1>
				</div>
				<p className={styles.lead}>
					这个 bridge 绑在局域网上，口令写在 <code>litepi.config.json</code> 的{" "}
					<code>password</code>（或环境变量 <code>LITEPI_PASSWORD</code>），4-8 位字母或数字。
				</p>

				<label className={styles.field}>
					<span className={styles.fieldLabel}>口令</span>
					<div className={styles.inputRow} data-invalid={error === null ? "false" : "true"}>
						<SvgIcon name="shield" size={13} />
						<input
							ref={inputRef}
							className={styles.input}
							type="password"
							autoComplete={remember ? "current-password" : "off"}
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							aria-invalid={error === null ? "false" : "true"}
						/>
					</div>
				</label>

				<label className={styles.remember}>
					<input
						type="checkbox"
						checked={remember}
						onChange={(event) => setRemember(event.target.checked)}
					/>
					<span>记住此设备</span>
				</label>

				{error === null ? null : (
					<div className={`${styles.errorRow} anim-micro-shake`} role="alert">
						<span className={styles.errorMark}>!</span>
						<span>{error}</span>
					</div>
				)}

				<button type="submit" className={styles.submit} disabled={busy || password.length === 0}>
					{busy ? "验证中…" : "登录"}
				</button>

				{/* Saying this out loud is the honest version of "it has a password". */}
				<p className={styles.warn}>
					默认是明文 HTTP：口令在局域网里是明文传输。要真安全，请用 Tailscale 或反代加 TLS。
				</p>
			</form>
		</div>
	);
}

/**
 * The first frame of every load: the bridge has not said whether it wants a password yet.
 *
 * It is deliberately empty of console chrome: drawing the shell first and replacing it with
 * the login page one request later is how a tab ends up firing a screenful of 401s.
 */
export function BootScreen() {
	return (
		<div className={styles.page}>
			<div className={`${styles.boot} anim-two-stroke`}>
				<span className={styles.codeTag}>litepi-web</span>
				<span>连接 bridge…</span>
			</div>
		</div>
	);
}
