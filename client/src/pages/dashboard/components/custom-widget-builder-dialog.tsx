import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleHelp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useErrorModal } from "@/hooks/use-error-modal";
import type { DashboardPeriod, WidgetDefinition } from "../types";
import { formatDashboardNumber, formatDashboardRecordValue } from "../dashboard-value-formatting";
import { PlanFactChart } from "./plan-fact-chart";
import { getWarehouseDisplayName } from "@/pages/warehouses/utils";

const CustomWidgetPreviewChart = lazy(() =>
  import("./custom-widget-preview-chart").then((module) => ({ default: module.CustomWidgetPreviewChart })),
);

interface CustomMetricOption {
  key: string;
  label: string;
  module: string;
  unit: string;
  periodType: "snapshot" | "period" | "monthly_snapshot" | "records";
  breakdowns: Array<"time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty">;
  allowedAggregations?: Array<"sum" | "average" | "count">;
  fields?: Array<{ key: string; label: string; kind?: "dimension" | "measure" | "date"; unit?: string }>;
}

interface CustomWidgetBuilderFilter {
  field: string;
  operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte";
  value?: string;
  values?: string[];
}

interface CustomWidgetWarehouseOption {
  id: string;
  name: string;
  equipmentType: string;
}

interface CustomWidgetBasisOption {
  id: string;
  name: string;
}

interface CustomWidgetPriceCounterpartyOptions {
  suppliers: Array<{ id: string; name: string }>;
  buyers: Array<{ id: string; name: string }>;
}

interface CustomWidgetFleetOptions {
  carriers: Array<{ id: string; name: string }>;
  vehicles: Array<{ id: string; regNumber: string; carrierId: string | null; carrierName: string | null }>;
}

interface CustomWidgetCounterpartyOption {
  key: string;
  name: string;
  role: "Покупатель" | "Поставщик";
}

const EXPENSE_EXECUTION_METRIC = "planning.expense_execution_by_basis";
const BASIS_PLAN_FACT_METRIC = "planning.plan_fact_by_basis";
const WAREHOUSE_PLAN_FACT_METRIC = "planning.plan_fact_by_warehouse";
const OPERATION_RECORD_MODULES = new Set([
  "opt",
  "refueling",
  "warehouse",
  "planning",
  "exchange",
  "abroad",
  "exchange-deals",
  "abroad-advances",
  "prices",
  "delivery",
  "movement",
  "logistics",
  "lik-refueling",
  "lik-movement",
  "equipment",
  "counterparties",
]);

interface CustomWidgetPreview {
  title: string;
  metricLabel: string;
  unit: string;
  visualization: Visualization;
  value: number;
  startDate: string;
  endDate: string;
  series: Array<{
    label: string;
    value: number;
    comparisonLabel?: string;
    plannedIncomeTonnes?: number;
    actualIncomeTonnes?: number;
    plannedExpenseTonnes?: number;
    actualExpenseTonnes?: number;
    completionPercent?: number | null;
  }>;
  columns?: Array<{ key: string; label: string }>;
  records?: Array<Record<string, unknown>>;
}

interface CustomWidgetBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (widget: WidgetDefinition) => void;
  widget?: WidgetDefinition | null;
  onUpdated?: (widget: WidgetDefinition) => void;
  dashboardPeriod?: DashboardPeriod;
}

type Visualization = "kpi" | "line" | "bar" | "pie" | "table";

type WidgetPreset = {
  title: string;
  metricKey: string;
  name: string;
  description: string;
  breakdownBy?: CustomMetricOption["breakdowns"][number];
  groupBy?: "day" | "week" | "month";
};

const WIDGET_PRESETS: WidgetPreset[] = [
  {
    title: "Загрузка автопарка",
    metricKey: "logistics.fleet_load_by_carrier",
    name: "Загрузка автопарка",
    description: "Загрузка, простой, ремонт и ТО по перевозчикам и машинам.",
    breakdownBy: "carrier",
    groupBy: "week",
  },
  {
    title: "План/факт аэропортов",
    metricKey: "planning.plan_fact_by_basis",
    name: "План/факт аэропортов",
    description: "План и факт поступлений и расходов по выбранным аэропортам.",
  },
  {
    title: "План/факт складов",
    metricKey: "planning.plan_fact_by_warehouse",
    name: "План/факт складов",
    description: "Поступления и расходы по выбранным складам.",
  },
  {
    title: "Экономика остатков",
    metricKey: "warehouse.monthly_stock_economics",
    name: "Экономика остатков",
    description: "Остаток на конец периода, себестоимость, план, факт, выделение и лимиты.",
  },
  {
    title: "План логистики на неделю",
    metricKey: "logistics.weekly_plan_summary",
    name: "Сводка плана логистики",
    description: "Загруженные машины, объём и маршруты плана, включая нерасписанные.",
    groupBy: "week",
  },
  {
    title: "Доходность по направлениям",
    metricKey: "dashboard.directional_profitability",
    name: "Доходность по направлениям",
    description: "Прибыль к продаже отдельно по ОПТ, заправкам, зарубежу и перевозкам.",
  },
  {
    title: "Маржа по контрагентам",
    metricKey: "counterparties.margin_percent",
    name: "Маржа по контрагентам",
    description: "Взвешенная прибыль к выручке с выбором контрагентов.",
    breakdownBy: "counterparty",
  },
  {
    title: "Авансы Биржи",
    metricKey: "exchange.advance_balance",
    name: "Остатки авансов Биржи",
    description: "Остатки по карточкам авансов.",
    breakdownBy: "seller",
  },
  {
    title: "Авансы зарубежа",
    metricKey: "abroad.advance_balance_by_card_currency",
    name: "Остатки зарубежных авансов",
    description: "Остатки по карточкам и валютам без сложения валют.",
  },
  {
    title: "Последние сделки",
    metricKey: "records.opt",
    name: "Последние сделки",
    description: "Последние операции выбранного раздела с выбором видимых полей.",
  },
];

function recommendedVisualization(metric?: CustomMetricOption): Visualization {
  if (!metric) return "kpi";
  if (metric.periodType === "records") return "table";
  if (metric.periodType === "monthly_snapshot") return "line";
  if (metric.key === "warehouse.monthly_stock_economics") return "bar";
  if (["exchange.advance_balance", "abroad.advance_balance_by_card_currency"].includes(metric.key)) return "table";
  if (metric.key === "counterparties.margin_percent") return "bar";
  if (["planning.plan_fact_by_basis", "planning.plan_fact_by_warehouse", "planning.expense_execution_by_basis"].includes(metric.key)) {
    return "bar";
  }
  if (metric.periodType === "snapshot") return "kpi";
  return metric.breakdowns.length || metric.key.startsWith("builder.") ? "bar" : "kpi";
}

function getVisualizationLabel(visualization: Visualization) {
  return visualization === "kpi" ? "Числовой показатель"
    : visualization === "line" ? "Линейный график"
      : visualization === "bar" ? "Столбчатая диаграмма"
        : visualization === "pie" ? "Круговая диаграмма" : "Таблица";
}

function getMetricHelpText(metric?: CustomMetricOption) {
  if (!metric) return "Выберите источник, чтобы увидеть подходящие фильтры и показатели.";
  if (metric.key === "planning.plan_fact_by_basis") {
    return "Отметьте до 10 аэропортов и нужные продукты. Факт общего склада может повторяться у связанных аэропортов — не складывайте строки между собой.";
  }
  if (metric.key === "planning.plan_fact_by_warehouse") {
    return "Отметьте до 10 складов и нужные продукты. В таблице отдельно показаны план, факт и процент исполнения.";
  }
  if (metric.key === "warehouse.monthly_stock_economics") {
    return "Экономика отражает остаток на конец выбранного периода и плановые/фактические операции за этот период.";
  }
  if (metric.key === "logistics.fleet_status" || metric.key === "logistics.fleet_load_by_carrier") {
    return "Период берётся из шапки дашборда. Можно ограничить список перевозчиков и машин ниже.";
  }
  if (metric.key === "counterparties.margin_percent") {
    return "Маржа считается как сумма прибыли, делённая на сумму продаж. Выберите контрагентов или оставьте общий список.";
  }
  if (metric.periodType === "records") {
    return "Выберите число последних строк и только те поля, которые полезны на дашборде.";
  }
  if (metric.key === "builder.prices") {
    return "Среднюю цену сравнивайте только внутри одной валюты и единицы цены.";
  }
  if (metric.periodType === "snapshot") return "Это снимок текущего состояния, а не история за выбранный месяц.";
  return "Период берётся из шапки дашборда. Выберите разрез и показатель для сравнения.";
}

const MODULE_LABELS: Record<string, string> = {
  opt: "ОПТ",
  refueling: "Заправки",
  warehouse: "Склады и данные",
  planning: "Планирование",
  logistics: "Перевозка и логистика",
  exchange: "Биржа",
  abroad: "Зарубеж",
  movement: "Перемещения",
  "exchange-deals": "Сделки Биржи",
  "abroad-advances": "Авансы Зарубеж",
  budget: "БДР",
  prices: "Цены",
  delivery: "Доставка",
  "lik-refueling": "Заправки ЛИК",
  "lik-movement": "Перемещения ЛИК",
  equipment: "Средства заправки",
  counterparties: "Контрагенты",
};

const BUILDER_STEPS = [
  { title: "Раздел и данные", help: "Сначала выберите раздел, затем показатель или список записей. Здесь отображаются только доступные вам данные." },
  { title: "Фильтры", help: "Уточните склады, аэропорты, поля таблицы и группировку. Период всегда берётся с дашборда." },
  { title: "Вид", help: "Выберите карточку, график или таблицу. Предпросмотр автоматически обновится." },
  { title: "Название", help: "Назовите блок так, чтобы смысл показателя был понятен вам и коллегам." },
] as const;

function HelpHint({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Подсказка: ${text}`}
          >
            <CircleHelp className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || "Не удалось выполнить запрос.");
  return body as T;
}

export function CustomWidgetBuilderDialog({
  open,
  onOpenChange,
  onCreated,
  widget = null,
  onUpdated,
  dashboardPeriod,
}: CustomWidgetBuilderDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedModule, setSelectedModule] = useState("");
  const [metricKey, setMetricKey] = useState("");
  const [visualization, setVisualization] = useState<Visualization>("kpi");
  const [activeStep, setActiveStep] = useState(0);
  const [groupBy, setGroupBy] = useState<"day" | "week" | "month">("day");
  const [breakdownBy, setBreakdownBy] = useState<"" | "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty">("");
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [productTypes, setProductTypes] = useState<Array<"kerosene" | "pvkj">>([]);
  const [basisIds, setBasisIds] = useState<string[]>([]);
  const [carrierIds, setCarrierIds] = useState<string[]>([]);
  const [vehicleIds, setVehicleIds] = useState<string[]>([]);
  const [counterpartyKeys, setCounterpartyKeys] = useState<string[]>([]);
  const [visibleProfitDirections, setVisibleProfitDirections] = useState<Array<"opt" | "refueling" | "abroad" | "transportation">>([
    "opt", "refueling", "abroad", "transportation",
  ]);
  const [rowLimit, setRowLimit] = useState(10);
  const [visibleFields, setVisibleFields] = useState<string[]>([]);
  const [builderDimension, setBuilderDimension] = useState("");
  const [builderCompareBy, setBuilderCompareBy] = useState<"" | "carrier">("");
  const [builderMeasure, setBuilderMeasure] = useState("");
  const [comparisonMeasures, setComparisonMeasures] = useState<string[]>([]);
  const [builderAggregation, setBuilderAggregation] = useState<"sum" | "average" | "count">("sum");
  const [builderFilters, setBuilderFilters] = useState<CustomWidgetBuilderFilter[]>([]);
  const [useRecommendedVisualization, setUseRecommendedVisualization] = useState(true);
  const [debouncedPreviewInput, setDebouncedPreviewInput] = useState("");
  const [preview, setPreview] = useState<CustomWidgetPreview | null>(null);
  const { showError, ErrorModalComponent } = useErrorModal();
  const catalogQuery = useQuery<CustomMetricOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/catalog"],
    queryFn: async () => readResponse(await fetch("/api/dashboard/widgets/custom/catalog", { credentials: "include" })),
    enabled: open,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const warehousesQuery = useQuery<CustomWidgetWarehouseOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/warehouses"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/warehouses",
      { credentials: "include" },
    )),
    enabled: open && (
      metricKey.startsWith("warehouse.")
      || (metricKey.startsWith("planning.")
        && metricKey !== EXPENSE_EXECUTION_METRIC
        && metricKey !== BASIS_PLAN_FACT_METRIC)
    ),
  });

  const basesQuery = useQuery<CustomWidgetBasisOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/bases"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/bases",
      { credentials: "include" },
    )),
    enabled: open && [EXPENSE_EXECUTION_METRIC, BASIS_PLAN_FACT_METRIC].includes(metricKey),
  });
  const priceCounterpartiesQuery = useQuery<CustomWidgetPriceCounterpartyOptions>({
    queryKey: ["/api/dashboard/widgets/custom/prices-counterparties"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/prices-counterparties",
      { credentials: "include" },
    )),
    enabled: open && metricKey === "builder.prices",
  });
  const fleetOptionsQuery = useQuery<CustomWidgetFleetOptions>({
    queryKey: ["/api/dashboard/widgets/custom/fleet-options"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/fleet-options",
      { credentials: "include" },
    )),
    enabled: open && (metricKey === "logistics.fleet_status" || metricKey === "logistics.fleet_load_by_carrier"),
  });
  const counterpartyMarginOptionsQuery = useQuery<CustomWidgetCounterpartyOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/counterparty-margin-options"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/counterparty-margin-options",
      { credentials: "include" },
    )),
    enabled: open && metricKey === "counterparties.margin_percent",
  });
  const selectedMetric = catalogQuery.data?.find((metric) => metric.key === metricKey);
  const isBuilderSource = metricKey.startsWith("builder.");
  const builderDimensions = selectedMetric?.fields?.filter((field) => field.kind === "dimension" || field.kind === "date") ?? [];
  const builderMeasures = selectedMetric?.fields?.filter((field) => field.kind === "measure") ?? [];
  const selectedBuilderMeasure = builderMeasures.find((field) => field.key === builderMeasure);
  const compatibleBuilderMeasures = builderMeasures.filter((field) =>
    field.key !== builderMeasure
    && (field.unit ?? selectedMetric?.unit) === (selectedBuilderMeasure?.unit ?? selectedMetric?.unit));
  const incompatibleBuilderMeasures = builderMeasures.filter((field) =>
    field.key !== builderMeasure && !compatibleBuilderMeasures.some((compatible) => compatible.key === field.key));
  const invalidComparisonMeasures = comparisonMeasures.filter((key) =>
    !compatibleBuilderMeasures.some((field) => field.key === key));
  const builderAggregations = selectedMetric?.allowedAggregations ?? ["sum", "average", "count"];
  const isRoleSharedWidget = Boolean(widget && "sharedRoleId" in widget && widget.sharedRoleId);
  const isFleetMetric = metricKey === "logistics.fleet_status" || metricKey === "logistics.fleet_load_by_carrier";
  const isCounterpartyMarginMetric = metricKey === "counterparties.margin_percent";
  const availableModules = [...new Set((catalogQuery.data ?? []).map((metric) => metric.module))];
  const moduleMetrics = (catalogQuery.data ?? []).filter((metric) => metric.module === selectedModule);
  const operationRecordMetrics = (catalogQuery.data ?? []).filter((metric) =>
    metric.periodType === "records" && OPERATION_RECORD_MODULES.has(metric.module),
  );

  useEffect(() => {
    if (!open) return;
    if (widget) {
      const config = widget.defaultConfig ?? {};
      setActiveStep(0);
      setName(widget.name);
      setDescription(widget.description ?? "");
      const configuredRecordMetricKey = typeof config.recordMetricKey === "string"
        && config.recordMetricKey.startsWith("records.")
        ? config.recordMetricKey
        : widget.metricKey;
      setMetricKey(configuredRecordMetricKey ?? "");
      setSelectedModule(configuredRecordMetricKey?.split(".")[0] ?? "");
      setVisualization(widget.visualization ?? "kpi");
      setGroupBy((config.groupBy as "day" | "week" | "month") ?? "day");
      setBreakdownBy((config.breakdownBy as "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty") ?? "");
      setWarehouseIds(Array.isArray(config.warehouseIds)
        ? config.warehouseIds.filter((id): id is string => typeof id === "string")
        : []);
      setProductTypes(Array.isArray(config.productTypes)
        ? config.productTypes.filter((item): item is "kerosene" | "pvkj" => item === "kerosene" || item === "pvkj")
        : ["warehouse.monthly_stock_economics", WAREHOUSE_PLAN_FACT_METRIC, BASIS_PLAN_FACT_METRIC, EXPENSE_EXECUTION_METRIC]
          .includes(widget.metricKey ?? "")
          ? ["kerosene", "pvkj"]
          : []);
      setBasisIds(Array.isArray(config.basisIds)
        ? config.basisIds.filter((id): id is string => typeof id === "string")
        : []);
      setCarrierIds(Array.isArray(config.carrierIds)
        ? config.carrierIds.filter((id): id is string => typeof id === "string")
        : []);
      setVehicleIds(Array.isArray(config.vehicleIds)
        ? config.vehicleIds.filter((id): id is string => typeof id === "string")
        : []);
      setCounterpartyKeys(Array.isArray(config.counterpartyKeys)
        ? config.counterpartyKeys.filter((key): key is string => typeof key === "string")
        : []);
      setVisibleProfitDirections(Array.isArray(config.visibleProfitDirections)
        ? config.visibleProfitDirections.filter((key): key is "opt" | "refueling" | "abroad" | "transportation" =>
          ["opt", "refueling", "abroad", "transportation"].includes(key))
        : widget.metricKey === "dashboard.directional_profitability"
          ? ["opt", "refueling", "abroad", "transportation"]
          : []);
      setRowLimit(typeof config.rowLimit === "number" ? config.rowLimit : 10);
      setVisibleFields(Array.isArray(config.visibleFields)
        ? config.visibleFields.filter((field): field is string => typeof field === "string")
        : []);
      const builderConfig = config.builder as {
        dimension?: string;
        compareBy?: "carrier";
        measure?: string;
        compareMeasures?: string[];
        aggregation?: "sum" | "average" | "count";
        filters?: CustomWidgetBuilderFilter[];
      } | undefined;
      setBuilderDimension(builderConfig?.dimension ?? "");
      setBuilderCompareBy(builderConfig?.compareBy ?? "");
      setBuilderMeasure(builderConfig?.measure ?? "");
      setComparisonMeasures(Array.isArray(builderConfig?.compareMeasures)
        ? builderConfig.compareMeasures.filter((key): key is string => typeof key === "string")
        : []);
      setBuilderAggregation(builderConfig?.aggregation ?? "sum");
      setBuilderFilters(Array.isArray(builderConfig?.filters) ? builderConfig.filters : []);
      setUseRecommendedVisualization(false);
      setPreview(null);
    } else {
      setWarehouseIds([]);
      setProductTypes([]);
      setBasisIds([]);
      setCarrierIds([]);
      setVehicleIds([]);
      setCounterpartyKeys([]);
      setVisibleProfitDirections(["opt", "refueling", "abroad", "transportation"]);
      setBreakdownBy("");
      setComparisonMeasures([]);
      setRowLimit(10);
      setVisibleFields([]);
      setBuilderDimension("");
      setBuilderCompareBy("");
      setBuilderMeasure("");
      setBuilderAggregation("sum");
      setBuilderFilters([]);
      setSelectedModule("");
      setMetricKey("");
      setVisualization("kpi");
      setUseRecommendedVisualization(true);
      setActiveStep(0);
    }
  }, [open, widget]);

  useEffect(() => {
    if (open && widget && selectedMetric && selectedModule !== selectedMetric.module) {
      setSelectedModule(selectedMetric.module);
    }
  }, [open, selectedMetric, selectedModule, widget]);

  useEffect(() => {
    if (open && !widget && !selectedModule && catalogQuery.data?.length) {
      const firstModule = catalogQuery.data[0].module;
      const firstMetric = catalogQuery.data.find((metric) => metric.module === firstModule);
      setSelectedModule(firstModule);
      setMetricKey(firstMetric?.key ?? "");
    }
  }, [catalogQuery.data, open, selectedModule, widget]);

  useEffect(() => {
    if (!isBuilderSource || builderDimension) return;
    setBuilderDimension(builderDimensions[0]?.key ?? "");
    setBuilderMeasure(builderMeasures[0]?.key ?? "");
  }, [builderDimensions, builderDimension, builderMeasures, isBuilderSource]);

  useEffect(() => {
    if (selectedMetric?.periodType !== "records") return;
    const availableFields = selectedMetric.fields?.map((field) => field.key) ?? [];
    setVisibleFields((current) => {
      const validFields = current.filter((field) => availableFields.includes(field));
      return validFields.length ? validFields : availableFields;
    });
  }, [selectedMetric]);

  const buildConfig = () => ({
    ...(isBuilderSource ? {
      builder: {
        dimension: builderDimension,
        ...(metricKey === "builder.delivery" && builderDimension === "route" && builderCompareBy
          ? { compareBy: builderCompareBy }
          : {}),
        ...(builderAggregation !== "count" ? { measure: builderMeasure } : {}),
        ...(comparisonMeasures.length ? { compareMeasures: comparisonMeasures } : {}),
        aggregation: builderAggregation,
        filters: builderFilters,
      },
      ...(builderDimensions.find((field) => field.key === builderDimension)?.kind === "date" ? { groupBy } : {}),
    } : {}),
    ...(selectedMetric?.periodType === "records"
      ? { rowLimit, visibleFields }
      : {}),
    ...(breakdownBy || selectedMetric?.breakdowns[0]
      ? { breakdownBy: breakdownBy || selectedMetric?.breakdowns[0] }
      : {}),
    ...(warehouseIds.length ? { warehouseIds } : {}),
    ...(productTypes.length ? { productTypes } : {}),
    ...(carrierIds.length ? { carrierIds } : {}),
    ...(vehicleIds.length ? { vehicleIds } : {}),
    ...(counterpartyKeys.length ? { counterpartyKeys } : {}),
    ...(selectedMetric?.key === "dashboard.directional_profitability" ? { visibleProfitDirections } : {}),
    ...([EXPENSE_EXECUTION_METRIC, BASIS_PLAN_FACT_METRIC].includes(selectedMetric?.key ?? "") ? { basisIds } : {}),
    ...(selectedMetric?.periodType === "period" ? { groupBy } : {}),
  });

  const selectMetricByKey = (value: string) => {
    const metric = catalogQuery.data?.find((item) => item.key === value);
    if (!metric) return;
    setSelectedModule(metric.module);
    setMetricKey(metric.key);
    if (value.startsWith("logistics.plan_")) setGroupBy("week");
    setBreakdownBy("");
    setBasisIds([]);
    setWarehouseIds([]);
    setCarrierIds([]);
    setVehicleIds([]);
    setCounterpartyKeys([]);
    setVisibleProfitDirections(metric.key === "dashboard.directional_profitability"
      ? ["opt", "refueling", "abroad", "transportation"]
      : []);
    setProductTypes(
      ["warehouse.monthly_stock_economics", WAREHOUSE_PLAN_FACT_METRIC, BASIS_PLAN_FACT_METRIC, EXPENSE_EXECUTION_METRIC].includes(metric.key)
        ? ["kerosene"]
        : [],
    );
    setVisibleFields(metric.periodType === "records" ? metric.fields?.map((field) => field.key) ?? [] : []);
    setBuilderDimension(metric.fields?.find((field) => field.kind === "date" || field.kind === "dimension")?.key ?? "");
    setBuilderCompareBy("");
    setBuilderMeasure(metric.fields?.find((field) => field.kind === "measure")?.key ?? "");
    setComparisonMeasures([]);
    setBuilderAggregation(metric.allowedAggregations?.[0] ?? "sum");
    setBuilderFilters([]);
    setVisualization(recommendedVisualization(metric));
    setUseRecommendedVisualization(true);
    if (metric.periodType === "records") {
      setName(`Последние сделки · ${metric.label.replace(/^Последние сделки:\\s*/, "")}`);
      setDescription(`Последние операции из раздела «${MODULE_LABELS[metric.module] ?? metric.module}».`);
    }
    setPreview(null);
  };

  const applyPreset = (preset: WidgetPreset) => {
    const metric = catalogQuery.data?.find((item) => item.key === preset.metricKey);
    if (!metric) return;
    selectMetricByKey(metric.key);
    setName(preset.name);
    setDescription(preset.description);
    setVisualization(recommendedVisualization(metric));
    setUseRecommendedVisualization(true);
    setGroupBy(preset.groupBy ?? (metric.key.startsWith("logistics.plan_") ? "week" : "day"));
    setBreakdownBy(preset.breakdownBy ?? metric.breakdowns[0] ?? "");
    setWarehouseIds([]);
    setProductTypes(
      ["warehouse.monthly_stock_economics", WAREHOUSE_PLAN_FACT_METRIC, BASIS_PLAN_FACT_METRIC, EXPENSE_EXECUTION_METRIC].includes(metric.key)
        ? ["kerosene"]
        : [],
    );
    setBasisIds([]);
    setCarrierIds([]);
    setVehicleIds([]);
    setCounterpartyKeys([]);
    setVisibleProfitDirections(metric.key === "dashboard.directional_profitability"
      ? ["opt", "refueling", "abroad", "transportation"]
      : []);
    setRowLimit(10);
    setVisibleFields(metric.periodType === "records" ? metric.fields?.map((field) => field.key) ?? [] : []);
    setBuilderDimension(metric.fields?.find((field) => field.kind === "date" || field.kind === "dimension")?.key ?? "");
    setBuilderCompareBy("");
    setBuilderMeasure(metric.fields?.find((field) => field.kind === "measure")?.key ?? "");
    setComparisonMeasures([]);
    setBuilderAggregation(metric.allowedAggregations?.[0] ?? "sum");
    setBuilderFilters([]);
    setPreview(null);
    setActiveStep(1);
  };

  const buildPreviewInput = () => {
    const config = buildConfig();
    if (selectedMetric?.periodType === "period" || selectedMetric?.periodType === "records") {
      const period: DashboardPeriod = dashboardPeriod ?? (() => {
        const today = new Date().toISOString().slice(0, 10);
        return { from: `${today.slice(0, 7)}-01`, to: today };
      })();
      return {
        metricKey,
        visualization,
        config: {
          ...config,
          range: "custom",
          from: period.from,
          to: period.to,
          ...(period.compareFrom && period.compareTo
            ? { compareFrom: period.compareFrom, compareTo: period.compareTo }
            : {}),
        },
      };
    }
    if (selectedMetric?.periodType === "monthly_snapshot" && dashboardPeriod) {
      return {
        metricKey,
        visualization,
        config: {
          ...config,
          historyFrom: `${dashboardPeriod.from.slice(0, 7)}-01`,
          historyTo: dashboardPeriod.to,
          ...(dashboardPeriod.compareFrom && dashboardPeriod.compareTo
            ? { compareFrom: dashboardPeriod.compareFrom, compareTo: dashboardPeriod.compareTo }
            : {}),
        },
      };
    }
    return { metricKey, visualization, config };
  };

  const previewInput = JSON.stringify(buildPreviewInput());
  const previewPlanFactMode = selectedMetric?.key === EXPENSE_EXECUTION_METRIC
    ? "expense"
    : [BASIS_PLAN_FACT_METRIC, WAREHOUSE_PLAN_FACT_METRIC].includes(selectedMetric?.key ?? "")
      ? "warehouse"
      : undefined;
  const priceAverageIsScoped = metricKey !== "builder.prices"
    || builderAggregation !== "average"
    || ["currency", "priceUnit"].every((field) => builderDimension === field
      || builderFilters.some((filter) => filter.field === field && filter.operator === "eq" && filter.value?.trim()));
  const canPreview = Boolean(selectedMetric)
    && (!isBuilderSource || (Boolean(builderDimension && builderAggregations.includes(builderAggregation) && (
      builderAggregation === "count" || builderMeasure
    )) && builderFilters.every((filter) => filter.values ? filter.values.length > 0 : Boolean(filter.value?.trim()))))
    && priceAverageIsScoped
    && invalidComparisonMeasures.length === 0
    && (selectedMetric?.periodType !== "records" || visibleFields.length > 0);

  useEffect(() => {
    if (!open || activeStep < 2 || !canPreview) {
      setDebouncedPreviewInput("");
      return;
    }
    const timeout = window.setTimeout(() => setDebouncedPreviewInput(previewInput), 350);
    return () => window.clearTimeout(timeout);
  }, [activeStep, canPreview, open, previewInput]);

  const previewQuery = useQuery<CustomWidgetPreview>({
    queryKey: ["/api/dashboard/widgets/custom/preview", debouncedPreviewInput],
    enabled: Boolean(debouncedPreviewInput && debouncedPreviewInput === previewInput),
    queryFn: async () => readResponse(await fetch("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: debouncedPreviewInput,
    })),
    retry: false,
  });
  useEffect(() => {
    setPreview(null);
  }, [previewInput, open]);

  useEffect(() => {
    if (debouncedPreviewInput === previewInput && previewQuery.data) {
      setPreview(previewQuery.data);
    }
  }, [debouncedPreviewInput, previewInput, previewQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => readResponse<WidgetDefinition>(await fetch(
      widget ? `/api/dashboard/widgets/custom/${widget.id}` : "/api/dashboard/widgets/custom",
      {
      method: widget ? "PATCH" : "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        description: description || null,
        metricKey,
        visualization,
        defaultConfig: buildConfig(),
      }),
    })),
    onSuccess: (savedWidget) => {
      if (widget && onUpdated) {
        onUpdated(savedWidget);
      } else {
        onCreated(savedWidget);
      }
      onOpenChange(false);
      setName("");
      setDescription("");
      setPreview(null);
    },
    onError: (error) => showError(error instanceof Error ? error.message : "Не удалось сохранить виджет."),
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{widget ? "Редактировать виджет" : "Создать свой виджет"}</DialogTitle>
            <DialogDescription>
              Соберите виджет по шагам. Доступны только данные, разрешённые вашей роли; период берётся с дашборда.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Шаги создания виджета">
            {BUILDER_STEPS.map((step, index) => (
              <Button
                key={step.title}
                type="button"
                variant={activeStep === index ? "default" : "outline"}
                size="sm"
                className="justify-start"
                disabled={index > activeStep}
                onClick={() => setActiveStep(index)}
                aria-current={activeStep === index ? "step" : undefined}
              >
                <span className="mr-2 rounded-full border px-1.5 text-xs">{index + 1}</span>
                {step.title}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>Шаг {activeStep + 1} из {BUILDER_STEPS.length}: {BUILDER_STEPS[activeStep].title}</span>
            <HelpHint text={BUILDER_STEPS[activeStep].help} />
          </div>

          <div className="space-y-4">
            {activeStep === 0 && (
              <div className="space-y-4">
                {!widget && (
                  <section className="space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div>
                      <p className="text-sm font-semibold">Быстрый старт из шаблона</p>
                      <p className="text-xs text-muted-foreground">
                        Выберите готовый сценарий. Показатель и рекомендуемое представление уже настроены.
                      </p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {WIDGET_PRESETS.filter((preset) => catalogQuery.data?.some((item) => item.key === preset.metricKey))
                        .map((preset) => (
                          <Button
                            key={preset.metricKey}
                            type="button"
                            variant="outline"
                            className="h-auto min-h-14 justify-start whitespace-normal text-left"
                            onClick={() => applyPreset(preset)}
                          >
                            <span>
                              <span className="block font-medium">{preset.title}</span>
                              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                                {preset.description}
                              </span>
                            </span>
                          </Button>
                        ))}
                    </div>
                  </section>
                )}
                <section className="space-y-3 rounded-lg border p-3">
                  <div>
                    <p className="text-sm font-semibold">Собрать свой виджет</p>
                    <p className="text-xs text-muted-foreground">Выберите раздел и данные. Поля подстроятся под источник.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Раздел</Label>
                  <Select
                    value={selectedModule}
                    onValueChange={(value) => {
                      const firstMetric = catalogQuery.data?.find((item) => item.module === value);
                      if (firstMetric) selectMetricByKey(firstMetric.key);
                    }}
                  >
                    <SelectTrigger aria-label="Раздел данных" data-testid="custom-widget-module"><SelectValue placeholder="Выберите раздел" /></SelectTrigger>
                    <SelectContent>
                      {availableModules.map((module) => (
                        <SelectItem key={module} value={module}>{MODULE_LABELS[module] ?? module}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label>{selectedMetric?.periodType === "records" ? "Таблица операций" : "Что показать"}</Label>
                  <Select value={metricKey} onValueChange={selectMetricByKey}>
                    <SelectTrigger aria-label="Показатель виджета" data-testid="custom-widget-metric"><SelectValue placeholder="Выберите данные" /></SelectTrigger>
                    <SelectContent>
                      {(selectedMetric?.periodType === "records" ? operationRecordMetrics : moduleMetrics).map((metric) => (
                        <SelectItem key={metric.key} value={metric.key}>{metric.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {catalogQuery.isLoading && <p className="text-xs text-muted-foreground">Загружаем доступные показатели…</p>}
                  {catalogQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить доступные показатели.</p>}
                  {!catalogQuery.isLoading && !catalogQuery.isError && !catalogQuery.data?.length && (
                    <p className="text-xs text-muted-foreground">Для вашей роли пока нет доступных показателей.</p>
                  )}
                </div>
                  </div>
                </section>
              </div>
            )}

            {activeStep === 1 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Источник: <span className="font-medium text-foreground">{selectedMetric?.label ?? "выберите показатель"}</span>.
                  Период будет взят с дашборда.
                </p>
                <div className="flex items-start gap-1 text-xs text-muted-foreground">
                  <p>{getMetricHelpText(selectedMetric)}</p>
                  <HelpHint text={getMetricHelpText(selectedMetric)} />
                </div>
                {isBuilderSource ? (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2">
                        <Label>Ось и группировка</Label>
                        <Select value={builderDimension} onValueChange={(value) => {
                          setBuilderDimension(value);
                          if (value !== "route") setBuilderCompareBy("");
                          setPreview(null);
                        }}>
                          <SelectTrigger aria-label="Поле группировки" data-testid="custom-widget-dimension"><SelectValue placeholder="Выберите поле" /></SelectTrigger>
                          <SelectContent>{builderDimensions.map((field) => (
                            <SelectItem key={field.key} value={field.key}>{field.label}</SelectItem>
                          ))}</SelectContent>
                        </Select>
                      </div>
                      {metricKey === "builder.delivery" && builderDimension === "route" && (
                        <div className="grid gap-2">
                          <Label>Сравнение перевозчиков</Label>
                          <Select value={builderCompareBy || "none"} onValueChange={(value: "none" | "carrier") => {
                            setBuilderCompareBy(value === "carrier" ? value : "");
                            if (value === "carrier") setComparisonMeasures([]);
                            if (value === "carrier" && !["bar", "table"].includes(visualization)) {
                              setVisualization("bar");
                              setUseRecommendedVisualization(false);
                            }
                            setPreview(null);
                          }}>
                            <SelectTrigger aria-label="Сравнивать по перевозчику"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Не сравнивать</SelectItem>
                              <SelectItem value="carrier">Показать каждого перевозчика</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                      <div className="grid gap-2">
                        <Label>Расчёт показателя</Label>
                        <Select value={builderAggregation} onValueChange={(value: "sum" | "average" | "count") => {
                          setBuilderAggregation(value);
                          if (value === "count") setComparisonMeasures([]);
                          setPreview(null);
                        }}>
                          <SelectTrigger aria-label="Агрегация" data-testid="custom-widget-aggregation"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {builderAggregations.includes("sum") && <SelectItem value="sum">Сумма</SelectItem>}
                            {builderAggregations.includes("average") && <SelectItem value="average">Среднее</SelectItem>}
                            {builderAggregations.includes("count") && <SelectItem value="count">Количество записей</SelectItem>}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    {builderAggregation !== "count" && (
                      <div className="grid gap-2">
                        <Label>Поле для суммирования или среднего</Label>
                        <Select value={builderMeasure} onValueChange={(value) => {
                          setBuilderMeasure(value);
                          const nextUnit = builderMeasures.find((field) => field.key === value)?.unit ?? selectedMetric?.unit;
                          setComparisonMeasures((current) => current.filter((key) => {
                            const field = builderMeasures.find((candidate) => candidate.key === key);
                            return field && key !== value && (field.unit ?? selectedMetric?.unit) === nextUnit;
                          }));
                          setPreview(null);
                        }}>
                          <SelectTrigger aria-label="Поле показателя"><SelectValue placeholder="Выберите числовое поле" /></SelectTrigger>
                          <SelectContent>{builderMeasures.map((field) => (
                            <SelectItem key={field.key} value={field.key}>{field.label}</SelectItem>
                          ))}</SelectContent>
                        </Select>
                      </div>
                    )}
                    {builderAggregation !== "count" && builderMeasures.length > 1 && !builderCompareBy && (
                      <div className="grid gap-2 rounded-md border p-3">
                        <Label>Сравнить показатели · необязательно</Label>
                        <p className="text-xs text-muted-foreground">
                          На графике появятся отдельные серии для показателей с одинаковыми единицами измерения.
                        </p>
                        {[...compatibleBuilderMeasures, ...incompatibleBuilderMeasures].map((field) => {
                          const compatible = compatibleBuilderMeasures.some((item) => item.key === field.key);
                          return (
                          <label key={field.key} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={comparisonMeasures.includes(field.key)}
                              disabled={(!compatible && !comparisonMeasures.includes(field.key))
                                || (!comparisonMeasures.includes(field.key) && comparisonMeasures.length >= 3)}
                              onCheckedChange={(checked) => {
                                setComparisonMeasures((current) => checked
                                  ? [...current, field.key]
                                  : current.filter((key) => key !== field.key));
                                if (checked && ["kpi", "pie"].includes(visualization)) {
                                  setVisualization("bar");
                                  setUseRecommendedVisualization(false);
                                }
                                setPreview(null);
                              }}
                            />
                            <span className={!compatible ? "text-muted-foreground" : undefined}>
                              {field.label}
                              {!compatible && (
                                <span className="ml-1 text-destructive">
                                  · единицы не совпадают ({field.unit ?? selectedMetric?.unit ?? "без единицы"})
                                </span>
                              )}
                            </span>
                          </label>
                          );
                        })}
                        {incompatibleBuilderMeasures.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            Несовместимые единицы нельзя объединять на одной шкале. Выберите основной показатель с подходящей единицей измерения.
                          </p>
                        )}
                        {invalidComparisonMeasures.length > 0 && (
                          <p role="alert" className="text-xs text-destructive">
                            Снимите отметку с показателей, единицы которых не совпадают с основным:{" "}
                            {invalidComparisonMeasures
                              .map((key) => builderMeasures.find((field) => field.key === key)?.label ?? key)
                              .join(", ")}.
                          </p>
                        )}
                        {comparisonMeasures.length >= 3 && (
                          <p className="text-xs text-muted-foreground">Можно добавить до трёх показателей к основному.</p>
                        )}
                      </div>
                    )}
                    {metricKey === "builder.prices" && builderAggregation === "average" && (
                      <p className="text-xs text-muted-foreground">
                        Средняя цена считается только для одной валюты и единицы цены. Сгруппируйте по ним или задайте точные фильтры.
                      </p>
                    )}
                    {builderDimensions.find((field) => field.key === builderDimension)?.kind === "date" && (
                      <div className="grid gap-2">
                        <Label>Группировка по времени</Label>
                        <Select value={groupBy} onValueChange={(value: "day" | "week" | "month") => {
                          setGroupBy(value);
                          setPreview(null);
                        }}>
                          <SelectTrigger aria-label="Период группировки"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="day">По дням</SelectItem>
                            <SelectItem value="week">По неделям</SelectItem>
                            <SelectItem value="month">По месяцам</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <Label>Фильтры</Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={builderFilters.length >= 8}
                          onClick={() => {
                            const firstField = selectedMetric?.fields?.[0]?.key ?? "";
                            setBuilderFilters((current) => [...current, { field: firstField, operator: "eq", value: "" }]);
                            setPreview(null);
                          }}
                        >Добавить фильтр</Button>
                      </div>
                      {!builderFilters.length && <p className="text-xs text-muted-foreground">Необязательно. Можно добавить до 8 условий.</p>}
                      {builderFilters.map((filter, index) => {
                        const field = selectedMetric?.fields?.find((item) => item.key === filter.field);
                        const isPriceCounterpartyFilter = metricKey === "builder.prices"
                          && ["supplier", "buyer"].includes(filter.field)
                          && filter.operator === "eq";
                        const counterpartyOptions = filter.field === "supplier"
                          ? priceCounterpartiesQuery.data?.suppliers ?? []
                          : priceCounterpartiesQuery.data?.buyers ?? [];
                        const legacyCounterpartyMatch = filter.value
                          ? counterpartyOptions.find((option) => option.name === filter.value)
                          : undefined;
                        const showCounterpartySelector = isPriceCounterpartyFilter
                          && (filter.values !== undefined || !filter.value);
                        const selectedCounterpartyIds = filter.values
                          ?? (legacyCounterpartyMatch ? [legacyCounterpartyMatch.id] : []);
                        const operators = field?.kind === "dimension"
                          ? [["eq", "равно"], ["neq", "не равно"], ["contains", "содержит"]]
                          : [["eq", "равно"], ["neq", "не равно"], ["gt", "больше"], ["gte", "не меньше"], ["lt", "меньше"], ["lte", "не больше"]];
                        return (
                          <div key={index} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                            <Select value={filter.field} onValueChange={(value) => {
                              setBuilderFilters((current) => current.map((item, itemIndex) => itemIndex === index
                                ? { ...item, field: value, operator: "eq", value: "", values: undefined } : item));
                              setPreview(null);
                            }}>
                              <SelectTrigger aria-label={`Поле фильтра ${index + 1}`}><SelectValue /></SelectTrigger>
                              <SelectContent>{(selectedMetric?.fields ?? []).map((item) => (
                                <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>
                              ))}</SelectContent>
                            </Select>
                            <Select value={filter.operator} onValueChange={(value: CustomWidgetBuilderFilter["operator"]) => {
                              setBuilderFilters((current) => current.map((item, itemIndex) => itemIndex === index
                                ? { ...item, operator: value } : item));
                              setPreview(null);
                            }}>
                              <SelectTrigger aria-label={`Условие фильтра ${index + 1}`}><SelectValue /></SelectTrigger>
                              <SelectContent>{operators.map(([value, label]) => (
                                <SelectItem key={value} value={value}>{label}</SelectItem>
                              ))}</SelectContent>
                            </Select>
                            {showCounterpartySelector ? (
                              <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                                {counterpartyOptions.length ? counterpartyOptions.map((option) => (
                                  <label key={option.id} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                                    <Checkbox
                                      checked={selectedCounterpartyIds.includes(option.id)}
                                      onCheckedChange={(checked) => {
                                        setBuilderFilters((current) => current.map((item, itemIndex) => {
                                          if (itemIndex !== index) return item;
                                          const values = item.values
                                            ?? (legacyCounterpartyMatch ? [legacyCounterpartyMatch.id] : []);
                                          return {
                                            ...item,
                                            value: undefined,
                                            values: checked
                                              ? [...values, option.id]
                                              : values.filter((id) => id !== option.id),
                                          };
                                        }));
                                        setPreview(null);
                                      }}
                                    />
                                    <span>{option.name}</span>
                                  </label>
                                )) : (
                                  <p className="text-xs text-muted-foreground">
                                    {priceCounterpartiesQuery.isLoading
                                      ? "Загрузка контрагентов…"
                                      : priceCounterpartiesQuery.isError
                                        ? "Не удалось загрузить контрагентов"
                                        : "Нет контрагентов с действующими ценами"}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="grid gap-1">
                                <Input
                                  aria-label={`Значение фильтра ${index + 1}`}
                                  type={field?.kind === "date" ? "date" : field?.kind === "measure" ? "number" : "text"}
                                  step={field?.kind === "measure" ? "any" : undefined}
                                  value={filter.value ?? ""}
                                  maxLength={100}
                                  placeholder="Значение"
                                  onChange={(event) => {
                                    setBuilderFilters((current) => current.map((item, itemIndex) => itemIndex === index
                                      ? { ...item, value: event.target.value } : item));
                                    setPreview(null);
                                  }}
                                />
                                {isPriceCounterpartyFilter && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-auto justify-start px-0"
                                    onClick={() => {
                                      setBuilderFilters((current) => current.map((item, itemIndex) => itemIndex === index
                                        ? {
                                          ...item,
                                          value: undefined,
                                          values: legacyCounterpartyMatch ? [legacyCounterpartyMatch.id] : [],
                                        }
                                        : item));
                                      setPreview(null);
                                    }}
                                  >Выбрать контрагентов из списка</Button>
                                )}
                              </div>
                            )}
                            <Button type="button" variant="ghost" size="icon" aria-label="Удалить фильтр" onClick={() => {
                              setBuilderFilters((current) => current.filter((_, itemIndex) => itemIndex !== index));
                              setPreview(null);
                            }}><Trash2 className="h-4 w-4" /></Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : selectedMetric?.periodType === "records" ? (
                  <div className="space-y-4">
                    <div className="grid gap-2">
                      <Label>Таблица сделок</Label>
                      <Select value={metricKey} onValueChange={selectMetricByKey}>
                        <SelectTrigger aria-label="Таблица последних сделок" data-testid="custom-widget-record-source">
                          <SelectValue placeholder="Выберите таблицу" />
                        </SelectTrigger>
                        <SelectContent>
                          {operationRecordMetrics.map((metric) => (
                            <SelectItem key={metric.key} value={metric.key}>
                              {metric.label.replace(/^Последние сделки:\s*/, "")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">Список полей ниже соответствует выбранной таблице.</p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="grid gap-2">
                        <Label>Число последних строк</Label>
                        <Select value={String(rowLimit)} onValueChange={(value) => { setRowLimit(Number(value)); setPreview(null); }}>
                          <SelectTrigger aria-label="Число строк"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {[5, 10, 20, 50].map((count) => <SelectItem key={count} value={String(count)}>{count} строк</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-2">
                        <Label>Видимые поля</Label>
                        <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                          {(selectedMetric.fields ?? []).map((field) => (
                            <label key={field.key} className="flex cursor-pointer items-center gap-2 text-sm">
                              <Checkbox
                                checked={visibleFields.includes(field.key)}
                                onCheckedChange={(checked) => {
                                  setVisibleFields((current) => checked
                                    ? [...current, field.key]
                                    : current.filter((key) => key !== field.key));
                                  setPreview(null);
                                }}
                              />
                              <span>{field.label}</span>
                            </label>
                          ))}
                        </div>
                        {!visibleFields.length && <p role="alert" className="text-xs text-destructive">Выберите хотя бы одно поле.</p>}
                      </div>
                    </div>
                  </div>
                ) : selectedMetric?.periodType === "snapshot" || selectedMetric?.periodType === "monthly_snapshot" ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {selectedMetric.periodType === "monthly_snapshot"
                        ? "График по месяцам автоматически подстроится под период дашборда."
                        : "Показатель отражает текущий остаток на сегодня."}
                    </p>
                    {selectedMetric.module === "warehouse" && (
                      <div className="grid gap-2">
                        <Label>Склады</Label>
                        <p className="text-xs text-muted-foreground">Если ничего не выбрано, учитываются все доступные склады.</p>
                        <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                          {warehousesQuery.isLoading && <p className="text-sm text-muted-foreground">Загрузка доступных складов…</p>}
                          {warehousesQuery.isError && <p role="alert" className="text-sm text-destructive">Не удалось загрузить доступные склады.</p>}
                          {!warehousesQuery.isLoading && !warehousesQuery.isError && !warehousesQuery.data?.length && (
                            <p className="text-sm text-muted-foreground">Нет доступных складов.</p>
                          )}
                          {Boolean(warehousesQuery.data?.length) && (
                            <label className="flex cursor-pointer items-center gap-2 border-b pb-2 text-sm font-medium">
                              <Checkbox checked={warehouseIds.length === 0} onCheckedChange={(checked) => {
                                if (checked) { setWarehouseIds([]); setPreview(null); }
                              }} />
                              <span>Все доступные склады</span>
                            </label>
                          )}
                          {(warehousesQuery.data ?? []).map((warehouse) => (
                            <label key={warehouse.id} className="flex cursor-pointer items-center gap-2 text-sm">
                              <Checkbox
                                checked={warehouseIds.includes(warehouse.id)}
                                onCheckedChange={(checked) => {
                                  setWarehouseIds((current) => checked
                                    ? [...current, warehouse.id]
                                    : current.filter((id) => id !== warehouse.id));
                                  setPreview(null);
                                }}
                              />
                              <span>{getWarehouseDisplayName(warehouse)}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-2">
                    <Label>Шаг группировки</Label>
                    <Select value={groupBy} onValueChange={(value: "day" | "week" | "month") => setGroupBy(value)}>
                      <SelectTrigger aria-label="Шаг группировки"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="day">По дням</SelectItem>
                        <SelectItem value="week">По неделям</SelectItem>
                        <SelectItem value="month">По месяцам</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {selectedMetric?.key === "warehouse.monthly_stock_economics" && (
                  <div className="grid gap-3 rounded-md border p-3">
                    <div className="grid gap-2">
                      <Label>Склады</Label>
                      <p className="text-xs text-muted-foreground">Если ничего не выбрано, учитываются все доступные склады.</p>
                      <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-2">
                        {(warehousesQuery.data ?? []).map((warehouse) => (
                          <label key={warehouse.id} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={warehouseIds.includes(warehouse.id)}
                              onCheckedChange={(checked) => {
                                setWarehouseIds((current) => checked
                                  ? [...current, warehouse.id]
                                  : current.filter((id) => id !== warehouse.id));
                                setPreview(null);
                              }}
                            />
                            <span>{getWarehouseDisplayName(warehouse)}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-2">
                      <Label>Продукты</Label>
                      <div className="flex flex-wrap gap-4">
                        {([
                          ["kerosene", "Керосин"],
                          ["pvkj", "ПВКЖ"],
                        ] as const).map(([productType, label]) => (
                          <label key={productType} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={productTypes.includes(productType)}
                              onCheckedChange={(checked) => {
                                setProductTypes((current) => checked
                                  ? [...current, productType]
                                  : current.filter((item) => item !== productType));
                                setPreview(null);
                              }}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {selectedMetric?.key === "warehouse.monthly_stock_economics" && (
                  <div className="grid gap-2">
                    <Label>Продукты</Label>
                    <p className="text-xs text-muted-foreground">Если ничего не выбрано, учитываются оба продукта.</p>
                    <div className="flex flex-wrap gap-4">
                      {([
                        ["kerosene", "Керосин"],
                        ["pvkj", "ПВКЖ"],
                      ] as const).map(([productType, label]) => (
                        <label key={productType} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={productTypes.includes(productType)}
                            onCheckedChange={(checked) => {
                              setProductTypes((current) => checked
                                ? [...current, productType]
                                : current.filter((item) => item !== productType));
                              setPreview(null);
                            }}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {selectedMetric?.breakdowns?.length ? (
                  <div className="grid gap-2">
                    <Label>Группировать по</Label>
                    <Select
                      value={breakdownBy || selectedMetric.breakdowns[0]}
                      onValueChange={(value: "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty") => setBreakdownBy(value)}
                    >
                      <SelectTrigger aria-label="Группировка данных"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {selectedMetric.breakdowns.map((item) => (
                          <SelectItem key={item} value={item}>
                            {item === "time" ? "Периоду"
                              : item === "basis" ? "Базе / аэропорту"
                                : item === "warehouse" ? "Складу"
                                  : item === "seller" ? "Продавцу"
                                    : item === "status" ? "Состоянию" : item === "carrier" ? "Перевозчику" : "Контрагенту"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                {selectedMetric?.module === "planning"
                  && selectedMetric.key !== EXPENSE_EXECUTION_METRIC
                  && selectedMetric.key !== BASIS_PLAN_FACT_METRIC && (
                  <div className="grid gap-2">
                    <Label>Склады</Label>
                    <p className="text-xs text-muted-foreground">
                      {selectedMetric.key === WAREHOUSE_PLAN_FACT_METRIC
                        ? "Выберите до 10 складов для плана и факта."
                        : "Можно выбрать до 10 складов. Если ничего не выбрано, учитываются все доступные склады."}
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {(warehousesQuery.data ?? []).map((warehouse) => (
                        <label key={warehouse.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={warehouseIds.includes(warehouse.id)}
                            disabled={!warehouseIds.includes(warehouse.id) && warehouseIds.length >= 10}
                            onCheckedChange={(checked) => {
                              setWarehouseIds((current) => checked
                                ? [...current, warehouse.id]
                                : current.filter((id) => id !== warehouse.id));
                              setPreview(null);
                            }}
                          />
                          <span>{getWarehouseDisplayName(warehouse)}</span>
                        </label>
                      ))}
                      {!warehousesQuery.isLoading && !warehousesQuery.data?.length && (
                        <p className="text-sm text-muted-foreground">Нет доступных складов.</p>
                      )}
                    </div>
                  </div>
                )}
                {[EXPENSE_EXECUTION_METRIC, BASIS_PLAN_FACT_METRIC].includes(selectedMetric?.key ?? "") && (
                  <div className="grid gap-2">
                    <Label>Аэропорты / базы</Label>
                    <p className="text-xs text-muted-foreground">
                      Выберите до 10 баз. Фактические операции склада относятся ко всем связанным аэропортам; общие склады не следует суммировать между аэропортами.
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {basesQuery.isLoading && <p className="text-sm text-muted-foreground">Загрузка доступных аэропортов…</p>}
                      {basesQuery.isError && <p role="alert" className="text-sm text-destructive">Не удалось загрузить аэропорты.</p>}
                      {(basesQuery.data ?? []).map((basis) => (
                        <label key={basis.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={basisIds.includes(basis.id)}
                            disabled={!basisIds.includes(basis.id) && basisIds.length >= 10}
                            onCheckedChange={(checked) => {
                              setBasisIds((current) => checked
                                ? [...current, basis.id]
                                : current.filter((id) => id !== basis.id));
                              setPreview(null);
                            }}
                          />
                          <span>{basis.name}</span>
                        </label>
                      ))}
                      {!basesQuery.isLoading && !basesQuery.isError && !basesQuery.data?.length && (
                        <p className="text-sm text-muted-foreground">Нет доступных аэропортов с активными складами.</p>
                      )}
                    </div>
                  </div>
                )}
                {[EXPENSE_EXECUTION_METRIC, BASIS_PLAN_FACT_METRIC, WAREHOUSE_PLAN_FACT_METRIC]
                  .includes(selectedMetric?.key ?? "") && (
                  <div className="grid gap-2 rounded-md border p-3">
                    <Label>Продукты для отображения</Label>
                    <div className="flex flex-wrap gap-4">
                      {([
                        ["kerosene", "Керосин"],
                        ["pvkj", "ПВКЖ"],
                      ] as const).map(([productType, label]) => (
                        <label key={productType} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={productTypes.includes(productType)}
                            disabled={productTypes.includes(productType) && productTypes.length <= 1}
                            onCheckedChange={(checked) => {
                              setProductTypes((current) => checked
                                ? [...new Set([...current, productType])]
                                : current.filter((item) => item !== productType));
                              setPreview(null);
                            }}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">Для новых виджетов выбран керосин; ПВКЖ можно добавить отдельно.</p>
                  </div>
                )}
                {selectedMetric?.key === "dashboard.directional_profitability" && (
                  <div className="grid gap-2 rounded-md border p-3">
                    <Label>Направления</Label>
                    <div className="flex flex-wrap gap-4">
                      {([
                        ["opt", "ОПТ"],
                        ["refueling", "Заправка ВС"],
                        ["abroad", "Зарубеж"],
                        ["transportation", "Перевозка"],
                      ] as const).map(([direction, label]) => (
                        <label key={direction} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={visibleProfitDirections.includes(direction)}
                            disabled={visibleProfitDirections.includes(direction) && visibleProfitDirections.length <= 1}
                            onCheckedChange={(checked) => setVisibleProfitDirections((current) => checked
                              ? [...new Set([...current, direction])]
                              : current.filter((item) => item !== direction))}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {isFleetMetric && (
                  <div className="grid gap-4 rounded-md border p-3 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label>Перевозчики</Label>
                      <p className="text-xs text-muted-foreground">Если ничего не выбрано, учитываются все активные перевозчики.</p>
                      <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-2">
                        {fleetOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Загрузка перевозчиков…</p>}
                        {fleetOptionsQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить перевозчиков и машины.</p>}
                        {(fleetOptionsQuery.data?.carriers ?? []).map((carrier) => (
                          <label key={carrier.id} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={carrierIds.includes(carrier.id)}
                              onCheckedChange={(checked) => {
                                setVehicleIds([]);
                                setCarrierIds((current) => checked
                                  ? [...current, carrier.id]
                                  : current.filter((id) => id !== carrier.id));
                                setPreview(null);
                              }}
                            />
                            <span>{carrier.name}</span>
                          </label>
                        ))}
                        {!fleetOptionsQuery.isLoading && !fleetOptionsQuery.isError
                          && !fleetOptionsQuery.data?.carriers.length && (
                            <p className="text-xs text-muted-foreground">Нет активных перевозчиков.</p>
                          )}
                      </div>
                    </div>
                    <div className="grid gap-2">
                      <Label>Машины</Label>
                      <p className="text-xs text-muted-foreground">
                        Можно отметить только машины выбранных перевозчиков или все машины, если перевозчики не выбраны.
                      </p>
                      <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-2">
                        {(fleetOptionsQuery.data?.vehicles ?? [])
                          .filter((vehicle) => !carrierIds.length || (vehicle.carrierId && carrierIds.includes(vehicle.carrierId)))
                          .map((vehicle) => (
                            <label key={vehicle.id} className="flex cursor-pointer items-center gap-2 text-sm">
                              <Checkbox
                                checked={vehicleIds.includes(vehicle.id)}
                                onCheckedChange={(checked) => {
                                  setVehicleIds((current) => checked
                                    ? [...current, vehicle.id]
                                    : current.filter((id) => id !== vehicle.id));
                                  setPreview(null);
                                }}
                              />
                              <span>{vehicle.regNumber}{vehicle.carrierName ? ` · ${vehicle.carrierName}` : ""}</span>
                            </label>
                          ))}
                        {!fleetOptionsQuery.isLoading && !fleetOptionsQuery.isError
                          && !fleetOptionsQuery.data?.vehicles.length && (
                            <p className="text-xs text-muted-foreground">Нет активных машин.</p>
                          )}
                      </div>
                    </div>
                  </div>
                )}
                {isCounterpartyMarginMetric && (
                  <div className="grid gap-2 rounded-md border p-3">
                    <Label>Контрагенты для расчёта маржи</Label>
                    <p className="text-xs text-muted-foreground">
                      Если ничего не выбрано, показываются все контрагенты. При выборе останутся только отмеченные.
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-2">
                      {counterpartyMarginOptionsQuery.isLoading && (
                        <p className="text-xs text-muted-foreground">Загрузка контрагентов…</p>
                      )}
                      {counterpartyMarginOptionsQuery.isError && (
                        <p role="alert" className="text-xs text-destructive">Не удалось загрузить контрагентов.</p>
                      )}
                      {(counterpartyMarginOptionsQuery.data ?? []).map((counterparty) => (
                        <label key={counterparty.key} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={counterpartyKeys.includes(counterparty.key)}
                            onCheckedChange={(checked) => {
                              setCounterpartyKeys((current) => checked
                                ? [...current, counterparty.key]
                                : current.filter((key) => key !== counterparty.key));
                              setPreview(null);
                            }}
                          />
                          <span>{counterparty.name} · {counterparty.role}</span>
                        </label>
                      ))}
                      {!counterpartyMarginOptionsQuery.isLoading && !counterpartyMarginOptionsQuery.isError
                        && !counterpartyMarginOptionsQuery.data?.length && (
                          <p className="text-xs text-muted-foreground">За выбранный период сделок пока нет.</p>
                        )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeStep === 2 && (
              <div className="space-y-4">
                <div className="grid gap-2">
                  <Label>Форма отображения · необязательно</Label>
                  <p className="text-xs text-muted-foreground">
                    Оставьте рекомендуемый вариант или выберите другой доступный вид. Предпросмотр обновится автоматически.
                  </p>
                  <Select
                    value={useRecommendedVisualization ? "recommended" : visualization}
                    onValueChange={(value) => {
                      if (value === "recommended") {
                        setUseRecommendedVisualization(true);
                        setVisualization(recommendedVisualization(selectedMetric));
                      } else {
                        setUseRecommendedVisualization(false);
                        setVisualization(value as Visualization);
                      }
                    }}
                  >
                    <SelectTrigger aria-label="Вид отображения" data-testid="custom-widget-visualization"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="recommended">
                        Рекомендуемый вид · {getVisualizationLabel(recommendedVisualization(selectedMetric))}
                      </SelectItem>
                      <SelectItem value="kpi" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records" || builderCompareBy === "carrier" || comparisonMeasures.length > 0}>Числовой показатель</SelectItem>
                      <SelectItem value="line" disabled={selectedMetric?.periodType === "records" || builderCompareBy === "carrier"}>Линейный график</SelectItem>
                      <SelectItem value="bar" disabled={selectedMetric?.periodType === "records"}>Столбчатая диаграмма</SelectItem>
                      <SelectItem value="pie" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records" || builderCompareBy === "carrier" || comparisonMeasures.length > 0}>Круговая диаграмма</SelectItem>
                      <SelectItem value="table">Таблица</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div aria-live="polite">
                  {previewQuery.isFetching && (
                    <div className="flex items-center gap-2 rounded-md border p-4 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Обновляем предпросмотр…
                    </div>
                  )}
                  {previewQuery.isError && (
                    <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">
                      {previewQuery.error instanceof Error ? previewQuery.error.message : "Не удалось обновить предпросмотр."}
                    </p>
                  )}
                  {preview && (
                    <div className="max-h-[58vh] overflow-y-auto rounded-lg border bg-muted/20 p-4">
                <div className="mb-2 text-sm font-medium">Предпросмотр · {preview.startDate} — {preview.endDate}</div>
                {selectedMetric?.periodType === "records"
                  ? <div className="text-sm text-muted-foreground">{preview.records?.length ?? 0} строк · последние записи</div>
                  : <div className="text-2xl font-semibold">
                    {formatDashboardNumber(preview.value)} {preview.unit}
                  </div>}
                {selectedMetric?.periodType === "records" ? (
                  preview.records?.length ? (
                    <div className="mt-3 overflow-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                          <tr>{(preview.columns ?? []).map((column) => <th key={column.key} className="py-2 pr-3 font-medium">{column.label}</th>)}</tr>
                        </thead>
                        <tbody>{preview.records.map((record, index) => (
                          <tr key={index} className="border-t">
                            {(preview.columns ?? []).map((column) => (
                              <td key={column.key} className="py-2 pr-3">
                                {formatDashboardRecordValue(column.key, record[column.key])}
                              </td>
                            ))}
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ) : <p className="mt-3 text-sm text-muted-foreground">Записей пока нет.</p>
                  ) : previewPlanFactMode && visualization === "bar" && preview.series.length > 0 ? (
                    <PlanFactChart
                      series={preview.series}
                      mode={previewPlanFactMode}
                      height={260}
                    />
                  ) : selectedMetric?.key === EXPENSE_EXECUTION_METRIC ? (
                  preview.series.length ? (
                    <div className="mt-3 overflow-auto">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Аэропорт</th>
                            <th className="px-2 py-2 text-right font-medium">План, т</th>
                            <th className="px-2 py-2 text-right font-medium">Факт, т</th>
                            <th className="pl-2 py-2 text-right font-medium">Исполнение</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.series.map((point) => (
                            <tr key={point.label} className="border-t">
                              <td className="py-2 pr-3">{point.label}</td>
                              <td className="px-2 py-2 text-right tabular-nums">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.plannedExpenseTonnes ?? 0)}</td>
                              <td className="px-2 py-2 text-right tabular-nums">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.actualExpenseTonnes ?? 0)}</td>
                              <td className="pl-2 py-2 text-right tabular-nums">
                                {point.completionPercent === null || point.completionPercent === undefined
                                  ? "—"
                                  : `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.completionPercent)}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="mt-3 text-sm text-muted-foreground">Выберите аэропорты, чтобы увидеть исполнение плана.</p>
                ) : visualization === "line" && preview.series.length > 0 ? (
                  <Suspense fallback={<div className="mt-3 h-32 animate-pulse rounded bg-muted" />}>
                    <CustomWidgetPreviewChart visualization="line" series={preview.series} unit={preview.unit} />
                  </Suspense>
                ) : visualization === "bar" && preview.series.length > 0 ? (
                  <Suspense fallback={<div className="mt-3 h-32 animate-pulse rounded bg-muted" />}>
                    <CustomWidgetPreviewChart visualization="bar" series={preview.series} unit={preview.unit} />
                  </Suspense>
                ) : visualization === "pie" && preview.series.length > 0 ? (
                  <Suspense fallback={<div className="mt-3 h-32 animate-pulse rounded bg-muted" />}>
                    <CustomWidgetPreviewChart visualization="pie" series={preview.series} unit={preview.unit} />
                  </Suspense>
                ) : visualization === "table" ? (
                  <div className="mt-3 overflow-y-auto text-xs text-muted-foreground">
                    {preview.series.length
                      ? (
                        <table className="w-full">
                          <thead>
                            <tr>
                              <th className="py-1 text-left font-medium">Группа</th>
                              {preview.series.some((point) => point.comparisonLabel) && (
                                <th className="py-1 text-left font-medium">Показатель</th>
                              )}
                              <th className="py-1 text-right font-medium">{preview.metricLabel}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {preview.series.slice(-24).map((point, index) => (
                              <tr key={`${point.label}-${point.comparisonLabel ?? ""}-${index}`} className="border-t">
                                <td className="py-1">{point.label}</td>
                                {preview.series.some((item) => item.comparisonLabel) && (
                                  <td className="py-1">{point.comparisonLabel ?? "—"}</td>
                                )}
                                <td className="py-1 text-right tabular-nums">
                                  {new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.value)} {preview.unit}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                      : "За выбранный период данных нет."}
                  </div>
                ) : null}
              </div>
            )}
          </div>

              </div>
            )}

            {activeStep === 3 && (
              <div className="space-y-4">
                <div className="rounded-md border bg-muted/30 p-3 text-sm">
                  <div className="font-medium">{selectedMetric?.label}</div>
                  <div className="mt-1 text-muted-foreground">
                    {useRecommendedVisualization
                      ? `Рекомендуемый вид · ${getVisualizationLabel(visualization)}`
                      : getVisualizationLabel(visualization)}
                    {" · "}{dashboardPeriod?.from ?? "текущий месяц"} — {dashboardPeriod?.to ?? "сегодня"}
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="custom-widget-name">Название</Label>
                  <Input
                    id="custom-widget-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={120}
                    placeholder={selectedMetric?.label ?? "Например, выручка за месяц"}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="custom-widget-description">Описание (необязательно)</Label>
                  <Textarea
                    id="custom-widget-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="Кратко объясните, что показывает блок"
                  />
                </div>
                {isRoleSharedWidget && (
                  <p className="rounded-md border border-amber-500/40 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                    Виджет опубликован для команды. Новые показатель и отображение будут видны участникам роли; их личные фильтры и раскладка не изменятся.
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setActiveStep((step) => Math.max(0, step - 1))}
                disabled={activeStep === 0 || saveMutation.isPending}
              >
                Назад
              </Button>
              {activeStep < BUILDER_STEPS.length - 1 && (
                <Button
                  type="button"
                  onClick={() => setActiveStep((step) => Math.min(BUILDER_STEPS.length - 1, step + 1))}
                  disabled={!selectedMetric || (activeStep === 1 && !canPreview)}
                >
                  Далее
                </Button>
              )}
            </div>
            {activeStep === BUILDER_STEPS.length - 1 && (
              <Button
                type="button"
                onClick={() => saveMutation.mutate()}
                disabled={!name.trim() || !canPreview || !selectedMetric || saveMutation.isPending}
              >
                {saveMutation.isPending
                  ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  : widget ? <Pencil className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
                {widget ? "Сохранить изменения" : "Добавить на дашборд"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ErrorModalComponent />
    </>
  );
}
