import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock3, Download, Info } from "lucide-react";
import { format, subDays } from "date-fns";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ActivityWeekComparison } from "./activity-week-comparison";
import { ActivityWeekComparisonRow } from "./activity-week-comparison-row";
import { ensureActivityResponseOk, parseActivityResponse } from "./activity-api";
import {
  getActivityPeriod,
  getActivityPeriodError,
  type ActivityPeriodPreset,
} from "./activity-period";

interface DayEntry {
  date: string;
  seconds: number;
}

interface PersonalReport {
  totalSeconds: number;
  estimated: boolean;
  timeZone: string;
  days: DayEntry[];
  weeks: ActivityWeekComparison[];
  intervals: Array<{ startedAt: string; endedAt: string }>;
}

interface UserReport {
  id: string;
  firstName: string;
  lastName: string;
  totalSeconds: number;
  timeZone: string;
  days: DayEntry[];
  weeks: ActivityWeekComparison[];
}

interface ActivityRole {
  id: string;
  name: string;
}

function dateInput(value: Date) {
  return format(value, "yyyy-MM-dd");
}

function getInitialRange() {
  const to = new Date();
  const from = subDays(to, 6);
  return { from: dateInput(from), to: dateInput(to) };
}

const periodPresets: Array<{ value: ActivityPeriodPreset; label: string }> = [
  { value: "last7Days", label: "7 дней" },
  { value: "thisWeek", label: "Эта неделя" },
  { value: "lastWeek", label: "Прошлая неделя" },
  { value: "thisMonth", label: "Этот месяц" },
  { value: "lastMonth", label: "Прошлый месяц" },
];

function ActivityQueryError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      <span>{message}</span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>Повторить</Button>
    </div>
  );
}

function durationLabel(seconds: number) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} ч ${rest.toString().padStart(2, "0")} мин`;
}

function dayLabel(date: string) {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString("ru-RU", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

function timestampLabel(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

export default function ActivityPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const canViewTeam = hasPermission("activity", "view");
  const timeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );
  const [range, setRange] = useState(getInitialRange);
  const [activePreset, setActivePreset] = useState<ActivityPeriodPreset | null>("last7Days");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const rangeError = getActivityPeriodError(range);
  const queryParams = new URLSearchParams({
    from: range.from,
    to: range.to,
    timeZone,
  }).toString();
  const sortedRoleIds = useMemo(() => [...selectedRoleIds].sort(), [selectedRoleIds]);
  const teamQueryParams = useMemo(() => {
    const params = new URLSearchParams({
      from: range.from,
      to: range.to,
      timeZone,
    });
    sortedRoleIds.forEach((roleId) => params.append("roleId", roleId));
    return params.toString();
  }, [range.from, range.to, sortedRoleIds, timeZone]);

  const rolesQuery = useQuery<ActivityRole[]>({
    queryKey: ["/api/activity/roles"],
    queryFn: async () => {
      const response = await fetch("/api/activity/roles", { credentials: "include" });
      return parseActivityResponse<ActivityRole[]>(response, "Не удалось загрузить список ролей.");
    },
    enabled: canViewTeam,
  });
  const personalQuery = useQuery<PersonalReport>({
    queryKey: ["/api/activity/me", range.from, range.to, timeZone],
    queryFn: async () => {
      const response = await fetch(`/api/activity/me?${queryParams}`, { credentials: "include" });
      return parseActivityResponse<PersonalReport>(response, "Не удалось загрузить личный отчёт.");
    },
    enabled: !rangeError,
  });
  const teamQuery = useQuery<UserReport[]>({
    queryKey: ["/api/activity/users", range.from, range.to, timeZone, sortedRoleIds],
    queryFn: async () => {
      const response = await fetch(`/api/activity/users?${teamQueryParams}`, { credentials: "include" });
      return parseActivityResponse<UserReport[]>(response, "Не удалось загрузить сводку сотрудников.");
    },
    enabled: canViewTeam && !rangeError,
  });
  const selectedUser = useMemo(
    () => teamQuery.data?.find((user) => user.id === selectedUserId),
    [selectedUserId, teamQuery.data],
  );

  useEffect(() => {
    if (teamQuery.data && !teamQuery.data.some((user) => user.id === selectedUserId)) {
      setSelectedUserId(teamQuery.data[0]?.id ?? "");
    }
  }, [selectedUserId, teamQuery.data]);

  const exportTeamReport = async () => {
    setIsExporting(true);
    try {
      const response = await fetch(`/api/activity/users/export?${teamQueryParams}`, {
        credentials: "include",
      });
      await ensureActivityResponseOk(response, "Не удалось выгрузить отчёт активности.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `activity_${range.from}_${range.to}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (error) {
      toast({
        title: "Ошибка выгрузки",
        description: error instanceof Error ? error.message : "Не удалось выгрузить отчёт активности.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold"><Activity className="h-6 w-6" />Активность на платформе</h1>
        <p className="mt-1 text-sm text-muted-foreground">Оценка времени в приложении, не показатель продуктивности и не табель. Время считается только при открытой вкладке и недавнем взаимодействии.</p>
        <Badge variant="outline" className="mt-2">Учёт включён для активной сессии</Badge>
      </div>

      <Card>
        <CardContent className="space-y-4 p-4">
          <div>
            <p className="mb-2 text-sm font-medium">Быстрый выбор периода</p>
            <div className="flex flex-wrap gap-2">
              {periodPresets.map((preset) => (
                <Button
                  key={preset.value}
                  type="button"
                  size="sm"
                  variant={activePreset === preset.value ? "default" : "outline"}
                  aria-pressed={activePreset === preset.value}
                  onClick={() => {
                    setRange(getActivityPeriod(preset.value));
                    setActivePreset(preset.value);
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <div className="space-y-2"><Label htmlFor="activity-from">С</Label><Input id="activity-from" type="date" value={range.from} onChange={(event) => { setRange((current) => ({ ...current, from: event.target.value })); setActivePreset(null); }} /></div>
            <div className="space-y-2"><Label htmlFor="activity-to">По</Label><Input id="activity-to" type="date" value={range.to} onChange={(event) => { setRange((current) => ({ ...current, to: event.target.value })); setActivePreset(null); }} /></div>
            <Badge variant="outline" className="w-fit"><Clock3 className="mr-1 h-3 w-3" />До 31 дня · {timeZone}</Badge>
          </div>
          {rangeError && <p role="alert" className="text-sm text-destructive">{rangeError} Запросы не отправляются, пока период не исправлен.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Моё время</CardTitle>
          <CardDescription>Суммарная длительность без двойного учёта пересекающихся вкладок и устройств.</CardDescription>
        </CardHeader>
        <CardContent>
          {rangeError ? <p className="text-sm text-muted-foreground">Исправьте период выше, чтобы загрузить отчёт.</p> : personalQuery.isLoading ? <Skeleton className="h-10 w-40" /> : personalQuery.error ? (
            <ActivityQueryError
              message={personalQuery.error instanceof Error ? personalQuery.error.message : "Не удалось загрузить отчёт."}
              onRetry={() => void personalQuery.refetch()}
            />
          ) : (
            <>
              <p className="text-3xl font-semibold">{durationLabel(personalQuery.data?.totalSeconds ?? 0)}</p>
              <p className="mt-2 text-xs text-muted-foreground">Оценка активности, не табель рабочего времени. Часовой пояс: {personalQuery.data?.timeZone ?? timeZone}.</p>
              <div className="mt-4 divide-y">
                {personalQuery.data?.days.map((day) => (
                  <div key={day.date} className="flex justify-between py-2 text-sm">
                    <span>{dayLabel(day.date)}</span>
                    <span className="font-medium">{durationLabel(day.seconds)}</span>
                  </div>
                ))}
                {!personalQuery.data?.days.length && <p className="py-4 text-sm text-muted-foreground">За выбранный период активности пока нет.</p>}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Нулевой день означает, что система не получила heartbeat. Это может быть связано со скрытой вкладкой, долгим отсутствием активности или потерей сети.
              </p>
              <div className="mt-4 rounded-md border p-3">
                <p className="mb-2 text-sm font-medium">Итоги по неделям</p>
                <div className="divide-y">
                  {personalQuery.data?.weeks.map((week) => (
                    <ActivityWeekComparisonRow key={week.weekStart} week={week} currentDuration={durationLabel(week.seconds)} />
                  ))}
                </div>
              </div>
              <details className="mt-4 rounded-md border px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">
                  Интервалы активности ({personalQuery.data?.intervals.length ?? 0})
                </summary>
                <div className="mt-2 max-h-64 divide-y overflow-y-auto">
                  {personalQuery.data?.intervals.map((interval, index) => (
                    <div key={`${interval.startedAt}-${index}`} className="grid gap-1 py-2 text-xs sm:grid-cols-2">
                      <span><span className="text-muted-foreground">Начало: </span>{timestampLabel(interval.startedAt, personalQuery.data.timeZone)}</span>
                      <span><span className="text-muted-foreground">Окончание: </span>{timestampLabel(interval.endedAt, personalQuery.data.timeZone)}</span>
                    </div>
                  ))}
                  {!personalQuery.data?.intervals.length && (
                    <p className="py-2 text-xs text-muted-foreground">За выбранный период интервалов нет.</p>
                  )}
                </div>
              </details>
            </>
          )}
        </CardContent>
      </Card>

      {canViewTeam && (
        <Card>
          <CardHeader>
            <CardTitle>Сводка сотрудников</CardTitle>
            <CardDescription>Доступна только ролям с правом «Учёт активности → Просмотр».</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label>Роли сотрудников</Label>
                {!!selectedRoleIds.length && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedRoleIds([])}>
                    Сбросить
                  </Button>
                )}
              </div>
              {rolesQuery.isLoading ? <Skeleton className="h-8 w-full" /> : rolesQuery.error ? (
                <ActivityQueryError
                  message={rolesQuery.error instanceof Error ? rolesQuery.error.message : "Не удалось загрузить роли для фильтра."}
                  onRetry={() => void rolesQuery.refetch()}
                />
              ) : rolesQuery.data?.length ? (
                <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                  {rolesQuery.data.map((role) => (
                    <label key={role.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={selectedRoleIds.includes(role.id)}
                        onCheckedChange={(checked) => {
                          setSelectedRoleIds((current) => checked
                            ? [...new Set([...current, role.id])]
                            : current.filter((id) => id !== role.id));
                        }}
                      />
                      <span>{role.name}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Нет доступных ролей.</p>
              )}
              <p className="text-xs text-muted-foreground">
                Если роли не выбраны, в сводку попадут сотрудники всех ролей.
              </p>
            </div>
            {rangeError ? <p className="text-sm text-muted-foreground">Исправьте период выше, чтобы загрузить сводку сотрудников.</p> : teamQuery.isLoading ? <Skeleton className="h-10 w-full" /> : teamQuery.error ? (
              <ActivityQueryError
                message={teamQuery.error instanceof Error ? teamQuery.error.message : "Не удалось загрузить сводку сотрудников."}
                onRetry={() => void teamQuery.refetch()}
              />
            ) : (
              <>
                {teamQuery.data?.length ? (
                  <div className="space-y-2">
                    <Label>Сотрудник</Label>
                    <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                      <SelectTrigger><SelectValue placeholder="Выберите сотрудника" /></SelectTrigger>
                      <SelectContent>
                        {teamQuery.data.map((user) => <SelectItem key={user.id} value={user.id}>{user.lastName} {user.firstName}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                    Сотрудников с выбранными ролями нет.
                  </p>
                )}
                <Button onClick={exportTeamReport} variant="outline" disabled={isExporting || !!rangeError}>
                  <Download className="mr-2 h-4 w-4" />
                  {isExporting ? "Готовим файл…" : "Выгрузить CSV"}
                </Button>
                {selectedUser && (
                  <div className="rounded-lg border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium">{selectedUser.lastName} {selectedUser.firstName}</p>
                      <p className="text-xl font-semibold">{durationLabel(selectedUser.totalSeconds)}</p>
                    </div>
                    <div className="mt-3 divide-y">
                      {selectedUser.days.map((day) => (
                        <div key={day.date} className="flex justify-between py-2 text-sm">
                          <span>{dayLabel(day.date)}</span>
                          <span>{durationLabel(day.seconds)}</span>
                        </div>
                      ))}
                      {!selectedUser.days.length && <p className="py-3 text-sm text-muted-foreground">За выбранный период активности нет.</p>}
                    </div>
                    <div className="mt-4 border-t pt-3">
                      <p className="mb-2 text-sm font-medium">Итоги по неделям</p>
                      <div className="divide-y">
                        {selectedUser.weeks.map((week) => (
                          <ActivityWeekComparisonRow key={week.weekStart} week={week} currentDuration={durationLabel(week.seconds)} />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
            <div className="flex gap-2 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground"><Info className="h-4 w-4 shrink-0" /><span>Не собираются нажатия клавиш, содержимое страниц или снимки экрана. Время приблизительное, не является показателем продуктивности и не предназначено для начисления зарплаты.</span></div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
