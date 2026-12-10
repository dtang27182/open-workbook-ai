/* global HTMLButtonElement, HTMLFormElement, HTMLInputElement, HTMLElement */

import type { Component } from "../../../ui-component-library/component";
import type { ModelProvider } from "../../../backend/chat-session/chat-session";
import { app } from "../app";
import anthropicKeyHtml from "./anthropic-key-page.html?raw";
import openAiKeyHtml from "./openai-key-page.html?raw";
import openRouterKeyHtml from "./openrouter-key-page.html?raw";

const keyPageHtml = {
  openai: openAiKeyHtml,
  openrouter: openRouterKeyHtml,
  anthropic: anthropicKeyHtml,
} as const;

const backPage = {
  openai: "provider_selection",
  openrouter: "open_router_sign_in",
  anthropic: "provider_selection",
} as const;

export type AddApiKeyUpdateEvent = { type: "toggle_visibility" } | { type: "reset" };

export class AddApiKeyPage implements Component<AddApiKeyUpdateEvent> {
  private readonly input: HTMLInputElement;
  private readonly visibilityButton: HTMLButtonElement;

  constructor(
    private readonly mount: HTMLElement,
    provider: ModelProvider
  ) {
    mount.innerHTML = keyPageHtml[provider];
    this.input = mount.querySelector<HTMLInputElement>(`#${provider}-api-key`)!;
    this.visibilityButton = mount.querySelector<HTMLButtonElement>(`#${provider}-key-visibility`)!;
    const back = () => {
      this.updateUIState({ type: "reset" });
      app.navigate(backPage[provider]);
    };
    mount.querySelector<HTMLButtonElement>(`#${provider}-all-providers`)!.onclick = back;
    if (provider === "openrouter") {
      mount.onkeydown = (event) => {
        if (event.key === "Escape") back();
      };
    }
    mount.querySelector<HTMLFormElement>(`#${provider}-key-form`)!.onsubmit = (event) => {
      event.preventDefault();
      const apiKey = this.input.value.trim();
      if (apiKey.length > 0) {
        app.backend.chatSession.signIn(provider, apiKey);
        app.contentState.modelProvider.set(app.backend.chatSession.getProviderStatus());
        app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
        app.navigate("chat_page");
        this.updateUIState({ type: "reset" });
      }
    };
    this.visibilityButton.onclick = () => this.updateUIState({ type: "toggle_visibility" });
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: AddApiKeyUpdateEvent): void {
    if (event.type === "toggle_visibility") {
      this.input.type = this.input.type === "password" ? "text" : "password";
    } else if (event.type === "reset") {
      this.input.value = "";
      this.input.type = "password";
    }
    this.visibilityButton.textContent = this.input.type === "password" ? "Show" : "Hide";
    this.visibilityButton.setAttribute("aria-pressed", String(this.input.type === "text"));
    this.visibilityButton.setAttribute(
      "aria-label",
      this.input.type === "password" ? "Show API key" : "Hide API key"
    );
  }
}
