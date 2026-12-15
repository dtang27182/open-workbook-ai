import type { OpenRouterRequestBody } from "./inference-client";

export const openRouterMainModelOptions = [
  {
    label: "GPT-6.2 Sol",
    selectionKey: "gpt-6.2-sol",
    config: {
      model: "openai/gpt-6.2-sol:exacto",
      provider: { order: ["openai"], allow_fallbacks: false },
      reasoning: { effort: "medium" },
    },
  },
  {
    label: "GPT-6.2 Astra",
    selectionKey: "gpt-6.2-astra",
    config: {
      model: "openai/gpt-6.2-astra:exacto",
      provider: { order: ["openai"], allow_fallbacks: false },
      reasoning: { effort: "medium" },
    },
  },
  {
    label: "Claude Sonnet 5.5",
    selectionKey: "claude-sonnet-5.5",
    config: {
      model: "anthropic/claude-sonnet-5.5:nitro",
      reasoning: { effort: "medium" },
    },
  },
  {
    label: "Claude Opus 5.5",
    selectionKey: "claude-opus-5.5",
    config: {
      model: "anthropic/claude-opus-5.5:nitro",
      reasoning: { effort: "medium" },
    },
  },
] as const;

export const openAiMainModelOptions = [
  {
    label: "GPT-6.2 Sol",
    selectionKey: "gpt-6.2-sol",
    config: { model: "gpt-6.2-sol", reasoning: { effort: "medium" } },
  },
  {
    label: "GPT-6.2 Astra",
    selectionKey: "gpt-6.2-astra",
    config: { model: "gpt-6.2-astra", reasoning: { effort: "medium" } },
  },
] as const;

export const anthropicMainModelOptions = [
  {
    label: "Claude Sonnet 5.5",
    selectionKey: "claude-sonnet-5.5",
    config: { model: "claude-sonnet-5-5", reasoning: { effort: "medium" } },
  },
  {
    label: "Claude Opus 5.5",
    selectionKey: "claude-opus-5.5",
    config: { model: "claude-opus-5-5", reasoning: { effort: "medium" } },
  },
] as const;

export type MainModelOption =
  | (typeof anthropicMainModelOptions)[number]
  | (typeof openRouterMainModelOptions)[number]
  | (typeof openAiMainModelOptions)[number];
export type MainModelConfig = Pick<OpenRouterRequestBody, "model" | "provider" | "reasoning">;
