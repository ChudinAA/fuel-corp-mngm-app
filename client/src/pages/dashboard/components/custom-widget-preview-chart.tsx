import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDashboardNumber } from "../dashboard-value-formatting";
import { CustomWidgetComparisonLegend } from "./custom-widget-comparison-legend";

interface CustomWidgetPreviewChartProps {
  visualization: "line" | "bar" | "pie";
  series: Array<{ label: string; value: number; comparisonLabel?: string }>;
  unit: string;
}

export function CustomWidgetPreviewChart({
  visualization,
  series,
  unit,
}: CustomWidgetPreviewChartProps) {
  const [hiddenComparisonLabels, setHiddenComparisonLabels] = useState<string[]>([]);
  const [hiddenPieLabels, setHiddenPieLabels] = useState<string[]>([]);
  const formatTooltipValue = (value: unknown) => {
    const formatted = typeof value === "number" || typeof value === "string"
      ? formatDashboardNumber(value)
      : String(value ?? "");
    return `${formatted} ${unit}`;
  };
  const comparisonLabels = [...new Set(series.flatMap((point) => point.comparisonLabel ? [point.comparisonLabel] : []))];
  const comparisonKeys = new Map(comparisonLabels.map((label, index) => [label, `comparison_${index}`]));
  const comparisonData = comparisonLabels.length
    ? [...series.reduce((rows, point) => {
      const row = rows.get(point.label) ?? { label: point.label };
      if (point.comparisonLabel) row[comparisonKeys.get(point.comparisonLabel)!] = point.value;
      rows.set(point.label, row);
      return rows;
    }, new Map<string, Record<string, string | number>>()).values()]
    : series;
  const comparisonLegendItems = comparisonLabels.map((label, index) => ({
    key: label,
    label,
    color: `hsl(${(index * 67 + 18) % 360} 65% 48%)`,
  }));
  const pieLegendItems = series.map((point, index) => ({
    key: point.label,
    label: point.label,
    color: `hsl(${(index * 67) % 360} 65% 52%)`,
  }));
  const visiblePieSeries = series.filter((point) => !hiddenPieLabels.includes(point.label));
  const toggleComparisonLabel = (label: string) => {
    setHiddenComparisonLabels((current) => current.includes(label)
      ? current.filter((item) => item !== label)
      : [...current, label]);
  };
  const togglePieLabel = (label: string) => {
    setHiddenPieLabels((current) => current.includes(label)
      ? current.filter((item) => item !== label)
      : [...current, label]);
  };
  return (
    <div className="mt-3 h-32">
      <ResponsiveContainer width="100%" height="100%">
        {visualization === "pie" ? (
          <PieChart>
            <Tooltip formatter={formatTooltipValue} />
            <Legend
              content={(
                <CustomWidgetComparisonLegend
                  items={pieLegendItems}
                  hiddenKeys={hiddenPieLabels}
                  onToggle={togglePieLabel}
                />
              )}
            />
            <Pie
              data={visiblePieSeries}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              outerRadius={48}
            >
              {visiblePieSeries.map((point) => (
                <Cell
                  key={point.label}
                  fill={pieLegendItems.find((item) => item.key === point.label)!.color}
                />
              ))}
            </Pie>
          </PieChart>
        ) : visualization === "line" ? (
          <LineChart data={comparisonData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} minTickGap={14} />
            <YAxis width={45} tick={{ fontSize: 9 }} tickFormatter={formatDashboardNumber} />
            <Tooltip formatter={formatTooltipValue} />
            {comparisonLabels.length > 0 && (
              <Legend
                content={(
                  <CustomWidgetComparisonLegend
                    items={comparisonLegendItems}
                    hiddenKeys={hiddenComparisonLabels}
                    onToggle={toggleComparisonLabel}
                  />
                )}
              />
            )}
            {comparisonLabels.length ? comparisonLabels.map((label, index) => (
              <Line
                key={label}
                type="monotone"
                dataKey={comparisonKeys.get(label)!}
                name={label}
                stroke={comparisonLegendItems[index].color}
                dot={false}
                hide={hiddenComparisonLabels.includes(label)}
              />
            )) : <Line type="monotone" dataKey="value" stroke="hsl(var(--primary))" dot={false} />}
          </LineChart>
        ) : (
          <BarChart data={comparisonData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} minTickGap={14} />
            <YAxis width={45} tick={{ fontSize: 9 }} tickFormatter={formatDashboardNumber} />
            <Tooltip formatter={formatTooltipValue} />
            {comparisonLabels.length ? (
              <>
                <Legend
                  content={(
                    <CustomWidgetComparisonLegend
                      items={comparisonLegendItems}
                      hiddenKeys={hiddenComparisonLabels}
                      onToggle={toggleComparisonLabel}
                    />
                  )}
                />
                {comparisonLabels.map((label, index) => (
                  <Bar
                    key={label}
                    dataKey={comparisonKeys.get(label)!}
                    name={label}
                    fill={comparisonLegendItems[index].color}
                    radius={[3, 3, 0, 0]}
                    hide={hiddenComparisonLabels.includes(label)}
                  />
                ))}
              </>
            ) : <Bar dataKey="value" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
