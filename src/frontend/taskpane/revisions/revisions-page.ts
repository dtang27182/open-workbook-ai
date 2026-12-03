/* global HTMLElement */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { SignedInHeader } from "../signed-in-header/signed-in-header";
import { RevisionRow } from "./revision-row";
import html from "./revisions-page.html?raw";

export class RevisionsPage implements Component {
  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    new SignedInHeader(mount, app, "revisions_page");
    const emptyMessage = mount.querySelector<HTMLElement>(".revisions-empty")!;
    const timeline = mount.querySelector<HTMLElement>(".revision-timeline")!;
    const onRestoreComplete = () => {
      if (mount.parentElement) app.navigate("chat_page");
    };
    app.contentState.chatSnapshot.subscribe((snapshot) => {
      const points = [...snapshot.restorePoints].reverse();
      const rows = points.map((_, index) => {
        const rowMount = mount.ownerDocument.createElement("li");
        new RevisionRow(rowMount, points, index, snapshot.canRestore, app, onRestoreComplete);
        return rowMount;
      });
      timeline.replaceChildren(...rows);
      timeline.hidden = rows.length === 0;
      emptyMessage.hidden = rows.length > 0;
    });
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
