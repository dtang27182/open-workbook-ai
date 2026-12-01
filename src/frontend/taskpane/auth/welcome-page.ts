/* global HTMLButtonElement, HTMLElement, ResizeObserver */

import type { Component } from "../../../ui-component-library/component";
import type { TaskpaneApp } from "../app";
import welcomePageHtml from "./welcome-page.html?raw";

export type WelcomeUpdateEvent = { type: "page_resized" };

export class WelcomePage implements Component<WelcomeUpdateEvent> {
  private readonly page: HTMLElement;
  private readonly tryAsking: HTMLElement;

  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = welcomePageHtml;
    mount.querySelector<HTMLButtonElement>("#get-started")!.onclick = () =>
      app.navigate("provider_selection");
    this.page = mount.querySelector<HTMLElement>("#welcome-page")!;
    this.tryAsking = mount.querySelector<HTMLElement>("#welcome-try-asking")!;
    new ResizeObserver(() => this.updateUIState({ type: "page_resized" })).observe(this.page);
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: WelcomeUpdateEvent): void {
    if (event.type === "page_resized") {
      this.tryAsking.hidden = false;
      this.tryAsking.hidden = this.page.scrollHeight > this.page.clientHeight;
    }
  }
}
