import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import {
  EntityActionsMenu,
  EntityAction,
} from "@/components/entity-actions-menu";
import { AuditPanel } from "@/components/audit-panel";
import { IntegrationPendingReviewActions } from "@/components/integration-1c/pending-review-actions";
import { Integration1CSourceBadge } from "@/components/integration-1c/source-badge";
import { formatPricePerTonne } from "@shared/units";
import { formatStoredBasisRatePerTonne } from "@/pages/shared/utils/basis-price-units";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Search,
  Building2,
  Pencil,
  Trash2,
  Warehouse,
  Droplets,
  Fuel,
  History,
} from "lucide-react";
import type { Supplier, Base } from "@shared/schema";
import { BASE_TYPE } from "@shared/constants";
import { AddSupplierDialog } from "./suppliers-dialog";
import { useAuth } from "@/hooks/use-auth";
import { BaseTypeBadge } from "@/components/base-type-badge";

export function SuppliersTab() {
  const { hasPermission, isAdmin } = useAuth();
  const [search, setSearch] = useState("");
  const [editingItem, setEditingItem] = useState<Supplier | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{
    id: string;
    name: string;
    hasWarehouse?: boolean;
  } | null>(null);
  const [auditPanelOpen, setAuditPanelOpen] = useState(false);
  const { toast } = useToast();

  const { showError, ErrorModalComponent } = useErrorModal();
  const { data: suppliers, isLoading: suppliersLoading } = useQuery<Supplier[]>(
    {
      queryKey: ["/api/suppliers"],
    },
  );

  const { data: bases = [] } = useQuery<Base[]>({
    queryKey: ["/api/bases"],
  });
  const { data: integrationMode } = useQuery<{ counterpartyMasterDataEnabled: boolean }>({
    queryKey: ["/api/integrations/1c/mode"],
    enabled: !isAdmin,
    staleTime: 0,
    refetchInterval: 30_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const canMaintainCounterparties = isAdmin || integrationMode?.counterpartyMasterDataEnabled === false;
  const canCreateCounterparties = hasPermission("counterparties", "create") && canMaintainCounterparties;

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/suppliers/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      toast({
        title: "Поставщик удален",
        description: "Поставщик успешно удален из справочника",
      });
    },
    onError: (error: Error) => {
      showError(error.message);
    },
  });

  const filteredSuppliers =
    suppliers?.filter((s) => {
      const query = search.trim().toLocaleLowerCase("ru");
      const haystack = `${s.name} ${s.fullName ?? ""} ${s.inn ?? ""}`.toLocaleLowerCase("ru");
      return haystack.includes(query);
    }) || [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-5 w-5" />
          Поставщики
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Поиск..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
                data-testid="input-search-suppliers"
              />
            </div>
            {(canCreateCounterparties || hasPermission("counterparties", "edit")) && (
              <AddSupplierDialog
                bases={bases}
                editItem={editingItem}
                showCreateTrigger={canCreateCounterparties}
                onEditComplete={() => setEditingItem(null)}
              />
            )}
            <Button
              variant="outline"
              onClick={() => setAuditPanelOpen(true)}
              title="Аудит всех поставщиков"
            >
              <History className="h-4 w-4 mr-2" />
              История изменений
            </Button>
          </div>

          {suppliersLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : (
            <div className="border rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Название</TableHead>
                    <TableHead>Базисы</TableHead>
                    <TableHead>Описание</TableHead>
                    <TableHead>Тип</TableHead>
                    <TableHead>Доп. информация</TableHead>
                    <TableHead className="w-[80px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSuppliers.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="text-center py-8 text-muted-foreground"
                      >
                        <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                        Нет данных
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredSuppliers.map((supplier) => (
                      <TableRow
                        key={supplier.id}
                        className={supplier.integrationPendingReview ? "bg-amber-50/70 dark:bg-amber-950/20" : ""}
                        data-testid={`row-supplier-${supplier.id}`}
                      >
                        <TableCell className="font-medium">
                          <TooltipProvider>
                            <div className="flex items-center gap-1.5">
                              <span>{supplier.name}</span>
                              <Integration1CSourceBadge id1c={supplier.external1cId ?? supplier.integrationMappingId} />
                              {supplier.integrationPendingReview && <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-300">Ожидает проверки 1С</Badge>}
                              {supplier.isWarehouse && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Warehouse className="h-4 w-4 text-sky-400 flex-shrink-0 cursor-help" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Склад</p>
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                            {supplier.fullName && supplier.fullName !== supplier.name && (
                              <p className="mt-1 text-xs font-normal text-muted-foreground">{supplier.fullName}</p>
                            )}
                          </TooltipProvider>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            {supplier.baseIds && supplier.baseIds.length > 0 ? (
                              supplier.baseIds.map((baseId) => {
                                const base = bases.find((b) => b.id === baseId);
                                if (!base) return null;
                                return (
                                  <div
                                    key={baseId}
                                    className="flex items-center gap-1"
                                  >
                                    <span className="text-sm">{base.name}</span>
                                    <BaseTypeBadge
                                      type={base.baseType}
                                      short={true}
                                    />
                                  </div>
                                );
                              })
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1.5">
                            {supplier.description && (
                              <span className="text-sm text-muted-foreground block">
                                {supplier.description}
                              </span>
                            )}
                            {supplier.basisPrices && supplier.basisPrices.length > 0 ? (
                              <div className="space-y-1">
                                {supplier.basisPrices.map((bp) => {
                                  const base = bases.find((b) => b.id === bp.basisId);
                                  const serviceRate = bp.servicePricePerTonne;
                                  const pvkjRate = bp.pvkjPricePerTonne;
                                  const agentRate = bp.agentFeePerTonne;
                                  const hasPrices = serviceRate || pvkjRate || agentRate || bp.otherServiceType;
                                  if (!hasPrices) return null;
                                  const otherServiceLabel = bp.otherServiceType === "royalty_per_ton"
                                    ? "Роялти"
                                    : bp.otherServiceType === "percent_of_amount"
                                    ? "% от суммы"
                                    : bp.otherServiceType === "fixed"
                                    ? "Фиксир."
                                    : null;
                                  return (
                                    <div key={bp.basisId} className="text-xs space-y-0.5">
                                      {base && (
                                        <span className="font-medium text-muted-foreground">{base.name}:</span>
                                      )}
                                      <div className="flex flex-wrap gap-2 pl-1">
                                        {serviceRate && (
                                          <span className="text-blue-600 dark:text-blue-400">
                                            Услуга: {formatStoredBasisRatePerTonne(bp.servicePricePerTonne)} ₽/т
                                          </span>
                                        )}
                                        {pvkjRate && (
                                          <span className="text-purple-600 dark:text-purple-400">
                                            ПВКЖ: {formatStoredBasisRatePerTonne(bp.pvkjPricePerTonne)} ₽/т
                                          </span>
                                        )}
                                        {agentRate && (
                                          <span className="text-amber-600 dark:text-amber-400">
                                            Агентские: {formatStoredBasisRatePerTonne(bp.agentFeePerTonne)} ₽/т
                                          </span>
                                        )}
                                        {otherServiceLabel && bp.otherServiceValue && (
                                          <span className="text-green-600 dark:text-green-400">
                                            {otherServiceLabel}: {bp.otherServiceType === "percent_of_amount"
                                              ? `${formatPricePerTonne(Number(bp.otherServiceValue))}%`
                                              : bp.otherServiceType === "royalty_per_ton"
                                                ? `${formatPricePerTonne(Number(bp.otherServiceValue))} ₽/т`
                                                : `${formatPricePerTonne(Number(bp.otherServiceValue))} ₽`}
                                            {bp.otherServiceType === "fixed" && (bp as any).otherServiceQuantity && parseFloat((bp as any).otherServiceQuantity) > 1
                                              ? ` × ${parseFloat((bp as any).otherServiceQuantity)} шт.`
                                              : ""}
                                            {(bp as any).otherServiceName ? ` — ${(bp as any).otherServiceName}` : ""}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              !supplier.description && <span className="text-muted-foreground text-sm">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            {supplier.isIntermediary && (
                              <Badge variant="secondary" className="w-fit">Посредник</Badge>
                            )}
                            {supplier.isForeign && (
                              <Badge variant="outline" className="w-fit">Зарубеж</Badge>
                            )}
                            {!supplier.isIntermediary && !supplier.isForeign && (
                              <span className="text-muted-foreground text-sm">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-xs space-y-0.5">
                            {(supplier as any).inn && (
                              <div className="text-muted-foreground">
                                ИНН: <span className="font-mono">{(supplier as any).inn}</span>
                              </div>
                            )}
                            {!(supplier as any).inn && (
                              <span className="text-muted-foreground/50">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            {isAdmin && supplier.integrationPendingReview && (
                              <IntegrationPendingReviewActions
                                type="supplier"
                                entityId={supplier.id}
                                entityName={supplier.name}
                              />
                            )}
                            <EntityActionsMenu
                              actions={[
                                {
                                  id: "edit",
                                  label: "Редактировать",
                                  icon: Pencil,
                                  onClick: () => setEditingItem(supplier),
                                  permission: {
                                    module: "counterparties",
                                    action: "edit",
                                  },
                                },
                                ...(canMaintainCounterparties ? [{
                                  id: "delete",
                                  label: "Удалить",
                                  icon: Trash2,
                                  onClick: () => {
                                    setItemToDelete({
                                      id: supplier.id,
                                      name: supplier.name,
                                      hasWarehouse: !!supplier.warehouseId,
                                    });
                                    setDeleteDialogOpen(true);
                                  },
                                  variant: "destructive" as const,
                                  permission: {
                                    module: "counterparties",
                                    action: "delete",
                                  },
                                  separatorAfter: true,
                                }] : []),
                              ]}
                              audit={{
                                entityType: "suppliers",
                                entityId: supplier.id,
                                entityName: supplier.name,
                              }}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </CardContent>

      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={() => {
          if (itemToDelete) {
            deleteMutation.mutate(itemToDelete.id);
          }
          setDeleteDialogOpen(false);
          setItemToDelete(null);
        }}
        title="Удалить поставщика?"
        description={
          itemToDelete?.hasWarehouse
            ? "Данный поставщик является складом. Удаление приведет к тому, что привязанный склад станет неактивным. Продолжить?"
            : "Вы уверены, что хотите удалить этого поставщика? Это действие нельзя отменить."
        }
        itemName={itemToDelete?.name}
      />

      <AuditPanel
        open={auditPanelOpen}
        onOpenChange={setAuditPanelOpen}
        entityType="suppliers"
        entityId=""
      />
      <ErrorModalComponent />
    </Card>
  );
}
