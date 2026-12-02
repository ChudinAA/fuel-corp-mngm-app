import { useInfiniteQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

export interface AuditEntry {
  id: string;
  entityType: string;
  entityId: string;
  operation: "CREATE" | "UPDATE" | "DELETE" | "RESTORE";
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  user?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
  } | null;
  changedFields: string[] | null;
  oldData: Record<string, any> | null;
  newData: Record<string, any> | null;
  /** Denormalized FK names, e.g. { buyerName: "ООО Газпром", supplierName: "Нафта" } */
  entityMeta: Record<string, string> | null;
  entityDeleted: string | null;
  createdAt: string;
  rolledBackAt: string | null;
  rolledBackById: string | null;
}

interface UseAuditOptions {
  entityType: string;
  entityId?: string;
  periodFrom?: string;
  periodTo?: string;
  scenarioId?: string | null;
  limit?: number;
  enabled?: boolean;
}

export function useAudit({
  entityType,
  entityId,
  periodFrom,
  periodTo,
  scenarioId,
  limit = 50,
  enabled = true,
}: UseAuditOptions) {
  const {
    data,
    isLoading,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<{ data: AuditEntry[]; total: number }>({
    queryKey: [
      "audit",
      entityType,
      entityId || "all",
      limit,
      periodFrom,
      periodTo,
      scenarioId === undefined ? "all-scenarios" : scenarioId ?? "main-scenario",
    ],
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(pageParam) });
      if (!entityId) {
        if (periodFrom) params.set("periodFrom", periodFrom);
        if (periodTo) params.set("periodTo", periodTo);
        if (scenarioId !== undefined) params.set("scenarioId", scenarioId ?? "");
      }
      const endpoint = entityId
        ? `/api/audit/${entityType}/${entityId}?${params}`
        : `/api/audit/${entityType}?${params}`;

      const res = await apiRequest("GET", endpoint);
      if (!res.ok) {
        throw new Error("Failed to fetch audit history");
      }
      return res.json();
    },
    enabled: enabled && !!entityType,
    staleTime: 0, // Reopen audit history with fresh entries after recent writes.
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loadedCount = allPages.length * limit;
      return loadedCount < lastPage.total ? loadedCount : undefined;
    },
  });

  return {
    auditHistory: data,
    isLoading,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  };
}
