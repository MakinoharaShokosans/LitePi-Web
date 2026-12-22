import { mkdir, mkdtemp, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { finished } from "node:stream/promises";

/** Only pass application-owned event names and explicitly selected metadata. */
export type Diagnostic = (event: string, fields?: Record<string, string | number | boolean | null>) => void;

/** Replace, rather than truncate, so a previous bridge cannot append to the new run's file. */
export async function openRunLog(directory: string) {
	const path = join(directory, "startup.log");
	const unavailable = () => process.stderr.write("[bridge] cannot write startup.log; diagnostics remain on the terminal\n");
	try {
		await mkdir(directory, { recursive: true, mode: 0o700 });
		const temporary = await mkdtemp(join(directory, ".startup-"));
		try {
			const draft = join(temporary, "startup.log");
			const file = await open(draft, "wx", 0o600);
			try {
				await rename(draft, path);
			} catch (error) {
				await file.close();
				throw error;
			}
			const stream = file.createWriteStream();
			const drained = finished(stream).catch(unavailable);
			let dropped = 0;
			const record: Diagnostic = (event, fields) => {
				if (stream.destroyed || stream.writableEnded) return;
				if (stream.writableNeedDrain) {
					dropped += 1;
					return;
				}
				const line = JSON.stringify({ at: new Date().toISOString(), event, ...fields, ...(dropped ? { dropped } : {}) });
				dropped = 0;
				stream.write(`${line}\n`);
			};
			return { path, record, close: async () => {
				if (!stream.destroyed && !stream.writableEnded) {
					stream.end(dropped ? `${JSON.stringify({ at: new Date().toISOString(), event: "log.dropped", count: dropped })}\n` : undefined);
				}
				await drained;
			} };
		} finally {
			await rm(temporary, { recursive: true, force: true }).catch(unavailable);
		}
	} catch {
		unavailable();
		return null;
	}
}
