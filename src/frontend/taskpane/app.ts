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

export function createTaskpaneApp(chatSession = new ChatSession()) {
  const app = createApp({
    backend: { chatSession, acquireOpenRouterApiKey },
    contentState: {
      modelProvider: new ContentState(chatSession.getProviderStatus()),
      chatSnapshot: new ContentState(chatSession.getSessionSnapshot()),
    },
    pages: {
      welcome: (mount: HTMLElement): WelcomePage => {
        return new WelcomePage(mount, app);
      },
      provider_selection: (mount: HTMLElement): ChooseProviderPage => {
        return new ChooseProviderPage(mount, app);
      },
      open_ai_sign_in: (mount: HTMLElement): AddApiKeyPage => {
        return new AddApiKeyPage(mount, "openai", app);
      },
      open_router_sign_in: (mount: HTMLElement): OpenRouterAuthPage => {
        return new OpenRouterAuthPage(mount, app);
      },
      open_router_key: (mount: HTMLElement): AddApiKeyPage => {
        return new AddApiKeyPage(mount, "openrouter", app);
      },
      chat_page: (mount: HTMLElement): ChatPage => {
        return new ChatPage(mount, app);
      },
      revisions_page: (mount: HTMLElement): RevisionsPage => {
        return new RevisionsPage(mount, app);
      },
    },
  });
  return app;
}
