import { HttpError } from "../http/http-error.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

/** Extension UI requests are answered on the session that raised them. */
export async function extensionUi(context: BridgeContext, request: BridgeRequest): Promise<{ ok: true }> {
	const id = typeof request.body.id === "string" ? request.body.id : "";
	if (id.length === 0) throw HttpError.badRequest("id is required");

	const session = typeof request.body.session === "string" ? request.body.session : request.session;
	const entry = context.pool.get(session);
	if (entry === undefined) throw HttpError.conflict("that session is not open any more");

	if (request.body.cancelled === true) {
		await entry.pi.write({ type: "extension_ui_response", id, cancelled: true });
	} else if (typeof request.body.confirmed === "boolean") {
		await entry.pi.write({ type: "extension_ui_response", id, confirmed: request.body.confirmed });
	} else if (typeof request.body.value === "string") {
		await entry.pi.write({ type: "extension_ui_response", id, value: request.body.value });
	} else {
		throw HttpError.badRequest("response needs value, confirmed or cancelled");
	}
	return { ok: true };
}
