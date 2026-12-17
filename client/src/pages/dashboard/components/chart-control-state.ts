export type DashboardChartType = "bar" | "line" | "pie";

export function getNextChartControlState(
  currentVisible: boolean,
  currentType: DashboardChartType,
  selectedType: DashboardChartType,
) {
  const selected = currentVisible && currentType === selectedType;
  return {
    chartVisible: !selected,
    chartType: selectedType,
  };
}
