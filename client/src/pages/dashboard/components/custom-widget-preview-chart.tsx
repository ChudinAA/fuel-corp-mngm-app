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

interface CustomWidgetPreviewChartProps {
  visualization: "line" | "bar" | "pie";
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
        {visualization === "pie" ? (
          <PieChart>
            <Tooltip formatter={(value) => `${value} ${unit}`} />
            <Legend wrapperStyle={{ fontSize: 9 }} />
            <Pie data={series} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={48}>
              {series.map((point, index) => (
                <Cell key={point.label} fill={`hsl(${(index * 67) % 360} 65% 52%)`} />
              ))}
            </Pie>
          </PieChart>
        ) : visualization === "line" ? (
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
