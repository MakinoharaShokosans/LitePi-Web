import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The bridge's port, from the same two places the bridge reads it: the environment first,
 * then `litepi.config.json`. A hardcoded 4319 here would proxy to nothing the moment someone
 * moves the bridge, and the browser would report a bare ECONNREFUSED.
 */
function bridgePort(): number {
	const fromEnv = Number.parseInt(process.env.LITEPI_PORT ?? "", 10);
	if (Number.isFinite(fromEnv) && fromEnv > 0) return fromEnv;
	try {
		const file = JSON.parse(readFileSync(join(import.meta.dirname, "litepi.config.json"), "utf8"));
		if (typeof file.port === "number" && Number.isInteger(file.port) && file.port > 0) return file.port;
	} catch {
		// No config file: the bridge's default is the answer.
	}
	return 4319;
}

export default defineConfig({
	root: resolve(import.meta.dirname, "web"),
	plugins: [react()],
	// GitHub Pages serves a project site from /<repo>/, so the demo build has to be told.
	// A bridge on loopback keeps the default and mounts at /.
	base: process.env.LITEPI_PAGES_BASE ?? "/",
	server: {
		// Loopback on IPv4 explicitly: the default `localhost` may bind only `::1`, so a
		// browser or a proxy that asks 127.0.0.1 gets "connection refused" from a server
		// that is running. `strictPort` keeps the printed URL true instead of drifting
		// to 5175 and leaving the log pointing at a port nothing listens on.
		host: "127.0.0.1",
		port: 5174,
		strictPort: true,
		proxy: {
			"/api": {
				target: `http://127.0.0.1:${bridgePort()}`,
				changeOrigin: true,
				ws: false,
			},
		},
	},
	build: {
		outDir: resolve(import.meta.dirname, "dist/web"),
		emptyOutDir: true,
		sourcemap: false,
	},
});
