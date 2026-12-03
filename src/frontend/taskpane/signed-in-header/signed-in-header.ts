/* global HTMLElement, HTMLButtonElement */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import { AccountMenu } from "../chat/account-menu";
import html from "./signed-in-header.html?raw";

type SignedInPage = "chat_page" | "revisions_page";

export class SignedInHeader implements Component {
  private readonly mount: HTMLElement;

  constructor(pageMount: HTMLElement, app: TaskpaneApp, page: SignedInPage) {
    this.mount = pageMount.querySelector<HTMLElement>(".signed-in-header")!;
    this.mount.innerHTML = html;
    new AccountMenu(this.mount.querySelector<HTMLElement>(".account-menu-mount")!, app);
    const chat = this.mount.querySelector<HTMLButtonElement>("#chat-tab")!;
    const revisions = this.mount.querySelector<HTMLButtonElement>("#revisions-tab")!;
    const selected = page === "chat_page" ? chat : revisions;
    const other = page === "chat_page" ? revisions : chat;
    selected.setAttribute("aria-current", "page");
    other.onclick = () => app.navigate(page === "chat_page" ? "revisions_page" : "chat_page");
    const badge = revisions.querySelector<HTMLElement>(".revision-count")!;
    app.contentState.chatSnapshot.subscribe((snapshot) => {
      badge.textContent = String(snapshot.restorePoints.length);
    });
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
