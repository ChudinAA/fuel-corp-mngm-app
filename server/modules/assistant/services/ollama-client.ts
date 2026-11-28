import { isIP } from "node:net";

export interface OllamaToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_name?: string;
  tool_calls?: Array<{
    type?: "function";
    function: {
      index?: number;
      name: string;
      arguments: unknown;
    };
  }>;
}

interface OllamaChatResponse {
  message?: OllamaMessage;
  error?: string;
}

interface OllamaTagsResponse {
  models?: Array<{ name?: string; model?: string }>;
}

const REQUEST_TIMEOUT_MS = 90_000;
const STATUS_TIMEOUT_MS = 3_000;

export interface OllamaConfiguration {
  baseUrl: string;
  model: string;
}

export class OllamaClientError extends Error {
  constructor(
    public readonly code:
      | "model_not_configured"
      | "model_unavailable"
      | "model_timeout"
      | "model_invalid_response",
  ) {
    super(code);
    this.name = "OllamaClientError";
  }
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = hostname.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  return octets[0] === 10
    || octets[0] === 127
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168);
}

export function isPrivateOllamaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol)) return false;
    if (url.username || url.password || url.search || url.hash || (url.pathname !== "" && url.pathname !== "/")) {
      return false;
    }

    const ipv6Private = isIP(hostname) === 6
      && (hostname === "::1" || hostname.startsWith("fc") || hostname.startsWith("fd"));
    if (hostname === "localhost" || ipv6Private || isPrivateIpv4(hostname)) {
      return true;
    }

    // Only the explicitly documented Ollama service name is allowed without
    // a private DNS suffix; arbitrary single-label hosts could resolve via a
    // corporate search domain and must not receive business prompts.
    return hostname === "ollama"
      || hostname.endsWith(".internal")
      || hostname.endsWith(".local")
      || hostname.endsWith(".localhost");
  } catch {
    return false;
  }
}

export function getOllamaConfiguration(): OllamaConfiguration | null {
  const rawBaseUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (!rawBaseUrl || !isPrivateOllamaUrl(rawBaseUrl)) return null;

  return {
    baseUrl: rawBaseUrl.replace(/\/+$/, ""),
    model: process.env.OLLAMA_MODEL?.trim() || "qwen3.5:9b",
  };
}

function endpoint(config: OllamaConfiguration, path: string): string {
  return `${config.baseUrl}${path}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<{ response: Response; timeoutSignal: AbortSignal }> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;

  try {
    const response = await fetch(url, { ...init, signal });
    return { response, timeoutSignal };
  } catch {
    if (parentSignal?.aborted) throw new OllamaClientError("model_unavailable");
    throw new OllamaClientError(timeoutSignal.aborted ? "model_timeout" : "model_unavailable");
  }
}

export async function checkOllamaModel(): Promise<{
  configured: boolean;
  available: boolean;
  model: string | null;
}> {
  const config = getOllamaConfiguration();
  if (!config) return { configured: false, available: false, model: null };

  try {
    const { response } = await fetchWithTimeout(
      endpoint(config, "/api/tags"),
      { method: "GET" },
      STATUS_TIMEOUT_MS,
    );
    if (!response.ok) return { configured: true, available: false, model: config.model };
    const body = await response.json() as OllamaTagsResponse;
    const modelReady = (body.models ?? []).some((model) => {
      const name = model.name ?? model.model ?? "";
      return name === config.model;
    });
    return { configured: true, available: modelReady, model: config.model };
  } catch {
    return { configured: true, available: false, model: config.model };
  }
}

export async function planOllamaToolCall(
  messages: OllamaMessage[],
  tools: OllamaToolDefinition[],
  signal?: AbortSignal,
): Promise<OllamaChatResponse> {
  const config = getOllamaConfiguration();
  if (!config) throw new OllamaClientError("model_not_configured");

  let response: Response;
  let timeoutSignal: AbortSignal | undefined;
  try {
    const result = await fetchWithTimeout(
      endpoint(config, "/api/chat"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          messages,
          tools,
          stream: false,
          options: { temperature: 0, num_predict: 512 },
        }),
      },
      REQUEST_TIMEOUT_MS,
      signal,
    );
    response = result.response;
    timeoutSignal = result.timeoutSignal;
  } catch (error) {
    if (error instanceof OllamaClientError) throw error;
    throw new OllamaClientError("model_unavailable");
  }

  if (!response.ok) throw new OllamaClientError("model_unavailable");
  try {
    const body = await response.json() as OllamaChatResponse;
    if (!body.message || typeof body.message.content !== "string") {
      throw new OllamaClientError("model_invalid_response");
    }
    return body;
  } catch (error) {
    if (error instanceof OllamaClientError) throw error;
    if (timeoutSignal?.aborted) throw new OllamaClientError("model_timeout");
    throw new OllamaClientError("model_invalid_response");
  }
}

export async function streamOllamaAnswer(
  messages: OllamaMessage[],
  onDelta: (content: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const config = getOllamaConfiguration();
  if (!config) throw new OllamaClientError("model_not_configured");

  let response: Response;
  let timeoutSignal: AbortSignal | undefined;
  try {
    const result = await fetchWithTimeout(
      endpoint(config, "/api/chat"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          messages,
          stream: true,
          options: { temperature: 0.1, num_predict: 768 },
        }),
      },
      REQUEST_TIMEOUT_MS,
      signal,
    );
    response = result.response;
    timeoutSignal = result.timeoutSignal;
  } catch (error) {
    if (error instanceof OllamaClientError) throw error;
    throw new OllamaClientError("model_unavailable");
  }

  if (!response.ok || !response.body) throw new OllamaClientError("model_unavailable");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answerLength = 0;
  const MAX_ANSWER_LENGTH = 8_000;

  const consumeLine = (line: string) => {
    if (!line.trim()) return;
    let item: { message?: { content?: string }; done?: boolean; error?: string };
    try {
      item = JSON.parse(line);
    } catch {
      throw new OllamaClientError("model_invalid_response");
    }
    if (item.error) throw new OllamaClientError("model_unavailable");
    const delta = item.message?.content ?? "";
    if (delta) {
      answerLength += delta.length;
      if (answerLength > MAX_ANSWER_LENGTH) {
        throw new OllamaClientError("model_invalid_response");
      }
      onDelta(delta);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) consumeLine(line);
      if (done) break;
    }
    if (buffer.trim()) consumeLine(buffer);
  } catch (error) {
    if (signal?.aborted) throw new OllamaClientError("model_unavailable");
    if (timeoutSignal?.aborted) throw new OllamaClientError("model_timeout");
    if (error instanceof OllamaClientError) throw error;
    throw new OllamaClientError("model_unavailable");
  } finally {
    reader.releaseLock();
  }
}
