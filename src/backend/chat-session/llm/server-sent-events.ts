/* global ReadableStream, TextDecoder */

import { createParser } from "eventsource-parser";

export async function* readServerSentEventData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const events: string[] = [];
  const parser = createParser({ onEvent: (event) => events.push(event.data) });
  let ended = false;
  try {
    while (!ended) {
      const { done, value } = await reader.read();
      ended = done;
      parser.feed(decoder.decode(value, { stream: !done }));
      yield* events;
      events.length = 0;
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
