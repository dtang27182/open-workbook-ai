/* global HTMLElement */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { SignedInHeader } from "../signed-in-header/signed-in-header";
import { RevisionRow } from "./revision-row";
import html from "./revisions-page.html?raw";

type RevisionsPageEvent =
  | { type: "openConfirmation"; item: RevisionRow }
  | { type: "closeConfirmation" };

export class RevisionsPage implements Component<RevisionsPageEvent> {
  private openItem?: RevisionRow;

  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    new SignedInHeader(mount, app, "revisions_page");
    const emptyMessage = mount.querySelector<HTMLElement>(".revisions-empty")!;
    const timeline = mount.querySelector<HTMLElement>(".revision-timeline")!;
    mount.onkeydown = (event) => {
      if (event.key === "Escape" && this.openItem) {
        event.preventDefault();
        this.openItem.updateUIState("cancel");
      }
    };
    app.contentState.chatSnapshot.subscribe((snapshot) => {
      this.openItem?.updateUIState("close");
      const points = [...snapshot.restorePoints].reverse();
      const highlightRows = (count: number) => {
        Array.from(timeline.children).forEach((row, index) => {
          row.classList.toggle("pending-undo", index < count);
        });
      };
      const rows = points.map((point, index) => {
        const rowMount = mount.ownerDocument.createElement("li");
        new RevisionRow(rowMount, point, index + 1, snapshot.canRestore, this, highlightRows, app);
        return rowMount;
      });
      timeline.replaceChildren(...rows);
      timeline.hidden = rows.length === 0;
      emptyMessage.hidden = rows.length > 0;
    });
  }

  updateUIState(event: RevisionsPageEvent): void {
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
