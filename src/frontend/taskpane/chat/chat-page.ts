/* global HTMLElement, HTMLButtonElement */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { TaskpaneApp } from "../app";
import { AccountMenu } from "./account-menu";
import { ChatInput } from "./chat-input";
import { renderChatTranscript, updateReviewWarning } from "./chat-window-dom";
import html from "./chat-page.html?raw";

export class ChatPage {
  constructor(
    mount: HTMLElement,
    private readonly app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    new AccountMenu(mount.querySelector<HTMLElement>("#account-menu-mount")!, app);
    const panel = mount.querySelector<HTMLElement>("#chat-window")!;
    const composer = panel.querySelector<HTMLElement>(".chat-input-mount")!;
    const footer = panel.querySelector<HTMLElement>(".chat-review-footer")!;
    new ChatInput(composer, panel, app);

    panel.querySelector<HTMLButtonElement>("#chat-clear")!.onclick = () => {
      app.backend.chatSession.resetChat();
      app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
    };
    panel.querySelector<HTMLButtonElement>("#chat-accept")!.onclick = () =>
      this.publishChatUpdates(app.backend.chatSession.acceptPendingDiff());
    panel.querySelector<HTMLButtonElement>("#chat-reject")!.onclick = () =>
      this.publishChatUpdates(app.backend.chatSession.rejectPendingDiff());
    const restore = {
      onRestore: (id: number) =>
        this.publishChatUpdates(app.backend.chatSession.restoreToPoint(id)),
    };

    app.contentState.chatSnapshot.subscribe((snapshot) => {
      renderChatTranscript(panel, snapshot.transcript, restore, snapshot.canRestore);
      updateReviewWarning(panel, snapshot.reviewSheetName);
      composer.hidden = snapshot.canReview;
      footer.hidden = !snapshot.canReview;
    });
  }

  private async publishChatUpdates(updates: AsyncIterable<ChatSessionSnapshot>): Promise<void> {
    // Publish the busy state before waiting for the first snapshot.
    this.app.contentState.chatSnapshot.set(this.app.backend.chatSession.getSessionSnapshot());
    for await (const snapshot of updates) {
      this.app.contentState.chatSnapshot.set(snapshot);
    }
  }
}
