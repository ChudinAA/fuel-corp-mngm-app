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

const EXPENSE_EXECUTION_METRIC = "planning.expense_execution_by_basis";
const BASIS_PLAN_FACT_METRIC = "planning.plan_fact_by_basis";
const WAREHOUSE_PLAN_FACT_METRIC = "planning.plan_fact_by_warehouse";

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
  const [rowLimit, setRowLimit] = useState(10);
  const [visibleFields, setVisibleFields] = useState<string[]>([]);
  const [builderDimension, setBuilderDimension] = useState("");
  const [builderCompareBy, setBuilderCompareBy] = useState<"" | "carrier">("");
  const [builderMeasure, setBuilderMeasure] = useState("");
  const [builderAggregation, setBuilderAggregation] = useState<"sum" | "average" | "count">("sum");
  const [builderFilters, setBuilderFilters] = useState<CustomWidgetBuilderFilter[]>([]);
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
  const selectedMetric = catalogQuery.data?.find((metric) => metric.key === metricKey);
  const isBuilderSource = metricKey.startsWith("builder.");
  const builderDimensions = selectedMetric?.fields?.filter((field) => field.kind === "dimension" || field.kind === "date") ?? [];
  const builderMeasures = selectedMetric?.fields?.filter((field) => field.kind === "measure") ?? [];
  const builderAggregations = selectedMetric?.allowedAggregations ?? ["sum", "average", "count"];
  const isRoleSharedWidget = Boolean(widget && "sharedRoleId" in widget && widget.sharedRoleId);
  const availableModules = [...new Set((catalogQuery.data ?? []).map((metric) => metric.module))];
  const moduleMetrics = (catalogQuery.data ?? []).filter((metric) => metric.module === selectedModule);

  useEffect(() => {
    if (!open) return;
    if (widget) {
      const config = widget.defaultConfig ?? {};
      setActiveStep(0);
      setName(widget.name);
      setDescription(widget.description ?? "");
      setMetricKey(widget.metricKey ?? "");
      setSelectedModule(widget.metricKey?.split(".")[0] ?? "");
      setVisualization(widget.visualization ?? "kpi");
      setGroupBy((config.groupBy as "day" | "week" | "month") ?? "day");
      setBreakdownBy((config.breakdownBy as "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty") ?? "");
      setWarehouseIds(Array.isArray(config.warehouseIds)
        ? config.warehouseIds.filter((id): id is string => typeof id === "string")
        : []);
      setProductTypes(Array.isArray(config.productTypes)
        ? config.productTypes.filter((item): item is "kerosene" | "pvkj" => item === "kerosene" || item === "pvkj")
        : []);
      setBasisIds(Array.isArray(config.basisIds)
        ? config.basisIds.filter((id): id is string => typeof id === "string")
        : []);
      setRowLimit(typeof config.rowLimit === "number" ? config.rowLimit : 10);
      setVisibleFields(Array.isArray(config.visibleFields)
        ? config.visibleFields.filter((field): field is string => typeof field === "string")
        : []);
      const builderConfig = config.builder as {
        dimension?: string;
        compareBy?: "carrier";
        measure?: string;
        aggregation?: "sum" | "average" | "count";
        filters?: CustomWidgetBuilderFilter[];
      } | undefined;
      setBuilderDimension(builderConfig?.dimension ?? "");
      setBuilderCompareBy(builderConfig?.compareBy ?? "");
      setBuilderMeasure(builderConfig?.measure ?? "");
      setBuilderAggregation(builderConfig?.aggregation ?? "sum");
      setBuilderFilters(Array.isArray(builderConfig?.filters) ? builderConfig.filters : []);
      setPreview(null);
    } else {
      setWarehouseIds([]);
      setProductTypes([]);
      setBasisIds([]);
      setBreakdownBy("");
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
    if (selectedMetric?.periodType === "records" && visibleFields.length === 0) {
      setVisibleFields(selectedMetric.fields?.map((field) => field.key) ?? []);
    }
  }, [selectedMetric, visibleFields.length]);

  const buildConfig = () => ({
    ...(isBuilderSource ? {
      builder: {
        dimension: builderDimension,
        ...(metricKey === "builder.delivery" && builderDimension === "route" && builderCompareBy
          ? { compareBy: builderCompareBy }
          : {}),
        ...(builderAggregation !== "count" ? { measure: builderMeasure } : {}),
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
    ...([EXPENSE_EXECUTION_METRIC, BASIS_PLAN_FACT_METRIC].includes(selectedMetric?.key ?? "") ? { basisIds } : {}),
    ...(selectedMetric?.periodType === "period" ? { groupBy } : {}),
  });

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
  const priceAverageIsScoped = metricKey !== "builder.prices"
    || builderAggregation !== "average"
    || ["currency", "priceUnit"].every((field) => builderDimension === field
      || builderFilters.some((filter) => filter.field === field && filter.operator === "eq" && filter.value?.trim()));
  const canPreview = Boolean(selectedMetric)
    && (!isBuilderSource || (Boolean(builderDimension && builderAggregations.includes(builderAggregation) && (
      builderAggregation === "count" || builderMeasure
    )) && builderFilters.every((filter) => filter.values ? filter.values.length > 0 : Boolean(filter.value?.trim()))))
    && priceAverageIsScoped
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
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Раздел</Label>
                  <Select
                    value={selectedModule}
                    onValueChange={(value) => {
                      const firstMetric = catalogQuery.data?.find((item) => item.module === value);
                      setSelectedModule(value);
                      setMetricKey(firstMetric?.key ?? "");
                      if (firstMetric?.key.startsWith("logistics.plan_")) setGroupBy("week");
                      setBreakdownBy("");
                      setBasisIds([]);
                      setWarehouseIds([]);
                      setProductTypes([]);
                      setVisibleFields(firstMetric?.periodType === "records"
                        ? firstMetric.fields?.map((field) => field.key) ?? []
                        : []);
                      setBuilderDimension(firstMetric?.fields?.find((field) => field.kind === "date" || field.kind === "dimension")?.key ?? "");
                      setBuilderCompareBy("");
                      setBuilderMeasure(firstMetric?.fields?.find((field) => field.kind === "measure")?.key ?? "");
                      setBuilderAggregation(firstMetric?.allowedAggregations?.[0] ?? "sum");
                      setBuilderFilters([]);
                      setVisualization(firstMetric?.periodType === "records" ? "table"
                        : firstMetric?.key === "warehouse.monthly_stock_economics" ? "line" : "kpi");
                      setPreview(null);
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
                  <Label>Что показать</Label>
                  <Select value={metricKey} onValueChange={(value) => {
                    setMetricKey(value);
                    if (value.startsWith("logistics.plan_")) setGroupBy("week");
                    setBreakdownBy("");
                    setBasisIds([]);
                    const metric = catalogQuery.data?.find((item) => item.key === value);
                    setWarehouseIds([]);
                    setProductTypes([]);
                    setVisibleFields(metric?.periodType === "records"
                      ? metric.fields?.map((field) => field.key) ?? []
                      : []);
                    setBuilderDimension(metric?.fields?.find((field) => field.kind === "date" || field.kind === "dimension")?.key ?? "");
                    setBuilderCompareBy("");
                    setBuilderMeasure(metric?.fields?.find((field) => field.kind === "measure")?.key ?? "");
                    setBuilderAggregation(metric?.allowedAggregations?.[0] ?? "sum");
                    setBuilderFilters([]);
                    if (metric?.periodType === "records" || value === EXPENSE_EXECUTION_METRIC) setVisualization("table");
                    else if (value === "warehouse.monthly_stock_economics") setVisualization("line");
                    else setVisualization("kpi");
                    setPreview(null);
                  }}>
                    <SelectTrigger aria-label="Показатель виджета" data-testid="custom-widget-metric"><SelectValue placeholder="Выберите данные" /></SelectTrigger>
                    <SelectContent>
                      {moduleMetrics.map((metric) => (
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
            )}

            {activeStep === 1 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Источник: <span className="font-medium text-foreground">{selectedMetric?.label ?? "выберите показатель"}</span>.
                  Период будет взят с дашборда.
                </p>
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
                            if (value === "carrier" && !["bar", "table"].includes(visualization)) {
                              setVisualization("bar");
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
                          setPreview(null);
                        }}>
                          <SelectTrigger aria-label="Поле показателя"><SelectValue placeholder="Выберите числовое поле" /></SelectTrigger>
                          <SelectContent>{builderMeasures.map((field) => (
                            <SelectItem key={field.key} value={field.key}>{field.label}</SelectItem>
                          ))}</SelectContent>
                        </Select>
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
                              <span>{warehouse.name}</span>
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
                        ? "Выберите до 8 складов для плана и факта."
                        : "Можно выбрать до 8 складов. Если ничего не выбрано, учитываются все доступные склады."}
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {(warehousesQuery.data ?? []).map((warehouse) => (
                        <label key={warehouse.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={warehouseIds.includes(warehouse.id)}
                            disabled={!warehouseIds.includes(warehouse.id) && warehouseIds.length >= 8}
                            onCheckedChange={(checked) => {
                              setWarehouseIds((current) => checked
                                ? [...current, warehouse.id]
                                : current.filter((id) => id !== warehouse.id));
                              setPreview(null);
                            }}
                          />
                          <span>{warehouse.name}</span>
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
                      Выберите до 8 баз. Фактические операции склада относятся ко всем связанным аэропортам; общие склады не следует суммировать между аэропортами.
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {basesQuery.isLoading && <p className="text-sm text-muted-foreground">Загрузка доступных аэропортов…</p>}
                      {basesQuery.isError && <p role="alert" className="text-sm text-destructive">Не удалось загрузить аэропорты.</p>}
                      {(basesQuery.data ?? []).map((basis) => (
                        <label key={basis.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={basisIds.includes(basis.id)}
                            disabled={!basisIds.includes(basis.id) && basisIds.length >= 8}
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
              </div>
            )}

            {activeStep === 2 && (
              <div className="space-y-4">
                <div className="grid gap-2">
                  <Label>Форма отображения</Label>
                  <Select value={visualization} onValueChange={(value: Visualization) => setVisualization(value)}>
                    <SelectTrigger aria-label="Вид отображения" data-testid="custom-widget-visualization"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kpi" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records" || builderCompareBy === "carrier"}>Числовой показатель</SelectItem>
                      <SelectItem value="line" disabled={selectedMetric?.periodType === "records" || builderCompareBy === "carrier"}>Линейный график</SelectItem>
                      <SelectItem value="bar" disabled={selectedMetric?.periodType === "records"}>Столбчатая диаграмма</SelectItem>
                      <SelectItem value="pie" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records" || builderCompareBy === "carrier"}>Круговая диаграмма</SelectItem>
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
                    <div className="rounded-lg border bg-muted/20 p-4">
                <div className="mb-2 text-sm font-medium">Предпросмотр · {preview.startDate} — {preview.endDate}</div>
                {selectedMetric?.periodType === "records"
                  ? <div className="text-sm text-muted-foreground">{preview.records?.length ?? 0} строк · последние записи</div>
                  : <div className="text-2xl font-semibold">
                    {new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(preview.value)} {preview.unit}
                  </div>}
                {selectedMetric?.periodType === "records" ? (
                  preview.records?.length ? (
                    <div className="mt-3 max-h-48 overflow-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                          <tr>{(preview.columns ?? []).map((column) => <th key={column.key} className="py-2 pr-3 font-medium">{column.label}</th>)}</tr>
                        </thead>
                        <tbody>{preview.records.map((record, index) => (
                          <tr key={index} className="border-t">
                            {(preview.columns ?? []).map((column) => (
                              <td key={column.key} className="py-2 pr-3">{String(record[column.key] ?? "—")}</td>
                            ))}
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ) : <p className="mt-3 text-sm text-muted-foreground">Записей пока нет.</p>
                ) : selectedMetric?.key === EXPENSE_EXECUTION_METRIC ? (
                  preview.series.length ? (
                    <div className="mt-3 max-h-48 overflow-auto">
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
                  <div className="mt-3 max-h-36 overflow-y-auto text-xs text-muted-foreground">
                    {preview.series.length
                      ? preview.series.slice(-8).map((point) => (
                        <div key={`${point.label}-${point.comparisonLabel ?? ""}`} className="flex justify-between gap-4 border-t py-1">
                          <span>{point.label}{point.comparisonLabel ? ` · ${point.comparisonLabel}` : ""}</span>
                          <span>{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.value)} {preview.unit}</span>
                        </div>
                      ))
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
                    {visualization === "kpi" ? "Числовой показатель"
                      : visualization === "line" ? "Линейный график"
                        : visualization === "bar" ? "Столбчатая диаграмма"
                          : visualization === "pie" ? "Круговая диаграмма" : "Таблица"}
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
