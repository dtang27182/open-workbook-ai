import { ProviderManager } from "../src/backend/chat-session/provider-manager";
import {
  ChatSession,
  type ChatMessageTranscriptItem,
  type ModelProvider,
} from "../src/backend/chat-session/chat-session";
import type { ExcelApi } from "../src/backend/chat-session/excel-manager";
import type { ChatState } from "../src/backend/chat-session/chat-session-state";
import { OpenrouterKeyStore } from "../src/backend/chat-session/auth/openrouter-api-key";
import { OpenAIKeyStore } from "../src/backend/chat-session/auth/openai-key-store";

declare global {
  var loadTaskpaneModuleForTest: () => typeof import("./taskpane-module");
}

export function createTaskpaneAppForTest(chatSession = new ChatSession()) {
  return loadTaskpaneModuleForTest().createTaskpaneApp(chatSession);
}

export function createChatWindowForTest(
  excelApi: ExcelApi,
  keyStore: OpenrouterKeyStore,
  openAiKeyStore: OpenAIKeyStore = new OpenAIKeyStore(),
  configuredProvider: ModelProvider = "openrouter"
) {
  const providerManager = new ProviderManager(keyStore, openAiKeyStore);
  if (providerManager.getProvider() === undefined) {
    providerManager.signIn(configuredProvider, "test-key");
  }
  const session = new ChatSession(providerManager, excelApi);
  const app = createTaskpaneAppForTest(session);
  const mount = document.createElement("div");
  app.initialize(mount, "chat_page");
  return { app, mount, session };
}

export type ChatHarness = ReturnType<typeof createChatWindowForTest>;

export function getChatStateForTest(chatWindow: ChatHarness): ChatState {
  // Keep test inspection here rather than adding state accessors to the production API.
  return chatWindow.session["state"].chatState;
}

export async function runChatButtonForTest(
  chatWindow: ChatHarness,
  selector: string
): Promise<void> {
  const button = chatWindow.mount.querySelector<HTMLButtonElement>(selector)!;
  await button.onclick!(new window.PointerEvent("click"));
}

export async function submitChatMessageForTest(chatWindow: ChatHarness, message: string) {
  const form = chatWindow.mount.querySelector<HTMLFormElement>("#chat-form")!;
  form.querySelector<HTMLTextAreaElement>("textarea")!.value = message;
  await form.onsubmit!(new window.SubmitEvent("submit", { cancelable: true }));
  const chatState = getChatStateForTest(chatWindow);
  const responseEntry = chatState.transcript
    .filter((entry): entry is ChatMessageTranscriptItem => entry.kind === "message")
    .at(-1)!;
  return {
    message: responseEntry.text,
    didCreateDiff: chatState.pendingEdit !== undefined,
  };
}
