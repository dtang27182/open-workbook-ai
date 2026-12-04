/* global HTMLElement, HTMLButtonElement */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { SignedInHeader } from "../signed-in-header/signed-in-header";
import { ChatInput } from "./chat-input";
import { renderChatTranscript, updateReviewWarning } from "./chat-window-dom";
import type { ChatRestoreDivider } from "./chat-restore-divider";
import html from "./chat-page.html?raw";

type ChatPageEvent =
  | { type: "openConfirmation"; item: ChatRestoreDivider }
  | { type: "closeConfirmation" };

export class ChatPage implements Component<ChatPageEvent> {
  private openItem?: ChatRestoreDivider;

  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    new SignedInHeader(mount, app, "chat_page");
    const panel = mount.querySelector<HTMLElement>("#chat-window")!;
    const composer = panel.querySelector<HTMLElement>(".chat-input-mount")!;
    const footer = panel.querySelector<HTMLElement>(".chat-review-footer")!;
    new ChatInput(composer, panel, app);

    panel.querySelector<HTMLButtonElement>("#chat-clear")!.onclick = () => {
      app.backend.chatSession.resetChat();
      app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
    };
    panel.querySelector<HTMLButtonElement>("#chat-accept")!.onclick = async () => {
      for await (const snapshot of app.backend.chatSession.acceptPendingDiff()) {
        app.contentState.chatSnapshot.set(snapshot);
      }
    };
    panel.querySelector<HTMLButtonElement>("#chat-reject")!.onclick = async () => {
      for await (const snapshot of app.backend.chatSession.rejectPendingDiff()) {
        app.contentState.chatSnapshot.set(snapshot);
      }
    };
    mount.onkeydown = (event) => {
      if (event.key === "Escape" && this.openItem) {
        event.preventDefault();
        this.openItem.updateUIState("cancel");
      }
    };

    app.contentState.chatSnapshot.subscribe((snapshot) => {
      this.openItem?.updateUIState("close");
      renderChatTranscript(panel, snapshot, this, app);
      updateReviewWarning(panel, snapshot.reviewSheetName);
      composer.hidden = snapshot.canReview;
      footer.hidden = !snapshot.canReview;
    });
  }

  updateUIState(event: ChatPageEvent): void {
    if (event.type === "openConfirmation") {
      this.openItem?.updateUIState("close");
      this.openItem = event.item;
    } else if (event.type === "closeConfirmation") {
      this.openItem = undefined;
    }
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
