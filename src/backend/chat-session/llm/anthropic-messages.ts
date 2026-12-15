/* global ReadableStream */

import { clarificationTool } from "./clarification-tool";
import { readServerSentEventData } from "./server-sent-events";

import type {
  OpenRouterFunctionCall,
  OpenRouterRequestBody,
  OpenRouterResponseBody,
  OpenRouterStreamResultEvent,
} from "./inference-client";

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: object }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "redacted_thinking"; data: string };

type Message = { content: ContentBlock[]; stop_reason: string | null };

export function buildAnthropicRequest(body: OpenRouterRequestBody) {
  // Only the current tool exchange shares the original (uncompacted) prompt prefix.
  let activeTurnStart = body.input.length;
  while (activeTurnStart > 0 && "type" in body.input[activeTurnStart - 1]) {
    activeTurnStart--;
  }
  const messages = body.input.map((item, index) => {
    if ("role" in item) {
      return { role: item.role, content: item.content };
    } else if (item.type === "function_call") {
      const saved = item.providerMetadata?.anthropic as ContentBlock[] | undefined;
      const content =
        index >= activeTurnStart && saved
          ? saved
          : [
              {
                type: "tool_use",
                id: item.call_id,
                name: item.name,
                input: JSON.parse(item.arguments),
              },
            ];
      return { role: "assistant", content };
    } else if (item.type === "function_call_output") {
      return {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: item.call_id, content: item.output }],
      };
    }
  });

  let tools = body.tools;
  let toolChoice: { type: string; disable_parallel_tool_use?: boolean } | undefined;
  if (body.tool_choice) {
    toolChoice = {
      type: body.tool_choice === "required" ? "any" : "auto",
      disable_parallel_tool_use: body.parallel_tool_calls === false,
    };
  } else if (
    !tools?.length &&
    body.input.some((item) => "type" in item && item.type === "function_call")
  ) {
    // Analysis may include earlier tool turns without offering a new clarification.
    tools = [clarificationTool];
    toolChoice = { type: "none" };
  }
  const format = (body.text as { format?: { type: string; schema?: object } })?.format;
  const effort = (body.reasoning as { effort?: string })?.effort;
  return {
    model: body.model,
    system: body.instructions,
    messages,
    max_tokens: body.max_output_tokens,
    stream: body.stream,
    output_config: {
      effort,
      format:
        format?.type === "json_schema" ? { type: "json_schema", schema: format.schema } : undefined,
    },
    tools: tools?.map(({ name, description, strict, parameters }) => ({
      name,
      description,
      strict,
      input_schema: parameters,
    })),
    tool_choice: toolChoice,
  };
}

export function normalizeAnthropicMessage(message: Message): OpenRouterResponseBody {
  if (message.stop_reason === "end_turn") {
    const text = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("");
    if (!text) throw new Error("Anthropic response did not include output text.");
    return { output: [{ content: [{ type: "output_text", text }] }] };
  } else if (message.stop_reason === "tool_use") {
    const call = message.content.find((block) => block.type === "tool_use");
    if (call?.name !== "ask_clarifying_question") {
      throw new Error("Anthropic response did not include the clarification tool call.");
    }
    const toolCall: OpenRouterFunctionCall = {
      type: "function_call",
      id: call.id,
      call_id: call.id,
      name: call.name,
      arguments: JSON.stringify(call.input),
      providerMetadata: { anthropic: message.content },
    };
    return { output: [toolCall] };
  } else {
    throw new Error(`Anthropic response ended without a usable result (${message.stop_reason}).`);
  }
}

type StreamDelta =
  | { type: "text_delta"; text: string }
  | { type: "thinking_delta"; thinking: string }
  | { type: "signature_delta"; signature: string }
  | { type: "input_json_delta"; partial_json: string };

type StreamEvent =
  | { type: "content_block_start"; index: number; content_block: ContentBlock }
  | { type: "content_block_delta"; index: number; delta: StreamDelta }
  | { type: "message_delta"; delta: { stop_reason?: string } }
  | { type: "message_stop" }
  | { type: "error"; error: { message: string } };

export async function* readAnthropicStream(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<OpenRouterStreamResultEvent> {
  const message: Message = { content: [], stop_reason: null };
  const inputFragments = new Map<number, string>();
  let outputText = "";
  for await (const data of readServerSentEventData(body)) {
    const event: StreamEvent = JSON.parse(data);
    if (event.type === "content_block_start") {
      message.content[event.index] = event.content_block;
      if (event.content_block.type === "text" && event.content_block.text) {
        outputText += event.content_block.text;
        yield { type: "output_text", outputText };
      }
    } else if (event.type === "content_block_delta") {
      const block = message.content[event.index];
      if (event.delta.type === "text_delta" && block.type === "text") {
        block.text += event.delta.text;
        outputText += event.delta.text;
        yield { type: "output_text", outputText };
      } else if (event.delta.type === "input_json_delta" && block.type === "tool_use") {
        inputFragments.set(
          event.index,
          (inputFragments.get(event.index) || "") + event.delta.partial_json
        );
      } else if (event.delta.type === "thinking_delta" && block.type === "thinking") {
        block.thinking += event.delta.thinking;
      } else if (event.delta.type === "signature_delta" && block.type === "thinking") {
        block.signature = event.delta.signature;
      }
    } else if (event.type === "message_delta" && event.delta.stop_reason) {
      message.stop_reason = event.delta.stop_reason;
    } else if (event.type === "message_stop") {
      if (message.stop_reason === "tool_use") {
        for (const [index, json] of inputFragments) {
          const block = message.content[index];
          if (block.type === "tool_use" && json) block.input = JSON.parse(json);
        }
      }
      yield { type: "complete", response: normalizeAnthropicMessage(message) };
      return;
    } else if (event.type === "error") {
      throw new Error(event.error.message);
    }
  }
  throw new Error("Anthropic response ended before completion.");
}
