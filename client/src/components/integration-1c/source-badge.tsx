import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function Integration1CSourceBadge({
  id1c,
  className,
}: {
  id1c?: string | null;
  className?: string;
}) {
  if (!id1c) return null;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className="inline-flex"
            aria-label={`Синхронизировано с 1С. ID: ${id1c}`}
          >
            <Badge
              variant="outline"
              className={`shrink-0 cursor-help text-[10px] ${className ?? ""}`}
            >
              1С
            </Badge>
          </span>
        </TooltipTrigger>
        <TooltipContent className="pointer-events-auto max-w-md select-text">
          <p>Источник данных — 1С. Управляемые поля доступны для изменения только администратору.</p>
          <code className="mt-1 block select-all break-all">{id1c}</code>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
