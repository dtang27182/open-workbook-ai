/* global console, structuredClone */

import {
  ChatSessionState,
  type ChatWorkflowStateVals,
  type PendingEdit,
} from "./chat-session-state";
import { ProviderManager } from "./provider-manager";
import { ExcelManager, type ExcelApi } from "./excel-manager";
import { LLMManager } from "./llm/llm-manager";
import type { MainModelOption } from "./llm/main-model-options";
import type { FormulaInferencePlan } from "./llm/formula-inference";
import { appendMessage } from "./transcript-helpers";
import { runAcceptDiffWorkflow } from "./workflows/accept-diff";
import { runClarificationWorkflow } from "./workflows/clarification";
import { runFormulaInferenceWorkflow } from "./workflows/formula-inference";
import { runRejectDiffWorkflow } from "./workflows/reject-diff";
import { runRestoreWorkflow } from "./workflows/restore";
import { runSubmitMessageWorkflow } from "./workflows/submit-message";

export { acquireOpenRouterApiKey } from "../openrouter-3p-auth/openrouter-key-exchange";

export type ModelProvider = "openai" | "openrouter";
export type MainModelId = MainModelOption["config"]["model"];

export type ChatTranscriptSource = "human" | "system";

export type ChatFormulaInferenceTranscriptItem = {
  kind: "formula_inference";
  plan: FormulaInferencePlan;
  workflowId: number;
};

export type ChatMessagePresentation = {
  kind: "edit_decision";
  decision: "accepted" | "rejected";
  sourceSheetName: string;
};

export type ChatTranscriptItem =
  | ChatFormulaInferenceTranscriptItem
  | {
      kind: "message";
      source: ChatTranscriptSource;
      text: string;
      workflowId: number;
      presentation?: ChatMessagePresentation;
    }
  | {
      kind: "restore";
      restorePointId: number;
      workflowId: number;
    }
  | {
      kind: "working";
      source: "system";
      text: string;
      workflowId: number;
    };

export type ChatTranscriptEntry = ChatTranscriptItem;

export type ChatMessageTranscriptItem = Extract<ChatTranscriptItem, { kind: "message" }>;

export type ChatWorkingTranscriptItem = Extract<ChatTranscriptItem, { kind: "working" }>;

export type ReadonlySnapshot<T> = { readonly [K in keyof T]: ReadonlySnapshot<T[K]> };

export type ChatModelOption = {
  readonly label: string;
  readonly modelId: MainModelId;
};

export type ChatSessionSnapshot = ReadonlySnapshot<{
  transcript: ChatTranscriptItem[];
  workflowState: ChatWorkflowStateVals;
  actionRunning: boolean;
  canSubmit: boolean;
  canReview: boolean;
  canRestore: boolean;
  pendingEdit?: PendingEdit;
  reviewSheetName?: string;
  restorePoints: { id: number; sheetName: string; acceptedAt: number; editExplanation?: string }[];
  provider: ModelProvider | undefined;
  modelOptions: ChatModelOption[];
  selectedModelId: MainModelId | undefined;
}>;

type WorkflowCancellation = { type: "canceled"; inputToRestore?: string };
type InferenceSelection = {
  type: "formula_inference_selection";
  sheetName: string;
  selectedRanges: readonly string[];
};
export type ChatWorkflowUpdate = void | WorkflowCancellation | InferenceSelection;

// Keep snapshot fields available directly for existing consumers.
export type ChatSessionUpdate = ChatSessionSnapshot &
  (
    | { readonly type: "snapshot"; readonly snapshot: ChatSessionSnapshot }
    | (Readonly<WorkflowCancellation | InferenceSelection> & {
        readonly snapshot: ChatSessionSnapshot;
      })
  );

type ChatAction =
  | { type: "submit_message"; message: string }
  | { type: "infer_formulas_in_selection" }
  | { type: "accept_pending_diff" }
  | { type: "reject_pending_diff" }
  | { type: "restore_to_point"; restorePointId: number };

export class ChatSession {
  private readonly state: ChatSessionState;
  private readonly providerManager: ProviderManager;
  private actionRunning = false;

  constructor(providerManager = new ProviderManager(), excelApi?: ExcelApi) {
    this.providerManager = providerManager;
    this.state = new ChatSessionState(new ExcelManager(excelApi), new LLMManager(providerManager));
    this.resetChat();
  }

  getSessionSnapshot(): ChatSessionSnapshot {
    const pendingReview = this.state.chatState.workflowState === "pending_edit";
    return structuredClone({
      transcript: this.state.chatState.transcript,
      workflowState: this.state.chatState.workflowState,
      actionRunning: this.actionRunning,
      canSubmit: !this.actionRunning && !pendingReview,
      canReview: !this.actionRunning && pendingReview,
      canRestore: !this.actionRunning,
      pendingEdit: this.state.chatState.pendingEdit,
      reviewSheetName: pendingReview ? this.state.chatState.pendingEdit!.diffSheetName : undefined,
      restorePoints: this.state.restoreManager.getRestorePointSummaries(),
      provider: this.providerManager.getProvider()?.provider,
      modelOptions: this.providerManager.getModelOptions().map((option) => ({
        label: option.label,
        modelId: option.config.model,
      })),
      selectedModelId:
        this.providerManager.getProvider() === undefined
          ? undefined
          : this.providerManager.getModel().config.model,
    });
  }

  getProviderStatus(): { provider: ModelProvider; keySuffix: string } | undefined {
    const active = this.providerManager.getProvider();
    if (active !== undefined) {
      return { provider: active.provider, keySuffix: active.keyStore.get().slice(-4) };
    }
  }

  signIn(provider: ModelProvider, apiKey: string): void {
    this.providerManager.signIn(provider, apiKey);
  }

  signOut(): void {
    this.providerManager.signOut();
  }

  resetChat(): void {
    this.state.chatState = {
      transcript: [
        {
          kind: "message",
          source: "system",
          text: "Ask me to analyze the data, update the model, or model a new scenario.",
          workflowId: 0,
        },
      ],
      llmConversationMessages: [],
      workflowState: "answered",
      nextWorkflowId: 1,
    };
    this.state.restoreManager.clearAllRestorePoints();
    this.state.excelManager.resetSheetNumbers();
  }

  setModel(model: MainModelId): void {
    this.providerManager.setModel(model);
  }

  submitMessage(message: string): AsyncIterable<ChatSessionUpdate> {
    return this.startAction({ type: "submit_message", message });
  }

  inferFormulasInSelection(): AsyncIterable<ChatSessionUpdate> {
    const { workflowState } = this.state.chatState;
    if (workflowState !== "answered" && workflowState !== "errored") {
      throw new Error(`Cannot infer formulas while the chat state is ${workflowState}.`);
    }
    return this.startAction({ type: "infer_formulas_in_selection" });
  }

  cancelMessage(): void {
    this.state.llmManager.cancelActiveRequest();
  }

  acceptPendingDiff(): AsyncIterable<ChatSessionUpdate> {
    return this.startAction({ type: "accept_pending_diff" });
  }

  rejectPendingDiff(): AsyncIterable<ChatSessionUpdate> {
    return this.startAction({ type: "reject_pending_diff" });
  }

  restoreToPoint(restorePointId: number): AsyncIterable<ChatSessionUpdate> {
    return this.startAction({ type: "restore_to_point", restorePointId });
  }

  private startAction(action: ChatAction): AsyncIterable<ChatSessionUpdate> {
    if (this.actionRunning) {
      throw new Error("A chat action is already running.");
    }
    this.actionRunning = true;
    return this.runAction(action);
  }

  private async *runAction(action: ChatAction): AsyncGenerator<ChatSessionUpdate> {
    let cancellation: WorkflowCancellation | undefined;
    try {
      for await (const update of this.runWorkflow(action)) {
        if (update && update.type === "canceled") {
          cancellation = update;
        } else if (!cancellation) {
          const snapshot = this.getSessionSnapshot();
          yield { ...snapshot, ...(update || { type: "snapshot" }), snapshot };
        }
      }
    } catch (error) {
      console.debug(error);
      const messages = {
        submit_message:
          "I could not get an assistant response. Check the active worksheet and OpenRouter configuration, then ask again.",
        infer_formulas_in_selection: "I could not infer formulas for the selected cells.",
        accept_pending_diff: "I could not accept the changes.",
        reject_pending_diff: "I could not reject the changes.",
        restore_to_point: "I could not restore the sheet.",
      };
      this.appendErrorMessage(messages[action.type]);
    } finally {
      this.actionRunning = false;
    }
    const snapshot = this.getSessionSnapshot();
    if (cancellation) {
      yield { ...snapshot, ...cancellation, snapshot };
    } else {
      yield { ...snapshot, type: "snapshot", snapshot };
    }
  }

  private async *runWorkflow(action: ChatAction): AsyncGenerator<ChatWorkflowUpdate> {
    yield;
    this.validateAction(action);
    if (action.type === "submit_message") {
      yield* this.runSubmitMessage(action.message);
    } else if (action.type === "infer_formulas_in_selection") {
      yield* runFormulaInferenceWorkflow(this.state, this.state.chatState.nextWorkflowId++);
    } else if (action.type === "accept_pending_diff") {
      yield* runAcceptDiffWorkflow(this.state);
    } else if (action.type === "reject_pending_diff") {
      yield* runRejectDiffWorkflow(this.state);
    } else if (action.type === "restore_to_point") {
      await runRestoreWorkflow(this.state, action.restorePointId);
    }
  }

  private async *runSubmitMessage(message: string): AsyncGenerator<ChatWorkflowUpdate> {
    if (this.state.chatState.workflowState === "awaiting_clarification") {
      yield* runClarificationWorkflow(this.state, message);
    } else if (
      this.state.chatState.workflowState === "answered" ||
      this.state.chatState.workflowState === "errored"
    ) {
      yield* runSubmitMessageWorkflow(this.state, message, this.state.chatState.nextWorkflowId++);
    }
  }

  private validateAction(action: ChatAction): void {
    if (action.type === "submit_message") {
      if (
        this.state.chatState.workflowState !== "answered" &&
        this.state.chatState.workflowState !== "errored" &&
        this.state.chatState.workflowState !== "awaiting_clarification"
      ) {
        throw new Error(
          `Cannot submit a chat message while the chat state is ${this.state.chatState.workflowState}.`
        );
      }
    } else if (action.type === "accept_pending_diff" || action.type === "reject_pending_diff") {
      if (this.state.chatState.workflowState !== "pending_edit") {
        throw new Error("Cannot decide changes unless the latest turn is pending_edit.");
      }
    }
  }

  private appendErrorMessage(message: string): void {
    if (this.state.chatState.pendingEdit) {
      this.state.chatState.transcript = this.state.chatState.transcript.filter(
        (entry) =>
          entry.workflowId !== this.state.chatState.pendingEdit!.workflowId ||
          entry.kind !== "working"
      );
    } else {
      this.state.chatState.transcript = this.state.chatState.transcript.filter(
        (entry) => entry.kind !== "working"
      );
    }
    this.state.chatState.workflowState = "errored";
    appendMessage(this.state.chatState.transcript, "system", message, 0);
  }
}
