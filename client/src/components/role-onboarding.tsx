import { useEffect, useRef, useState } from "react";
import { driver } from "driver.js";
import "driver.js/dist/driver.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";

interface OnboardingStep {
  id: string;
  target: string;
  title: string;
  description: string;
}

interface OnboardingScenario {
  tourKey: string;
  version: number;
  title: string;
  intro: string;
  roleName: string | null;
  steps: OnboardingStep[];
}

interface OnboardingProgress {
  tourKey: string;
  version: number;
  status: "in_progress" | "completed" | "skipped";
  currentStepId: string | null;
}

interface OnboardingResponse {
  scenario: OnboardingScenario;
  accessSignature: string;
  progress: OnboardingProgress | null;
  shouldAutoStart: boolean;
}

type ProgressStatus = OnboardingProgress["status"];

const ONBOARDING_QUERY_KEY = ["/api/onboarding"];

function waitForLayout(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export function RoleOnboarding() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const autoPrompted = useRef(false);
  const lastScenarioIdentity = useRef<string | null>(null);
  const progressErrorShown = useRef(false);
  const tourRef = useRef<ReturnType<typeof driver> | null>(null);
  const saveQueue = useRef<Promise<OnboardingProgress | null>>(Promise.resolve(null));

  const onboardingQuery = useQuery<OnboardingResponse>({
    queryKey: ONBOARDING_QUERY_KEY,
    queryFn: async () => {
      const response = await fetch("/api/onboarding", { credentials: "include" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Не удалось загрузить обучение");
      }
      return response.json();
    },
    enabled: !!user,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    const result = onboardingQuery.data;
    const identity = result
      ? `${result.scenario.tourKey}:${result.scenario.version}:${result.accessSignature}`
      : null;
    if (identity && lastScenarioIdentity.current && identity !== lastScenarioIdentity.current) {
      tourRef.current?.destroy();
      autoPrompted.current = false;
      setDialogOpen(false);
    }
    if (identity) lastScenarioIdentity.current = identity;
    if (
      result?.shouldAutoStart
      && result.scenario.steps.length > 0
      && !autoPrompted.current
    ) {
      autoPrompted.current = true;
      setDialogOpen(true);
    }
  }, [onboardingQuery.data]);

  useEffect(() => () => {
    tourRef.current?.destroy();
  }, []);

  const persistProgress = (status: ProgressStatus, currentStepId: string | null) => {
    const scenario = onboardingQuery.data?.scenario;
    if (!user || !scenario) return Promise.reject(new Error("Обучение не загружено"));

    const save = async () => {
      const response = await fetch("/api/onboarding/progress", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          tourKey: scenario.tourKey,
          version: scenario.version,
          accessSignature: onboardingQuery.data?.accessSignature,
          status,
          currentStepId,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Не удалось сохранить прогресс");
      }
      const progress = await response.json() as OnboardingProgress;
      queryClient.setQueryData<OnboardingResponse>(ONBOARDING_QUERY_KEY, (current) =>
        current
          ? {
              ...current,
              progress,
              shouldAutoStart: status === "in_progress",
            }
          : current,
      );
      return progress;
    };

    const queuedSave = saveQueue.current.catch(() => null).then(save);
    const observedSave = queuedSave.then((progress) => {
      progressErrorShown.current = false;
      return progress;
    }).catch((error) => {
      if (!progressErrorShown.current) {
        progressErrorShown.current = true;
        toast({
          title: "Не удалось сохранить прогресс",
          description: "Проверьте соединение и повторите обучение позже.",
          variant: "destructive",
        });
      }
      throw error;
    });
    saveQueue.current = observedSave;
    return observedSave;
  };

  const openTour = async (startFromBeginning: boolean) => {
    const scenario = onboardingQuery.data?.scenario;
    if (!scenario || !scenario.steps.length) return;
    const previousProgress = onboardingQuery.data?.progress;
    const savedStepId = !startFromBeginning && previousProgress?.status === "in_progress"
      ? previousProgress.currentStepId
      : null;
    const requestedIndex = savedStepId
      ? scenario.steps.findIndex((step) => step.id === savedStepId)
      : 0;
    const startIndex = requestedIndex >= 0 ? requestedIndex : 0;
    const firstStepId = scenario.steps[startIndex].id;

    setIsStarting(true);
    autoPrompted.current = true;
    progressErrorShown.current = false;
    setSaveError(null);
    try {
      await persistProgress("in_progress", firstStepId);
      setDialogOpen(false);
      tourRef.current?.destroy();
      await waitForLayout();

      const firstTarget = document.querySelector(scenario.steps[startIndex].target);
      if (!firstTarget || firstTarget.getClientRects().length === 0) {
        const sidebarToggle = document.querySelector<HTMLButtonElement>('[data-tour="sidebar-toggle"]');
        sidebarToggle?.click();
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }

      const missingTargets = scenario.steps.filter((step) => !document.querySelector(step.target));
      if (missingTargets.length) {
        throw new Error("Не удалось найти элементы меню для обучения. Обновите страницу и попробуйте снова.");
      }

      const tour = driver({
        animate: true,
        allowClose: true,
        allowKeyboardControl: true,
        overlayClickBehavior: "close",
        showProgress: true,
        progressText: "{{current}} из {{total}}",
        nextBtnText: "Далее",
        prevBtnText: "Назад",
        doneBtnText: "Завершить",
        closeBtnLabel: "Закрыть обучение",
        popoverClass: "role-onboarding-popover",
        steps: scenario.steps.map((step) => ({
          element: step.target,
          popover: {
            title: step.title,
            description: step.description,
          },
          onHighlightStarted: (_element, _driveStep, options) => {
            const activeIndex = options.index ?? options.state.activeIndex;
            const activeStepId = activeIndex === undefined
              ? undefined
              : scenario.steps[activeIndex]?.id;
            if (activeStepId) {
              void persistProgress("in_progress", activeStepId).catch(() => undefined);
            }
          },
        })),
        onDoneClick: async (_element, _step, options) => {
          const lastStepId = scenario.steps.at(-1)?.id ?? null;
          try {
            await persistProgress("completed", lastStepId);
            options.driver.destroy();
            toast({ title: "Обучение завершено", description: "Вы можете пройти сценарий ещё раз из меню обучения." });
          } catch {
            toast({
              title: "Не удалось сохранить завершение",
              description: "Прогресс остался на последнем шаге. Повторите попытку.",
              variant: "destructive",
            });
          }
        },
        onDestroyed: (_element, _step, options) => {
          if (tourRef.current === options.driver) tourRef.current = null;
        },
      });
      tourRef.current = tour;
      tour.drive(startIndex);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Не удалось запустить обучение";
      setSaveError(message);
      setDialogOpen(true);
    } finally {
      setIsStarting(false);
    }
  };

  const skipTour = async () => {
    const scenario = onboardingQuery.data?.scenario;
    if (!scenario) return;
    const currentStepId = onboardingQuery.data?.progress?.currentStepId
      ?? scenario.steps[0]?.id
      ?? null;
    try {
      await persistProgress("skipped", currentStepId);
      setDialogOpen(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Не удалось сохранить пропуск");
    }
  };

  const handleHelpClick = () => {
    autoPrompted.current = true;
    setSaveError(null);
    setDialogOpen(true);
  };

  if (!user) return null;

  const result = onboardingQuery.data;
  const progress = result?.progress;
  const resumeIndex = progress?.currentStepId
    ? result?.scenario.steps.findIndex((step) => step.id === progress.currentStepId) ?? -1
    : -1;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="h-9 gap-2 px-2"
        onClick={handleHelpClick}
        aria-label="Открыть обучение"
        title="Обучение"
        data-tour="training-help"
      >
        <BookOpenCheck className="h-4 w-4" />
        <span className="hidden md:inline">Обучение</span>
      </Button>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{result?.scenario.title ?? "Обучение"}</DialogTitle>
            <DialogDescription>
              {result?.scenario.intro
                ?? (onboardingQuery.isLoading ? "Загружаю доступные разделы…" : "Обучение пока недоступно.")}
            </DialogDescription>
          </DialogHeader>

          {onboardingQuery.isError && (
            <p className="text-sm text-destructive">
              {onboardingQuery.error instanceof Error
                ? onboardingQuery.error.message
                : "Не удалось загрузить сценарий"}
            </p>
          )}

          {saveError && <p className="text-sm text-destructive">{saveError}</p>}

          {result && (
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <p>
                В сценарии {result.scenario.steps.length} шагов. Показываются только разделы и действия,
                разрешённые вашей ролью.
              </p>
              {progress?.status === "in_progress" && (
                <p className="mt-2 text-muted-foreground">
                  Незавершённое обучение: шаг {resumeIndex >= 0 ? resumeIndex + 1 : 1}.
                </p>
              )}
              {progress?.status === "completed" && (
                <p className="mt-2 text-muted-foreground">Вы уже проходили эту версию сценария.</p>
              )}
              {progress?.status === "skipped" && (
                <p className="mt-2 text-muted-foreground">Вы пропустили этот сценарий; его можно начать в любой момент.</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            {result?.shouldAutoStart && (
              <Button variant="outline" onClick={() => void skipTour()} disabled={isStarting}>
                Пропустить
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={isStarting}
            >
              Позже
            </Button>
            <Button
              onClick={() => void openTour(false)}
              disabled={!result || isStarting || !result.scenario.steps.length}
            >
              {isStarting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {progress?.status === "in_progress" ? "Продолжить" : "Начать обучение"}
            </Button>
            {progress?.status === "in_progress" && (
              <Button
                variant="secondary"
                onClick={() => void openTour(true)}
                disabled={isStarting}
              >
                Сначала
              </Button>
            )}
            {onboardingQuery.isError && (
              <Button variant="secondary" onClick={() => void onboardingQuery.refetch()}>
                Повторить загрузку
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
