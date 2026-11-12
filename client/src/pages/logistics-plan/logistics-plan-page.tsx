import { useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TransportTab } from "./components/transport-tab";
import { RoutesTab } from "./components/routes-tab";
import { PlanningTab } from "./components/planning-tab";
import { MonthPeriodSelector } from "@/components/month-period-selector";
import { useLocation } from "wouter";

export type LogisticsPeriod = {
  from: Date;
  to: Date;
};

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

function getPeriodFromLocation(): LogisticsPeriod {
  const month = new URLSearchParams(window.location.search).get("month");
  const match = month && /^(\d{4})-(\d{2})$/.exec(month);
  if (match) {
    const monthNumber = Number(match[2]);
    if (monthNumber >= 1 && monthNumber <= 12) {
      const date = new Date(Number(match[1]), monthNumber - 1, 1);
      return { from: startOfMonth(date), to: endOfMonth(date) };
    }
  }
  return getDefaultPeriod();
}

export default function LogisticsPlanPage() {
  const [period, setPeriod] = useState<LogisticsPeriod>(getPeriodFromLocation);
  const [activeTab, setActiveTab] = useState("planning");
  const [, navigate] = useLocation();

  const periodFrom = toInputDate(period.from);
  const periodTo = toInputDate(period.to);
  const changeMonth = (from: Date, to: Date) => {
    setPeriod({ from, to });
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

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1">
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
          <PlanningTab periodFrom={periodFrom} periodTo={periodTo} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
