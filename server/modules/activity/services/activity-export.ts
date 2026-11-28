interface ActivityExportDay {
  date: string;
  seconds: number;
}

interface ActivityExportWeek {
  weekStart: string;
  seconds: number;
}

interface ActivityExportUser {
  firstName: string;
  lastName: string;
  totalSeconds: number;
  days: ActivityExportDay[];
  weeks: ActivityExportWeek[];
}

function csvCell(value: string | number): string {
  let text = String(value).replace(/\r?\n/g, " ");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function hours(seconds: number): string {
  return (seconds / 3600).toFixed(2);
}

export function buildActivityCsv(
  users: ActivityExportUser[],
  from: string,
  to: string,
  timeZone: string,
): string {
  const rows: Array<Array<string | number>> = [
    ["Отчёт", "оценочное активное время"],
    ["Период", `${from} — ${to}`],
    ["Часовой пояс", timeZone],
    ["Примечание", "Оценка активности, не табель рабочего времени"],
    [],
    ["Тип строки", "Фамилия", "Имя", "Дата", "Секунды", "Часы"],
  ];

  for (const user of users) {
    rows.push(["Итого", user.lastName, user.firstName, "", user.totalSeconds, hours(user.totalSeconds)]);
    for (const week of user.weeks) {
      rows.push(["Неделя", user.lastName, user.firstName, week.weekStart, week.seconds, hours(week.seconds)]);
    }
    for (const day of user.days) {
      rows.push(["День", user.lastName, user.firstName, day.date, day.seconds, hours(day.seconds)]);
    }
  }

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}
