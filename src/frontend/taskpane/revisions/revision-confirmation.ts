/* global HTMLElement, HTMLButtonElement, HTMLTemplateElement, HTMLTimeElement, KeyboardEvent */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { formatRevisionTime, renderMarkdown } from "../utils";
import html from "./revision-confirmation.html?raw";

type RevisionConfirmationEvent = "open" | "close";

export class RevisionConfirmation implements Component<RevisionConfirmationEvent> {
  private readonly title: HTMLElement;
  private readonly affectedEdits: HTMLElement;
  private readonly affectedEditTemplate: HTMLTemplateElement;

  constructor(
    private readonly mount: HTMLElement,
    private readonly trigger: HTMLButtonElement,
    private readonly points: ChatSessionSnapshot["restorePoints"],
    private readonly index: number,
    app: TaskpaneApp,
    onRestoreComplete: () => void
  ) {
    const point = points[index];
    mount.classList.add("revision-confirmation");
    mount.hidden = true;
    mount.innerHTML = html;
    mount.id = `revision-confirmation-${point.id}`;
    this.title = mount.querySelector<HTMLElement>("h2")!;
    this.title.id = `${mount.id}-title`;
    mount.setAttribute("aria-labelledby", this.title.id);
    this.affectedEdits = mount.querySelector<HTMLElement>(".revision-affected-edits")!;
    this.affectedEdits.hidden = index === 0;
    this.affectedEditTemplate = mount.querySelector<HTMLTemplateElement>(
      ".revision-affected-edit-template"
    )!;

    const worksheetEffect = mount.querySelector<HTMLElement>(".revision-worksheet-effect")!;
    worksheetEffect.textContent = `“${point.sheetName}” goes back to how it was before ${formatRevisionTime.format(point.acceptedAt)}.`;
    const chatEffect = mount.querySelector<HTMLElement>(".revision-chat-effect")!;
    chatEffect.textContent =
      index === 0
        ? "Chat and revision history return to the saved checkpoint."
        : "Chat returns to the saved checkpoint, and these entries are removed from revision history.";

    trigger.setAttribute("aria-controls", mount.id);
    trigger.onclick = () => this.updateUIState("open");
    mount.querySelector<HTMLButtonElement>(".revision-cancel")!.onclick = () =>
      this.updateUIState("close");
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !mount.hidden) {
        event.preventDefault();
        this.updateUIState("close");
      }
    };
    trigger.onkeydown = closeOnEscape;
    mount.onkeydown = closeOnEscape;

    mount.querySelector<HTMLButtonElement>(".revision-confirm")!.onclick = async () => {
      for await (const snapshot of app.backend.chatSession.restoreToPoint(point.id)) {
        app.contentState.chatSnapshot.set(snapshot);
      }
      onRestoreComplete();
    };
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: RevisionConfirmationEvent): void {
    if (event === "open") {
      if (this.index > 0) {
        this.affectedEdits.replaceChildren();
        for (const affected of this.points.slice(0, this.index + 1)) {
          const edit = this.affectedEditTemplate.content.firstElementChild!.cloneNode(
            true
          ) as HTMLElement;
          const editTime = edit.querySelector<HTMLTimeElement>("time")!;
          editTime.dateTime = new Date(affected.acceptedAt).toISOString();
          editTime.textContent = formatRevisionTime.format(affected.acceptedAt);
          edit.querySelector<HTMLElement>(".revision-edit-explanation")!.innerHTML = renderMarkdown(
            affected.editExplanation ?? "Accepted worksheet edit"
          );
          this.affectedEdits.append(edit);
        }
      }
      this.mount.hidden = false;
      this.trigger.setAttribute("aria-expanded", "true");
      this.title.focus();
    } else if (event === "close") {
      this.mount.hidden = true;
      this.trigger.setAttribute("aria-expanded", "false");
      this.trigger.focus();
    }
  }
}
