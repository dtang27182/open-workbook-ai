/* global HTMLElement, HTMLButtonElement */

import type { TaskpaneApp } from "../app";
import html from "./choose-provider-page.html?raw";

export class ChooseProviderPage {
  constructor(mount: HTMLElement, app: TaskpaneApp) {
    mount.innerHTML = html;
    mount.querySelector<HTMLButtonElement>("#choose-openai")!.onclick = () =>
      app.navigate("open_ai_sign_in");
    mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.onclick = () =>
      app.navigate("open_router_sign_in");
  }
}
