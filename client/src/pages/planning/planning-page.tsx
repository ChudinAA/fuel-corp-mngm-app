import { useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ru } from "date-fns/locale";
import { History, Truck, CheckCircle2, Clock } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AuditPanel } from "@/components/audit-panel";
import { VolumesTab } from "./components/volumes-tab";
import { WarehousesPlanFactTab } from "./components/warehouses-plan-fact-tab";
import { ScenarioSelector } from "./components/scenario-selector";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";

export type PlanningPeriod = {
  from: Date;
  to: Date;
};

function getDefaultPeriod(): PlanningPeriod {
  const nextMonth = addMonths(new Date(), 1);
  return {
    from: startOfMonth(nextMonth),
    to: endOfMonth(nextMonth),
  };
}

function getQuickMonths() {
  const months = [];
  const now = new Date();
  for (let i = -6; i <= 6; i++) {
    const d = addMonths(now, i);
    months.push({
      label: format(d, "LLL yy", { locale: ru }),
      from: startOfMonth(d),
      to: endOfMonth(d),
    });
  }
  return months;
}

function toInputDate(d: Date) {
  return format(d, "yyyy-MM-dd");
}

export default function PlanningPage() {
  const [period, setPeriod] = useState<PlanningPeriod>(getDefaultPeriod());
  const [activeTab, setActiveTab] = useState("volumes");
  const [auditOpen, setAuditOpen] = useState(false);
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [densityDialogOpen, setDensityDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [averageDensity, setAverageDensity] = useState("0.8");
  const quickMonths = getQuickMonths();
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const qc = useQueryClient();

  const periodFrom = toInputDate(period.from);
  const periodTo = toInputDate(period.to);
  const changeMonth = (from: Date, to: Date) => {
    setPeriod({ from, to });
    setScenarioId(null);
  };

  // Check if this month+scenario is already synced
  const syncStatusKey = ["/api/logistics-plan/sync/status", periodFrom, periodTo, scenarioId];
  const { data: syncStatus } = useQuery<{ isActive: boolean; sync: any | null }>({
    queryKey: syncStatusKey,
    queryFn: () => {
      const params = new URLSearchParams({ periodFrom, periodTo });
      if (scenarioId) params.set("scenarioId", scenarioId);
      return apiRequest("GET", `/api/logistics-plan/sync/status?${params}`).then((r) => r.json());
    },
  });
  const { data: monthScenarios = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/planning/scenarios", periodFrom, periodTo],
    queryFn: () => apiRequest("GET", `/api/planning/scenarios?periodFrom=${periodFrom}&periodTo=${periodTo}`).then((r) => r.json()),
  });

  const isAlreadySynced = syncStatus?.isActive === true;
  const syncedAt = syncStatus?.sync?.updatedAt || syncStatus?.sync?.createdAt;
  const activeScenarioName = syncStatus?.sync?.scenarioId
    ? monthScenarios.find((s) => s.id === syncStatus.sync.scenarioId)?.name || "Сценарий"
    : "Основной";

  const syncMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/logistics-plan/sync", {
        periodFrom,
        periodTo,
        scenarioId: scenarioId || null,
        averageDensity: Number(averageDensity.replace(",", ".")),
      }).then((r) => r.json()),
    onSuccess: () => {
      toast({ title: "План синхронизирован с логистикой" });
      setDensityDialogOpen(false);
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync/status"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/calendar"] });
      navigate("/logistics-plan");
    },
    onError: (e: any) => toast({ title: e?.message || "Ошибка синхронизации", variant: "destructive" }),
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/logistics-plan/sync/cancel", {
      periodFrom,
      periodTo,
      scenarioId: syncStatus?.sync?.scenarioId || null,
    }).then((r) => r.json()),
    onSuccess: () => {
      setCancelDialogOpen(false);
      toast({ title: "Сценарий отменён", description: "Автоматические и ручные маршруты запуска удалены из активного плана." });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync/status"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/calendar"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync"] });
    },
    onError: (e: any) => toast({ title: e?.message || "Ошибка отмены сценария", variant: "destructive" }),
  });

  const isActiveMonth = (m: { from: Date; to: Date }) =>
    toInputDate(m.from) === toInputDate(period.from) &&
    toInputDate(m.to) === toInputDate(period.to);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Планирование
          </h1>
          <p className="text-sm text-muted-foreground">
            Планирование объёмов и остатков складов
          </p>
        </div>

        <div className="flex flex-col items-end gap-2">
          {/* Top row: action buttons */}
          <div className="flex items-start gap-2">
            {/* Sync button block */}
            <div className="flex flex-col items-end gap-0.5">
              <Button
                className={
                  isAlreadySynced
                    ? "bg-orange-500/60 text-white cursor-not-allowed opacity-70 hover:bg-orange-500/60"
                    : "bg-orange-500 hover:bg-orange-600 text-white shadow-sm"
                }
                size="sm"
                onClick={() => !isAlreadySynced && setDensityDialogOpen(true)}
                disabled={syncMutation.isPending || isAlreadySynced}
                data-testid="button-sync-logistics"
              >
                {isAlreadySynced ? (
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                ) : (
                  <Truck className="h-4 w-4 mr-2" />
                )}
                {syncMutation.isPending
                  ? "Синхронизация..."
                  : isAlreadySynced
                  ? "Запущен в логистику"
                  : "Запустить в план логистики"}
              </Button>
              {/* Sync status hint */}
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                {isAlreadySynced ? (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-green-500" />
                    Запущен: «{activeScenarioName}»
                    {syncedAt ? (
                      <>
                        {" "}·{" "}
                        {format(new Date(syncedAt), "dd.MM.yyyy HH:mm", { locale: ru })}
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    {syncStatus?.sync
                      ? <>Сейчас запущен сценарий «{activeScenarioName}»</>
                      : "Не запущен"}
                  </>
                )}
              </span>
            </div>
            {syncStatus?.sync && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelDialogOpen(true)}
                disabled={cancelMutation.isPending}
                data-testid="button-cancel-logistics-plan"
              >
                Отменить сценарий
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setAuditOpen(true)}
              data-testid="button-audit-history"
            >
              <History className="h-4 w-4 mr-2" />
              История
            </Button>
          </div>

          {/* Bottom row: scenario selector */}
          <ScenarioSelector
            selectedScenarioId={scenarioId}
            onScenarioChange={setScenarioId}
            periodFrom={periodFrom}
            periodTo={periodTo}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 border rounded-md p-4 bg-muted/20">
        <div className="flex flex-wrap gap-2">
          {quickMonths.map((m) => (
            <Button
              key={m.label}
              variant={isActiveMonth(m) ? "default" : "outline"}
              size="sm"
              onClick={() => changeMonth(m.from, m.to)}
              data-testid={`button-month-${m.label}`}
            >
              {m.label}
            </Button>
          ))}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="volumes" data-testid="tab-volumes">
            Объёмы
          </TabsTrigger>
          <TabsTrigger value="warehouses" data-testid="tab-warehouses">
            Склады План/Факт
          </TabsTrigger>
        </TabsList>

        <TabsContent value="volumes" className="mt-4">
          <VolumesTab period={period} scenarioId={scenarioId} />
        </TabsContent>

        <TabsContent value="warehouses" className="mt-4">
          <WarehousesPlanFactTab period={period} scenarioId={scenarioId} />
        </TabsContent>
      </Tabs>

      <AuditPanel
        open={auditOpen}
        onOpenChange={setAuditOpen}
        entityType="plan_entries"
        entityName="Планирование"
      />
      <Dialog open={densityDialogOpen} onOpenChange={setDensityDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Подтвердите среднюю плотность</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              По умолчанию используется 0,8 т/м³. Подтвердите значение или укажите своё — оно будет применено к расчёту вместимости транспорта.
            </p>
            <Label htmlFor="planning-average-density">Плотность, т/м³</Label>
            <Input
              id="planning-average-density"
              type="number"
              min="0.1"
              max="2"
              step="0.001"
              value={averageDensity}
              onChange={(e) => setAverageDensity(e.target.value)}
              data-testid="input-average-density"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDensityDialogOpen(false)}>Отмена</Button>
            <Button
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending || !Number.isFinite(Number(averageDensity.replace(",", "."))) || Number(averageDensity.replace(",", ".")) < 0.1 || Number(averageDensity.replace(",", ".")) > 2}
              data-testid="button-confirm-density"
            >
              {syncMutation.isPending ? "Запуск..." : "Подтвердить и запустить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отменить запущенный сценарий?</AlertDialogTitle>
            <AlertDialogDescription>
              Маршруты, созданные в этом запуске, включая вручную добавленные, будут скрыты из активного плана логистики. Записи планирования сохранятся.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Оставить</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                cancelMutation.mutate();
              }}
            >
              Отменить сценарий
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
