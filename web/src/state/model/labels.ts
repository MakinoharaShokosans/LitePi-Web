/**
 * How a session names itself in a list, wherever a list of sessions appears.
 *
 * The sidebar, the drawer and the telemetry panel all show sessions it is not painting, and
 * all three have to say the same thing about an unnamed one. It sits in `state/` rather than
 * in the sidebar's module because a feature may not import another feature.
 */

import type { SessionSummary } from "../../api/types.ts";

export function sessionLabel(session: SessionSummary): string {
	if (session.name && session.name.trim().length > 0) return session.name;
	if (session.preview.trim().length > 0) return session.preview;
	// A session whose first message has not been sent yet: started, empty, but real.
	if ((session.messageCount ?? 0) === 0) return "新会话 · 未开始";
	return "未命名会话";
}
