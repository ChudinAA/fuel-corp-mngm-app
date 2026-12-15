import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Pencil, Play, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useErrorModal } from "@/hooks/use-error-modal";
import type { WidgetDefinition } from "../types";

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
  fields?: Array<{ key: string; label: string }>;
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

const EXPENSE_EXECUTION_METRIC = "planning.expense_execution_by_basis";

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
}

type Range = "week" | "month" | "quarter" | "custom";
type Visualization = "kpi" | "line" | "bar" | "pie" | "table";

function defaultCustomRange() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  const localDate = (date: Date) => {
    const local = new Date(date);
    local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
    return local.toISOString().slice(0, 10);
  };
  return { from: localDate(from), to: localDate(to) };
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
}: CustomWidgetBuilderDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [metricKey, setMetricKey] = useState("");
  const [visualization, setVisualization] = useState<Visualization>("kpi");
  const [range, setRange] = useState<Range>("month");
  const [groupBy, setGroupBy] = useState<"day" | "week" | "month">("day");
  const [breakdownBy, setBreakdownBy] = useState<"" | "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty">("");
  const [customDates, setCustomDates] = useState(defaultCustomRange);
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [productTypes, setProductTypes] = useState<Array<"kerosene" | "pvkj">>([]);
  const [basisIds, setBasisIds] = useState<string[]>([]);
  const [rowLimit, setRowLimit] = useState(10);
  const [visibleFields, setVisibleFields] = useState<string[]>([]);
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
      || (metricKey.startsWith("planning.") && metricKey !== EXPENSE_EXECUTION_METRIC)
    ),
  });

  const basesQuery = useQuery<CustomWidgetBasisOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/bases"],
    queryFn: async () => readResponse(await fetch(
      "/api/dashboard/widgets/custom/bases",
      { credentials: "include" },
    )),
    enabled: open && metricKey === EXPENSE_EXECUTION_METRIC,
  });
  const selectedMetric = catalogQuery.data?.find((metric) => metric.key === metricKey);

  useEffect(() => {
    if (!open) return;
    if (widget) {
      const config = widget.defaultConfig ?? {};
      setName(widget.name);
      setDescription(widget.description ?? "");
      setMetricKey(widget.metricKey ?? "");
      setVisualization(widget.visualization ?? "kpi");
      setRange((config.range as Range) ?? "month");
      setGroupBy((config.groupBy as "day" | "week" | "month") ?? "day");
      setBreakdownBy((config.breakdownBy as "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty") ?? "");
      setCustomDates({
        from: typeof config.from === "string" ? config.from : defaultCustomRange().from,
        to: typeof config.to === "string" ? config.to : defaultCustomRange().to,
      });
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
      setPreview(null);
    } else {
      setWarehouseIds([]);
      setProductTypes([]);
      setBasisIds([]);
      setBreakdownBy("");
      setRowLimit(10);
      setVisibleFields([]);
    }
  }, [open, widget]);

  useEffect(() => {
    if (open && !widget && !metricKey && catalogQuery.data?.length) {
      setMetricKey(catalogQuery.data[0].key);
    }
  }, [catalogQuery.data, metricKey, open, widget]);

  useEffect(() => {
    if (selectedMetric?.periodType === "records" && visibleFields.length === 0) {
      setVisibleFields(selectedMetric.fields?.map((field) => field.key) ?? []);
    }
  }, [selectedMetric, visibleFields.length]);

  const buildConfig = () => ({
    ...(selectedMetric?.periodType === "records"
      ? { rowLimit, visibleFields }
      : {}),
    ...(breakdownBy || selectedMetric?.breakdowns[0]
      ? { breakdownBy: breakdownBy || selectedMetric?.breakdowns[0] }
      : {}),
    ...(warehouseIds.length ? { warehouseIds } : {}),
    ...(productTypes.length ? { productTypes } : {}),
    ...(selectedMetric?.key === EXPENSE_EXECUTION_METRIC ? { basisIds } : {}),
    ...(selectedMetric?.periodType === "snapshot"
      || selectedMetric?.periodType === "monthly_snapshot"
      || selectedMetric?.periodType === "records"
      ? {}
      : {
      range,
      groupBy,
      ...(range === "custom" ? customDates : {}),
      }),
  });

  const previewMutation = useMutation({
    mutationFn: async () => readResponse<CustomWidgetPreview>(await fetch("/api/dashboard/widgets/custom/preview", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ metricKey, visualization, config: buildConfig() }),
    })),
    onSuccess: setPreview,
    onError: (error) => showError(error instanceof Error ? error.message : "Не удалось загрузить предпросмотр."),
  });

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

  const canPreview = Boolean(metricKey) && (
    selectedMetric?.periodType === "snapshot"
    || selectedMetric?.periodType === "records"
    || range !== "custom"
    || Boolean(customDates.from && customDates.to)
  ) && (selectedMetric?.periodType !== "records" || visibleFields.length > 0);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{widget ? "Редактировать виджет" : "Создать свой виджет"}</DialogTitle>
            <DialogDescription>
              Выберите показатель и вид отображения. Доступны только данные, разрешённые вашей роли.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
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
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>Показатель</Label>
                <Select value={metricKey} onValueChange={(value) => {
                  setMetricKey(value);
                  setBreakdownBy("");
                  setBasisIds([]);
                  const metric = catalogQuery.data?.find((item) => item.key === value);
                  setVisibleFields(metric?.periodType === "records"
                    ? metric.fields?.map((field) => field.key) ?? []
                    : []);
                  if (metric?.periodType === "records" || value === EXPENSE_EXECUTION_METRIC) setVisualization("table");
                  if (value === "warehouse.monthly_stock_economics") setVisualization("line");
                  setPreview(null);
                }}>
                  <SelectTrigger aria-label="Показатель виджета">
                    <SelectValue placeholder="Выберите показатель" />
                  </SelectTrigger>
                  <SelectContent>
                    {(catalogQuery.data ?? []).map((metric) => (
                      <SelectItem key={metric.key} value={metric.key}>{metric.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {catalogQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить доступные показатели.</p>}
                {!catalogQuery.isLoading && !catalogQuery.isError && !catalogQuery.data?.length && (
                  <p className="text-xs text-muted-foreground">Для вашей роли пока нет доступных показателей.</p>
                )}
              </div>
              <div className="grid gap-2">
                <Label>Отображение</Label>
                <Select value={visualization} onValueChange={(value: Visualization) => { setVisualization(value); setPreview(null); }}>
                  <SelectTrigger aria-label="Вид отображения">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="kpi" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records"}>Числовой показатель</SelectItem>
                    <SelectItem value="line" disabled={selectedMetric?.periodType === "records"}>Линейный график</SelectItem>
                    <SelectItem value="bar" disabled={selectedMetric?.periodType === "records"}>Столбчатый график</SelectItem>
                    <SelectItem value="pie" disabled={selectedMetric?.periodType === "monthly_snapshot" || selectedMetric?.periodType === "records"}>Круговая диаграмма</SelectItem>
                    <SelectItem value="table">Таблица по периодам</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {selectedMetric?.periodType === "records" ? (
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
                    ? "Период выбирается при просмотре и не сохраняется в настройке виджета."
                    : "Показатель отражает текущий остаток на сегодня."}
                </p>
                {selectedMetric.module === "warehouse" && (
                  <div className="grid gap-2">
                    <Label>Склады</Label>
                    <p className="text-xs text-muted-foreground">
                      Если ничего не выбрано, учитываются все доступные склады.
                    </p>
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
                      {warehousesQuery.isLoading && (
                        <p className="text-sm text-muted-foreground">Загрузка доступных складов…</p>
                      )}
                      {warehousesQuery.isError && (
                        <p role="alert" className="text-sm text-destructive">Не удалось загрузить доступные склады.</p>
                      )}
                      {!warehousesQuery.isLoading && !warehousesQuery.isError && !warehousesQuery.data?.length && (
                        <p className="text-sm text-muted-foreground">Нет доступных складов.</p>
                      )}
                      {Boolean(warehousesQuery.data?.length) && (
                        <label className="flex cursor-pointer items-center gap-2 border-b pb-2 text-sm font-medium">
                          <Checkbox
                            checked={warehouseIds.length === 0}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setWarehouseIds([]);
                                setPreview(null);
                              }
                            }}
                          />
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
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Период</Label>
                  <Select value={range} onValueChange={(value: Range) => { setRange(value); setPreview(null); }}>
                    <SelectTrigger aria-label="Период виджета"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="week">Последние 7 дней</SelectItem>
                      <SelectItem value="month">Текущий месяц</SelectItem>
                      <SelectItem value="quarter">Последние 90 дней</SelectItem>
                      <SelectItem value="custom">Выбрать даты</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label>Шаг группировки</Label>
                  <Select value={groupBy} onValueChange={(value: "day" | "week" | "month") => { setGroupBy(value); setPreview(null); }}>
                    <SelectTrigger aria-label="Шаг группировки"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="day">По дням</SelectItem>
                      <SelectItem value="week">По неделям</SelectItem>
                      <SelectItem value="month">По месяцам</SelectItem>
                    </SelectContent>
                  </Select>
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
                <Label>Показывать данные по</Label>
                <Select
                  value={breakdownBy || selectedMetric.breakdowns[0]}
                  onValueChange={(value: "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty") => {
                    setBreakdownBy(value);
                    setPreview(null);
                  }}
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
            {selectedMetric?.module === "planning" && selectedMetric.key !== EXPENSE_EXECUTION_METRIC && (
              <div className="grid gap-2">
                <Label>Склады</Label>
                <p className="text-xs text-muted-foreground">Можно выбрать до 8 складов. Если ничего не выбрано, учитываются все доступные склады.</p>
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
            {selectedMetric?.key === EXPENSE_EXECUTION_METRIC && (
              <div className="grid gap-2">
                <Label>Аэропорты / базы</Label>
                <p className="text-xs text-muted-foreground">
                  Выберите до 8 баз. При просмотре блока можно менять выбор и период без изменения сохранённых настроек.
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
            {selectedMetric?.periodType === "period" && range === "custom" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-2 text-sm">
                  <span>С</span>
                  <Input type="date" value={customDates.from} max={customDates.to} onChange={(event) => { setCustomDates((current) => ({ ...current, from: event.target.value })); setPreview(null); }} />
                </label>
                <label className="grid gap-2 text-sm">
                  <span>По</span>
                  <Input type="date" value={customDates.to} min={customDates.from} onChange={(event) => { setCustomDates((current) => ({ ...current, to: event.target.value })); setPreview(null); }} />
                </label>
              </div>
            )}

            {preview && (
              <div className="rounded-lg border bg-muted/20 p-4" aria-live="polite">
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
                        <div key={point.label} className="flex justify-between gap-4 border-t py-1">
                          <span>{point.label}</span>
                          <span>{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(point.value)} {preview.unit}</span>
                        </div>
                      ))
                      : "За выбранный период данных нет."}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => previewMutation.mutate()} disabled={!canPreview || previewMutation.isPending}>
              {previewMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
              Предпросмотр
            </Button>
            <Button type="button" onClick={() => saveMutation.mutate()} disabled={!name.trim() || !canPreview || !selectedMetric || saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : widget ? <Pencil className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
              {widget ? "Сохранить изменения" : "Сохранить виджет"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ErrorModalComponent />
    </>
  );
}
