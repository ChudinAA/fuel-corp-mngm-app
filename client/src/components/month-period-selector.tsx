import { useEffect, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ru } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface MonthPeriodSelectorProps {
  selectedMonth: Date;
  onSelect: (from: Date, to: Date) => void;
  testIdPrefix: string;
  compact?: boolean;
  maxMonth?: Date;
  quickMonthCount?: number;
  quickMonthsReference?: Date;
}

export function MonthPeriodSelector({
  selectedMonth,
  onSelect,
  testIdPrefix,
  compact = false,
  maxMonth,
  quickMonthCount = 13,
  quickMonthsReference,
}: MonthPeriodSelectorProps) {
  const [open, setOpen] = useState(false);
  const [draftMonth, setDraftMonth] = useState(String(selectedMonth.getMonth() + 1));
  const [draftYear, setDraftYear] = useState(String(selectedMonth.getFullYear()));

  useEffect(() => {
    setDraftMonth(String(selectedMonth.getMonth() + 1));
    setDraftYear(String(selectedMonth.getFullYear()));
  }, [selectedMonth]);

  const quickMonths = Array.from({ length: compact ? quickMonthCount : 13 }, (_, index) => {
    const referenceMonth = quickMonthsReference ?? maxMonth ?? new Date();
    const date = compact
      ? addMonths(referenceMonth, -index)
      : addMonths(new Date(), index - 6);
    return {
      label: format(date, "LLL yy", { locale: ru }),
      from: startOfMonth(date),
      to: endOfMonth(date),
    };
  }).filter((month) => !maxMonth || format(month.from, "yyyy-MM") <= format(maxMonth, "yyyy-MM"));

  const monthNumber = Number(draftMonth);
  const yearNumber = Number(draftYear);
  const isValidSelection =
    Number.isInteger(monthNumber) &&
    monthNumber >= 1 &&
    monthNumber <= 12 &&
    Number.isInteger(yearNumber) &&
    yearNumber >= 1 &&
    yearNumber <= (maxMonth?.getFullYear() ?? 9999) &&
    (!maxMonth
      || yearNumber < maxMonth.getFullYear()
      || monthNumber <= maxMonth.getMonth() + 1);

  const applyMonth = () => {
    if (!isValidSelection) return;
    const from = new Date(0);
    from.setFullYear(yearNumber, monthNumber - 1, 1);
    from.setHours(0, 0, 0, 0);
    onSelect(from, endOfMonth(from));
    setOpen(false);
  };

  return (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? "min-w-0" : ""}`}>
      {quickMonths.map((month) => {
        const isSelected = format(month.from, "yyyy-MM") === format(selectedMonth, "yyyy-MM");
        return (
          <Button
            key={format(month.from, "yyyy-MM")}
            variant={isSelected ? "default" : "outline"}
            size="sm"
            className={compact ? "h-8 px-2 text-xs" : undefined}
            onClick={() => onSelect(month.from, month.to)}
            data-month-key={format(month.from, "yyyy-MM")}
            data-testid={`button-month-${month.label}`}
          >
            {month.label}
          </Button>
        );
      })}

      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setDraftMonth(String(selectedMonth.getMonth() + 1));
            setDraftYear(String(selectedMonth.getFullYear()));
          }
          setOpen(nextOpen);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={compact ? "h-8 px-2 text-xs" : undefined}
            data-testid={`button-${testIdPrefix}-custom-month`}
          >
            <CalendarDays className={compact ? "mr-1.5 h-3.5 w-3.5" : "mr-2 h-4 w-4"} />
            {compact ? "Другой" : "Другой месяц"}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[280px] space-y-4 p-4"
          data-testid={`popover-${testIdPrefix}-custom-month`}
        >
          <div className="space-y-1">
            <p className="text-sm font-medium">Выберите месяц и год</p>
            <p className="text-xs text-muted-foreground">
              Сейчас выбран: {format(selectedMonth, "LLLL yyyy", { locale: ru })}
            </p>
          </div>
          <div className="grid grid-cols-[1fr_0.75fr] gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground" htmlFor={`${testIdPrefix}-month`}>
                Месяц
              </Label>
              <Select value={draftMonth} onValueChange={setDraftMonth}>
                <SelectTrigger
                  id={`${testIdPrefix}-month`}
                  className="h-9"
                  data-testid={`select-${testIdPrefix}-custom-month`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "январь", "февраль", "март", "апрель", "май", "июнь",
                    "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
                  ].map((month, index) => (
                    <SelectItem
                      key={month}
                      value={String(index + 1)}
                      disabled={Boolean(
                        maxMonth
                        && yearNumber === maxMonth.getFullYear()
                        && index + 1 > maxMonth.getMonth() + 1,
                      )}
                      data-testid={`option-${testIdPrefix}-month-${index + 1}`}
                    >
                      {month}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground" htmlFor={`${testIdPrefix}-year`}>
                Год
              </Label>
              <Input
                id={`${testIdPrefix}-year`}
                type="number"
                min={1}
                max={maxMonth?.getFullYear() ?? 9999}
                step={1}
                value={draftYear}
                onChange={(event) => setDraftYear(event.target.value)}
                className="h-9"
                data-testid={`input-${testIdPrefix}-custom-year`}
              />
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={!isValidSelection}
            onClick={applyMonth}
            data-testid={`button-${testIdPrefix}-apply-custom-month`}
          >
            Применить
          </Button>
        </PopoverContent>
      </Popover>
      <span
        className={`text-xs text-muted-foreground ${compact ? "sr-only sm:not-sr-only" : ""}`}
        data-testid={`text-${testIdPrefix}-selected-month`}
      >
        Выбран: {format(selectedMonth, "LLLL yyyy", { locale: ru })}
      </span>
    </div>
  );
}
