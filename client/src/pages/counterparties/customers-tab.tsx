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
import { EntityActionsMenu } from "@/components/entity-actions-menu";
import { AuditPanel } from "@/components/audit-panel";
import { IntegrationPendingReviewActions } from "@/components/integration-1c/pending-review-actions";
import { Integration1CSourceBadge } from "@/components/integration-1c/source-badge";
import { Pencil, Trash2, Search, Users, History } from "lucide-react";
import { AddCustomerDialog } from "./customers-dialog";
import type { Base, Customer } from "@shared/schema";
import { CUSTOMER_MODULE } from "@shared/constants";
import { useAuth } from "@/hooks/use-auth";
import { BaseTypeBadge } from "@/components/base-type-badge";

export function CustomersTab() {
  const [search, setSearch] = useState("");
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(
    null,
  );
  const [auditPanelOpen, setAuditPanelOpen] = useState(false);
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const { hasPermission, isAdmin } = useAuth();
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

  const { data: customers, isLoading } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const { data: bases = [] } = useQuery<Base[]>({
    queryKey: ["/api/bases"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/customers/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      toast({
        title: "Покупатель удален",
        description: "Покупатель успешно удален из справочника",
      });
    },
    onError: (error: Error) => {
      showError(error.message);
    },
  });

  const filteredItems =
    customers?.filter((item) => {
      const query = search.trim().toLocaleLowerCase("ru");
      const haystack = `${item.name} ${item.fullName ?? ""} ${item.inn ?? ""}`.toLocaleLowerCase("ru");
      return haystack.includes(query);
    }) || [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="h-5 w-5" />
          Покупатели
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
                data-testid="input-search-customers"
              />
            </div>
            {(canCreateCounterparties || hasPermission("counterparties", "edit")) && (
              <AddCustomerDialog
                bases={bases}
                editCustomer={editingCustomer}
                showCreateTrigger={canCreateCounterparties}
                onEditComplete={() => setEditingCustomer(null)}
              />
            )}
            <Button
              variant="outline"
              onClick={() => setAuditPanelOpen(true)}
              title="Аудит всех покупателей"
            >
              <History className="h-4 w-4 mr-2" />
              История изменений
            </Button>
          </div>

          {isLoading ? (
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
                    <TableHead>Модуль</TableHead>
                    <TableHead>Базисы</TableHead>
                    <TableHead>Тип</TableHead>
                    <TableHead>Доп. информация</TableHead>
                    <TableHead className="w-[80px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="text-center py-8 text-muted-foreground"
                      >
                        <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                        Нет данных
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredItems.map((item) => (
                      <TableRow
                        key={item.id}
                        className={item.integrationPendingReview ? "bg-amber-50/70 dark:bg-amber-950/20" : ""}
                        data-testid={`row-customer-${item.id}`}
                      >
                        <TableCell className="font-medium">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.name}
                            <Integration1CSourceBadge id1c={item.external1cId ?? item.integrationMappingId} />
                            {item.integrationPendingReview && <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-300">Ожидает проверки 1С</Badge>}
                          </div>
                          {item.fullName && item.fullName !== item.name && (
                            <p className="mt-1 text-xs font-normal text-muted-foreground">{item.fullName}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {item.module === CUSTOMER_MODULE.WHOLESALE
                              ? "ОПТ"
                              : item.module === CUSTOMER_MODULE.REFUELING
                                ? "Заправка"
                                : "Общий"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            {item.baseIds && item.baseIds.length > 0 ? (
                              item.baseIds.map((baseId) => {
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
                          <div className="flex flex-col gap-1">
                            {item.isIntermediary && (
                              <Badge variant="secondary" className="w-fit">Посредник</Badge>
                            )}
                            {item.isForeign && (
                              <Badge variant="outline" className="w-fit">Зарубеж</Badge>
                            )}
                            {!item.isIntermediary && !item.isForeign && (
                              <span className="text-muted-foreground text-sm">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="text-xs space-y-0.5">
                            {item.iata && (
                              <div className="text-muted-foreground">
                                IATA: <span className="font-mono font-medium">{item.iata}</span>
                              </div>
                            )}
                            {(item as any).inn && (
                              <div className="text-muted-foreground">
                                ИНН: <span className="font-mono">{(item as any).inn}</span>
                              </div>
                            )}
                            {!item.iata && !(item as any).inn && (
                              <span className="text-muted-foreground/50">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            {isAdmin && item.integrationPendingReview && (
                              <IntegrationPendingReviewActions
                                type="customer"
                                entityId={item.id}
                                entityName={item.name}
                              />
                            )}
                            <EntityActionsMenu
                              actions={[
                                {
                                  id: "edit",
                                  label: "Редактировать",
                                  icon: Pencil,
                                  onClick: () => setEditingCustomer(item),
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
                                    setCustomerToDelete(item);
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
                                entityType: "customers",
                                entityId: item.id,
                                entityName: item.name,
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

        <AuditPanel
          open={auditPanelOpen}
          onOpenChange={setAuditPanelOpen}
          entityType="customers"
          entityId=""
        />
      </CardContent>

      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={() => {
          if (customerToDelete) {
            deleteMutation.mutate(customerToDelete.id);
          }
          setDeleteDialogOpen(false);
          setCustomerToDelete(null);
        }}
        title="Удалить покупателя?"
        description="Вы уверены, что хотите удалить этого покупателя? Это действие нельзя отменить."
        itemName={customerToDelete?.name}
      />
      <ErrorModalComponent />
    </Card>
  );
}
