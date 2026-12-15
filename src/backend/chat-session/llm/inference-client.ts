/* global AbortController, AbortSignal, console, fetch, ReadableStream */

import { readServerSentEventData } from "./server-sent-events";
import {
  buildAnthropicRequest,
  normalizeAnthropicMessage,
  readAnthropicStream,
} from "./anthropic-messages";
import type { ModelSpreadsheetResponse } from "./llm-manager";
import { ProviderManager } from "../provider-manager";

export type OpenRouterMessage = { role: string; content: string };

export type OpenRouterFunctionCall = {
  type: "function_call";
  id: string;
  call_id: string;
  name: "ask_clarifying_question";
  arguments: string;
  providerMetadata?: Readonly<Record<string, unknown>>;
};

export type OpenRouterFunctionCallOutput = {
  type: "function_call_output";
  call_id: string;
  output: string;
};

export type OpenRouterInputItem =
  | OpenRouterMessage
  | (OpenRouterFunctionCall & { content?: never })
  | (OpenRouterFunctionCallOutput & { content?: never });

export type OpenRouterOutputItem =
  | { type?: string; content?: Array<{ type?: string; text?: string }> }
  | (OpenRouterFunctionCall & { content?: never });

export type OpenRouterFunctionTool = {
  type: "function";
  name: string;
  description: string;
  strict: boolean;
  parameters: object;
};

export type OpenRouterRequestBody = {
  model: string;
  provider?: object;
  instructions: string;
  input: OpenRouterInputItem[];
  text?: object;
  max_output_tokens: number;
  reasoning?: object;
  tools?: OpenRouterFunctionTool[];
  tool_choice?: "auto" | "required";
  parallel_tool_calls?: boolean;
  max_tool_calls?: number;
  stream?: boolean;
};

export type OpenRouterResponseBody = {
  ok?: boolean;
  status?: string;
  error?: { message?: string };
  incomplete_details?: { reason?: string };
  output?: OpenRouterOutputItem[];
};

export type OpenRouterStreamEvent = {
  type?: string;
  response?: OpenRouterResponseBody;
  delta?: string;
  item?: OpenRouterOutputItem;
  item_id?: string;
  arguments?: string;
  error?: { message?: string };
  choices?: Array<{ delta?: { content?: string } }>;
};

export type OpenRouterStreamResultEvent =
  | { type: "output_text"; outputText: string }
  | { type: "complete"; response: OpenRouterResponseBody };

export class InferenceRequestCanceledError extends Error {
  constructor() {
    super("Inference request canceled.");
  }
}

export class InferenceClient {
  private readonly providerManager: ProviderManager;
  private activeController?: AbortController;

  constructor(providerManager: ProviderManager) {
    this.providerManager = providerManager;
  }

  cancelActiveRequest(): void {
    this.activeController?.abort(new InferenceRequestCanceledError());
  }

  async request(requestBody: OpenRouterRequestBody): Promise<OpenRouterResponseBody> {
    const signal = this.startCancellableRequest();
    const requestStartTime = Date.now();
    try {
      const { provider, response } = await this.sendRequestToProvider(requestBody, signal);
      const payload = await response.json();
      signal.throwIfAborted();
      const result = provider === "anthropic" ? normalizeAnthropicMessage(payload) : payload;
      logInferenceResponse(result);
      console.log("Inference request duration (s):", (Date.now() - requestStartTime) / 1000);
      if (result.status === "failed") {
        throw new Error(result.error?.message || "Inference request failed.");
      } else if (result.status === "incomplete") {
        throw new Error(result.incomplete_details?.reason || "Inference response was incomplete.");
      }

      return result;
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    }
  }

  async *requestStreamEvents(
    requestBody: OpenRouterRequestBody
  ): AsyncGenerator<OpenRouterStreamResultEvent> {
    const signal = this.startCancellableRequest();
    const streamingRequestBody = { ...requestBody, stream: true };
    const requestStartTime = Date.now();
    try {
      const { provider, response } = await this.sendRequestToProvider(streamingRequestBody, signal);
      const events =
        provider === "anthropic"
          ? readAnthropicStream(response.body!)
          : readOpenRouterStream(response.body!);

      for await (const event of events) {
        signal.throwIfAborted();
        if (event.type === "complete") {
          logInferenceResponse(event.response);
          console.log("Inference request duration (s):", (Date.now() - requestStartTime) / 1000);
        }
        yield event;
      }
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    }
  }

  private startCancellableRequest(): AbortSignal {
    this.activeController = new AbortController();
    return this.activeController.signal;
  }

  private async sendRequestToProvider(requestBody: OpenRouterRequestBody, signal: AbortSignal) {
    const active = this.providerManager.getProvider();
    if (active === undefined) {
      throw new Error("Sign in before sending a request.");
    }
    const apiKey = active.keyStore.get();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const responsesBody = { ...requestBody, input: requestBody.input.map(responsesInputItem) };
    let body: object;
    if (active.provider === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2026-10-21";
      headers["anthropic-dangerous-direct-browser-access"] = "true";
      body = buildAnthropicRequest(requestBody);
    } else if (active.provider === "openai" || active.provider === "openrouter") {
      headers.Authorization = `Bearer ${apiKey}`;
      body = responsesBody;
    }
    logInferenceRequest(responsesBody, active.displayName);
    const response = await fetch(active.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
    signal.throwIfAborted();

    if (response.status === 401) {
      if (active.keyStore.hasKey() && active.keyStore.get() === apiKey) {
        active.keyStore.clear();
      }
      throw new Error(`${active.displayName} rejected the API key.`);
    } else if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error?.message || `${active.displayName} request failed.`);
    }

    return { provider: active.provider, response };
  }
}

function responsesInputItem(item: OpenRouterInputItem): OpenRouterInputItem {
  if ("type" in item && item.type === "function_call") {
    const { type, id, call_id, name, arguments: args } = item;
    return { type, id, call_id, name, arguments: args };
  } else {
    return item;
  }
}

function logInferenceRequest(requestBody: OpenRouterRequestBody, providerName: string) {
  const { instructions, input, ...requestMetadata } = requestBody;
  console.info("Inference request:", { apiProvider: providerName, ...requestMetadata });
  console.dir({ inferenceRequestInput: { input, instructions } });
}

function logInferenceResponse(responseBody: OpenRouterResponseBody) {
  const { output, ...responseMetadata } = responseBody;
  console.info("Inference response:", responseMetadata);
  console.dir({
    inferenceResponseOutput: output?.map((item) =>
      "name" in item && item.type === "function_call" ? responsesInputItem(item) : item
    ),
  });
}

async function* readOpenRouterStream(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<OpenRouterStreamResultEvent> {
  let outputText = "";
  let functionCall: OpenRouterFunctionCall | undefined;
  let completed = false;
  let completedResponse: OpenRouterResponseBody | undefined;
  for await (const data of readServerSentEventData(body)) {
    const streamEvent = parseOpenRouterStreamEvent(data);
    if (!streamEvent) {
      continue;
    }
    if (streamEvent.error) {
      throw new Error(streamEvent.error.message || "OpenRouter request failed.");
    }
    if (streamEvent.type === "response.failed") {
      throw new Error(streamEvent.response?.error?.message || "Inference request failed.");
    } else if (streamEvent.type === "response.incomplete") {
      throw new Error(
        streamEvent.response?.incomplete_details?.reason || "Inference response was incomplete."
      );
    } else if (streamEvent.type === "response.completed") {
      completed = true;
      completedResponse = streamEvent.response;
    }
    const textDelta = extractStreamOutputText(streamEvent);
    functionCall = updateStreamFunctionCall(functionCall, streamEvent);
    if (textDelta) {
      outputText += textDelta;
      yield { type: "output_text", outputText };
    }
  }

  if (!completed) {
    throw new Error("Inference response ended before completion.");
  }

  const output: OpenRouterOutputItem[] = [
    {
      content: [{ type: "output_text", text: outputText }],
    },
  ];
  if (functionCall) {
    output.push(functionCall);
  }

  yield {
    type: "complete",
    response: completedResponse?.output ? completedResponse : { output },
  };
}

function parseOpenRouterStreamEvent(data: string) {
  if (!data || data === "[DONE]") {
    return undefined;
  }

  return JSON.parse(data) as OpenRouterStreamEvent;
}

function extractStreamOutputText(streamEvent: OpenRouterStreamEvent) {
  if (streamEvent.type === "response.output_text.delta" && streamEvent.delta) {
    return streamEvent.delta;
  }

  return streamEvent.choices?.[0]?.delta?.content || "";
}

function updateStreamFunctionCall(
  currentCall: OpenRouterFunctionCall | undefined,
  streamEvent: OpenRouterStreamEvent
): OpenRouterFunctionCall | undefined {
  if (
    (streamEvent.type === "response.output_item.added" ||
      streamEvent.type === "response.output_item.done") &&
    streamEvent.item?.type === "function_call"
  ) {
    return streamEvent.item as OpenRouterFunctionCall;
  }

  if (streamEvent.type === "response.function_call_arguments.done") {
    return {
      ...currentCall!,
      arguments: streamEvent.arguments!,
    };
  }

  return currentCall;
}

export function extractPartialMainQueryText(outputText: string) {
  const match = /"(?:answer|editExplanation)"\s*:\s*"/.exec(outputText);
  if (!match) {
    return "";
  }

  let text = "";
  let isEscaped = false;
  for (let i = match.index + match[0].length; i < outputText.length; i++) {
    const char = outputText[i];
    if (isEscaped) {
      text += char === "n" ? "\n" : char;
      isEscaped = false;
    } else if (char === "\\") {
      isEscaped = true;
    } else if (char === '"') {
      return text;
    } else {
      text += char;
    }
  }

  return text;
}

export function parseSpreadsheetResponse<T = ModelSpreadsheetResponse>(
  result: OpenRouterResponseBody
) {
  const reply = extractOpenRouterText(result);
  if (!reply) {
    throw new Error("OpenRouter response did not include output text.");
  }

  return {
    response: JSON.parse(reply) as T,
  };
}

export function extractOpenRouterText(result: OpenRouterResponseBody) {
  const parts: string[] = [];
  const output = result.output || [];

  output.forEach((item) => {
    (item.content || []).forEach((content) => {
      if (content.type === "output_text" && content.text) {
        parts.push(content.text);
      }
    });
  });

  return parts.join("\n").trim();
}
