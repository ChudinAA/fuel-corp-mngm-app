import { Badge } from "@/components/ui/badge";

export function Integration1CSourceBadge({
  id1c,
  className,
}: {
  id1c?: string | null;
  className?: string;
}) {
  if (!id1c) return null;

  return (
    <Badge
      variant="outline"
      className={`shrink-0 text-[10px] ${className ?? ""}`}
      title="Источник данных — 1С. Управляемые поля доступны для изменения только администратору."
      aria-label="Синхронизировано с 1С"
    >
      1С
    </Badge>
  );
}
