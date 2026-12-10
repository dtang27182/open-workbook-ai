/* global HTMLElement, HTMLButtonElement */

import type { Component } from "../../../ui-component-library/component";
import { app } from "../app";
import html from "./choose-provider-page.html?raw";

export class ChooseProviderPage implements Component {
  constructor(private readonly mount: HTMLElement) {
    mount.innerHTML = html;
    mount.querySelector<HTMLButtonElement>("#choose-openai")!.onclick = () =>
      app.navigate("open_ai_sign_in");
    mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.onclick = () =>
      app.navigate("open_router_sign_in");
    mount.querySelector<HTMLButtonElement>("#choose-anthropic")!.onclick = () =>
      app.navigate("anthropic_sign_in");
  }

  getMount(): HTMLElement {
    return this.mount;
  }
}
