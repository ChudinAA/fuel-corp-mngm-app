const dashboardNumberFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 2,
});

const numericFields = new Set([
  "amount",
  "balance",
  "costPerTonne",
  "distance",
  "netProfit",
  "price",
  "profit",
  "quantity",
  "salesRevenue",
  "totalExpenses",
  "transitDays",
  "volume",
]);

const fieldValueLabels: Record<string, Record<string, string>> = {
  currency: {
    EUR: "евро",
    KZT: "тенге",
    RUB: "руб.",
    RUR: "руб.",
    USD: "долл. США",
  },
  product: {
    aviation_kerosene: "Авиационный керосин",
    diesel: "Дизельное топливо",
    kerosene: "Керосин",
    pvkj: "ПВКЖ",
  },
  productType: {
    aviation_kerosene: "Авиационный керосин",
    diesel: "Дизельное топливо",
    kerosene: "Керосин",
    pvkj: "ПВКЖ",
  },
  status: {
    active: "Активен",
    completed: "Завершён",
    draft: "Черновик",
    in_progress: "В работе",
    late: "Просрочен",
    manual: "Ручной",
    planned: "Запланирован",
    unplanned: "Не расписан",
  },
  type: {
    expense: "Расход",
    income: "Поступление",
    inventory: "Инвентаризация",
    issue: "Списание",
    maintenance: "Техническое обслуживание",
    manual: "Ручной",
    receipt: "Поступление",
    repair: "Ремонт",
    route: "Маршрут",
    sale: "Продажа",
    supply: "Поставка",
    to: "Техническое обслуживание",
    transfer: "Перемещение",
  },
  received: {
    false: "Нет",
    true: "Да",
  },
};

export function formatDashboardNumber(value: number | string) {
  const numericValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numericValue)) return String(value);
  return dashboardNumberFormatter.format(numericValue);
}

function formatDashboardDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatDashboardRecordValue(field: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Да" : "Нет";

  const text = String(value);
  const fieldLabel = fieldValueLabels[field]?.[text];
  if (fieldLabel) return fieldLabel;

  if (field === "date" || field === "month" || field === "validFrom" || field === "validTo") {
    if (/^\d{4}-\d{2}$/.test(text)) {
      const [year, month] = text.split("-").map(Number);
      return new Intl.DateTimeFormat("ru-RU", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(year, month - 1, 1)));
    }
    return formatDashboardDate(text);
  }

  if (numericFields.has(field) && /^-?\d+(?:\.\d+)?$/.test(text)) {
    return formatDashboardNumber(text);
  }

  return text;
}
