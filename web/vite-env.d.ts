/// <reference types="vite/client" />

/**
 * The build-time switches the demo site sets. A plain string, not a boolean: Vite substitutes
 * `import.meta.env.VITE_*` textually, and `"1"` is what an environment variable can carry.
 */
interface ImportMetaEnv {
	readonly VITE_DEMO_ONLY?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
