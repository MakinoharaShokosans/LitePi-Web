import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	root: resolve(import.meta.dirname, "web"),
	plugins: [react()],
	server: {
		port: 5174,
		strictPort: false,
		proxy: {
			"/api": {
				target: "http://127.0.0.1:4319",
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
