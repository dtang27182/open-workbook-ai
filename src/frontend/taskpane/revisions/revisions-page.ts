/* global HTMLElement, HTMLButtonElement, HTMLTemplateElement, HTMLTimeElement */

import type { TaskpaneApp } from "../app";
import { SignedInHeader } from "../signed-in-header/signed-in-header";
import html from "./revisions-page.html?raw";

const formatTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export class RevisionsPage {
  constructor(mount: HTMLElement, app: TaskpaneApp) {
    mount.innerHTML = html;
    new SignedInHeader(mount, app, "revisions_page");
    const emptyMessage = mount.querySelector<HTMLElement>(".revisions-empty")!;
    const timeline = mount.querySelector<HTMLElement>(".revision-timeline")!;
    const template = mount.querySelector<HTMLTemplateElement>(".restore-point-template")!;
    app.contentState.chatSnapshot.subscribe((snapshot) => {
      const rows = snapshot.restorePoints.map((point) => {
        const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
        const time = row.querySelector<HTMLTimeElement>("time")!;
        time.dateTime = new Date(point.acceptedAt).toISOString();
        time.textContent = formatTime.format(point.acceptedAt);
        const restore = row.querySelector<HTMLButtonElement>("button")!;
        restore.disabled = !snapshot.canRestore;
        restore.onclick = async () => {
          for await (const restoredSnapshot of app.backend.chatSession.restoreToPoint(point.id)) {
            app.contentState.chatSnapshot.set(restoredSnapshot);
          }
          if (mount.parentElement) app.navigate("chat_page");
        };
        return row;
      });
      timeline.replaceChildren(...rows.reverse());
      timeline.hidden = rows.length === 0;
      emptyMessage.hidden = rows.length > 0;
    });
  }
}
