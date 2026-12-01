/* global document, HTMLElement, HTMLFormElement, HTMLTextAreaElement, HTMLButtonElement, HTMLSelectElement, ResizeObserver, window */

import type { Component } from "../../../ui-component-library/component";
import type { MainModelId, ModelProvider } from "../../../backend/chat-session/chat-session";
import type { TaskpaneApp } from "../app";

type ChatInputEvent =
  | { type: "text_updated" }
  | { type: "panel_resized"; maxHeight: number }
  | { type: "clear" };

export class ChatInput implements Component<ChatInputEvent> {
  private readonly input: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly form: HTMLFormElement;
  private maxHeight = 0;

  constructor(
    private readonly mount: HTMLElement,
    panel: HTMLElement,
    app: TaskpaneApp
  ) {
    this.form = mount.querySelector<HTMLFormElement>("#chat-form")!;
    this.input = this.form.querySelector<HTMLTextAreaElement>("#chat-input")!;
    this.sendButton = this.form.querySelector<HTMLButtonElement>("#chat-send")!;
    const modelSelect = this.form.querySelector<HTMLSelectElement>("#chat-model")!;
    modelSelect.onchange = () => {
      app.backend.chatSession.setModel(modelSelect.value as MainModelId);
      app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
    };
    this.form.onsubmit = async (event) => {
      event.preventDefault();
      if (app.contentState.chatSnapshot.get().canSubmit) {
        const message = this.input.value;
        this.updateUIState({ type: "clear" });
        const updates = app.backend.chatSession.submitMessage(message);
        app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
        for await (const snapshot of updates) {
          app.contentState.chatSnapshot.set(snapshot);
        }
      }
    };
    this.input.oninput = () => this.updateUIState({ type: "text_updated" });
    this.input.onkeydown = (event) => {
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.isComposing
      ) {
        event.preventDefault();
        if (!this.sendButton.disabled) {
          this.form.requestSubmit();
        }
      }
    };

    let previousWidth = 0;
    let previousHeight = 0;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === panel && entry.contentRect.height !== previousHeight) {
          previousHeight = entry.contentRect.height;
          this.updateUIState({ type: "panel_resized", maxHeight: previousHeight / 2 });
        } else if (entry.target === this.input && entry.contentRect.width !== previousWidth) {
          previousWidth = entry.contentRect.width;
          this.updateUIState({ type: "text_updated" });
        }
      }
    });
    observer.observe(this.input);
    observer.observe(panel);

    let previousProvider: ModelProvider | undefined;
    app.contentState.chatSnapshot.subscribe((snapshot) => {
      this.input.disabled = !snapshot.canSubmit;
      this.sendButton.disabled = !snapshot.canSubmit;
      if (snapshot.provider !== previousProvider) {
        modelSelect.replaceChildren(
          ...snapshot.modelOptions.map((model) => {
            const option = document.createElement("option");
            option.value = model.modelId;
            option.textContent = model.label;
            return option;
          })
        );
        previousProvider = snapshot.provider;
      }
      if (snapshot.selectedModelId !== undefined) modelSelect.value = snapshot.selectedModelId;
    });
  }

  getMount(): HTMLElement {
    return this.mount;
  }

  updateUIState(event: ChatInputEvent): void {
    if (event.type === "text_updated") {
      this.resizeChatInput();
    } else if (event.type === "panel_resized") {
      this.maxHeight = event.maxHeight;
      this.resizeChatInput();
    } else if (event.type === "clear") {
      this.input.value = "";
      this.input.style.height = "";
      this.input.style.minHeight = "";
      this.input.style.maxHeight = "";
      this.input.style.overflowY = "";
      this.resizeChatInput();
    }
  }

  private resizeChatInput(): void {
    if (this.input.isConnected && this.input.clientWidth > 0 && this.maxHeight > 0) {
      const style = window.getComputedStyle(this.input);
      const minHeight = Math.min(
        parseFloat(style.getPropertyValue("--chat-input-min-height")),
        this.maxHeight
      );
      this.input.style.minHeight = `${minHeight}px`;
      this.input.style.maxHeight = `${this.maxHeight}px`;
      this.input.style.height = `${minHeight}px`;
      this.input.style.overflowY = "hidden";
      const contentHeight =
        this.input.value === ""
          ? minHeight
          : this.input.scrollHeight +
            parseFloat(style.borderTopWidth) +
            parseFloat(style.borderBottomWidth);
      this.input.style.height = `${Math.min(Math.max(contentHeight, minHeight), this.maxHeight)}px`;
      this.input.style.overflowY = contentHeight > this.maxHeight ? "auto" : "hidden";
    }
  }
}
