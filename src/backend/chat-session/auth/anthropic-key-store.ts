/* global window */

const ANTHROPIC_API_KEY_STORAGE_KEY = "open-workbook-ai-anthropic-api-key";

export class AnthropicKeyStore {
  private apiKey: string | undefined;

  constructor() {
    if (typeof window !== "undefined") {
      this.apiKey = window.localStorage.getItem(ANTHROPIC_API_KEY_STORAGE_KEY) || undefined;
    }
  }

  set(apiKey: string): void {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ANTHROPIC_API_KEY_STORAGE_KEY, apiKey);
    }
    this.apiKey = apiKey;
  }

  get(): string {
    if (this.apiKey === undefined) {
      throw new Error("Add an Anthropic API key before using your Anthropic account.");
    } else {
      return this.apiKey;
    }
  }

  hasKey(): boolean {
    return this.apiKey !== undefined;
  }

  clear(): void {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(ANTHROPIC_API_KEY_STORAGE_KEY);
    }
    this.apiKey = undefined;
  }
}
