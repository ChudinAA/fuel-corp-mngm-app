import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";

const HEARTBEAT_MS = 60_000;
const IDLE_MS = 5 * 60_000;
const STORAGE_KEY = "platform-activity-client-id";

function getClientId(): string {
  const existing = sessionStorage.getItem(STORAGE_KEY);
  if (existing) return existing;
  const created = crypto.randomUUID();
  sessionStorage.setItem(STORAGE_KEY, created);
  return created;
}

export function ActivityHeartbeat() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    const clientId = getClientId();
    let lastInteractionAt = Date.now();
    let lastHeartbeatSentAt = 0;
    let active = true;
    let sending = false;

    const sendHeartbeat = async () => {
      if (!active || sending || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastInteractionAt > IDLE_MS || now - lastHeartbeatSentAt < HEARTBEAT_MS) return;
      sending = true;
      try {
        await fetch("/api/activity/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ clientId }),
        });
        lastHeartbeatSentAt = Date.now();
      } catch {
        // The next interval retries while this page is visibly active.
      } finally {
        sending = false;
      }
    };

    const recordLocalInteraction = () => {
      lastInteractionAt = Date.now();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void sendHeartbeat();
    };
    const closeClient = () => {
      if (!active) return;
      active = false;
      void fetch("/api/activity/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        keepalive: true,
        body: JSON.stringify({ clientId }),
      }).catch(() => undefined);
    };

    document.addEventListener("pointerdown", recordLocalInteraction, { passive: true });
    document.addEventListener("keydown", recordLocalInteraction);
    document.addEventListener("scroll", recordLocalInteraction, { passive: true });
    document.addEventListener("touchstart", recordLocalInteraction, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", closeClient);
    void sendHeartbeat();
    const timer = window.setInterval(() => void sendHeartbeat(), HEARTBEAT_MS);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("pointerdown", recordLocalInteraction);
      document.removeEventListener("keydown", recordLocalInteraction);
      document.removeEventListener("scroll", recordLocalInteraction);
      document.removeEventListener("touchstart", recordLocalInteraction);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", closeClient);
      closeClient();
    };
  }, [user?.id]);

  return null;
}
