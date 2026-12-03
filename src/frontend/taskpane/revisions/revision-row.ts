/* global HTMLElement, HTMLButtonElement, HTMLTimeElement */

import type { ChatSessionSnapshot } from "../../../backend/chat-session/chat-session";
import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { formatRevisionTime, renderMarkdown } from "../utils";
import { RevisionConfirmation } from "./revision-confirmation";
import html from "./revision-row.html?raw";

export class RevisionRow implements Component {
  constructor(
    private readonly mount: HTMLElement,
    points: ChatSessionSnapshot["restorePoints"],
    index: number,
    canRestore: boolean,
    app: TaskpaneApp,
    onRestoreComplete: () => void
  ) {
    mount.classList.add("revision-row");
    mount.innerHTML = html;

    const { acceptedAt, editExplanation } = points[index];
    const time = mount.querySelector<HTMLTimeElement>("time")!;
    time.dateTime = new Date(acceptedAt).toISOString();
    time.textContent = formatRevisionTime.format(acceptedAt);
    mount.querySelector<HTMLElement>(".revision-edit-explanation")!.innerHTML = renderMarkdown(
      editExplanation ?? "Accepted worksheet edit"
    );
    const undo = mount.querySelector<HTMLButtonElement>(".revision-restore")!;
    undo.disabled = !canRestore;

    const confirmationMount = mount.ownerDocument.createElement("section");
    new RevisionConfirmation(confirmationMount, undo, points, index, app, onRestoreComplete);
    mount.append(confirmationMount);
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
