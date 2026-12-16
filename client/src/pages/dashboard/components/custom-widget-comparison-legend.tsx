interface CustomWidgetComparisonLegendProps {
  items: Array<{ key: string; label: string; color: string }>;
  hiddenKeys: string[];
  onToggle: (key: string) => void;
}

export function CustomWidgetComparisonLegend({
  items,
  hiddenKeys,
  onToggle,
}: CustomWidgetComparisonLegendProps) {
  return (
    <div
      className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10px]"
      role="group"
      aria-label="Показатели графика"
    >
      {items.map((item) => {
        const hidden = hiddenKeys.includes(item.key);
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={!hidden}
            aria-label={`${hidden ? "Показать" : "Скрыть"} показатель ${item.label}`}
            onClick={() => onToggle(item.key)}
            className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-accent ${
              hidden ? "text-muted-foreground line-through" : ""
            }`}
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-sm"
              style={{ backgroundColor: item.color, opacity: hidden ? 0.4 : 1 }}
            />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
