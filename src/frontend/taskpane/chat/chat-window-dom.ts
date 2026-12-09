/* global document, HTMLElement, performance */

import type {
  ChatFormulaInferenceTranscriptItem,
  ChatMessagePresentation,
  ChatMessageTranscriptItem,
  ChatSessionSnapshot,
  ChatTranscriptEntry,
  ReadonlySnapshot,
} from "../../../backend/chat-session/chat-session";
import { ChatRestoreDivider } from "./chat-restore-divider";
import type { ChatPage } from "./chat-page";
import { renderMarkdown } from "../utils";

export function renderChatTranscript(
  mount: HTMLElement,
  snapshot: Pick<ChatSessionSnapshot, "transcript" | "canRestore" | "restorePoints">,
  page: ChatPage,
  inferenceRunning: boolean
): void {
  const messages = mount.querySelector<HTMLElement>("#chat-messages")!;
  const restorePointsById = new Map(
    snapshot.restorePoints.map((point, index) => [
      point.id,
      { point, count: snapshot.restorePoints.length - index },
    ])
  );

  messages.innerHTML = "";
  const inferenceProgress = messages.ownerDocument.createDocumentFragment();
  snapshot.transcript.forEach((entry) => {
    if (entry.kind === "restore") {
      const { point, count } = restorePointsById.get(entry.restorePointId)!;
      const dividerMount = messages.ownerDocument.createElement("div");
      new ChatRestoreDivider(dividerMount, point, count, !snapshot.canRestore, page);
      messages.appendChild(dividerMount);
    } else if (entry.kind === "message") {
      messages.appendChild(createChatMessage(entry));
    } else if (entry.kind === "formula_inference") {
      messages.appendChild(createFormulaInferenceMessage(entry));
    } else if (entry.kind === "working") {
      const parent = inferenceRunning ? inferenceProgress : messages;
      parent.appendChild(createWorkingMessage(entry, inferenceRunning));
    }
  });
  messages.appendChild(inferenceProgress);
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
    scope.textContent = "";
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
      if (entry.text === "No formulas were inferred for the selected cells.") {
        const glyph = document.createElement("span");
        body.className = "chat-working inference done";
        glyph.className = "fx-glyph";
        glyph.setAttribute("aria-hidden", "true");
        glyph.textContent = "fx";
        body.append(glyph, entry.text);
      } else {
        body.innerHTML = renderMarkdown(entry.text);
      }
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
  const summary = document.createElement("p");
  const confidence = document.createElement("div");
  const confidenceLabel = document.createElement("strong");
  const bars = document.createElement("span");
  const confidenceValue = document.createElement("span");

  message.className = "chat-message system chat-formula-inference";
  label.className = "chat-message-source";
  label.textContent = "Assistant";
  body.className = "chat-message-text";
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
  body.append(summary, confidence);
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

// Must match the `chat-working-pulse` animation duration on `.chat-working-indicator` in chat-page.css.
const workingPulseDurationMs = 1000;

function createWorkingMessage(
  entry: ReadonlySnapshot<Extract<ChatTranscriptEntry, { kind: "working" }>>,
  inferenceRunning: boolean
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
  if (inferenceRunning) {
    body.classList.add("inference");
    const glyph = document.createElement("span");
    glyph.className = "fx-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "fx";
    body.prepend(glyph);
  }
  indicator.className = "chat-working-indicator";
  indicator.setAttribute("aria-hidden", "true");
  // The transcript is rebuilt on every streamed update, so this dot is a new element each time.
  // Start its pulse at the shared clock's phase so a rebuilt dot continues where the old one was.
  indicator.style.animationDelay = `-${performance.now() % workingPulseDurationMs}ms`;
  body.prepend(indicator);
  message.appendChild(label);
  message.appendChild(body);
  return message;
}
