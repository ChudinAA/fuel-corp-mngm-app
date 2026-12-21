import { badgeVariants } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";

type DealStatus = "ready" | "missing_ids" | "invalid" | "exported" | "posted" | null;

export function OneCDealStatusBadge({
  status,
  missingEntities = [],
  validationIssues = [],
  document1c,
}: {
  status?: DealStatus;
  missingEntities?: string[];
  validationIssues?: string[];
  document1c?: { number?: string | null; date?: string | null } | null;
}) {
  if (!status) return null;

  const label = {
    ready: "Документ готов к выгрузке",
    missing_ids: "Нет ID 1С",
    invalid: "Проверьте данные",
    exported: "Выгружен в 1С",
    posted: "Проведен в 1С",
  }[status];

  const badgeClassName = cn(
    badgeVariants({
      variant: status === "missing_ids" || status === "invalid" ? "destructive" : "outline",
    }),
    "w-fit h-4 px-1 text-[9px] gap-1",
  );

  if (status === "missing_ids") {
    const entities = [...new Set(missingEntities.filter(Boolean))];

    return (
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            className={cn(badgeClassName, "cursor-pointer")}
            aria-label="Показать, для каких сущностей не хватает ID 1С"
          >
            {label}
          </button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Не хватает ID_1C для выгрузки сделки</DialogTitle>
            <DialogDescription>
              Синхронизируйте указанные справочники с 1С, затем проверьте сделку повторно.
            </DialogDescription>
          </DialogHeader>
          {entities.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {entities.map((entity) => <li key={entity}>{entity}</li>)}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Список недостающих сущностей не пришёл вместе с данными сделки. Обновите страницу; если сообщение повторится, сообщите администратору.
            </p>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn(badgeClassName, "cursor-help")} tabIndex={0}>
            {status === "posted" && <LockKeyhole className="h-2.5 w-2.5" aria-hidden="true" />}
            {status === "exported" && <span className="font-bold">1С</span>}
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          {status === "invalid" && (
            <>
              <p className="font-medium">Сделка пока не готова к выгрузке:</p>
              <p>{validationIssues.join("; ") || "Проверьте данные сделки"}</p>
            </>
          )}
          {status === "ready" && <p>Документ готов к выгрузке в 1С</p>}
          {status === "exported" && (
            <>
              <p>Выгружен в 1С</p>
              {document1c?.number && <p>Документ 1С: {document1c.number}</p>}
              {document1c?.date && <p>Дата документа: {document1c.date}</p>}
            </>
          )}
          {status === "posted" && (
            <>
              <p>Проведен в 1С. Сделка закрыта для изменений.</p>
              {document1c?.number && <p>Документ 1С: {document1c.number}</p>}
              {document1c?.date && <p>Дата документа: {document1c.date}</p>}
            </>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
