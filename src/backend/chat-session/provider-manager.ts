import { OpenrouterKeyStore } from "./auth/openrouter-api-key";
import { OpenAIKeyStore } from "./auth/openai-key-store";
import { AnthropicKeyStore } from "./auth/anthropic-key-store";
import type { MainModelId, ModelProvider } from "./chat-session";
import {
  type MainModelOption,
  anthropicMainModelOptions,
  openAiMainModelOptions,
  openRouterMainModelOptions,
} from "./llm/main-model-options";
import {
  anthropicFormulaInferenceConfigs,
  openAiFormulaInferenceModelConfigs,
  openRouterFormulaInferenceModelConfigs,
} from "./llm/formula-inference";

type SignedInProvider =
  | { provider: "openai"; keyStore: OpenAIKeyStore; endpoint: string; displayName: "OpenAI" }
  | {
      provider: "openrouter";
      keyStore: OpenrouterKeyStore;
      endpoint: string;
      displayName: "OpenRouter";
    }
  | {
      provider: "anthropic";
      keyStore: AnthropicKeyStore;
      endpoint: string;
      displayName: "Anthropic";
    };

export class ProviderManager {
  private readonly openrouterKeyStore: OpenrouterKeyStore;
  private readonly openAiKeyStore: OpenAIKeyStore;
  private readonly anthropicKeyStore: AnthropicKeyStore;
  private model: MainModelOption | undefined;

  constructor(
    openrouterKeyStore = new OpenrouterKeyStore(),
    openAiKeyStore = new OpenAIKeyStore(),
    anthropicKeyStore = new AnthropicKeyStore()
  ) {
    this.openrouterKeyStore = openrouterKeyStore;
    this.openAiKeyStore = openAiKeyStore;
    this.anthropicKeyStore = anthropicKeyStore;
    this.selectModelForProvider();
  }

  signIn(provider: ModelProvider, apiKey: string): void {
    if (provider === "openai") {
      this.openAiKeyStore.set(apiKey);
      this.openrouterKeyStore.clear();
      this.anthropicKeyStore.clear();
    } else if (provider === "openrouter") {
      this.openrouterKeyStore.set(apiKey);
      this.openAiKeyStore.clear();
      this.anthropicKeyStore.clear();
    } else if (provider === "anthropic") {
      this.anthropicKeyStore.set(apiKey);
      this.openAiKeyStore.clear();
      this.openrouterKeyStore.clear();
    }
    this.selectModelForProvider();
  }

  signOut(): void {
    const active = this.getProvider();
    if (active !== undefined) {
      active.keyStore.clear();
    }
  }

  getProvider(): SignedInProvider | undefined {
    const configured: SignedInProvider[] = [];
    if (this.openAiKeyStore.hasKey()) {
      configured.push({
        provider: "openai",
        keyStore: this.openAiKeyStore,
        endpoint: "https://api.openai.com/v1/responses",
        displayName: "OpenAI",
      });
    }
    if (this.openrouterKeyStore.hasKey()) {
      configured.push({
        provider: "openrouter",
        keyStore: this.openrouterKeyStore,
        endpoint: "https://openrouter.ai/api/v1/responses",
        displayName: "OpenRouter",
      });
    }
    if (this.anthropicKeyStore.hasKey()) {
      configured.push({
        provider: "anthropic",
        keyStore: this.anthropicKeyStore,
        endpoint: "https://api.anthropic.com/v1/messages",
        displayName: "Anthropic",
      });
    }
    if (configured.length > 1) {
      const names = configured.map((entry) => entry.displayName);
      const providers = names.length === 2 ? `Both ${names.join(" and ")}` : names.join(", ");
      throw new Error(`${providers} API keys are configured.`);
    } else {
      return configured[0];
    }
  }

  setModel(modelId: MainModelId): void {
    this.model = this.getModelOptions().find((option) => option.config.model === modelId)!;
  }

  getModel(): MainModelOption {
    if (this.model === undefined) {
      throw new Error("Sign in before selecting a model.");
    } else {
      return this.model;
    }
  }

  getModelOptions(): readonly MainModelOption[] {
    const provider = this.getProvider()?.provider;
    if (provider === "openai") {
      return openAiMainModelOptions;
    } else if (provider === "openrouter") {
      return openRouterMainModelOptions;
    } else if (provider === "anthropic") {
      return anthropicMainModelOptions;
    }
    return [];
  }

  getPreprocessModelConfigs() {
    const provider = this.getProvider()?.provider;
    if (provider === "openai") {
      return openAiFormulaInferenceModelConfigs;
    } else if (provider === "openrouter") {
      return openRouterFormulaInferenceModelConfigs;
    } else if (provider === "anthropic") {
      return anthropicFormulaInferenceConfigs;
    }
    throw new Error("Sign in before sending a request.");
  }

  private selectModelForProvider(): void {
    const options = this.getModelOptions();
    this.model =
      options.find((option) => option.selectionKey === this.model?.selectionKey) || options[0];
  }
}
