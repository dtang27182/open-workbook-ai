import { acquireOpenRouterApiKey, ChatSession } from "../../backend/chat-session/chat-session";
import { ContentState } from "../../ui-component-library/content-state";
import { createApp } from "../../ui-component-library/create-app";
import { WelcomePage } from "./auth/welcome-page";
import { ChooseProviderPage } from "./auth/choose-provider-page";
import { AddApiKeyPage } from "./auth/add-api-key-page";
import { OpenRouterAuthPage } from "./auth/openrouter-auth-page";
import { ChatPage } from "./chat/chat-page";

const chatSession = new ChatSession();

export const app = createApp({
  backend: { chatSession, acquireOpenRouterApiKey },
  contentState: {
    modelProvider: new ContentState(chatSession.getProviderStatus()),
    chatSnapshot: new ContentState(chatSession.getSessionSnapshot()),
  },
  pages: {
    welcome: (mount) => new WelcomePage(mount),
    provider_selection: (mount) => new ChooseProviderPage(mount),
    open_ai_sign_in: (mount) => new AddApiKeyPage(mount, "openai"),
    open_router_sign_in: (mount) => new OpenRouterAuthPage(mount),
    open_router_key: (mount) => new AddApiKeyPage(mount, "openrouter"),
    chat_page: (mount) => new ChatPage(mount),
  },
});
