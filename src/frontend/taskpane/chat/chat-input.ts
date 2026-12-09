/* global document, HTMLElement, HTMLFormElement, HTMLTextAreaElement, HTMLButtonElement, HTMLSelectElement, ResizeObserver, window */

import type { Component } from "../../../ui-component-library/component";
import type { MainModelId, ModelProvider } from "../../../backend/chat-session/chat-session";
import { app } from "../app";
import html from "./chat-input.html?raw";

type ChatInputEvent =
  | { type: "text_updated" }
  | { type: "panel_resized"; maxHeight: number }
  | { type: "clear" }
  | { type: "action_finished" };

export class ChatInput implements Component<ChatInputEvent> {
  private readonly input: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly stopLabel: HTMLElement;
  private readonly stopNotice: HTMLElement;
  private readonly form: HTMLFormElement;
  private stopState: "idle" | "running" | "stopping" = "idle";
  private maxHeight = 0;

  constructor(
    private readonly mount: HTMLElement,
    panel: HTMLElement,
    setInferenceRunning: (running: boolean) => void
  ) {
    mount.innerHTML = html;
    this.form = mount.querySelector<HTMLFormElement>("#chat-form")!;
    const reviewFooter = mount.querySelector<HTMLElement>(".chat-review-footer")!;
    this.input = this.form.querySelector<HTMLTextAreaElement>("#chat-input")!;
    this.sendButton = this.form.querySelector<HTMLButtonElement>("#chat-send")!;
    this.stopButton = this.form.querySelector<HTMLButtonElement>("#chat-stop")!;
    this.stopLabel = this.stopButton.querySelector<HTMLElement>(".chat-stop-label")!;
    this.stopNotice = this.form.querySelector<HTMLElement>("#chat-stop-notice")!;
    const modelSelect = this.form.querySelector<HTMLSelectElement>("#chat-model")!;
    const inferButton = this.form.querySelector<HTMLButtonElement>("#chat-infer")!;
    inferButton.onclick = async () => {
      const updates = app.backend.chatSession.inferFormulasInSelection();
      inferButton.disabled = true;
      this.stopNotice.textContent = "";
      setInferenceRunning(true);
      try {
        for await (const update of updates) {
          app.contentState.chatSnapshot.set(update.snapshot);
        }
      } finally {
        setInferenceRunning(false);
      }
    };
    modelSelect.onchange = () => {
      app.backend.chatSession.setModel(modelSelect.value as MainModelId);
      app.contentState.chatSnapshot.set(app.backend.chatSession.getSessionSnapshot());
    };
    this.form.onsubmit = async (event) => {
      event.preventDefault();
      if (app.contentState.chatSnapshot.get().canSubmit && this.input.value.trim()) {
        const message = this.input.value;
        const updates = app.backend.chatSession.submitMessage(message);
        this.stopState = "running";
        this.stopNotice.textContent = "";
        this.updateUIState({ type: "clear" });
        try {
          for await (const update of updates) {
            app.contentState.chatSnapshot.set(update.snapshot);
            if (update.type === "canceled" && update.inputToRestore !== undefined) {
              this.input.value = update.inputToRestore;
              this.resizeChatInput();
              if (this.input.isConnected) this.input.focus();
              this.stopNotice.textContent = "Stopped query.";
            }
          }
        } finally {
          this.updateUIState({ type: "action_finished" });
        }
      }
    };
    reviewFooter.querySelector<HTMLButtonElement>("#chat-accept")!.onclick = async () => {
      const updates = app.backend.chatSession.acceptPendingDiff();
      this.stopState = "running";
      try {
        for await (const update of updates) {
          app.contentState.chatSnapshot.set(update.snapshot);
          if (update.type === "canceled") {
            this.stopNotice.textContent = "Stopped the summary. Your changes were kept.";
          }
        }
      } finally {
        this.updateUIState({ type: "action_finished" });
      }
    };
    reviewFooter.querySelector<HTMLButtonElement>("#chat-reject")!.onclick = async () => {
      for await (const snapshot of app.backend.chatSession.rejectPendingDiff()) {
        app.contentState.chatSnapshot.set(snapshot);
      }
    };
    this.stopButton.onclick = () => {
      if (!this.stopButton.disabled) {
        this.stopState = "stopping";
        this.renderActions();
        app.backend.chatSession.cancelMessage();
      }
    };
    this.input.oninput = () => {
      this.stopNotice.textContent = "";
      this.updateUIState({ type: "text_updated" });
      this.renderActions();
    };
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
      this.form.hidden = snapshot.canReview;
      reviewFooter.hidden = !snapshot.canReview;
      this.input.disabled = !snapshot.canSubmit;
      inferButton.disabled =
        snapshot.actionRunning ||
        (snapshot.workflowState !== "answered" && snapshot.workflowState !== "errored");
      this.renderActions();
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
      this.renderActions();
    } else if (event.type === "action_finished") {
      this.stopState = "idle";
      this.renderActions();
    }
  }

  private renderActions(): void {
    const snapshot = app.contentState.chatSnapshot.get();
    const showStop = snapshot.actionRunning && this.stopState !== "idle";
    this.sendButton.hidden = showStop;
    this.sendButton.disabled = !snapshot.canSubmit || !this.input.value.trim();
    this.stopButton.hidden = !showStop;
    this.stopButton.disabled = !showStop || this.stopState === "stopping";
    this.stopLabel.textContent = this.stopState === "stopping" ? "Stopping…" : "Stop";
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
