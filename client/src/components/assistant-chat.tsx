import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Bot, Loader2, MessageSquare, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";

interface AssistantStatus {
  enabled: boolean;
  configured: boolean;
  available: boolean;
  model?: string | null;
  message?: string;
}

interface AssistantSource {
  title: string;
  period: { startDate: string; endDate: string };
  module: "opt" | "refueling" | "cashflow" | "warehouse" | "planning" | "budget" | "exchange";
  reportUrl: string;
  metrics: Record<string, number>;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: AssistantSource[];
  failed?: boolean;
}

function formatNumber(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits }).format(value);
}

const assistantMetricLabels: Record<string, { label: string; unit?: string; digits?: number }> = {
  operationCount: { label: "Операций", digits: 0 },
  totalRevenue: { label: "Выручка", unit: " ₽" },
  totalProfit: { label: "Прибыль", unit: " ₽" },
  totalVolumeTonnes: { label: "Объём", unit: " т", digits: 5 },
  averageMargin: { label: "Средняя маржа", unit: "%" },
  totalAmount: { label: "Стоимость сделок", unit: " ₽" },
  averagePricePerTon: { label: "Средняя цена", unit: " ₽/т" },
  inflow: { label: "Поступления", unit: " ₽" },
  outflow: { label: "Расходы", unit: " ₽" },
  netCashflow: { label: "Чистый поток", unit: " ₽" },
  receivedTonnes: { label: "Приход", unit: " т", digits: 5 },
  issuedTonnes: { label: "Расход", unit: " т", digits: 5 },
  netVolumeTonnes: { label: "Изменение запасов", unit: " т", digits: 5 },
  plannedIncomeTonnes: { label: "План поступлений", unit: " т", digits: 5 },
  plannedExpenseTonnes: { label: "План расходов", unit: " т", digits: 5 },
  netPlannedTonnes: { label: "Чистый план", unit: " т", digits: 5 },
  monthCount: { label: "Месяцев", digits: 0 },
  salesVolumeTonnes: { label: "План продаж", unit: " т", digits: 5 },
  totalExpenses: { label: "Расходы", unit: " ₽" },
  netProfit: { label: "Чистая прибыль", unit: " ₽" },
};

function AssistantSources({ sources }: { sources: AssistantSource[] }) {
  return (
    <div className="mt-3 rounded-md border bg-muted/40 p-3 text-xs">
      {sources.map((source) => (
        <div key={`${source.module}-${source.period.startDate}-${source.period.endDate}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{source.title}</span>
            <a className="text-primary underline underline-offset-2" href={source.reportUrl}>
              Открыть отчёт
            </a>
          </div>
          <p className="mt-1 text-muted-foreground">
            {source.period.startDate} — {source.period.endDate}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            {Object.entries(source.metrics)
              .filter(([key, value]) => assistantMetricLabels[key] && Number.isFinite(value))
              .map(([key, value]) => {
                const metric = assistantMetricLabels[key];
                return (
                  <div key={key}>
                    <dt className="inline text-muted-foreground">{metric.label}: </dt>
                    <dd className="inline">{formatNumber(value, metric.digits)}{metric.unit ?? ""}</dd>
                  </div>
                );
              })}
          </dl>
        </div>
      ))}
    </div>
  );
}

function readSseBlock(block: string): { event: string; data: unknown } | null {
  const lines = block.split(/\r?\n/);
  const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
  const data = lines.filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");
  if (!event || !data) return null;
  try {
    return { event, data: JSON.parse(data) as unknown };
  } catch {
    return null;
  }
}

export function AssistantChat({ canAccess }: { canAccess: boolean }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const scrollViewportRef = useRef<HTMLDivElement>(null);

  const statusQuery = useQuery<AssistantStatus>({
    queryKey: ["/api/assistant/status"],
    queryFn: async () => {
      const response = await fetch("/api/assistant/status", { credentials: "include" });
      if (!response.ok) throw new Error("Статус помощника недоступен");
      return response.json();
    },
    enabled: open && canAccess,
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  });

  useEffect(() => {
    const viewport = scrollViewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [messages]);

  const updateMessage = (id: string, update: (message: ChatMessage) => ChatMessage) => {
    setMessages((current) => current.map((message) => message.id === id ? update(message) : message));
  };

  const submitQuestion = async (event: FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || isSending || !statusQuery.data?.enabled) return;

    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: text };
    const answerId = crypto.randomUUID();
    setMessages((current) => [
      ...current,
      userMessage,
      { id: answerId, role: "assistant", content: "" },
    ]);
    setQuestion("");
    setIsSending(true);

    try {
      const response = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ question: text }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Не удалось выполнить запрос");
      }
      if (!response.body) throw new Error("Поток ответа недоступен");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedError = false;
      const handleBlock = (block: string) => {
        const parsed = readSseBlock(block);
        if (!parsed) return;
        const payload = parsed.data as { content?: string; sources?: AssistantSource[]; message?: string };
        if (parsed.event === "delta" && typeof payload.content === "string") {
          updateMessage(answerId, (message) => ({ ...message, content: message.content + payload.content }));
        } else if (parsed.event === "sources" && Array.isArray(payload.sources)) {
          updateMessage(answerId, (message) => ({ ...message, sources: payload.sources }));
        } else if (parsed.event === "error") {
          receivedError = true;
          updateMessage(answerId, (message) => ({
            ...message,
            content: payload.message || "Не удалось обработать запрос",
            failed: true,
          }));
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? "";
        blocks.forEach(handleBlock);
        if (done) break;
      }
      if (buffer.trim()) handleBlock(buffer);
      if (receivedError) return;
    } catch (error) {
      updateMessage(answerId, (message) => ({
        ...message,
        content: error instanceof Error ? error.message : "Не удалось выполнить запрос",
        failed: true,
      }));
    } finally {
      setIsSending(false);
    }
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  if (!canAccess) return null;

  const status = statusQuery.data;
  const unavailableMessage = !status
    ? statusQuery.isLoading
      ? "Проверяю локальную модель…"
      : statusQuery.error instanceof Error
        ? statusQuery.error.message
        : "Не удалось проверить локальную модель."
    : status.message
      || (!status.configured
        ? "Локальная модель не настроена. Администратору нужно задать приватный OLLAMA_BASE_URL."
        : !status.available
          ? `Модель ${status.model || ""} недоступна или ещё не загружена на Ollama-сервер.`
          : "");

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Открыть ИИ-помощника">
          <MessageSquare className="h-4 w-4" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-[min(100vw,560px)] flex-col gap-0 p-0 sm:max-w-none">
        <SheetHeader className="border-b px-5 py-4 pr-12 text-left">
          <SheetTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5" />
            ИИ-помощник
          </SheetTitle>
          <SheetDescription>
            Сводки по доступным аналитическим данным. Запрос обрабатывается локальной моделью; история не сохраняется.
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col">
          {!status?.enabled && (
            <div className="mx-4 mt-4 flex gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{unavailableMessage}</span>
            </div>
          )}

          <div ref={scrollViewportRef} className="min-h-0 flex-1 overflow-y-auto px-4">
            {messages.length === 0 ? (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 py-12 text-center">
                <Bot className="h-9 w-9 text-muted-foreground" />
                <p className="font-medium">Что нужно посчитать?</p>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Например: «Сводка по ОПТ с 1 по 30 июня 2026 года».
                </p>
              </div>
            ) : (
              <div className="space-y-4 py-4">
                {messages.map((message) => (
                  <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[92%] rounded-lg px-3 py-2 text-sm ${
                      message.role === "user"
                        ? "bg-primary text-primary-foreground"
                        : message.failed
                          ? "border border-destructive/40 bg-destructive/5"
                          : "bg-muted"
                    }`}>
                      <p className="whitespace-pre-wrap break-words">{message.content || (isSending && message.role === "assistant" ? "Формирую сводку…" : "")}</p>
                      {message.sources?.length ? <AssistantSources sources={message.sources} /> : null}
                      {isSending && message.role === "assistant" && !message.content && (
                        <Loader2 className="mt-2 h-4 w-4 animate-spin" aria-label="Формирую ответ" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={submitQuestion} className="border-t p-4">
            <Textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Задайте вопрос и укажите период…"
              rows={3}
              maxLength={2_000}
              disabled={!status?.enabled || isSending}
              aria-label="Вопрос помощнику"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Каждый вопрос анализируется отдельно. Не вводите пароли и секреты.</p>
              <Button type="submit" size="icon" disabled={!status?.enabled || isSending || question.trim().length < 3} aria-label="Отправить вопрос">
                {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
