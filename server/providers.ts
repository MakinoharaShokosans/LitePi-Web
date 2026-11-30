/**
 * The two configuration files the console may edit, and the rules for editing them.
 *
 * `models.json` declares providers and their models; `auth.json` holds credentials
 * written by `pi auth login`. The bridge does not import pi's modules, so it reads
 * and writes the documented JSON shape itself and leaves every field it does not
 * manage exactly as it found it.
 *
 * The rules live next to the concern they serve, under `providers/`:
 * `catalog.ts` reports what the panel is shown, `config.ts` writes the provider block,
 * `credentials.ts` keeps `auth.json`, and `probe.ts` asks an endpoint whether it answers.
 * This module is the seam those names are imported through.
 *
 * Keys travel one way: they are written here and never returned to the browser.
 */

export { describeProviders } from "./providers/catalog.ts";
export { removeProvider, saveProvider } from "./providers/config.ts";
export { saveProviderKey, signOutProvider } from "./providers/credentials.ts";
export { probeProvider } from "./providers/probe.ts";
