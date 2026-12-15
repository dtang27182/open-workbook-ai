# Implementation Specification

This specification describes implementation behaviors covered by unit tests. These behaviors support user-visible features, but are tested below the live integration boundary because they depend on specific internal workflow choices.

Formula inference is an explicit selection-scoped ChatSession action. Chat submissions never start inference.

Task-pane tests use the registered pages and the real chat session with an Excel test double. The regression journey covers OpenRouter authorization failure and key entry, chat submission and review, restoration, and sign-out followed by OpenAI sign-in with the same draft.

The task-pane app is initialized once per module graph before pages are constructed. A second creation fails without replacing the existing app. Components use the imported live `app` binding directly. Test panes have isolated module graphs: concurrent actions, snapshot publication, and subsequently constructed undo components must remain attached to their own app, workbook, and conversation.

## Behavior 1: Model Proposed Updates Are Reflected In The Generated Diff Sheet

When the model returns proposed cell edits, the assistant should create a reviewable diff sheet before applying those edits to the original sheet.

The diff sheet should show the updated sheet contents, keep the original sheet unchanged, activate the diff sheet, and highlight the changed cells.

## Behavior 2: Multiline Chat Input Preserves Drafts And Submission Semantics

`ChatInput` owns the form and supports multiline drafts. Send and plain Enter submit the complete text once, preserving internal newlines. Shift+Enter, modified Enter shortcuts, and Enter during IME composition do not submit. Disabling the component disables both typing and Send while preserving the draft; clearing the draft leaves the same form in place.

The chat page owns the separate Clear button. It resets the conversation without submitting or deleting an unsent draft, and it retains the input component. Submission captures the message before clearing the draft. Send requires a nonblank draft and an available session. The textarea stays disabled while an action runs or edits await review.

The input grows and shrinks with content up to the height limit of half the chat panel’s height. Width changes recalculate wrapping. These layout behaviors require browser verification because jsdom does not calculate text layout.

## Behavior 3: Review Footer Preserves Existing Edit And Restore Actions

While a regular or formula inference diff awaits review, one Accept/Reject footer replaces the visible composer. The same input and form remain mounted, preserving their draft and model selection. Review buttons are constructed once outside the transcript and input form and reused across transcript updates, successive reviews, Clear, and Restore; their callbacks retain their existing meaning. Their container visibility controls availability; the buttons are not individually disabled. No transcript entry represents the buttons. Clear chat remains available.

The workflow state determines review availability: only `pending_edit` shows review; `answered`, `awaiting_clarification`, and `errored` enable input after processing. The warning identifies the actual pending diff sheet as soon as the workflow enters the pending state. At action start, the footer disappears and the composer returns with the textarea disabled. Accept shows Stop and Reject shows disabled Send. The warning remains until the workflow leaves pending review. Successful decisions, errors, Clear, and Restore update the warning at their state transitions; its visibility is derived independently from action availability. Transcript updates cannot show the review footer or re-enable the input or Restore controls during processing, including acceptance analysis and formula inference. Send, Enter, and form submission cannot submit while input is disabled. An error with retained pending-edit data does not leave stale review controls or a success confirmation.

Accepted and rejected decisions show distinct confirmation strips only after the corresponding worksheet operations succeed. Acceptance preserves the existing analysis request and restore control at its saved transcript boundary. Formula inference uses the standard Accept workflow. Edits made on the diff sheet during review are included when it is written back to the source. Rejection deletes the preview and discards its checkpoint. Both decisions complete the standalone workflow. Restore removes the same later conversation and pending diff as before.

## Behavior 4: Formula Inference Uses Structured Transcript Content

The composer’s Infer button runs inference on the current Excel selection independently of the draft. It is enabled when the session is idle in `answered` or `errored`. During inference, the draft, Infer and Send are disabled, and Send stays visible. The Assistant working row has a green fx glyph and follows incoming plan and region messages. Edits open the existing review footer. An empty result or failure returns the user to the composer with their draft available for editing.

The inference stream yields the standard busy snapshot, then reports the worksheet name and all selected areas before detection starts. Detection receives those areas and the whole used range. Each target must fit inside one selected area. Each generated edit must fall inside its assigned target. Formula references may span unselected cells. Repeating the action reads the current selection again.

Each detection result produces one structured inference entry. Its summary, confidence, and region data render directly as an assistant bubble and sibling cards, without an additional Markdown copy. Low, medium, and high confidence fill one, two, and three bars respectively, accompanied by a readable label. Empty region lists render no cards. All provided ranges, relationships, structures, sources, and evidence remain visible and HTML-like text is escaped.

Ordinary assistant Markdown retains sanitization and is not interpreted as an inference result or a completed decision based on its wording. Human messages preserve literal text and newlines without a visible role label. Structured inference data and decision presentation annotations stay out of model conversation history and follow the existing transcript snapshot/restore behavior.

## Behavior 5: Model Selection Applies To Subsequent Main Requests

The native model select sits below the textarea alongside Send. OpenRouter authentication shows GPT-6.2 Sol, GPT-6.2 Astra, Claude Sonnet 5.5, and Claude Opus 5.5. OpenAI authentication shows GPT-6.2 Sol and GPT-6.2 Astra. It remains operable while a request runs and is hidden with the composer while a diff awaits review. Clear chat and Restore retain the selection. Sign-out/sign-in preserves the selected model when the new provider offers it, otherwise using the new provider’s default. OpenAI and OpenRouter default to GPT-6.2 Sol. Anthropic defaults to Claude Sonnet 5.5 and also offers Claude Opus 5.5. Signed-out sessions have no selected model.

Main query, clarification response, scenario comparison, and post-acceptance analysis requests use the latest selected model, provider settings, and medium reasoning effort. An already dispatched request keeps its original configuration. Formula detection and inference use separate provider-specific configurations and remain independent of the main-model selector.

When a model asks for clarification, the continuation includes the function call and matching function output without replaying reasoning items to the Responses API. Anthropic continuations replay the ordered assistant blocks, including signed thinking blocks, followed by the matching user tool result. A pending clarification is not guaranteed to continue after switching providers.

## Behavior 6: Signed-In Account Menu Preserves Sign-Out And Chat Retention

The signed-in task pane shows an accessible Menu trigger targeting a native `popover="auto"`, with a Help & documentation disclosure and divider above the noninteractive provider/key-suffix caption and a single native Sign out button beneath it. The browser owns opening, toggling, outside-click dismissal, Escape, focus navigation, and the trigger's implicit expanded state. Sign out uses `autofocus`; it remains in the native Tab order. The popup is an account group rather than an ARIA menu requiring custom arrow-key navigation. Tab/focus changes and pane blur follow native browser behavior; no custom menu navigation handlers or open-state field are maintained.

On Chat and Revisions, Help & documentation expands in place using a native disclosure. Its chevron points right when collapsed and down when expanded. “Report a bug” links to the repository’s GitHub Issues and “Questions and discussion” links to its GitHub Discussions. Each action shows its destination on a smaller second line. Both links use `target="_blank"` and `rel="noopener"` and close the popover through `AccountMenu.updateUIState()` while allowing native navigation. Reopening the popover starts with Help collapsed.

Sign out calls `hidePopover()` before clearing the active provider's key from memory/storage, clearing the caption, and showing the retained Welcome page. OpenRouter sign-out also retains its existing legacy-key cleanup. Only the active top-level view is attached; the signed-in view and popover are detached while signed out. Reentry preserves the same chat and draft, and updates the model selector for the authenticated provider. Opening and dismissing the overlay do not replace chat DOM or change its layout. Native popover interactions, expanded accessibility state, geometry, and visible focus indicators require browser verification at 300px and 500px widths because jsdom does not implement the Popover API.

## Behavior 7: Provider Navigation And OpenAI Key Configuration Preserve Credential Boundaries

The page manager retains Welcome, the provider picker, the provider setup pages, and chat. It attaches the active page’s existing mount. Welcome’s Get started action opens the picker. The picker shows OpenRouter, OpenAI and Anthropic; all three choices navigate locally. Choosing OpenRouter does not start authorization until its auth page's Sign in action is used. OpenRouter status updates retain the existing authorization presentation and request path.

Across browsers, the task pane requests the authorization result through the open Office dialog until the callback replies, exchanges the returned code once, and closes the dialog. The callback replies to the requesting window even when its opener points to itself.

OpenRouter's Back button returns to the retained picker and resets its authorization presentation. The button is disabled while authorization is in progress and reenabled on failure.

Taskpane construction throws an explicit error when two or more providers have saved keys, naming the conflicting providers and preserving their credentials.

OpenAI entry starts masked. Show/Hide toggles the native input type without changing its value. Back discards the unsaved key and resets masking, and reentry reuses the same empty input. Save requires a nonempty key after trimming, persists it through OpenAIKeyStore without a network request, clears the entry, and shows the retained chat shell without availability notices or disabled controls. Reload restores the configured provider and masked last-four-character caption. OpenAI sign-out closes the popover and clears its store's memory and localStorage record without clearing OpenRouter credentials. The inference client reads the OpenAI store only for direct OpenAI requests and sends those requests to the OpenAI Responses endpoint with native model IDs.

Anthropic entry uses the same key page as OpenAI with Anthropic copy and IDs. It starts masked, Show/Hide toggles the native input type without changing its value, and Back returns to the same picker, discarding the unsaved key and resetting masking. Save persists the trimmed key through AnthropicKeyStore and opens Chat. Reload restores the account caption with the last four characters. The snapshot exposes native Claude models. Chat and formula inference use the Messages API. Streams yield cumulative visible text and require a completed answer or tool call before advancing. Refused, truncated, and prematurely closed responses surface errors. Switching providers clears the previous credential, and signing out removes the Anthropic key from memory and localStorage.

The page manager switches between the retained OpenRouter method selection and key-entry pages. Returning to method selection clears an unsaved key. Like OpenAI, the Save key button stays enabled while the form blocks empty or whitespace-only submissions; the save handler trims the key. Saving a nonempty key stores it in the existing OpenRouter key store without a verification request, enters the retained chat view, and shows the key suffix in the account menu. Both pasted keys and keys from the OpenRouter sign-in window update the provider and chat content state before opening chat. Sign-out clears either key and returns to Welcome.

## Behavior 8: ChatSession Exposes Detached Display Snapshots

ChatSession runs conversation workflows without DOM access. Its asynchronous action methods expose AsyncIterable snapshots at action start, during streaming/progress, and after completion or handled failure. Snapshots contain the full transcript, workflow status, transient execution status, action availability, review details, restore-point summaries, provider, and model choices. They omit credentials, LLM history, and worksheet checkpoint contents. Later actions and consumer mutations cannot change previously emitted snapshots or session-owned state, respectively.

Taskpane retains provider status for UI navigation and account display. ChatSession owns a ProviderManager for all three key stores, the signed-in provider, model selection and options, preprocessing model settings, and request endpoints. Taskpane calls ChatSession.signIn()/signOut(), reads the account caption through ChatSession.getProviderStatus(), and updates its UI provider status after the command succeeds. LLMManager and InferenceClient use the session's ProviderManager. Sign-out removes the active credential while preserving conversation state and model-selection continuity. Clear and Restore retain model selection. Chat actions publish snapshots to content state. The chat page and its retained input subscribe to those snapshots and manage drafts, focus, and layout locally.

Canceling a model request yields one final cancellation event after the chat is ready for another action. Main and clarification cancellations restore the preceding conversation and return the submitted text. Canceling a scenario comparison preserves the scenario sheet. Canceling analysis after Accept preserves the accepted worksheet changes and restore point. The final transcript contains no partial output from the canceled request.

The composer replaces Send with Stop while a submit or Accept runs. Stop sends one cancel signal and shows a disabled “Stopping…” button until the original action settles. A canceled main query or clarification reply restores the exact draft, focuses the visible textarea, and shows “Stopped query.” A canceled scenario comparison displays the transcript message from the backend. A canceled Accept shows “Stopped the summary. Your changes were kept.” Editing the draft or submitting clears the composer notice. Actions that finish normally after Stop show their ordinary result.

## Revision history

Chat and Revisions each have a retained page and account menu. Native buttons switch pages and use the browser’s default keyboard behavior. The badge shows the number of session restore points. At zero, the Revisions page explains that accepting a worksheet edit in Chat creates a restore point. The timeline shows one row per restore point, newest first, with the time the diff was accepted and its model-provided edit explanation. An edit without an explanation displays “Accepted worksheet edit”. A restore disables the controls when the first busy snapshot arrives, publishes the restored conversation, and returns to Chat with the draft intact. Clearing chat empties the timeline.

The Chat divider shows the checkpoint's acceptance time. Undo previews the selected edit and all newer edits. Both tabs show the inclusive count for multiple edits. Revisions marks each affected row. Chat groups everything after the selected divider into one highlighted block. Each revision row and Chat divider owns its inline confirmation. Each page tracks its open child item in local component state. Opening another item calls the parent page’s updateUIState event, which closes the previous item through that child’s updateUIState event before recording the new item. Cancel or Escape clears the highlight and returns focus to the trigger. Confirming restores the selected checkpoint and leaves the user in Chat.
