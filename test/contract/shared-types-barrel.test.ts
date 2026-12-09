/**
 * The barrel at `shared/types.ts` is the one specifier the bridge, the browser and the tests
 * import, so it has to carry every type of the contract — and carry it as the declaration its
 * domain module owns, not as a copy of it.
 *
 * A type-only contract has no runtime keys to compare, and adding a `const` just to give the
 * test something to iterate over would put a value back into it. So the checks here are
 * type-level, `npx tsc --noEmit` is the gate, and the one runtime expectation only proves the
 * six modules stay free of values.
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import * as barrel from "../../shared/types.ts";
import * as common from "../../shared/types/common.ts";
import * as events from "../../shared/types/events.ts";
import * as session from "../../shared/types/session.ts";
import * as settings from "../../shared/types/settings.ts";
import * as workspace from "../../shared/types/workspace.ts";

describe("shared/types.ts", () => {
	it("carries no runtime surface, on the barrel or on any domain module", () => {
		for (const module of [barrel, common, events, session, settings, workspace]) {
			expect(Object.keys(module)).toEqual([]);
		}
	});

	it("re-exports common.ts as the same declarations", () => {
		expectTypeOf<barrel.Theme>().toEqualTypeOf<common.Theme>();
		expectTypeOf<barrel.ThinkingLevel>().toEqualTypeOf<common.ThinkingLevel>();
	});

	it("re-exports session.ts as the same declarations", () => {
		expectTypeOf<barrel.CommandInfo>().toEqualTypeOf<session.CommandInfo>();
		expectTypeOf<barrel.CompactionRecord>().toEqualTypeOf<session.CompactionRecord>();
		expectTypeOf<barrel.ContentBlock>().toEqualTypeOf<session.ContentBlock>();
		expectTypeOf<barrel.ContextUsage>().toEqualTypeOf<session.ContextUsage>();
		expectTypeOf<barrel.DiffPayload>().toEqualTypeOf<session.DiffPayload>();
		expectTypeOf<barrel.FileDiff>().toEqualTypeOf<session.FileDiff>();
		expectTypeOf<barrel.ImageAttachment>().toEqualTypeOf<session.ImageAttachment>();
		expectTypeOf<barrel.LiveSession>().toEqualTypeOf<session.LiveSession>();
		expectTypeOf<barrel.MessagePage>().toEqualTypeOf<session.MessagePage>();
		expectTypeOf<barrel.ModelChoice>().toEqualTypeOf<session.ModelChoice>();
		expectTypeOf<barrel.PiAssistantMessage>().toEqualTypeOf<session.PiAssistantMessage>();
		expectTypeOf<barrel.PiBashExecutionMessage>().toEqualTypeOf<session.PiBashExecutionMessage>();
		expectTypeOf<barrel.PiMessage>().toEqualTypeOf<session.PiMessage>();
		expectTypeOf<barrel.PiToolResultMessage>().toEqualTypeOf<session.PiToolResultMessage>();
		expectTypeOf<barrel.PiUsage>().toEqualTypeOf<session.PiUsage>();
		expectTypeOf<barrel.PiUserMessage>().toEqualTypeOf<session.PiUserMessage>();
		expectTypeOf<barrel.QueueMode>().toEqualTypeOf<session.QueueMode>();
		expectTypeOf<barrel.SessionState>().toEqualTypeOf<session.SessionState>();
		expectTypeOf<barrel.SessionStats>().toEqualTypeOf<session.SessionStats>();
		expectTypeOf<barrel.SessionSummary>().toEqualTypeOf<session.SessionSummary>();
		expectTypeOf<barrel.SessionUsage>().toEqualTypeOf<session.SessionUsage>();
		expectTypeOf<barrel.TextBlock>().toEqualTypeOf<session.TextBlock>();
		expectTypeOf<barrel.ThinkingBlock>().toEqualTypeOf<session.ThinkingBlock>();
		expectTypeOf<barrel.ToolCallBlock>().toEqualTypeOf<session.ToolCallBlock>();
	});

	it("re-exports events.ts as the same declarations", () => {
		expectTypeOf<barrel.AssistantEvent>().toEqualTypeOf<events.AssistantEvent>();
		expectTypeOf<barrel.BridgeEvent>().toEqualTypeOf<events.BridgeEvent>();
		expectTypeOf<barrel.ExtensionRequest>().toEqualTypeOf<events.ExtensionRequest>();
		expectTypeOf<barrel.ExtensionResponse>().toEqualTypeOf<events.ExtensionResponse>();
		expectTypeOf<barrel.PiEvent>().toEqualTypeOf<events.PiEvent>();
	});

	it("re-exports settings.ts as the same declarations", () => {
		expectTypeOf<barrel.CredentialSource>().toEqualTypeOf<settings.CredentialSource>();
		expectTypeOf<barrel.McpServerView>().toEqualTypeOf<settings.McpServerView>();
		expectTypeOf<barrel.ModelCostInput>().toEqualTypeOf<settings.ModelCostInput>();
		expectTypeOf<barrel.ModelOverrideInput>().toEqualTypeOf<settings.ModelOverrideInput>();
		expectTypeOf<barrel.ProjectConfigSnapshot>().toEqualTypeOf<settings.ProjectConfigSnapshot>();
		expectTypeOf<barrel.ProjectFileView>().toEqualTypeOf<settings.ProjectFileView>();
		expectTypeOf<barrel.ProviderCatalogEntry>().toEqualTypeOf<settings.ProviderCatalogEntry>();
		expectTypeOf<barrel.ProviderInput>().toEqualTypeOf<settings.ProviderInput>();
		expectTypeOf<barrel.ProviderModelInput>().toEqualTypeOf<settings.ProviderModelInput>();
		expectTypeOf<barrel.ProviderProbe>().toEqualTypeOf<settings.ProviderProbe>();
		expectTypeOf<barrel.ProviderSnapshot>().toEqualTypeOf<settings.ProviderSnapshot>();
		expectTypeOf<barrel.ProviderView>().toEqualTypeOf<settings.ProviderView>();
		expectTypeOf<barrel.SettingField>().toEqualTypeOf<settings.SettingField>();
		expectTypeOf<barrel.SettingGroup>().toEqualTypeOf<settings.SettingGroup>();
		expectTypeOf<barrel.SettingKind>().toEqualTypeOf<settings.SettingKind>();
		expectTypeOf<barrel.SettingScope>().toEqualTypeOf<settings.SettingScope>();
		expectTypeOf<barrel.SettingsSnapshot>().toEqualTypeOf<settings.SettingsSnapshot>();
		expectTypeOf<barrel.SkillSource>().toEqualTypeOf<settings.SkillSource>();
		expectTypeOf<barrel.SkillView>().toEqualTypeOf<settings.SkillView>();
	});

	it("re-exports workspace.ts as the same declarations", () => {
		expectTypeOf<barrel.AuthState>().toEqualTypeOf<workspace.AuthState>();
		expectTypeOf<barrel.BootstrapPayload>().toEqualTypeOf<workspace.BootstrapPayload>();
		expectTypeOf<barrel.FileEntry>().toEqualTypeOf<workspace.FileEntry>();
		expectTypeOf<barrel.FsEntry>().toEqualTypeOf<workspace.FsEntry>();
		expectTypeOf<barrel.FsListing>().toEqualTypeOf<workspace.FsListing>();
		expectTypeOf<barrel.PreflightChange>().toEqualTypeOf<workspace.PreflightChange>();
		expectTypeOf<barrel.PreflightCheck>().toEqualTypeOf<workspace.PreflightCheck>();
		expectTypeOf<barrel.PreflightLevel>().toEqualTypeOf<workspace.PreflightLevel>();
		expectTypeOf<barrel.PreflightReport>().toEqualTypeOf<workspace.PreflightReport>();
		expectTypeOf<barrel.ProjectInfo>().toEqualTypeOf<workspace.ProjectInfo>();
		expectTypeOf<barrel.ProjectSessions>().toEqualTypeOf<workspace.ProjectSessions>();
		expectTypeOf<barrel.WorkspaceInfo>().toEqualTypeOf<workspace.WorkspaceInfo>();
	});
});
