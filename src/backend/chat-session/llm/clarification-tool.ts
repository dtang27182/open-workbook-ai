import type { OpenRouterFunctionTool } from "./inference-client";

export const clarificationTool: OpenRouterFunctionTool = {
  type: "function",
  name: "ask_clarifying_question",
  description:
    "Ask the spreadsheet user one concise question when missing information prevents a reliable answer or edit.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      question: {
        type: "string",
        description: "The single concise clarification question to show the spreadsheet user.",
      },
    },
    required: ["question"],
    additionalProperties: false,
  },
};
