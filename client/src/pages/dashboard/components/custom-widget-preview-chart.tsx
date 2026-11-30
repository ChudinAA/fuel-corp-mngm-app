import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface CustomWidgetPreviewChartProps {
  visualization: "line" | "bar";
  series: Array<{ label: string; value: number }>;
  unit: string;
}

export function CustomWidgetPreviewChart({
  visualization,
  series,
  unit,
}: CustomWidgetPreviewChartProps) {
  return (
    <div className="mt-3 h-32">
      <ResponsiveContainer width="100%" height="100%">
        {visualization === "line" ? (
          <LineChart data={series}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} minTickGap={14} />
            <YAxis width={45} tick={{ fontSize: 9 }} />
            <Tooltip formatter={(value) => `${value} ${unit}`} />
            <Line type="monotone" dataKey="value" stroke="hsl(var(--primary))" dot={false} />
          </LineChart>
        ) : (
          <BarChart data={series}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} minTickGap={14} />
            <YAxis width={45} tick={{ fontSize: 9 }} />
            <Tooltip formatter={(value) => `${value} ${unit}`} />
            <Bar dataKey="value" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
