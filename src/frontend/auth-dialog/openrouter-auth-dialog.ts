/* global document, HTMLElement, window, MessageEvent, URL, URLSearchParams */

import type { OpenRouterDialogMessage } from "../../backend/openrouter-3p-auth/openrouter-dialog-message";
import type { Component } from "../../ui-component-library/component";

type OpenRouterDialogState =
  | { type: "start"; challenge: string }
  | { type: "authorized"; code: string }
  | { type: "rejected" }
  | { type: "invalid" };

const dialogChallengeKey = "openrouter-dialog-challenge";

export class OpenRouterAuthDialog implements Component {
  constructor(private readonly mount: HTMLElement) {
    const state = parseDialogState(new URLSearchParams(window.location.search));
    const callbackUrl = `${window.location.origin}${window.location.pathname}`;

    switch (state.type) {
      case "start": {
        this.showStatus("Opening OpenRouter…");
        window.sessionStorage.setItem(dialogChallengeKey, state.challenge);
        const authorizationUrl = new URL("https://openrouter.ai/auth");
        authorizationUrl.searchParams.set("callback_url", callbackUrl);
        authorizationUrl.searchParams.set("code_challenge", state.challenge);
        authorizationUrl.searchParams.set("code_challenge_method", "S256");
        window.location.replace(authorizationUrl.toString());
        break;
      }
      case "authorized":
        cleanCallbackUrl(callbackUrl);
        this.showStatus("Finishing sign-in…");
        sendMessageToTaskPane({ type: "authorization_code", code: state.code });
        break;
      case "rejected":
        cleanCallbackUrl(callbackUrl);
        this.showAuthorizationError("OpenRouter authorization was not completed.");
        break;
      case "invalid":
        this.showAuthorizationError("OpenRouter sign-in could not be started.");
        break;
    }
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  private showStatus(text: string): void {
    this.mount.id = "openrouter-auth-status";
    this.mount.setAttribute("role", "status");
    this.mount.textContent = text;
  }

  private showAuthorizationError(message: string): void {
    this.mount.id = "openrouter-auth-error";
    this.mount.setAttribute("role", "alert");
    this.mount.textContent = message;
    sendMessageToTaskPane({ type: "authorization_error", message });
  }
}

function parseDialogState(parameters: URLSearchParams): OpenRouterDialogState {
  const code = parameters.get("code");
  const authorizationError = parameters.get("error");
  const challenge = parameters.get("code_challenge");
  let state: OpenRouterDialogState;
  if (code !== null) {
    state = { type: "authorized", code };
  } else if (authorizationError !== null) {
    state = { type: "rejected" };
  } else if (challenge !== null) {
    state = { type: "start", challenge };
  } else {
    state = { type: "invalid" };
  }
  return state;
}

function cleanCallbackUrl(callbackUrl: string): void {
  if (typeof window.history.replaceState === "function") {
    window.history.replaceState({}, document.title, callbackUrl);
  }
}

function sendMessageToTaskPane(message: OpenRouterDialogMessage): void {
  const challenge = window.sessionStorage.getItem(dialogChallengeKey);
  // Excel on the web wraps messageChild requests in messageContent.
  const request = JSON.stringify({ messageContent: challenge });
  window.addEventListener("message", (event: MessageEvent) => {
    if (challenge && event.origin === window.location.origin && event.data === request) {
      event.source?.postMessage(JSON.stringify(message), { targetOrigin: event.origin });
    }
  });
}
