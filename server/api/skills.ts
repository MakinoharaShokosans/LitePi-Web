import type { SkillView } from "../../shared/types.ts";
import { HttpError } from "../http/http-error.ts";
import { readProjectText } from "../pi/project-files.ts";
import { readSkills, readSkillText } from "../pi/skills.ts";
import type { BridgeContext, BridgeRequest } from "./context.ts";

/** Every skill pi would advertise in this workspace, and why any of them was skipped. */
export async function skills(context: BridgeContext, request: BridgeRequest): Promise<{ skills: SkillView[]; problems: string[] }> {
	return readSkills(context.config.agentDir, request.cwd);
}

/** One skill's instructions, read-only: the list carries the description, not the body. */
export async function skill(context: BridgeContext, request: BridgeRequest): Promise<{ path: string; text: string; bytes: number }> {
	const path = request.body.path;
	if (typeof path !== "string" || path.length === 0) throw HttpError.badRequest("path is required");
	return readSkillText(context.config.agentDir, request.cwd, path);
}

/** One project configuration file, read-only, for the dialog's preview. */
export async function projectFile(context: BridgeContext, request: BridgeRequest): Promise<{ path: string; text: string; bytes: number }> {
	const path = request.body.path;
	if (typeof path !== "string" || path.length === 0) throw HttpError.badRequest("path is required");
	return readProjectText(context.config.agentDir, request.cwd, path);
}
