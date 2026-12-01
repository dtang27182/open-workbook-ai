/* global HTMLElement, HTMLButtonElement, HTMLAnchorElement */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import html from "./account-menu.html?raw";

export class AccountMenu implements Component<"close"> {
  private readonly popover: HTMLElement;

  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    this.popover = mount.querySelector<HTMLElement>(".account-menu")!;
    mount.querySelector<HTMLAnchorElement>("#open-workbook-help")!.onclick = () =>
      this.updateUIState("close");
    mount.querySelector<HTMLButtonElement>("#account-sign-out")!.onclick = () => {
      this.updateUIState("close");
      app.backend.chatSession.signOut();
      app.contentState.modelProvider.set(app.backend.chatSession.getProviderStatus());
      app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
      app.navigate("welcome");
    };

    const caption = mount.querySelector<HTMLElement>(".account-menu-caption")!;
    app.contentState.modelProvider.subscribe((identity) => {
      if (identity === undefined) {
        caption.textContent = "";
      } else {
        const name = identity.provider === "openai" ? "OpenAI" : "OpenRouter";
        caption.textContent = `Signed in to ${name} · key …${identity.keySuffix}`;
      }
    });
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: "close"): void {
    if (event === "close") this.popover.hidePopover();
  }
}
