/* global HTMLElement, HTMLButtonElement */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { formatRevisionTime } from "../utils";
import html from "./revision-confirmation.html?raw";

export type ConfirmationEvent = "open" | "close" | "cancel";

export class RevisionConfirmation implements Component<ConfirmationEvent> {
  private readonly title: HTMLElement;
  private clearHighlight?: () => void;

  constructor(
    private readonly mount: HTMLElement,
    private readonly trigger: HTMLButtonElement,
    label: HTMLElement,
    point: ChatSessionSnapshot["restorePoints"][number],
    count: number,
    page: "chat" | "revisions",
    pageMount: HTMLElement,
    owner: { updateUIState(event: ConfirmationEvent): void },
    app: TaskpaneApp,
    private readonly showPreview: (card: HTMLElement) => () => void
  ) {
    mount.innerHTML = html;
    mount.className = "revision-confirmation";
    mount.id = `${page}-undo-confirmation-${point.id}`;
    mount.setAttribute("role", "dialog");
    this.title = mount.querySelector<HTMLElement>("h2")!;
    this.title.id = `${mount.id}-title`;
    this.title.textContent = count === 1 ? "Undo this edit?" : `Undo ${count} edits?`;
    mount.setAttribute("aria-labelledby", this.title.id);
    mount.querySelector(".worksheet-restore-text")!.textContent =
      `“${point.sheetName}” goes back to how it was before ${formatRevisionTime.format(point.acceptedAt)}.`;
    const historyRollbackText = mount.querySelector(".history-rollback-text")!;
    historyRollbackText.id = `${mount.id}-history`;
    mount.setAttribute("aria-describedby", historyRollbackText.id);
    if (page === "revisions") {
      const subject = count === 1 ? "edit is" : "edits are";
      historyRollbackText.textContent = `The highlighted ${subject} removed from revision history, and chat returns to that point.`;
    } else if (page === "chat") {
      const edits = count === 1 ? "the edit" : count === 2 ? "both edits" : `the ${count} edits`;
      historyRollbackText.textContent = `The highlighted messages and ${edits} are removed, and chat returns to this point.`;
    }

    label.textContent = count === 1 ? "Undo" : `Undo ${count}`;
    trigger.setAttribute("aria-expanded", "false");
    trigger.onclick = () => owner.updateUIState("open");
    mount.querySelector<HTMLButtonElement>(".revision-cancel")!.onclick = () =>
      owner.updateUIState("cancel");
    const confirm = mount.querySelector<HTMLButtonElement>(".revision-confirm")!;
    confirm.textContent = count === 1 ? "Undo" : `Undo ${count} edits`;
    confirm.onclick = async () => {
      owner.updateUIState("close");
      for await (const snapshot of app.backend.chatSession.restoreToPoint(point.id)) {
        app.contentState.chatSnapshot.set(snapshot);
      }
      if (page === "revisions" && pageMount.parentElement) app.navigate("chat_page");
    };
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: ConfirmationEvent): void {
    if (event === "open") {
      this.clearHighlight = this.showPreview(this.mount);
      this.trigger.setAttribute("aria-controls", this.mount.id);
      this.trigger.setAttribute("aria-expanded", "true");
      this.title.focus();
    } else if (event === "close" || event === "cancel") {
      this.mount.remove();
      this.clearHighlight!();
      this.clearHighlight = undefined;
      this.trigger.removeAttribute("aria-controls");
      this.trigger.setAttribute("aria-expanded", "false");
      if (event === "cancel") this.trigger.focus();
    }
  }
}
