import { useEffect, useMemo, useRef, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TransportTab } from "./components/transport-tab";
import { RoutesTab } from "./components/routes-tab";
import { PlanningTab } from "./components/planning-tab";
import { MonthPeriodSelector } from "@/components/month-period-selector";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { useUserPersistedState, type PersistedStateValidator } from "@/hooks/use-user-persisted-state";

export type LogisticsPeriod = {
  from: Date;
  to: Date;
};

interface LogisticsPageViewState {
  month: string;
  activeTab: "planning" | "transport" | "routes";
}

const isMonthKey = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  return year >= 1900 && year <= 2100;
};

const isLogisticsPageViewState: PersistedStateValidator<LogisticsPageViewState> = (
  value,
): value is LogisticsPageViewState =>
  !!value &&
  typeof value === "object" &&
  isMonthKey((value as LogisticsPageViewState).month) &&
  ["planning", "transport", "routes"].includes(
    (value as LogisticsPageViewState).activeTab,
  );

function getDefaultPeriod(): LogisticsPeriod {
  const nextMonth = addMonths(new Date(), 1);
  return {
    from: startOfMonth(nextMonth),
    to: endOfMonth(nextMonth),
  };
}

function toInputDate(d: Date) {
  return format(d, "yyyy-MM-dd");
}

function getMonthFromLocation(): string | null {
  const month = new URLSearchParams(window.location.search).get("month");
  return isMonthKey(month) ? month : null;
}

function periodFromMonth(month: string): LogisticsPeriod {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1, 1);
  return { from: startOfMonth(date), to: endOfMonth(date) };
}

export default function LogisticsPlanPage() {
  const { user } = useAuth();
  const [urlMonth] = useState(getMonthFromLocation);
  const [initialViewState] = useState<LogisticsPageViewState>(() => ({
    month: urlMonth || format(getDefaultPeriod().from, "yyyy-MM"),
    activeTab: "planning",
  }));
  const [viewState, setViewState] = useUserPersistedState(
    user?.id,
    "logistics-plan-page",
    initialViewState,
    isLogisticsPageViewState,
  );
  const period = useMemo(() => periodFromMonth(viewState.month), [viewState.month]);
  const activeTab = viewState.activeTab;
  const [, navigate] = useLocation();
  const urlMonthAppliedRef = useRef(false);

  useEffect(() => {
    if (urlMonthAppliedRef.current) return;
    urlMonthAppliedRef.current = true;
    if (urlMonth && urlMonth !== viewState.month) {
      setViewState((current) => ({ ...current, month: urlMonth }));
    }
  }, [urlMonth, viewState.month, setViewState]);

  const periodFrom = toInputDate(period.from);
  const periodTo = toInputDate(period.to);
  const changeMonth = (from: Date, to: Date) => {
    setViewState((current) => ({
      ...current,
      month: format(from, "yyyy-MM"),
    }));
    navigate(`/logistics-plan?month=${format(from, "yyyy-MM")}`);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">План Логистики</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Планирование транспорта, маршрутов и логистики
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 border rounded-md p-4 bg-muted/20">
        <MonthPeriodSelector
          selectedMonth={period.from}
          onSelect={changeMonth}
          testIdPrefix="logistics"
        />
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(tab) =>
          setViewState((current) => ({
            ...current,
            activeTab: tab as LogisticsPageViewState["activeTab"],
          }))
        }
        className="flex-1"
      >
        <TabsList>
          <TabsTrigger value="planning" data-testid="tab-planning">
            Планирование
          </TabsTrigger>
          <TabsTrigger value="transport" data-testid="tab-transport">
            Транспорт
          </TabsTrigger>
          <TabsTrigger value="routes" data-testid="tab-routes">
            Маршруты
          </TabsTrigger>
        </TabsList>

        <TabsContent value="transport" className="mt-4">
          <TransportTab periodFrom={periodFrom} periodTo={periodTo} />
        </TabsContent>

        <TabsContent value="routes" className="mt-4">
          <RoutesTab periodFrom={periodFrom} periodTo={periodTo} />
        </TabsContent>

        <TabsContent value="planning" className="mt-4">
          <PlanningTab
            key={`${periodFrom}:${periodTo}`}
            periodFrom={periodFrom}
            periodTo={periodTo}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
