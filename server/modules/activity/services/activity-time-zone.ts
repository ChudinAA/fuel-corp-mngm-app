const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
const startOfDayCache = new Map<string, number>();
const MAX_FORMATTERS = 64;
const MAX_DAY_STARTS = 2_048;

function cacheValue<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

export function isValidActivityTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function activityDateInTimeZone(timestamp: number, timeZone: string): string {
  let formatter = dateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    cacheValue(dateFormatterCache, timeZone, formatter, MAX_FORMATTERS);
  }
  const parts = formatter.formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function nextCalendarDate(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

export function activityLocalDayStart(date: string, timeZone: string): number {
  const cacheKey = `${timeZone}:${date}`;
  const cached = startOfDayCache.get(cacheKey);
  if (cached !== undefined) return cached;

  // Find the first UTC second that belongs to this local calendar date. This
  // handles UTC offsets and daylight-saving transitions without an extra date library.
  const targetSecond = Math.floor(Date.parse(`${date}T00:00:00.000Z`) / 1000);
  let low = targetSecond - 172_800;
  let high = targetSecond + 172_800;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const localDate = activityDateInTimeZone(middle * 1000, timeZone);
    if (localDate >= date) high = middle;
    else low = middle + 1;
  }
  const result = low * 1000;
  cacheValue(startOfDayCache, cacheKey, result, MAX_DAY_STARTS);
  return result;
}

export function activityNextLocalDayStart(timestamp: number, timeZone: string): number {
  const localDate = activityDateInTimeZone(timestamp, timeZone);
  return activityLocalDayStart(nextCalendarDate(localDate), timeZone);
}
