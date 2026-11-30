interface ActivityErrorPayload {
  message?: unknown;
  requestId?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function ensureActivityResponseOk(
  response: Response,
  fallbackMessage: string,
): Promise<void> {
  if (response.ok) return;

  let payload: ActivityErrorPayload = {};
  try {
    const body: unknown = await response.json();
    if (isRecord(body)) payload = body;
  } catch {
    // A non-JSON response still gets a safe, status-specific message.
  }

  const bodyMessage = typeof payload.message === "string" ? payload.message : "";
  const requestIdFromBody = typeof payload.requestId === "string" ? payload.requestId : "";
  const requestId = response.headers.get("x-request-id") || requestIdFromBody;

  if (response.status === 400 && bodyMessage) throw new Error(bodyMessage);
  if (response.status === 401) throw new Error("Сессия завершилась. Войдите в приложение снова.");
  if (response.status === 403) {
    throw new Error("Недостаточно прав для просмотра этой сводки. Обратитесь к администратору.");
  }
  if (response.status >= 500) {
    throw new Error(
      requestId
        ? `${fallbackMessage} Код обращения: ${requestId}.`
        : fallbackMessage,
    );
  }
  throw new Error(bodyMessage || fallbackMessage);
}

export async function parseActivityResponse<T>(
  response: Response,
  fallbackMessage: string,
): Promise<T> {
  await ensureActivityResponseOk(response, fallbackMessage);
  return response.json() as Promise<T>;
}
