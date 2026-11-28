import assert from "node:assert/strict";
import test from "node:test";
import {
  getOllamaConfiguration,
  isPrivateOllamaUrl,
  planOllamaToolCall,
  streamOllamaAnswer,
} from "./ollama-client";

test("Ollama endpoints must be on a private or local network", () => {
  for (const url of [
    "http://localhost:11434",
    "http://ollama:11434",
    "http://ollama.internal:11434",
    "http://10.12.0.8:11434",
    "http://172.20.0.4:11434",
    "http://192.168.1.2:11434",
    "http://[::1]:11434",
  ]) {
    assert.equal(isPrivateOllamaUrl(url), true, url);
  }

  for (const url of [
    "https://api.example.com",
    "http://untrusted-host:11434",
    "http://8.8.8.8:11434",
    "http://user:password@ollama:11434",
    "http://ollama:11434/api",
    "http://ollama:11434?redirect=public",
    "file:///tmp/ollama",
  ]) {
    assert.equal(isPrivateOllamaUrl(url), false, url);
  }
});

test("Ollama configuration fails closed for public endpoints", () => {
  const previousBaseUrl = process.env.OLLAMA_BASE_URL;
  const previousModel = process.env.OLLAMA_MODEL;
  try {
    process.env.OLLAMA_BASE_URL = "https://api.example.com";
    process.env.OLLAMA_MODEL = "qwen3.5:9b";
    assert.equal(getOllamaConfiguration(), null);

    process.env.OLLAMA_BASE_URL = "http://ollama.internal:11434/";
    assert.deepEqual(getOllamaConfiguration(), {
      baseUrl: "http://ollama.internal:11434",
      model: "qwen3.5:9b",
    });
  } finally {
    if (previousBaseUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = previousBaseUrl;
    if (previousModel === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previousModel;
  }
});

test("Ollama tool planner sends only to the configured local endpoint", async () => {
  const previousBaseUrl = process.env.OLLAMA_BASE_URL;
  const previousModel = process.env.OLLAMA_MODEL;
  const originalFetch = globalThis.fetch;
  process.env.OLLAMA_BASE_URL = "http://ollama.internal:11434";
  process.env.OLLAMA_MODEL = "qwen3.5:9b";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "http://ollama.internal:11434/api/chat");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "qwen3.5:9b");
    assert.equal(body.stream, false);
    assert.equal(body.messages[0].role, "system");
    assert.equal(body.tools[0].function.name, "get_analytics_summary");
    return new Response(JSON.stringify({
      message: {
        role: "assistant",
        content: "",
        tool_calls: [{ type: "function", function: { name: "get_analytics_summary", arguments: { module: "opt" } } }],
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const response = await planOllamaToolCall(
      [{ role: "system", content: "Use the approved tool." }],
      [{
        type: "function",
        function: { name: "get_analytics_summary", description: "Aggregate report", parameters: { type: "object" } },
      }],
    );
    assert.equal(response.message?.tool_calls?.[0]?.function.name, "get_analytics_summary");
  } finally {
    globalThis.fetch = originalFetch;
    if (previousBaseUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = previousBaseUrl;
    if (previousModel === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previousModel;
  }
});

test("Ollama streaming client forwards response chunks and handles NDJSON", async () => {
  const previousBaseUrl = process.env.OLLAMA_BASE_URL;
  const previousModel = process.env.OLLAMA_MODEL;
  const originalFetch = globalThis.fetch;
  process.env.OLLAMA_BASE_URL = "http://ollama:11434";
  process.env.OLLAMA_MODEL = "qwen3.5:9b";
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.stream, true);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"message":{"content":"Прибыль "},"done":false}\n'));
        controller.enqueue(new TextEncoder().encode('{"message":{"content":"составила 100 ₽."},"done":false}\n'));
        controller.enqueue(new TextEncoder().encode('{"done":true}\n'));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { "Content-Type": "application/x-ndjson" } });
  };

  try {
    const chunks: string[] = [];
    await streamOllamaAnswer([{ role: "user", content: "Сводка" }], (chunk) => chunks.push(chunk));
    assert.deepEqual(chunks, ["Прибыль ", "составила 100 ₽."]);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousBaseUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = previousBaseUrl;
    if (previousModel === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previousModel;
  }
});
