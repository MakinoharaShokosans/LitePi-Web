/**
 * Wire types shared by the browser console and its pi bridge.
 *
 * Everything here is JSON that crosses a process boundary (bridge → browser),
 * so optional fields are everywhere and neither side trusts a field beyond the
 * guards in `client.ts` and `state/wire.ts`.
 *
 * The contract itself is split by subject under `shared/types/`; this file is the one
 * specifier every importer uses. It names every public type explicitly, so a type that is
 * only exported from its own module is not part of the contract yet.
 */

export type { Theme, ThinkingLevel } from "./types/common.ts";

export type {
	CommandInfo,
	CompactionRecord,
	ContentBlock,
	ContextUsage,
	DiffPayload,
	FileDiff,
	ImageAttachment,
	LiveSession,
	MessagePage,
	ModelChoice,
	PiAssistantMessage,
	PiBashExecutionMessage,
	PiMessage,
	PiToolResultMessage,
	PiUsage,
	PiUserMessage,
	QueueMode,
	SessionState,
	SessionStats,
	SessionSummary,
	SessionUsage,
	TextBlock,
	ThinkingBlock,
	ToolCallBlock,
} from "./types/session.ts";

export type {
	AssistantEvent,
	BridgeEvent,
	ExtensionRequest,
	ExtensionResponse,
	PiEvent,
} from "./types/events.ts";

export type {
	CredentialSource,
	McpServerView,
	ModelCostInput,
	ModelOverrideInput,
	ProjectConfigSnapshot,
	ProjectFileView,
	ProviderCatalogEntry,
	ProviderInput,
	ProviderModelInput,
	ProviderProbe,
	ProviderProbeInput,
	ProviderSnapshot,
	ProviderView,
	SettingField,
	SettingGroup,
	SettingKind,
	SettingScope,
	SettingsSnapshot,
	SkillSource,
	SkillView,
} from "./types/settings.ts";

export type {
	AuthState,
	BootstrapPayload,
	FileEntry,
	FsEntry,
	FsListing,
	PreflightChange,
	PreflightCheck,
	PreflightLevel,
	PreflightReport,
	ProjectInfo,
	ProjectSessions,
	WorkspaceInfo,
} from "./types/workspace.ts";
