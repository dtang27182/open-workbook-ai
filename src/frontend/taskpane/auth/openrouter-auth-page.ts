/* global HTMLElement, HTMLButtonElement */

import type { TaskpaneApp } from "../app";
import type { Component } from "../../../ui-component-library/component";
import html from "./openrouter-auth-page.html?raw";

type AuthStatus =
  | { phase: "ready" }
  | { phase: "signing_in" }
  | { phase: "error"; message: string };

export class OpenRouterAuthPage implements Component<AuthStatus> {
  private readonly backButton: HTMLButtonElement;
  private readonly signInButton: HTMLButtonElement;
  private readonly keyButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly error: HTMLElement;

  constructor(
    private readonly mount: HTMLElement,
    app: TaskpaneApp
  ) {
    mount.innerHTML = html;
    this.backButton = mount.querySelector<HTMLButtonElement>("#openrouter-all-providers")!;
    this.signInButton = mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!;
    this.keyButton = mount.querySelector<HTMLButtonElement>("#openrouter-use-key")!;
    this.status = mount.querySelector<HTMLElement>("#openrouter-auth-status")!;
    this.error = mount.querySelector<HTMLElement>("#openrouter-auth-error")!;
    this.backButton.onclick = () => {
      this.updateUIState({ phase: "ready" });
      app.navigate("provider_selection");
    };
    mount.onkeydown = (event) => {
      if (event.key === "Escape") this.backButton.click();
    };
    this.keyButton.onclick = () => {
      this.updateUIState({ phase: "ready" });
      app.navigate("open_router_key");
    };
    this.signInButton.onclick = async () => {
      this.updateUIState({ phase: "signing_in" });
      try {
        const key = await app.backend.acquireOpenRouterApiKey();
        app.backend.chatSession.signIn("openrouter", key);
        app.contentState.modelProvider.set(app.backend.chatSession.getProviderStatus());
        app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
        app.navigate("chat_page");
        this.updateUIState({ phase: "ready" });
      } catch (error) {
        this.updateUIState({
          phase: "error",
          message:
            error instanceof Error ? error.message : "Could not sign in to OpenRouter. Try again.",
        });
      }
    };
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(status: AuthStatus): void {
    const signingIn = status.phase === "signing_in";
    this.backButton.disabled = signingIn;
    this.signInButton.disabled = signingIn;
    this.keyButton.disabled = signingIn;
    this.status.hidden = !signingIn;
    this.error.hidden = status.phase !== "error";
    if (status.phase === "error") this.error.textContent = status.message;
  }
}
