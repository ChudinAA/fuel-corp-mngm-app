import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  getPermissionLabel,
  getStepCatalogError,
  getStepPermissions,
  type OnboardingEditorCatalog,
  type OnboardingStepDraft,
} from "../onboarding-editor-model";

interface OnboardingStepCardProps {
  step: OnboardingStepDraft;
  index: number;
  count: number;
  catalog?: OnboardingEditorCatalog;
  rolePermissions: string[];
  isSuperuser: boolean;
  onChange: (update: Partial<OnboardingStepDraft>) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}

export function OnboardingStepCard({
  step,
  index,
  count,
  catalog,
  rolePermissions,
  isSuperuser,
  onChange,
  onMove,
  onRemove,
}: OnboardingStepCardProps) {
  const selectedTarget = catalog?.targets.find((target) => target.target === step.target);
  const selectedPermissions = getStepPermissions(step);
  const availablePermissionValues = new Set(
    selectedTarget?.permissions.map((permission) => permission.value) ?? [],
  );
  const legacyPermissions = selectedPermissions.filter(
    (permission) => !availablePermissionValues.has(permission),
  );
  const error = getStepCatalogError(step, catalog);

  const togglePermission = (permission: string, checked: boolean) => {
    const nextPermissions = checked
      ? [...new Set([...selectedPermissions, permission])]
      : selectedPermissions.filter((item) => item !== permission);
    onChange({
      requiredPermission: undefined,
      requiredPermissions: nextPermissions,
    });
  };

  return (
    <Card data-testid={`onboarding-step-${index + 1}`}>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-base">
              Шаг {index + 1}: {step.title || selectedTarget?.label || "Без названия"}
            </CardTitle>
            <CardDescription>
              {selectedTarget
                ? `${selectedTarget.section} · ${selectedTarget.label}`
                : "Сохранённая цель больше не доступна"}
            </CardDescription>
          </div>
          {selectedTarget && (
            <Badge variant="outline" className="shrink-0">
              {selectedTarget.permissions.length
                ? `${selectedPermissions.length} условий доступа`
                : "Для всей роли"}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor={`onboarding-target-${index}`}>Что показать пользователю</Label>
          <Select
            value={selectedTarget?.target ?? ""}
            onValueChange={(targetValue) => {
              const target = catalog?.targets.find((item) => item.target === targetValue);
              if (!target) return;
              onChange({
                target: target.target,
                requiredPermission: undefined,
                requiredPermissions: target.permissions.map((permission) => permission.value),
              });
            }}
          >
            <SelectTrigger id={`onboarding-target-${index}`} aria-label={`Цель шага ${index + 1}`}>
              <SelectValue placeholder="Выберите раздел из каталога" />
            </SelectTrigger>
            <SelectContent>
              {catalog?.targets.map((target) => (
                <SelectItem key={target.target} value={target.target}>
                  {target.section} · {target.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedTarget && (
            <p className="text-xs text-muted-foreground">{selectedTarget.description}</p>
          )}
          {!selectedTarget && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              Цель больше не найдена в каталоге. Выберите доступный раздел или удалите шаг.
            </p>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`onboarding-title-${index}`}>Заголовок шага</Label>
            <Input
              id={`onboarding-title-${index}`}
              value={step.title}
              onChange={(event) => onChange({ title: event.target.value })}
              maxLength={120}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor={`onboarding-description-${index}`}>Пояснение пользователю</Label>
            <Textarea
              id={`onboarding-description-${index}`}
              value={step.description}
              onChange={(event) => onChange({ description: event.target.value })}
              maxLength={1000}
              rows={3}
            />
          </div>
        </div>

        <section className="space-y-3 rounded-lg border bg-muted/20 p-3" aria-label="Права для показа шага">
          <div>
            <h3 className="text-sm font-medium">Кому показывать этот шаг</h3>
            {selectedTarget?.permissions.length ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Шаг показывается, если у пользователя есть хотя бы одно выбранное право.
                Права этой роли сейчас отмечены отдельно.
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                Эта цель доступна всем пользователям роли, отдельные права не нужны.
              </p>
            )}
          </div>

          {selectedTarget?.permissions.map((permission) => {
            const checked = selectedPermissions.includes(permission.value);
            const hasAccess = isSuperuser || rolePermissions.includes(permission.value);
            const checkboxId = `onboarding-${index}-${permission.value.replace(/[^a-z0-9-]/gi, "-")}`;
            return (
              <div key={permission.value} className="flex items-start gap-2">
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  onCheckedChange={(value) => togglePermission(permission.value, value === true)}
                />
                <Label htmlFor={checkboxId} className="flex flex-1 cursor-pointer items-center justify-between gap-3 text-sm font-normal">
                  <span>{permission.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {hasAccess ? "Есть у роли" : "Сейчас нет у роли"}
                  </span>
                </Label>
              </div>
            );
          })}

          {legacyPermissions.length > 0 && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                В сохранённом сценарии есть старые условия. Удалите их или выберите цель, для которой они подходят.
              </p>
              {legacyPermissions.map((permission) => {
                const checkboxId = `onboarding-legacy-${index}-${permission.replace(/[^a-z0-9-]/gi, "-")}`;
                return (
                  <div key={permission} className="flex items-center gap-2">
                    <Checkbox
                      id={checkboxId}
                      checked
                      onCheckedChange={() => togglePermission(permission, false)}
                    />
                    <Label htmlFor={checkboxId} className="cursor-pointer text-sm font-normal">
                      {getPermissionLabel(permission, catalog)} · больше не подходит этой цели
                    </Label>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-1 border-t pt-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Переместить шаг ${index + 1} выше`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Переместить шаг ${index + 1} ниже`}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            <Trash2 className="mr-2 h-4 w-4" />
            Удалить шаг
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
