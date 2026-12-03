/* global document, HTMLElement */

import DOMPurify from "dompurify";
import { marked } from "marked";
import type {
  ChatFormulaInferenceTranscriptItem,
  ChatMessagePresentation,
  ChatMessageTranscriptItem,
  ChatSessionSnapshot,
  ChatTranscriptEntry,
  ReadonlySnapshot,
} from "../../../backend/chat-session/chat-session";
import { formatRevisionTime } from "../revision-time";

type RestoreHandler = { onRestore: (restorePointId: number) => void | Promise<void> };

export function renderChatTranscript(
  mount: HTMLElement,
  snapshot: Pick<ChatSessionSnapshot, "transcript" | "canRestore" | "restorePoints">,
  handlers: RestoreHandler
): void {
  const messages = mount.querySelector<HTMLElement>("#chat-messages")!;
  const restorePointsById = new Map(snapshot.restorePoints.map((point) => [point.id, point]));

  messages.innerHTML = "";
  snapshot.transcript.forEach((entry) => {
    if (entry.kind === "restore") {
      messages.appendChild(
        createRestoreDivider(
          restorePointsById.get(entry.restorePointId)!,
          !snapshot.canRestore,
          handlers
        )
      );
    } else if (entry.kind === "message") {
      messages.appendChild(createChatMessage(entry));
    } else if (entry.kind === "formula_inference") {
      messages.appendChild(createFormulaInferenceMessage(entry));
    } else if (entry.kind === "working") {
      messages.appendChild(createWorkingMessage(entry));
    }
  });
  messages.scrollTop = messages.scrollHeight;
}

export function updateReviewWarning(mount: HTMLElement, diffSheetName: string | undefined): void {
  const scopeStrip = mount.querySelector<HTMLElement>(".provider-link-details")!;
  const scope = scopeStrip.querySelector<HTMLElement>(".chat-scope")!;
  scopeStrip.classList.toggle("review-pending", diffSheetName !== undefined);
  if (diffSheetName !== undefined) {
    const sheetName = document.createElement("span");
    sheetName.className = "chat-sheet-name";
    sheetName.textContent = diffSheetName;
    scope.replaceChildren("Changes staged on ", sheetName, " — original untouched");
  } else {
    scope.textContent = "Active worksheet";
  }
}

function createChatMessage(entry: ReadonlySnapshot<ChatMessageTranscriptItem>): HTMLElement {
  let message: HTMLElement;

  if (entry.presentation === undefined) {
    message = document.createElement("div");
    const body = document.createElement("div");

    message.className = `chat-message ${entry.source}`;
    body.className = "chat-message-text";
    if (entry.source === "human") {
      body.textContent = entry.text;
    } else if (entry.source === "system") {
      const label = document.createElement("div");
      label.className = "chat-message-source";
      label.textContent = "Assistant";
      message.appendChild(label);
      body.innerHTML = DOMPurify.sanitize(marked.parse(entry.text, { async: false }), {
        USE_PROFILES: { html: true },
      });
    }
    message.appendChild(body);
  } else if (entry.presentation.kind === "edit_decision") {
    message = createEditDecisionMessage(entry.presentation);
  }
  return message;
}

function createFormulaInferenceMessage(
  entry: ReadonlySnapshot<ChatFormulaInferenceTranscriptItem>
): HTMLElement {
  const message = document.createElement("div");
  const label = document.createElement("div");
  const body = document.createElement("div");
  const decision = document.createElement("p");
  const decisionLabel = document.createElement("strong");
  const summary = document.createElement("p");
  const confidence = document.createElement("div");
  const confidenceLabel = document.createElement("strong");
  const bars = document.createElement("span");
  const confidenceValue = document.createElement("span");

  message.className = "chat-message system chat-formula-inference";
  label.className = "chat-message-source";
  label.textContent = "Assistant";
  body.className = "chat-message-text";
  decisionLabel.textContent = "Formula inference: ";
  decision.append(decisionLabel, entry.plan.shouldInferFormulas ? "Required" : "Not required");
  summary.textContent = entry.plan.summary;
  confidence.className = "chat-confidence";
  confidenceLabel.textContent = "Confidence";
  bars.className = "chat-confidence-bars";
  bars.setAttribute("aria-hidden", "true");
  const filledBars = { low: 1, medium: 2, high: 3 }[entry.plan.confidence];
  for (let index = 0; index < 3; index++) {
    const bar = document.createElement("span");
    bar.className = "chat-confidence-bar";
    bar.classList.toggle("filled", index < filledBars);
    bars.appendChild(bar);
  }
  confidenceValue.className = "chat-confidence-value";
  confidenceValue.textContent = entry.plan.confidence;
  confidence.append(confidenceLabel, bars, confidenceValue);
  body.append(decision, summary, confidence);
  message.append(label, body);

  if (entry.plan.regions.length > 0) {
    const title = document.createElement("h3");
    const cards = document.createElement("div");
    title.className = "chat-inference-title";
    title.textContent = "Inference plan";
    cards.className = "chat-inference-cards";
    entry.plan.regions.forEach((region) => {
      const card = document.createElement("div");
      const heading = document.createElement("div");
      const range = document.createElement("code");
      const structure = document.createElement("span");
      const relationship = document.createElement("p");
      const references = document.createElement("div");
      card.className = "chat-inference-card";
      heading.className = "chat-inference-card-heading";
      range.textContent = region.targetRange;
      structure.textContent = region.structure;
      relationship.textContent = region.relationship;
      references.className = "chat-inference-references";
      references.textContent = `sources ${region.sourceRanges.join(", ")} · evidence ${region.evidenceCells.join(", ")}`;
      heading.append(range, structure);
      card.append(heading, relationship, references);
      cards.appendChild(card);
    });
    message.append(title, cards);
  }
  return message;
}

function createEditDecisionMessage(
  presentation: ReadonlySnapshot<ChatMessagePresentation>
): HTMLElement {
  const message = document.createElement("div");
  const indicator = document.createElement("span");
  const body = document.createElement("span");
  const sheetName = document.createElement("span");

  message.className = `chat-edit-decision ${presentation.decision}`;
  indicator.className = "chat-decision-indicator";
  indicator.setAttribute("aria-hidden", "true");
  sheetName.className = "chat-sheet-name";
  sheetName.textContent = presentation.sourceSheetName;
  if (presentation.decision === "accepted") {
    indicator.textContent = "✓";
    body.append("Changes applied to ", sheetName, " · diff sheet removed");
  } else if (presentation.decision === "rejected") {
    indicator.textContent = "✕";
    body.append("Changes rejected · ", sheetName, " unchanged");
  }
  message.append(indicator, body);
  return message;
}

function createWorkingMessage(
  entry: ReadonlySnapshot<Extract<ChatTranscriptEntry, { kind: "working" }>>
): HTMLElement {
  const message = document.createElement("div");
  const label = document.createElement("div");
  const body = document.createElement("div");
  const indicator = document.createElement("span");

  message.className = `chat-message ${entry.source}`;
  label.className = "chat-message-source";
  label.textContent = "Assistant";
  body.className = "chat-working";
  body.textContent = entry.text;
  body.setAttribute("role", "status");
  indicator.className = "chat-working-indicator";
  indicator.setAttribute("aria-hidden", "true");
  body.prepend(indicator);
  message.appendChild(label);
  message.appendChild(body);
  return message;
}

function createRestoreDivider(
  point: ChatSessionSnapshot["restorePoints"][number],
  disabled: boolean,
  handlers: RestoreHandler
): HTMLElement {
  const divider = document.createElement("div");
  const line = document.createElement("div");
  const caption = document.createElement("span");
  const restoreButton = document.createElement("button");

  divider.className = "chat-restore-divider";
  line.className = "chat-restore-line";
  caption.className = "chat-restore-caption";
  caption.textContent = `Edit · ${formatRevisionTime.format(point.acceptedAt)}`;
  restoreButton.className = "btn btn-secondary btn-compact chat-message-restore";
  restoreButton.type = "button";
  restoreButton.disabled = disabled;
  restoreButton.textContent = "Undo";
  restoreButton.title = "Restore to before this edit";
  restoreButton.onclick = () => {
    return handlers.onRestore(point.id);
  };
  divider.appendChild(line);
  divider.appendChild(caption);
  divider.appendChild(restoreButton);
  return divider;
}
