export interface FleetLoadInterval {
  start: number;
  end: number;
}

export interface FleetRouteInterval extends FleetLoadInterval {
  cargoTonnes: number;
}

export interface FleetVehicleLoadInput {
  period: FleetLoadInterval;
  repairIntervals: FleetLoadInterval[];
  maintenanceIntervals: FleetLoadInterval[];
  otherUnavailableIntervals: FleetLoadInterval[];
  routes: FleetRouteInterval[];
  capacityTonnes: number | null;
}

export interface FleetVehicleLoadResult {
  availableHours: number;
  occupiedHours: number;
  usedCapacityTonnesHours: number;
  availableCapacityTonnesHours: number;
  repairUnavailableHours: number;
  maintenanceUnavailableHours: number;
  otherUnavailableHours: number;
  hasRoute: boolean;
}

const HOUR_MS = 60 * 60 * 1000;

function normalizeIntervals(intervals: FleetLoadInterval[], period: FleetLoadInterval) {
  const clipped = intervals
    .map(({ start, end }) => ({
      start: Math.max(start, period.start),
      end: Math.min(end, period.end),
    }))
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: FleetLoadInterval[] = [];
  for (const interval of clipped) {
    const previous = merged.at(-1);
    if (previous && interval.start <= previous.end) {
      previous.end = Math.max(previous.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function subtractIntervals(
  intervals: FleetLoadInterval[],
  exclusions: FleetLoadInterval[],
) {
  const result: FleetLoadInterval[] = [];
  for (const interval of intervals) {
    let cursor = interval.start;
    for (const exclusion of exclusions) {
      if (exclusion.end <= cursor) continue;
      if (exclusion.start >= interval.end) break;
      if (exclusion.start > cursor) {
        result.push({ start: cursor, end: Math.min(exclusion.start, interval.end) });
      }
      cursor = Math.max(cursor, exclusion.end);
      if (cursor >= interval.end) break;
    }
    if (cursor < interval.end) result.push({ start: cursor, end: interval.end });
  }
  return result;
}

function totalHours(intervals: FleetLoadInterval[]) {
  return intervals.reduce((total, interval) => total + (interval.end - interval.start) / HOUR_MS, 0);
}

export function calculateFleetVehicleLoad(
  input: FleetVehicleLoadInput,
): FleetVehicleLoadResult {
  const { period, capacityTonnes } = input;
  const repair = normalizeIntervals(input.repairIntervals, period);
  const maintenance = normalizeIntervals(input.maintenanceIntervals, period);
  const other = normalizeIntervals(input.otherUnavailableIntervals, period);
  const unavailable = normalizeIntervals([...repair, ...maintenance, ...other], period);
  const available = subtractIntervals([period], unavailable);
  const routes = input.routes
    .map((route) => ({
      start: Math.max(route.start, period.start),
      end: Math.min(route.end, period.end),
      cargoTonnes: Number.isFinite(route.cargoTonnes) ? Math.max(0, route.cargoTonnes) : 0,
    }))
    .filter((route) => route.end > route.start);

  const boundaries = [...new Set([
    ...available.flatMap(({ start, end }) => [start, end]),
    ...routes.flatMap(({ start, end }) => [start, end]),
  ])].sort((a, b) => a - b);
  let occupiedHours = 0;
  let usedCapacityTonnesHours = 0;

  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end <= start || !available.some((interval) => interval.start <= start && interval.end >= end)) continue;
    const activeRoutes = routes.filter((route) => route.start < end && route.end > start);
    if (!activeRoutes.length) continue;

    const hours = (end - start) / HOUR_MS;
    occupiedHours += hours;
    if (capacityTonnes !== null && Number.isFinite(capacityTonnes) && capacityTonnes > 0) {
      // Simultaneous or duplicate assignments count only the largest load present at once.
      const cargoTonnes = Math.max(...activeRoutes.map((route) => route.cargoTonnes));
      usedCapacityTonnesHours += hours * cargoTonnes;
    }
  }

  const availableHours = totalHours(available);
  return {
    availableHours,
    occupiedHours,
    usedCapacityTonnesHours,
    availableCapacityTonnesHours:
      capacityTonnes && capacityTonnes > 0 ? availableHours * capacityTonnes : 0,
    repairUnavailableHours: totalHours(repair),
    maintenanceUnavailableHours: totalHours(maintenance),
    otherUnavailableHours: totalHours(other),
    hasRoute: occupiedHours > 0,
  };
}

export function inclusiveDateRange(startValue: string, endValue: string): FleetLoadInterval | null {
  const startDate = startValue.slice(0, 10);
  const endDate = endValue.slice(0, 10);
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`) + 24 * HOUR_MS;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return { start, end };
}
