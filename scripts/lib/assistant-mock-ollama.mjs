import { createServer } from "node:http";

export async function startAssistantMockOllama() {
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/api/tags") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ models: [{ name: "assistant-test-model" }] }));
      return;
    }

    if (request.method !== "POST" || request.url !== "/api/chat") {
      response.writeHead(404);
      response.end();
      return;
    }

    let rawBody = "";
    for await (const chunk of request) rawBody += chunk;
    const body = JSON.parse(rawBody);
    if (body.stream) {
      response.writeHead(200, { "Content-Type": "application/x-ndjson" });
      response.end(
        '{"message":{"content":"Тестовая сводка подготовлена."},"done":false}\n{"done":true}\n',
      );
      return;
    }

    const question = body.messages?.find((message) => message.role === "user")?.content ?? "";
    const requestedModule = question.match(/module=(opt|refueling|abroad|cashflow|warehouse|planning|budget|exchange)/)?.[1]
      ?? body.tools?.[0]?.function?.parameters?.properties?.module?.enum?.[0]
      ?? "opt";
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      message: {
        role: "assistant",
        content: "",
        tool_calls: [{
          type: "function",
          function: {
            name: "get_analytics_summary",
            arguments: {
              module: requestedModule,
              startDate: "2026-01-01",
              endDate: "2026-01-31",
            },
          },
        }],
      },
    }));
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine the mock Ollama address.");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
