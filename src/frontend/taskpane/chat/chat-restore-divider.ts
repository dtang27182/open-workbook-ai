/* global HTMLElement, HTMLButtonElement */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { Component } from "../../../ui-component-library/component";
import { RevisionConfirmation, type ConfirmationEvent } from "../revisions/revision-confirmation";
import { formatRevisionTime } from "../utils";
import type { ChatPage } from "./chat-page";
import type { TaskpaneApp } from "../app";
import html from "./chat-restore-divider.html?raw";

export class ChatRestoreDivider implements Component<ConfirmationEvent> {
  private readonly confirmation: RevisionConfirmation;

  constructor(
    private readonly mount: HTMLElement,
    point: ChatSessionSnapshot["restorePoints"][number],
    count: number,
    disabled: boolean,
    private readonly page: ChatPage,
    app: TaskpaneApp
  ) {
    mount.className = "chat-restore-divider";
    mount.innerHTML = html;
    mount.querySelector(".chat-restore-caption")!.textContent =
      `Edit · ${formatRevisionTime.format(point.acceptedAt)}`;
    const undo = mount.querySelector<HTMLButtonElement>(".chat-message-restore")!;
    undo.disabled = disabled;
    const cardMount = mount.ownerDocument.createElement("section");
    this.confirmation = new RevisionConfirmation(
      cardMount,
      undo,
      undo,
      point,
      count,
      "chat",
      page.getMount(),
      this,
      app,
      (card) => {
        const block = mount.ownerDocument.createElement("div");
        block.className = "chat-pending-undo";
        const tag = mount.ownerDocument.createElement("span");
        tag.className = "undo-tag";
        tag.textContent = "Will be undone";
        block.append(tag);
        while (mount.nextElementSibling) block.append(mount.nextElementSibling);
        mount.after(card, block);
        return () => {
          tag.remove();
          block.replaceWith(...Array.from(block.children));
        };
      }
    );
  }

  updateUIState(event: ConfirmationEvent): void {
    if (event === "open") {
      this.page.updateUIState({ type: "openConfirmation", item: this });
      this.confirmation.updateUIState("open");
    } else if (event === "close" || event === "cancel") {
      this.confirmation.updateUIState(event);
      this.page.updateUIState({ type: "closeConfirmation" });
    }
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
