/* global HTMLElement, HTMLButtonElement, HTMLTimeElement */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { formatRevisionTime, renderMarkdown } from "../utils";
import { RevisionConfirmation, type ConfirmationEvent } from "./revision-confirmation";
import type { RevisionsPage } from "./revisions-page";
import html from "./revision-row.html?raw";

export class RevisionRow implements Component<ConfirmationEvent> {
  private readonly confirmation: RevisionConfirmation;
  constructor(
    private readonly mount: HTMLElement,
    point: ChatSessionSnapshot["restorePoints"][number],
    count: number,
    canRestore: boolean,
    private readonly page: RevisionsPage,
    highlightRows: (count: number) => void,
    app: TaskpaneApp
  ) {
    mount.classList.add("revision-row");
    mount.innerHTML = html;

    const { acceptedAt, editExplanation } = point;
    const time = mount.querySelector<HTMLTimeElement>("time")!;
    time.dateTime = new Date(acceptedAt).toISOString();
    time.textContent = formatRevisionTime.format(acceptedAt);
    mount.querySelector<HTMLElement>(".revision-edit-explanation")!.innerHTML = renderMarkdown(
      editExplanation ?? "Accepted worksheet edit"
    );
    const undo = mount.querySelector<HTMLButtonElement>(".revision-restore")!;
    undo.disabled = !canRestore;

    const cardMount = mount.ownerDocument.createElement("section");
    this.confirmation = new RevisionConfirmation(
      cardMount,
      undo,
      undo.querySelector("span")!,
      point,
      count,
      "revisions",
      page.getMount(),
      this,
      app,
      (card) => {
        mount.append(card);
        highlightRows(count);
        return () => highlightRows(0);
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
