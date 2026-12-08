import type { ChatWorkflowUpdate } from "../chat-session";
import type { ChatSessionState } from "../chat-session-state";
import { formatFormulaInferenceRegionResult } from "../llm/formula-inference";
import {
  appendFormulaInferencePlan,
  appendMessage,
  appendWorkingTranscriptItem,
  removeWorkingTranscriptItem,
} from "../transcript-helpers";

export async function* runFormulaInferenceWorkflow(
  state: ChatSessionState,
  workflowId: number
): AsyncGenerator<ChatWorkflowUpdate> {
  const { sheet, selectedRanges } = await state.excelManager.readSheetWithSelection();
  const { transcript } = state.chatState;
  state.restoreManager.createPotentialRestorePoint(workflowId, state.chatState, sheet);
  appendWorkingTranscriptItem(
    transcript,
    "Inferring formulas in the selected cells...",
    workflowId
  );
  try {
    yield {
      type: "formula_inference_selection",
      sheetName: sheet.name,
      selectedRanges: [...selectedRanges],
    };
    for await (const event of state.llmManager.runFormulaInference(sheet, selectedRanges)) {
      if (event.type === "detection_complete") {
        appendFormulaInferencePlan(transcript, event.plan, workflowId);
      } else if (event.type === "region_complete") {
        appendMessage(
          transcript,
          "system",
          formatFormulaInferenceRegionResult(event.region, event.cellEditCount),
          workflowId
        );
      } else if (event.type === "complete") {
        removeWorkingTranscriptItem(transcript, workflowId);
        if (event.cellEdits.length > 0) {
          const diff = await state.excelManager.createNextDiffSheet(sheet, event.cellEdits);
          state.chatState.pendingEdit = {
            sourceSheetName: sheet.name,
            diffSheetName: diff.sheetName,
            workflowId,
            userRequest: "Infer formulas in the selected cells",
          };
          state.chatState.workflowState = "pending_edit";
          appendMessage(
            transcript,
            "system",
            "Please review the highlighted inferred formulas.",
            workflowId
          );
        } else {
          state.chatState.workflowState = "answered";
          appendMessage(
            transcript,
            "system",
            "No formulas were inferred for the selected cells.",
            workflowId
          );
        }
      }
      yield;
    }
  } finally {
    removeWorkingTranscriptItem(transcript, workflowId);
    if (state.chatState.pendingEdit?.workflowId !== workflowId) {
      state.restoreManager.discardPotentialRestorePoint(workflowId);
    }
  }
}
