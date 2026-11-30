import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenCheck, Loader2, Plus, RotateCcw, Save } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { OnboardingPreview } from "./components/onboarding-preview";
import { OnboardingStepCard } from "./components/onboarding-step-card";
import {
  clearOnboardingEditorDraft,
  createOnboardingEditorDraft,
  getStepCatalogError,
  readOnboardingEditorDraft,
  type OnboardingDraftStorage,
  type OnboardingEditorCatalog,
  type OnboardingEditorDraft,
  type OnboardingStepDraft,
  writeOnboardingEditorDraft,
} from "./onboarding-editor-model";

interface RoleScenario {
  roleId: string;
  roleName: string;
  version: number;
  title: string;
  intro: string;
  steps: OnboardingStepDraft[];
  rolePermissions: string[];
  isCustomized: boolean;
}

interface OnboardingProgressSummary {
  userId: string;
  firstName: string;
  lastName: string;
  roleName: string;
  version: number | null;
  status: "completed" | "in_progress" | "skipped" | "not_started";
  completedAt: string | null;
  updatedAt: string | null;
}

const SCENARIOS_QUERY_KEY = ["/api/admin/onboarding/scenarios"];
const EDITOR_CATALOG_QUERY_KEY = ["/api/admin/onboarding/editor-catalog"];
const PROGRESS_QUERY_KEY = ["/api/admin/onboarding/progress"];

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error("Не удалось загрузить данные редактора");
  return response.json();
}

function getBrowserOnboardingDraftStorage(): OnboardingDraftStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function createStepId() {
  const uniquePart = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  return `custom-step-${uniquePart.toLowerCase()}`;
}

export default function OnboardingAdminPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [editorRoleId, setEditorRoleId] = useState("");
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [steps, setSteps] = useState<OnboardingStepDraft[]>([]);
  const [recoveryDraft, setRecoveryDraft] = useState<OnboardingEditorDraft | null>(null);
  const [draftPersistenceBlockedRoleId, setDraftPersistenceBlockedRoleId] = useState<string | null>(null);
  const [pendingRoleId, setPendingRoleId] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showAddStep, setShowAddStep] = useState(false);
  const [newStepTarget, setNewStepTarget] = useState("");
  const storageWarningShown = useRef(false);

  const scenariosQuery = useQuery<RoleScenario[]>({
    queryKey: SCENARIOS_QUERY_KEY,
    queryFn: () => getJson("/api/admin/onboarding/scenarios"),
  });
  const catalogQuery = useQuery<OnboardingEditorCatalog>({
    queryKey: EDITOR_CATALOG_QUERY_KEY,
    queryFn: () => getJson("/api/admin/onboarding/editor-catalog"),
  });
  const progressQuery = useQuery<OnboardingProgressSummary[]>({
    queryKey: PROGRESS_QUERY_KEY,
    queryFn: () => getJson("/api/admin/onboarding/progress"),
  });
  const scenarios = scenariosQuery.data ?? [];
  const catalog = catalogQuery.data;
  const selectedScenario = useMemo(
    () => scenarios.find((scenario) => scenario.roleId === selectedRoleId),
    [scenarios, selectedRoleId],
  );

  useEffect(() => {
    if (!selectedRoleId && scenarios.length) setSelectedRoleId(scenarios[0].roleId);
  }, [selectedRoleId, scenarios]);

  useEffect(() => {
    if (!selectedScenario) return;
    const serverSteps = selectedScenario.steps.map((step) => ({
      ...step,
      requiredPermissions: step.requiredPermissions
        ? [...step.requiredPermissions]
        : undefined,
    }));
    setEditorRoleId(selectedScenario.roleId);
    setTitle(selectedScenario.title);
    setIntro(selectedScenario.intro);
    setSteps(serverSteps);
    setDraftPersistenceBlockedRoleId(null);
    const storage = getBrowserOnboardingDraftStorage();
    if (!storage) {
      setRecoveryDraft(null);
      return;
    }
    try {
      const savedDraft = readOnboardingEditorDraft(storage, selectedScenario.roleId);
      if (!savedDraft) {
        setRecoveryDraft(null);
        return;
      }
      const matchesSavedScenario = JSON.stringify({
        title: savedDraft.title,
        intro: savedDraft.intro,
        steps: savedDraft.steps,
      }) === JSON.stringify({
        title: selectedScenario.title,
        intro: selectedScenario.intro,
        steps: serverSteps,
      });
      if (matchesSavedScenario) {
        clearOnboardingEditorDraft(storage, selectedScenario.roleId);
        setRecoveryDraft(null);
      } else {
        setRecoveryDraft(savedDraft);
      }
    } catch {
      setRecoveryDraft(null);
    }
  }, [selectedScenario]);

  const isDirty = useMemo(() => {
    if (!selectedScenario) return false;
    return JSON.stringify({ title, intro, steps })
      !== JSON.stringify({
        title: selectedScenario.title,
        intro: selectedScenario.intro,
        steps: selectedScenario.steps,
      });
  }, [intro, selectedScenario, steps, title]);

  useEffect(() => {
    if (!selectedScenario || editorRoleId !== selectedRoleId) return;
    if (draftPersistenceBlockedRoleId === selectedRoleId) return;
    if (recoveryDraft?.roleId === selectedRoleId) return;

    try {
      const storage = getBrowserOnboardingDraftStorage();
      if (!storage) throw new Error("Browser storage is unavailable");
      if (isDirty) {
        const saved = writeOnboardingEditorDraft(storage, createOnboardingEditorDraft(
          selectedRoleId,
          title,
          intro,
          steps,
        ));
        if (!saved && !storageWarningShown.current) {
          storageWarningShown.current = true;
          toast({
            title: "Черновик не сохранён на этом устройстве",
            description: "Хранилище браузера недоступно. Сохраните сценарий вручную.",
            variant: "destructive",
          });
        }
      } else {
        clearOnboardingEditorDraft(storage, selectedRoleId);
      }
    } catch {
      if (!storageWarningShown.current) {
        storageWarningShown.current = true;
        toast({
          title: "Черновик не сохранён на этом устройстве",
          description: "Хранилище браузера недоступно. Сохраните сценарий вручную.",
          variant: "destructive",
        });
      }
    }
  }, [
    draftPersistenceBlockedRoleId,
    editorRoleId,
    intro,
    isDirty,
    recoveryDraft,
    selectedRoleId,
    selectedScenario,
    steps,
    title,
    toast,
  ]);

  useEffect(() => {
    if (!isDirty) return;
    const preventAccidentalLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventAccidentalLeave);
    return () => window.removeEventListener("beforeunload", preventAccidentalLeave);
  }, [isDirty]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", `/api/admin/onboarding/scenarios/${selectedRoleId}`, {
        title,
        intro,
        steps,
      });
      return response.json();
    },
    onSuccess: () => {
      const storage = getBrowserOnboardingDraftStorage();
      if (storage) clearOnboardingEditorDraft(storage, selectedRoleId);
      setRecoveryDraft(null);
      setDraftPersistenceBlockedRoleId(selectedRoleId);
      queryClient.invalidateQueries({ queryKey: SCENARIOS_QUERY_KEY });
      toast({
        title: "Сценарий сохранён",
        description: "Для пользователей этой роли обучение запустится с новой версии.",
      });
    },
    onError: (error: Error) => showError(error.message),
  });

  const resetMutation = useMutation({
    mutationFn: async () => apiRequest("DELETE", `/api/admin/onboarding/scenarios/${selectedRoleId}`),
    onSuccess: () => {
      setShowResetConfirm(false);
      const storage = getBrowserOnboardingDraftStorage();
      if (storage) clearOnboardingEditorDraft(storage, selectedRoleId);
      setRecoveryDraft(null);
      setDraftPersistenceBlockedRoleId(selectedRoleId);
      queryClient.invalidateQueries({ queryKey: SCENARIOS_QUERY_KEY });
      toast({ title: "Восстановлен стандартный сценарий" });
    },
    onError: (error: Error) => showError(error.message),
  });

  const isSuperuser = selectedScenario?.roleName === "Админ" || selectedScenario?.roleName === "Ген.дир";
  const stepErrors = steps.map((step) => getStepCatalogError(step, catalog));
  const ids = steps.map((step) => step.id);
  const hasDuplicateIds = new Set(ids).size !== ids.length;
  const hasInvalidIds = steps.some((step) => !/^[a-z0-9][a-z0-9-]{0,79}$/.test(step.id));
  const canSave = Boolean(
    selectedScenario
    && catalog
    && title.trim()
    && intro.trim()
    && steps.length > 0
    && steps.length <= 40
    && !hasDuplicateIds
    && !hasInvalidIds
    && stepErrors.every((error) => !error)
    && isDirty
    && !saveMutation.isPending,
  );

  const requestRoleChange = (nextRoleId: string) => {
    if (nextRoleId === selectedRoleId) return;
    if (isDirty) {
      setPendingRoleId(nextRoleId);
      return;
    }
    setSelectedRoleId(nextRoleId);
  };

  const confirmRoleChange = () => {
    if (selectedScenario && editorRoleId === selectedRoleId && isDirty) {
      const storage = getBrowserOnboardingDraftStorage();
      const saved = storage && writeOnboardingEditorDraft(storage, createOnboardingEditorDraft(
          selectedRoleId,
          title,
          intro,
          steps,
        ));
      if (!saved) {
        toast({
          title: "Черновик не сохранён на этом устройстве",
          description: "Хранилище браузера недоступно. Сохраните сценарий вручную перед переходом.",
          variant: "destructive",
        });
        setPendingRoleId(null);
        return;
      }
    }
    if (pendingRoleId) setSelectedRoleId(pendingRoleId);
    setPendingRoleId(null);
  };

  const discardDraft = () => {
    if (!selectedScenario) return;
    const storage = getBrowserOnboardingDraftStorage();
    if (storage) clearOnboardingEditorDraft(storage, selectedScenario.roleId);
    setRecoveryDraft(null);
    setTitle(selectedScenario.title);
    setIntro(selectedScenario.intro);
    setSteps(selectedScenario.steps.map((step) => ({
      ...step,
      requiredPermissions: step.requiredPermissions ? [...step.requiredPermissions] : undefined,
    })));
  };

  const continueRecoveredDraft = () => {
    if (!recoveryDraft || recoveryDraft.roleId !== selectedRoleId) return;
    setTitle(recoveryDraft.title);
    setIntro(recoveryDraft.intro);
    setSteps(recoveryDraft.steps.map((step) => ({
      ...step,
      requiredPermissions: step.requiredPermissions ? [...step.requiredPermissions] : undefined,
    })));
    setRecoveryDraft(null);
  };

  const discardRecoveredDraft = () => {
    if (!selectedScenario) return;
    const storage = getBrowserOnboardingDraftStorage();
    if (storage) clearOnboardingEditorDraft(storage, selectedScenario.roleId);
    setRecoveryDraft(null);
    setTitle(selectedScenario.title);
    setIntro(selectedScenario.intro);
    setSteps(selectedScenario.steps.map((step) => ({
      ...step,
      requiredPermissions: step.requiredPermissions ? [...step.requiredPermissions] : undefined,
    })));
  };

  const replaceRecoveredDraft = () => {
    if (!selectedScenario || !isDirty) return;
    const storage = getBrowserOnboardingDraftStorage();
    const saved = storage && writeOnboardingEditorDraft(storage, createOnboardingEditorDraft(
        selectedScenario.roleId,
        title,
        intro,
        steps,
      ));
    if (!saved) {
      toast({
        title: "Не удалось заменить черновик",
        description: "Хранилище браузера недоступно. Попробуйте сохранить сценарий вручную.",
        variant: "destructive",
      });
      return;
    }
    setRecoveryDraft(null);
    toast({ title: "Черновик заменён", description: "Новые изменения сохранены только на этом устройстве." });
  };

  const updateStep = (index: number, update: Partial<OnboardingStepDraft>) => {
    setSteps((current) => current.map((step, stepIndex) =>
      stepIndex === index ? { ...step, ...update } : step,
    ));
  };

  const moveStep = (index: number, offset: -1 | 1) => {
    setSteps((current) => {
      const targetIndex = index + offset;
      if (targetIndex < 0 || targetIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const openAddStep = () => {
    setNewStepTarget(catalog?.targets[0]?.target ?? "");
    setShowAddStep(true);
  };

  const addSelectedStep = () => {
    const target = catalog?.targets.find((item) => item.target === newStepTarget);
    if (!target || steps.length >= 40) return;
    setSteps((current) => [...current, {
      id: createStepId(),
      target: target.target,
      title: target.label,
      description: target.description,
      requiredPermissions: target.permissions.map((permission) => permission.value),
    }]);
    setShowAddStep(false);
  };

  if (scenariosQuery.isLoading || catalogQuery.isLoading) {
    return (
      <div className="flex min-h-64 items-center justify-center" aria-label="Загрузка редактора обучения">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (scenariosQuery.error || catalogQuery.error) {
    return (
      <Card className="m-4">
        <CardContent className="pt-6 text-destructive">
          Не удалось загрузить редактор обучения. Обновите страницу; если ошибка повторится, проверьте права доступа.
        </CardContent>
      </Card>
    );
  }

  if (!scenarios.length) {
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5" />
              Обучение по ролям
            </CardTitle>
            <CardDescription>Пока нет ролей, для которых можно настроить обучение.</CardDescription>
          </CardHeader>
        </Card>
        <ErrorModalComponent />
      </div>
    );
  }

  const currentPermissionCount = catalog?.permissions.filter((permission) =>
    !permission.deprecated
    && (isSuperuser || selectedScenario?.rolePermissions.includes(permission.value)),
  ).length ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <BookOpenCheck className="h-6 w-6" />
          Обучение по ролям
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Соберите понятный маршрут по разделам приложения. В каждом шаге выбирайте цель из каталога, а не вводите CSS-селектор.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Прохождение обучения</CardTitle>
          <CardDescription>
            Показан статус по актуальной версии сценария и текущим правам сотрудников в вашей области доступа.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {progressQuery.isLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground" aria-label="Загрузка сводки обучения">
              <Loader2 className="h-4 w-4 animate-spin" />
              Загружаем статусы сотрудников…
            </div>
          ) : progressQuery.error ? (
            <p role="alert" className="py-3 text-sm text-destructive">
              Не удалось загрузить сводку. Проверьте права доступа и обновите страницу.
            </p>
          ) : progressQuery.data?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th scope="col" className="px-3 py-2 font-medium">Сотрудник</th>
                    <th scope="col" className="px-3 py-2 font-medium">Роль</th>
                    <th scope="col" className="px-3 py-2 font-medium">Статус</th>
                    <th scope="col" className="px-3 py-2 font-medium">Обновлено</th>
                    <th scope="col" className="px-3 py-2 font-medium">Версия</th>
                    <th scope="col" className="px-3 py-2 font-medium">Завершено</th>
                  </tr>
                </thead>
                <tbody>
                  {progressQuery.data.map((employee) => {
                    const statusLabel = {
                      completed: "Завершено",
                      in_progress: "В процессе",
                      skipped: "Пропущено",
                      not_started: "Не начато",
                    }[employee.status];
                    return (
                      <tr key={employee.userId} className="border-b last:border-0">
                        <td className="px-3 py-3 font-medium">{employee.lastName} {employee.firstName}</td>
                        <td className="px-3 py-3 text-muted-foreground">{employee.roleName}</td>
                        <td className="px-3 py-3">
                          <Badge variant={employee.status === "completed" ? "default" : "secondary"}>
                            {statusLabel}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {employee.updatedAt
                            ? new Date(employee.updatedAt).toLocaleString("ru-RU")
                            : "—"}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {employee.version === null ? "—" : employee.version}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">
                          {employee.completedAt
                            ? new Date(employee.completedAt).toLocaleString("ru-RU")
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">В вашей области доступа пока нет активных сотрудников.</p>
          )}
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/[0.025]">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Как настроить сценарий</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-3">
          <div className="rounded-md border bg-background p-3">
            <span className="font-medium">1. Выберите роль</span>
            <p className="mt-1 text-muted-foreground">У каждого сценария свои шаги и доступные разделы.</p>
          </div>
          <div className="rounded-md border bg-background p-3">
            <span className="font-medium">2. Добавьте цели</span>
            <p className="mt-1 text-muted-foreground">Выберите страницу или действие, затем задайте текст и порядок шагов.</p>
          </div>
          <div className="rounded-md border bg-background p-3">
            <span className="font-medium">3. Проверьте предпросмотр</span>
            <p className="mt-1 text-muted-foreground">Он показывает только шаги, доступные выбранной роли по текущим правам.</p>
          </div>
          <p className="text-xs text-muted-foreground md:col-span-3">
            Для разделов с ограниченным доступом выберите права-фильтры. Шаг покажется, если у пользователя есть хотя бы одно отмеченное право.
            Сохранение создаёт новую версию сценария; изменение прав роли также обновляет ключ прогресса и доступные шаги.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle>Сценарий роли</CardTitle>
              <CardDescription className="mt-1">
                Выберите роль, отредактируйте последовательность шагов и проверьте её справа.
              </CardDescription>
            </div>
            {selectedScenario && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={selectedScenario.isCustomized ? "default" : "secondary"}>
                  {selectedScenario.isCustomized
                    ? `Настроен · версия ${selectedScenario.version}`
                    : "Стандартный сценарий"}
                </Badge>
                <Badge variant="outline">{currentPermissionCount} доступов у роли</Badge>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1 space-y-2">
              <Label htmlFor="onboarding-role">Для какой роли настраиваем</Label>
              <Select
                value={selectedRoleId}
                onValueChange={requestRoleChange}
                disabled={saveMutation.isPending}
              >
                <SelectTrigger id="onboarding-role" data-testid="onboarding-role-select">
                  <SelectValue placeholder="Выберите роль" />
                </SelectTrigger>
                <SelectContent>
                  {scenarios.map((scenario) => (
                    <SelectItem key={scenario.roleId} value={scenario.roleId}>
                      {scenario.roleName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={!selectedScenario?.isCustomized || resetMutation.isPending}
              onClick={() => setShowResetConfirm(true)}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Вернуть стандартный сценарий
            </Button>
          </div>

          {recoveryDraft?.roleId === selectedRoleId && editorRoleId === selectedRoleId && (
            <div role="status" className="space-y-3 rounded-md border border-primary/30 bg-primary/[0.04] p-3 text-sm">
              <div>
                <p className="font-medium">Найден локальный черновик для роли «{selectedScenario?.roleName}»</p>
                <p className="mt-1 text-muted-foreground">
                  Изменения сохранены только в этом браузере и не видны пользователям. Обновлено{" "}
                  {new Date(recoveryDraft.updatedAt).toLocaleString("ru-RU")}.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={continueRecoveredDraft}>
                  Продолжить черновик
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={discardRecoveredDraft}>
                  Отбросить
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={replaceRecoveredDraft}
                  disabled={!isDirty}
                >
                  Заменить текущими правками
                </Button>
              </div>
              {!isDirty && (
                <p className="text-xs text-muted-foreground">
                  Чтобы заменить найденный черновик, сначала внесите новые изменения в сценарий.
                </p>
              )}
            </div>
          )}

          {isDirty && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              <span>Есть несохранённые изменения. Они не появятся у пользователей, пока вы не сохраните сценарий.</span>
              <Button type="button" variant="ghost" size="sm" onClick={discardDraft}>
                Отменить изменения
              </Button>
            </div>
          )}

          {selectedScenario && (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
              <div className="min-w-0 space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="scenario-title">Название обучения</Label>
                    <Input
                      id="scenario-title"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="scenario-intro">Вступление перед первым шагом</Label>
                    <Textarea
                      id="scenario-intro"
                      value={intro}
                      onChange={(event) => setIntro(event.target.value)}
                      maxLength={1000}
                      rows={2}
                    />
                  </div>
                </div>

                <section className="space-y-3" aria-labelledby="onboarding-steps-heading">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 id="onboarding-steps-heading" className="font-semibold">Шаги обучения</h2>
                      <p className="text-sm text-muted-foreground">
                        Перемещайте шаги стрелками. Все цели выбираются из списка поддерживаемых разделов.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={openAddStep}
                      disabled={steps.length >= 40 || !catalog?.targets.length}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      Добавить шаг
                    </Button>
                  </div>

                  {steps.length ? (
                    <div className="space-y-3">
                      {steps.map((step, index) => (
                        <OnboardingStepCard
                          key={step.id}
                          step={step}
                          index={index}
                          count={steps.length}
                          catalog={catalog}
                          rolePermissions={selectedScenario.rolePermissions}
                          isSuperuser={isSuperuser}
                          onChange={(update) => updateStep(index, update)}
                          onMove={(offset) => moveStep(index, offset)}
                          onRemove={() => setSteps((current) => current.filter((_, stepIndex) => stepIndex !== index))}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed p-8 text-center">
                      <p className="font-medium">В сценарии пока нет шагов</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Добавьте первую цель, чтобы пользователи этой роли увидели маршрут обучения.
                      </p>
                      <Button type="button" variant="outline" className="mt-4" onClick={openAddStep}>
                        <Plus className="mr-2 h-4 w-4" />
                        Добавить первый шаг
                      </Button>
                    </div>
                  )}
                  {steps.length >= 40 && (
                    <p className="text-xs text-muted-foreground">Достигнут лимит: не более 40 шагов в одном сценарии.</p>
                  )}
                  {hasDuplicateIds && (
                    <p role="alert" className="text-sm text-destructive">В сценарии повторяются идентификаторы шагов. Удалите повторяющийся шаг.</p>
                  )}
                  {hasInvalidIds && (
                    <p role="alert" className="text-sm text-destructive">Один из идентификаторов сохранённого шага повреждён. Пересоздайте этот шаг.</p>
                  )}
                </section>
              </div>

              <OnboardingPreview
                roleName={selectedScenario.roleName}
                rolePermissions={selectedScenario.rolePermissions}
                title={title}
                intro={intro}
                steps={steps}
                catalog={catalog}
              />
            </div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="max-w-2xl text-xs text-muted-foreground">
              Изменение сценария или прав роли запускает обучение по новой версии. Прогресс прежних версий сохраняется.
            </p>
            <Button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={!canSave}
              data-testid="button-save-onboarding"
            >
              {saveMutation.isPending
                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                : <Save className="mr-2 h-4 w-4" />}
              Сохранить сценарий
            </Button>
          </footer>
        </CardContent>
      </Card>

      <Dialog open={showAddStep} onOpenChange={setShowAddStep}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Добавить шаг</DialogTitle>
            <DialogDescription>
              Выберите место в приложении. Текст и права можно будет настроить после добавления.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-onboarding-target">Цель шага</Label>
            <Select value={newStepTarget} onValueChange={setNewStepTarget}>
              <SelectTrigger id="new-onboarding-target" data-testid="select-new-onboarding-target">
                <SelectValue placeholder="Выберите цель" />
              </SelectTrigger>
              <SelectContent>
                {catalog?.targets.map((target) => (
                  <SelectItem key={target.target} value={target.target}>
                    {target.section} · {target.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowAddStep(false)}>Отмена</Button>
            <Button
              type="button"
              onClick={addSelectedStep}
              disabled={!newStepTarget}
              data-testid="button-confirm-add-onboarding-step"
            >
              Добавить шаг
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={pendingRoleId !== null} onOpenChange={(open) => { if (!open) setPendingRoleId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Перейти к другой роли?</AlertDialogTitle>
            <AlertDialogDescription>
              {recoveryDraft?.roleId === selectedRoleId
                ? "Текущие правки заменят найденный черновик этой роли. Новые изменения останутся только в браузере и не будут опубликованы. Продолжить?"
                : "Текущие изменения останутся локальным черновиком этой роли и не будут опубликованы. Продолжить переход?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Остаться здесь</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRoleChange}>Перейти к другой роли</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showResetConfirm} onOpenChange={setShowResetConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Вернуть стандартный сценарий?</AlertDialogTitle>
            <AlertDialogDescription>
              Настроенный сценарий этой роли будет удалён, а вместо него появится встроенный вариант. Прогресс пользователей останется в базе, но они начнут проходить новую версию.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => resetMutation.mutate()} disabled={resetMutation.isPending}>
              Вернуть стандартный вариант
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ErrorModalComponent />
    </div>
  );
}
