import { useEffect, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ru } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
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
  const [displayMonth, setDisplayMonth] = useState(startOfMonth(selectedMonth));

  useEffect(() => {
    setDisplayMonth(startOfMonth(selectedMonth));
  }, [selectedMonth]);

  const quickMonths = Array.from({ length: 13 }, (_, index) => {
    const date = addMonths(new Date(), index - 6);
    return {
      label: format(date, "LLL yy", { locale: ru }),
      from: startOfMonth(date),
      to: endOfMonth(date),
    };
  });

  const selectMonth = (date?: Date) => {
    if (!date) return;
    const from = startOfMonth(date);
    onSelect(from, endOfMonth(from));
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
        <PopoverContent
          align="end"
          className="w-auto p-0"
          data-testid={`popover-${testIdPrefix}-custom-month`}
        >
          <div className="border-b px-4 py-3">
            <p className="text-sm font-medium">Выберите месяц и год</p>
            <p className="text-xs text-muted-foreground">
              Сейчас выбран: {format(selectedMonth, "LLLL yyyy", { locale: ru })}
            </p>
          </div>
          <div data-testid={`calendar-${testIdPrefix}-custom-month`}>
            <Calendar
              mode="single"
              locale={ru}
              selected={selectedMonth}
              month={displayMonth}
              onMonthChange={setDisplayMonth}
              onSelect={selectMonth}
              captionLayout="dropdown-buttons"
              fromYear={1900}
              toYear={2100}
              showOutsideDays={false}
              className="p-3"
              classNames={{
                caption_dropdowns: "flex items-center justify-center gap-2",
                dropdown_month: "month-period-dropdown-month relative inline-flex h-8 items-center rounded-md border border-input bg-background px-2 shadow-sm",
                dropdown_year: "month-period-dropdown-year relative inline-flex h-8 items-center rounded-md border border-input bg-background px-2 shadow-sm",
                dropdown: "absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0",
                dropdown_icon: "ml-1 h-3 w-3",
              }}
            />
          </div>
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
