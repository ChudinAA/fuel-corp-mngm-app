import { closeExpiredActivityIntervals } from "./activity-service";

export class ActivityMaintenanceWorker {
  private static timer: NodeJS.Timeout | null = null;

  static start(intervalMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void closeExpiredActivityIntervals().catch(() => {
        console.error("[Activity] Could not close expired activity intervals.");
      });
    }, intervalMs);
    this.timer.unref();
  }
}
