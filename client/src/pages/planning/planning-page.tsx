import { useEffect, useRef, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ru } from "date-fns/locale";
import { History, Truck, CheckCircle2, Clock } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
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
import { MonthPeriodSelector } from "@/components/month-period-selector";
import { useAuth } from "@/hooks/use-auth";
import {
  getUserPersistedStateKey,
  readPersistedState,
  useUserPersistedState,
  writePersistedState,
  type PersistedStateValidator,
} from "@/hooks/use-user-persisted-state";
import { resolvePlanningScenarioSelection } from "./scenario-state";

export type PlanningPeriod = {
  from: Date;
  to: Date;
};

type LogisticsPlanLaunch = {
  periodFrom: string;
  periodTo: string;
  scenarioId: string | null;
};

type MissingCounterpartyCounts = {
  withoutCustomer: number;
  withoutSupplier: number;
};

type MissingCounterpartyWarning = LogisticsPlanLaunch & MissingCounterpartyCounts;

interface PlanningPageViewState {
  month: string;
  activeTab: "volumes" | "warehouses";
}

const isMonthKey = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  return year >= 1900 && year <= 2100;
};

const isPlanningPageViewState: PersistedStateValidator<PlanningPageViewState> = (
  value,
): value is PlanningPageViewState =>
  !!value &&
  typeof value === "object" &&
  isMonthKey((value as PlanningPageViewState).month) &&
  ["volumes", "warehouses"].includes((value as PlanningPageViewState).activeTab);

function periodFromMonth(month: string): PlanningPeriod {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1, 1);
  return { from: startOfMonth(date), to: endOfMonth(date) };
}

function getDefaultPeriod(): PlanningPeriod {
  const nextMonth = addMonths(new Date(), 1);
  return {
    from: startOfMonth(nextMonth),
    to: endOfMonth(nextMonth),
  };
}

function toInputDate(d: Date) {
  return format(d, "yyyy-MM-dd");
}

const isStoredScenarioSelection = (value: unknown): value is string =>
  typeof value === "string";

function readScenarioSelection(userId: string | undefined, periodFrom: string) {
  if (!userId) return undefined;

  const scopedKey = getUserPersistedStateKey(
    userId,
    `planning-scenario:${periodFrom}`,
  );
  const saved = readPersistedState<string | undefined>(
    scopedKey,
    undefined,
    isStoredScenarioSelection,
  );
  if (saved !== undefined) return saved;

  // Migrate the old browser-wide value once, after saving it for this user.
  const legacyKey = `planning-scenario:${periodFrom}`;
  try {
    const legacyValue = window.localStorage.getItem(legacyKey);
    if (legacyValue === null) return undefined;
    if (writePersistedState(scopedKey, legacyValue)) {
      window.localStorage.removeItem(legacyKey);
    }
    return legacyValue;
  } catch {
    return undefined;
  }
}

function saveScenarioSelection(
  userId: string | undefined,
  periodFrom: string,
  scenarioId: string | null,
) {
  if (!userId) return;
  const scopedKey = getUserPersistedStateKey(
    userId,
    `planning-scenario:${periodFrom}`,
  );
  writePersistedState(scopedKey, scenarioId || "");
}

export default function PlanningPage() {
  const { user, hasPermission } = useAuth();
  const [initialViewState] = useState<PlanningPageViewState>(() => ({
    month: format(getDefaultPeriod().from, "yyyy-MM"),
    activeTab: "volumes",
  }));
  const [viewState, setViewState] = useUserPersistedState(
    user?.id,
    "planning-page",
    initialViewState,
    isPlanningPageViewState,
  );
  const period = periodFromMonth(viewState.month);
  const activeTab = viewState.activeTab;
  const [auditOpen, setAuditOpen] = useState(false);
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [missingCounterpartyWarning, setMissingCounterpartyWarning] =
    useState<MissingCounterpartyWarning | null>(null);
  const scenarioInitializedForRef = useRef<string | null>(null);
  const restoredSyncRef = useRef<{ periodFrom: string; syncId: string | null } | null>(null);
  const manuallySelectedScenarioPeriodsRef = useRef(new Set<string>());
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const qc = useQueryClient();

  const periodFrom = toInputDate(period.from);
  const periodTo = toInputDate(period.to);
  const changeMonth = (from: Date, to: Date) => {
    const isSameMonth = toInputDate(from) === periodFrom;
    manuallySelectedScenarioPeriodsRef.current.delete(periodFrom);
    setViewState((current) => ({
      ...current,
      month: format(from, "yyyy-MM"),
    }));
    if (!isSameMonth) setScenarioId(null);
  };

  // Check if this month+scenario is already synced
  const syncStatusKey = ["/api/logistics-plan/sync/status", periodFrom, periodTo];
  const { data: syncStatus } = useQuery<{ isActive: boolean; sync: any | null; latestSync: any | null }>({
    queryKey: syncStatusKey,
    queryFn: () => {
      const params = new URLSearchParams({ periodFrom, periodTo });
      return apiRequest("GET", `/api/logistics-plan/sync/status?${params}`).then((r) => r.json());
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const {
    data: monthScenarios = [],
    isLoading: monthScenariosLoading,
    isFetching: monthScenariosFetching,
    isError: monthScenariosError,
  } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/planning/scenarios", periodFrom, periodTo],
    queryFn: () =>
      apiRequest(
        "GET",
        `/api/planning/scenarios?periodFrom=${periodFrom}&periodTo=${periodTo}`,
      ).then((r) => r.json()),
  });

  useEffect(() => {
    if (!syncStatus || monthScenariosLoading || monthScenariosFetching) return;
    const latestMonthSync = syncStatus.sync || syncStatus.latestSync;
    const syncId = latestMonthSync?.id ?? null;
    if (manuallySelectedScenarioPeriodsRef.current.delete(periodFrom)) {
      scenarioInitializedForRef.current = periodFrom;
      restoredSyncRef.current = { periodFrom, syncId };
      return;
    }
    const hasNewSyncState =
      restoredSyncRef.current?.periodFrom !== periodFrom ||
      restoredSyncRef.current?.syncId !== syncId;
    if (scenarioInitializedForRef.current === periodFrom && !hasNewSyncState) return;

    const savedScenario = readScenarioSelection(user?.id, periodFrom);
    const syncedScenario =
      syncStatus.sync?.scenarioId || syncStatus.latestSync?.scenarioId || null;
    const availableScenarioIds = monthScenariosError
      ? new Set([savedScenario, syncedScenario].filter((id): id is string => !!id))
      : new Set(monthScenarios.map((scenario) => scenario.id));
    const restoredScenario = resolvePlanningScenarioSelection(
      savedScenario,
      syncedScenario,
      availableScenarioIds,
    );
    setScenarioId(restoredScenario);
    if (syncStatus.sync || syncStatus.latestSync) {
      saveScenarioSelection(user?.id, periodFrom, restoredScenario);
    }
    scenarioInitializedForRef.current = periodFrom;
    restoredSyncRef.current = { periodFrom, syncId };
  }, [
    periodFrom,
    syncStatus,
    monthScenarios,
    monthScenariosLoading,
    monthScenariosFetching,
    monthScenariosError,
    user?.id,
  ]);

  const handleScenarioChange = (nextScenarioId: string | null) => {
    setScenarioId(nextScenarioId);
    scenarioInitializedForRef.current = periodFrom;
    if (!syncStatus || monthScenariosLoading || monthScenariosFetching) {
      manuallySelectedScenarioPeriodsRef.current.add(periodFrom);
    } else {
      const latestMonthSync = syncStatus.sync || syncStatus.latestSync;
      restoredSyncRef.current = {
        periodFrom,
        syncId: latestMonthSync?.id ?? null,
      };
    }
    saveScenarioSelection(user?.id, periodFrom, nextScenarioId);
  };

  const isAlreadySynced = !!syncStatus?.sync &&
    (syncStatus.sync.scenarioId || null) === (scenarioId || null);
  const syncedAt = syncStatus?.sync?.updatedAt || syncStatus?.sync?.createdAt;
  const activeScenarioName = syncStatus?.sync?.scenarioId
    ? monthScenarios.find((s) => s.id === syncStatus.sync.scenarioId)?.name || "Сценарий"
    : "Основной";

  const syncMutation = useMutation({
    mutationFn: (launch: LogisticsPlanLaunch) =>
      apiRequest("POST", "/api/logistics-plan/sync", launch).then((r) => r.json()),
    onSuccess: (_result, launch) => {
      const canOpenLogistics = hasPermission("planning-logistics", "view");
      toast({
        title: "План синхронизирован с логистикой",
        ...(!canOpenLogistics
          ? { description: "У вашей роли нет доступа к странице плана логистики." }
          : {}),
      });
      saveScenarioSelection(user?.id, launch.periodFrom, launch.scenarioId);
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync/status"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/sync"] });
      qc.invalidateQueries({ queryKey: ["/api/logistics-plan/calendar"] });
      if (canOpenLogistics) navigate(`/logistics-plan?month=${launch.periodFrom.slice(0, 7)}`);
    },
    onError: (e: any) => toast({ title: e?.message || "Ошибка синхронизации", variant: "destructive" }),
  });

  const preflightMutation = useMutation({
    mutationFn: (launch: LogisticsPlanLaunch) =>
      apiRequest("POST", "/api/logistics-plan/sync/preflight", launch).then(
        (r) => r.json() as Promise<MissingCounterpartyCounts>,
      ),
    onSuccess: (counts, launch) => {
      if (counts.withoutCustomer > 0 || counts.withoutSupplier > 0) {
        setMissingCounterpartyWarning({ ...launch, ...counts });
        return;
      }
      syncMutation.mutate(launch);
    },
    onError: (e: any) =>
      toast({ title: e?.message || "Ошибка проверки плановых записей", variant: "destructive" }),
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
                onClick={() =>
                  !isAlreadySynced &&
                  preflightMutation.mutate({
                    periodFrom,
                    periodTo,
                    scenarioId: scenarioId || null,
                  })
                }
                disabled={syncMutation.isPending || preflightMutation.isPending || isAlreadySynced}
                data-testid="button-sync-logistics"
              >
                {isAlreadySynced ? (
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                ) : (
                  <Truck className="h-4 w-4 mr-2" />
                )}
                {syncMutation.isPending
                  ? "Синхронизация..."
                  : preflightMutation.isPending
                  ? "Проверка записей..."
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
            onScenarioChange={handleScenarioChange}
            periodFrom={periodFrom}
            periodTo={periodTo}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 border rounded-md p-4 bg-muted/20">
        <MonthPeriodSelector
          selectedMonth={period.from}
          onSelect={changeMonth}
          testIdPrefix="planning"
        />
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(tab) =>
          setViewState((current) => ({
            ...current,
            activeTab: tab as PlanningPageViewState["activeTab"],
          }))
        }
      >
        <TabsList>
          <TabsTrigger value="volumes" data-testid="tab-volumes">
            Объёмы
          </TabsTrigger>
          <TabsTrigger value="warehouses" data-testid="tab-warehouses">
            Склады План/Факт
          </TabsTrigger>
        </TabsList>

        <TabsContent value="volumes" className="mt-4">
          <VolumesTab key={`${periodFrom}:${scenarioId || ""}`} period={period} scenarioId={scenarioId} />
        </TabsContent>

        <TabsContent value="warehouses" className="mt-4">
          <WarehousesPlanFactTab period={period} scenarioId={scenarioId} />
        </TabsContent>
      </Tabs>

      <AuditPanel
        open={auditOpen}
        onOpenChange={setAuditOpen}
        entityType="planning"
        entityName="Планирование"
      />
      <AlertDialog
        open={!!missingCounterpartyWarning}
        onOpenChange={(open) => !open && setMissingCounterpartyWarning(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Запустить план без записей с контрагентами?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block">
                Отгрузок без указания Клиента: {missingCounterpartyWarning?.withoutCustomer ?? 0}.
              </span>
              <span className="block">
                Поставок без указания Поставщика: {missingCounterpartyWarning?.withoutSupplier ?? 0}.
              </span>
              Эти записи не попадут в План Логистики и появятся там после добавления Клиента или Поставщика.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (!missingCounterpartyWarning) return;
                const { periodFrom, periodTo, scenarioId: launchScenarioId } =
                  missingCounterpartyWarning;
                setMissingCounterpartyWarning(null);
                syncMutation.mutate({
                  periodFrom,
                  periodTo,
                  scenarioId: launchScenarioId,
                });
              }}
            >
              Запустить без них
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
