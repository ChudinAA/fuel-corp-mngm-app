import { useEffect, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ru } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface MonthPeriodSelectorProps {
  selectedMonth: Date;
  onSelect: (from: Date, to: Date) => void;
  testIdPrefix: string;
}

export function MonthPeriodSelector({
  selectedMonth,
  onSelect,
  testIdPrefix,
}: MonthPeriodSelectorProps) {
  const [open, setOpen] = useState(false);
  const [monthValue, setMonthValue] = useState(format(selectedMonth, "yyyy-MM"));

  useEffect(() => {
    setMonthValue(format(selectedMonth, "yyyy-MM"));
  }, [selectedMonth]);

  const quickMonths = Array.from({ length: 13 }, (_, index) => {
    const date = addMonths(new Date(), index - 6);
    return {
      label: format(date, "LLL yy", { locale: ru }),
      from: startOfMonth(date),
      to: endOfMonth(date),
    };
  });

  const selectMonth = (month: string) => {
    const match = /^(\d{4})-(\d{2})$/.exec(month);
    if (!match) return;
    const year = Number(match[1]);
    const monthNumber = Number(match[2]);
    if (monthNumber < 1 || monthNumber > 12) return;

    const date = new Date(year, monthNumber - 1, 1);
    onSelect(startOfMonth(date), endOfMonth(date));
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {quickMonths.map((month) => {
        const isSelected = format(month.from, "yyyy-MM") === format(selectedMonth, "yyyy-MM");
        return (
          <Button
            key={format(month.from, "yyyy-MM")}
            variant={isSelected ? "default" : "outline"}
            size="sm"
            onClick={() => onSelect(month.from, month.to)}
            data-testid={`button-month-${month.label}`}
          >
            {month.label}
          </Button>
        );
      })}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            data-testid={`button-${testIdPrefix}-custom-month`}
          >
            <CalendarDays className="mr-2 h-4 w-4" />
            Другой месяц
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-3">
          <label
            htmlFor={`${testIdPrefix}-month-input`}
            className="text-sm font-medium"
          >
            Выберите месяц и год
          </label>
          <Input
            id={`${testIdPrefix}-month-input`}
            type="month"
            value={monthValue}
            onChange={(event) => {
              setMonthValue(event.target.value);
              selectMonth(event.target.value);
            }}
            data-testid={`input-${testIdPrefix}-custom-month`}
          />
          <p className="text-xs text-muted-foreground">
            Сейчас выбран: {format(selectedMonth, "LLLL yyyy", { locale: ru })}
          </p>
        </PopoverContent>
      </Popover>
      <span
        className="text-xs text-muted-foreground"
        data-testid={`text-${testIdPrefix}-selected-month`}
      >
        Выбран: {format(selectedMonth, "LLLL yyyy", { locale: ru })}
      </span>
    </div>
  );
}
