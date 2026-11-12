import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { CheckCircle, Clock, AlertTriangle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

interface SyncStatusBannerProps {
  syncData: any;
  periodFrom: string;
  periodTo: string;
}

export function SyncStatusBanner({ syncData, periodFrom, periodTo }: SyncStatusBannerProps) {
  const latest = syncData?.latest;
  const recent = syncData?.recent;
  const { data: scenarios = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/planning/scenarios", periodFrom, periodTo],
    queryFn: async () => (await apiRequest("GET", `/api/planning/scenarios?periodFrom=${periodFrom}&periodTo=${periodTo}`)).json(),
  });
  const scenarioName = latest?.scenarioId
    ? scenarios.find((s) => s.id === latest.scenarioId)?.name || "Сценарий"
    : "Основной";

  if (!latest) {
    const wasCancelled = recent?.status === "cancelled" &&
      recent.periodFrom?.slice(0, 10) === periodFrom;
    if (!wasCancelled) return null;
    return (
      <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        План логистики отменён. Для этого месяца активного сценария нет.
      </div>
    );
  }

  const createdAt = latest.createdAt
    ? format(new Date(latest.createdAt), "dd.MM.yy HH:mm", { locale: ru })
    : "—";
  const density = Number(latest.averageDensity ?? 0.8);

  return (
    <div className="flex flex-col gap-2">
      {/* Main sync status */}
      <div
        className={cn(
          "flex items-center gap-3 rounded-md border px-4 py-2 text-sm",
          "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800",
        )}
      >
        <CheckCircle
          className={cn(
            "h-4 w-4 shrink-0",
            "text-green-600 dark:text-green-400",
          )}
        />
        <span
          className={cn(
            "text-green-800 dark:text-green-300",
          )}
        >
          В логистике актуален сценарий <strong>«{scenarioName}»</strong> · плотность{" "}
          <strong>{density.toFixed(3)} т/м³</strong>
          {latest.densityConfirmedAt ? " · подтверждена" : " · ожидает подтверждения"} · запуск {createdAt}
        </span>
      </div>
    </div>
  );
}
