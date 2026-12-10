/* global HTMLElement */

import { acquireOpenRouterApiKey, ChatSession } from "../../backend/chat-session/chat-session";
import { ContentState } from "../../ui-component-library/content-state";
import { createApp } from "../../ui-component-library/create-app";
import { WelcomePage } from "./auth/welcome-page";
import { ChooseProviderPage } from "./auth/choose-provider-page";
import { AddApiKeyPage } from "./auth/add-api-key-page";
import { OpenRouterAuthPage } from "./auth/openrouter-auth-page";
import { ChatPage } from "./chat/chat-page";
import { RevisionsPage } from "./revisions/revisions-page";

export type TaskpaneApp = ReturnType<typeof createTaskpaneApp>;

export let app: TaskpaneApp;

export function createTaskpaneApp(chatSession?: ChatSession) {
  if (app !== undefined) throw new Error("Task pane app is already initialized");
  const session = chatSession ?? new ChatSession();
  const instance = createApp({
    backend: { chatSession: session, acquireOpenRouterApiKey },
    contentState: {
      modelProvider: new ContentState(session.getProviderStatus()),
      chatSnapshot: new ContentState(session.getSessionSnapshot()),
    },
    pages: {
      welcome: (mount: HTMLElement): WelcomePage => {
        return new WelcomePage(mount);
      },
      provider_selection: (mount: HTMLElement): ChooseProviderPage => {
        return new ChooseProviderPage(mount);
      },
      open_ai_sign_in: (mount: HTMLElement): AddApiKeyPage => {
        return new AddApiKeyPage(mount, "openai");
      },
      open_router_sign_in: (mount: HTMLElement): OpenRouterAuthPage => {
        return new OpenRouterAuthPage(mount);
      },
      open_router_key: (mount: HTMLElement): AddApiKeyPage => {
        return new AddApiKeyPage(mount, "openrouter");
      },
      anthropic_sign_in: (mount: HTMLElement): AddApiKeyPage => {
        return new AddApiKeyPage(mount, "anthropic");
      },
      chat_page: (mount: HTMLElement): ChatPage => {
        return new ChatPage(mount);
      },
      revisions_page: (mount: HTMLElement): RevisionsPage => {
        return new RevisionsPage(mount);
      },
    },
  });
  app = instance;
  return instance;
}
