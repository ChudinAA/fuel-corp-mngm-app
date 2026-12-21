import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LockKeyhole } from "lucide-react";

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

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant={status === "missing_ids" || status === "invalid" ? "destructive" : "outline"}
            className="w-fit h-4 px-1 text-[9px] cursor-help gap-1"
          >
            {status === "posted" && <LockKeyhole className="h-2.5 w-2.5" aria-hidden="true" />}
            {status === "exported" && <span className="font-bold">1С</span>}
            {label}
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          {status === "missing_ids" && (
            <>
              <p className="font-medium">Не хватает ID_1C у сущностей:</p>
              <p>{missingEntities.join(", ") || "Неизвестная сущность"}</p>
            </>
          )}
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
