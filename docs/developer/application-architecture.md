# Application Architecture

The Excel task pane uses [UI Component Architecture](../../src/ui-component-library/ui-component-architecture.md). The [UI spec mapping guide](../../src/ui-component-library/ui-component-architecture-ui-spec-mapping.md) explains how to implement ai-coding-toolkit UI specs with the component library.

## Module Responsibilities

- `src/frontend/taskpane/taskpane.ts` initializes the task pane after Office is ready. Its `app.ts` registers eight retained pages with the page manager, exposes one shared chat session, and holds the current provider identity and chat session snapshot in two content-state variables. `createTaskpaneApp()` assigns the exported live `app` binding once before `initialize()` constructs components. Components import this binding and use `app.xxx` directly; importers cannot reassign it.
- The auth pages navigate directly between Welcome, provider selection, OpenAI key entry, Anthropic key entry, OpenRouter authorization, and OpenRouter key entry. Sign-in and sign-out publish the backend’s provider identity and chat snapshot. The signed-in account menu subscribes to the provider identity.
- `src/frontend/taskpane/chat` owns the transcript, review controls, and multiline composer. Chat and Revisions have separate retained headers, tab strips, and account menus. Conversation handlers publish each yielded snapshot, starting with the busy state. Synchronous listeners render the transcript, review status, model selection, and input availability. Drafts and sizing remain local to the input.
- The Revisions page displays the current state followed by accepted restore points across the session, newest first. Each history row uses its own checkpoint ID and acceptance timestamp. Restoring publishes the full action stream before returning to Chat.
- The backend opens the Office dialog at `src/frontend/auth-dialog/` and exchanges the OpenRouter authorization code for a key.
- `src/backend/chat-session/chat-session.ts` is the taskpane's entry point for backend commands and types. It owns conversation actions and exposes sign-in, sign-out, and provider-status methods. It owns a `ProviderManager` for the key stores in `src/backend/chat-session/auth`, model selection, formula inference models, and request endpoints. Anthropic sign-in stores a credential locally and exposes its suffix. An Anthropic session uses native Claude model choices and the Messages endpoint. Sign-out removes the active credential while retaining chat history and model selection.
- `chat-session.ts` also defines the deeply read-only display contract, including the transcript, workflow and execution status, action availability, review details, restore summaries, and model choices. `getSessionSnapshot()` returns detached values without credentials, LLM history, or worksheet checkpoints. Internal workflow generators yield progress signals, and the session turns each signal into a snapshot.
- `ChatSessionState` holds the session managers and restorable `ChatState`: transcript, LLM history, workflow state, pending edit, and the next workflow ID.
- `src/backend/chat-session/workflows/` implements domain transitions and response processing. `src/backend/chat-session/transcript-helpers.ts` contains the transcript mutation helpers. Transcript rendering belongs to the taskpane.
- `LLMManager` handles model operations through `InferenceClient`, which owns HTTP and streaming. Both use the shared `ProviderManager` for provider settings. The client translates native Anthropic messages and retains tool-continuation metadata on the function call carried by conversation history. The other `llm/` helpers format worksheet context and formula-inference results.
- `ExcelManager` owns worksheet reads, writes, diff/scenario creation, and generated sheet counters. `RestoreManager` owns potential and accepted restore checkpoints.

## Workflow State Transitions

New requests start from `answered` or `errored`. Submit and clarification workflows share `processModelResponse()` to choose the next state. The session tracks transient `actionRunning` status separately from restorable workflow state. Snapshots disable submission, review, and Restore while an action runs, including acceptance analysis and formula inference. On completion or handled failure, the final snapshot restores action availability.

`ChatInput` owns the composer and review footer, switches between them using snapshot availability, and handles Accept and Reject. `renderChatTranscript()` receives Restore availability separately and never mutates transcript entries. The review warning derives from pending workflow state independently of execution status: starting an action retains the warning while the edit is pending, and leaving pending review clears it even if failure cleanup retains pending-edit data. Review buttons and execution status are not part of transcript history or restore checkpoints.

| Outcome or action               | Next state               | Effect                                                                                                      |
| ------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Model asks for clarification    | `awaiting_clarification` | The next submission answers the question within the same workflow; another clarification is possible.       |
| Model answers without edits     | `answered`               | Append the response without changing the worksheet.                                                         |
| Model proposes an in-place edit | `pending_edit`           | Create and activate a `Diff N` sheet; leave the source unchanged until review.                              |
| Accept a regular diff           | `answered`               | Write the diff back to the source, delete the diff, save a restore checkpoint, and request impact analysis. |
| Reject a regular diff           | `answered`               | Delete the diff without changing the source or saving a restore checkpoint.                                 |
| Model requests a scenario       | `answered`               | Create `Scenario N`, apply edits and a comparison, and append analysis; no Accept/Reject step.              |
| Action fails                    | `errored`                | Show an error; this does not imply workbook changes have been rolled back.                                  |

`ChatSession.inferFormulasInSelection()` starts a standalone action from `answered` or `errored`. ExcelManager captures the selected areas and their owning worksheet in one read using ExcelApi 1.9. The stream yields the standard busy snapshot first, then reports the worksheet name and selected ranges before detection starts. Detection and generation use the entire used range as context and may propose edits only within the selection. Validated edits are previewed on a diff sheet in `pending_edit`. Standard Accept writes the reviewed diff back to the source and analyzes the result. Reject discards the diff. An empty result returns to `answered`. Each selection can be processed again.

## Restore Semantics

- Before formula inference or a main query, capture a potential checkpoint containing the current chat state and one worksheet snapshot. Accepting its diff promotes it to a usable restore point; rejection, an answer without edits, or scenario completion discards the potential checkpoint.
- Restore deletes any current pending diff, writes the selected worksheet snapshot back, and replaces chat state with the saved snapshot, including transcript, LLM history, and next workflow ID.
- The selected restore point and all newer points are removed; older points remain. All potential checkpoints are cleared.
- Restore is not a whole-workbook rollback: it does not revert other worksheets or delete scenario sheets. Excel's generated sheet counters are not restored.
- Checkpoints exist only in memory. Clearing chat removes them without changing workbook contents; reloading the task pane also loses them.
