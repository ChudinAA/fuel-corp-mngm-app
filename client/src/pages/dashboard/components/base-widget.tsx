
import { createContext, useContext, type ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pencil, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const DashboardWidgetToolbarContext = createContext<ReactNode | null>(null);

interface BaseWidgetProps {
  title: string;
  description?: string;
  children: React.ReactNode;
  onEdit?: () => void;
  onRemove?: () => void;
  isEditMode?: boolean;
  className?: string;
  icon?: React.ElementType;
}

export function BaseWidget({
  title,
  description,
  children,
  onEdit,
  onRemove,
  isEditMode = false,
  className,
  icon: Icon,
}: BaseWidgetProps) {
  const dashboardToolbar = useContext(DashboardWidgetToolbarContext);

  return (
    <Card 
      className={cn(
        "h-full flex flex-col transition-shadow",
        isEditMode && "hover:shadow-lg",
        className
      )}
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
        <div className="flex min-w-[96px] flex-1 items-center gap-2">
          {Icon && <Icon className="h-4 w-4 text-muted-foreground flex-shrink-0" />}
          <div className="flex-1 min-w-0">
            <CardTitle className="text-sm font-medium truncate">{title}</CardTitle>
            {description && (
              <CardDescription className="text-xs mt-1 truncate">{description}</CardDescription>
            )}
          </div>
        </div>
        {dashboardToolbar ?? (
          <div className="flex flex-shrink-0 items-center gap-1">
            {onEdit && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={onEdit}
                aria-label={`Изменить блок: ${title}`}
                title="Изменить блок"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
            {isEditMode && onRemove && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 hover:bg-destructive hover:text-destructive-foreground"
                onClick={onRemove}
                aria-label={`Удалить блок: ${title}`}
                title="Удалить блок"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="flex-1 overflow-auto">
        {children}
      </CardContent>
    </Card>
  );
}
