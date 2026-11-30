import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getPermissionLabel,
  getStepCatalogError,
  getStepPermissions,
  getStepsForRole,
  type OnboardingEditorCatalog,
  type OnboardingStepDraft,
} from "../onboarding-editor-model";

interface OnboardingPreviewProps {
  roleName: string;
  rolePermissions: string[];
  title: string;
  intro: string;
  steps: OnboardingStepDraft[];
  catalog?: OnboardingEditorCatalog;
}

export function OnboardingPreview({
  roleName,
  rolePermissions,
  title,
  intro,
  steps,
  catalog,
}: OnboardingPreviewProps) {
  const visibleSteps = getStepsForRole(steps, { roleName, rolePermissions });
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(visibleSteps.length - 1, 0)));
  }, [visibleSteps.length, roleName]);

  const activeStep = visibleSteps[activeIndex];
  const target = activeStep
    ? catalog?.targets.find((item) => item.target === activeStep.target)
    : undefined;
  const stepError = activeStep ? getStepCatalogError(activeStep, catalog) : null;
  const activePermissions = activeStep ? getStepPermissions(activeStep) : [];

  return (
    <Card className="h-fit border-primary/20 bg-primary/[0.025] lg:sticky lg:top-4">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Eye className="h-5 w-5" />
              Предпросмотр для роли
            </CardTitle>
            <CardDescription className="mt-1">{roleName}</CardDescription>
          </div>
          <Badge variant="secondary">{visibleSteps.length} из {steps.length} шагов</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-lg border bg-background p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Приветствие</p>
          <h3 className="mt-2 font-semibold">{title || "Название обучения"}</h3>
          <p className="mt-2 text-sm text-muted-foreground">{intro || "Вступление появится здесь."}</p>
        </div>

        {activeStep ? (
          <div className="rounded-lg border bg-background p-4" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Шаг {activeIndex + 1} из {visibleSteps.length}
              </p>
              <Badge variant="outline">{target?.label ?? "Цель требует замены"}</Badge>
            </div>
            <h3 className="mt-3 font-semibold">{activeStep.title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{activeStep.description}</p>
            {target && (
              <p className="mt-3 text-xs text-muted-foreground">
                Раздел: {target.section}. {target.description}
              </p>
            )}
            {activePermissions.length > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                Условие показа: {activePermissions.map((permission) => getPermissionLabel(permission, catalog)).join(", ")}
                {" — достаточно любого права."}
              </p>
            )}
            {stepError && (
              <p role="alert" className="mt-3 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
                Шаг не пройдёт проверку перед сохранением: {stepError}
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed p-5 text-center">
            <p className="font-medium">Для этой роли пока нет доступных шагов</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Проверьте выбранные права у шагов или добавьте общедоступную цель.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!activeStep || activeIndex === 0}
            onClick={() => setActiveIndex((current) => Math.max(0, current - 1))}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Назад
          </Button>
          <span className="text-xs text-muted-foreground">
            {activeStep ? `${activeIndex + 1} / ${visibleSteps.length}` : "Нет шагов"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!activeStep || activeIndex >= visibleSteps.length - 1}
            onClick={() => setActiveIndex((current) => Math.min(visibleSteps.length - 1, current + 1))}
          >
            Далее
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
