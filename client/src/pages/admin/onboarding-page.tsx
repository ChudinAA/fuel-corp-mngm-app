import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BookOpenCheck, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

interface ScenarioStep {
  id: string;
  target: string;
  title: string;
  description: string;
  requiredPermission?: string;
  requiredPermissions?: string[];
}

interface RoleScenario {
  roleId: string;
  roleName: string;
  version: number;
  title: string;
  intro: string;
  steps: ScenarioStep[];
  isCustomized: boolean;
}

const QUERY_KEY = ["/api/admin/onboarding/scenarios"];
const TARGET_HINT = '[data-tour="group-operations"]';

export default function OnboardingAdminPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [steps, setSteps] = useState<ScenarioStep[]>([]);

  const scenariosQuery = useQuery<RoleScenario[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const response = await fetch("/api/admin/onboarding/scenarios", { credentials: "include" });
      if (!response.ok) throw new Error("Не удалось загрузить сценарии");
      return response.json();
    },
  });
  const selectedScenario = useMemo(
    () => scenariosQuery.data?.find((item) => item.roleId === selectedRoleId),
    [scenariosQuery.data, selectedRoleId],
  );

  useEffect(() => {
    if (!selectedRoleId && scenariosQuery.data?.length) {
      setSelectedRoleId(scenariosQuery.data[0].roleId);
    }
  }, [selectedRoleId, scenariosQuery.data]);

  useEffect(() => {
    if (!selectedScenario) return;
    setTitle(selectedScenario.title);
    setIntro(selectedScenario.intro);
    setSteps(selectedScenario.steps.map((step) => ({ ...step })));
  }, [selectedScenario]);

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
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast({ title: "Сценарий сохранён", description: "Для пользователей этой роли обучение запустится с новой версией." });
    },
    onError: (error: Error) => showError(error.message),
  });

  const resetMutation = useMutation({
    mutationFn: async () => apiRequest("DELETE", `/api/admin/onboarding/scenarios/${selectedRoleId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast({ title: "Восстановлен стандартный сценарий" });
    },
    onError: (error: Error) => showError(error.message),
  });

  const updateStep = (index: number, update: Partial<ScenarioStep>) => {
    setSteps((current) => current.map((step, stepIndex) =>
      stepIndex === index ? { ...step, ...update } : step,
    ));
  };

  const moveStep = (index: number, offset: -1 | 1) => {
    setSteps((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const addStep = () => {
    const id = `custom-step-${Date.now().toString(36)}`;
    setSteps((current) => [...current, {
      id,
      target: TARGET_HINT,
      title: "Новый шаг",
      description: "Объясните, что пользователь может сделать в этом месте.",
    }]);
  };

  if (scenariosQuery.isLoading) {
    return <div className="flex min-h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  if (scenariosQuery.error) {
    return <Card><CardContent className="pt-6 text-destructive">Не удалось загрузить сценарии обучения.</CardContent></Card>;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold"><BookOpenCheck className="h-6 w-6" />Обучение по ролям</h1>
        <p className="mt-1 text-sm text-muted-foreground">Редактируйте тексты, шаги и доступные точки меню отдельно для каждой роли.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Сценарий роли</CardTitle>
          <CardDescription>Изменение прав автоматически меняет ключ прогресса: пользователь увидит обучение заново, а недоступные шаги будут скрыты.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1 space-y-2">
              <Label>Роль</Label>
              <Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
                <SelectTrigger><SelectValue placeholder="Выберите роль" /></SelectTrigger>
                <SelectContent>
                  {scenariosQuery.data?.map((scenario) => (
                    <SelectItem key={scenario.roleId} value={scenario.roleId}>{scenario.roleName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedScenario && (
              <Badge variant={selectedScenario.isCustomized ? "default" : "secondary"}>
                {selectedScenario.isCustomized ? `Настроен · версия ${selectedScenario.version}` : "Стандартный сценарий"}
              </Badge>
            )}
            <Button variant="outline" disabled={!selectedScenario?.isCustomized || resetMutation.isPending} onClick={() => resetMutation.mutate()}>
              <RotateCcw className="mr-2 h-4 w-4" />Сбросить
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="scenario-title">Название</Label><Input id="scenario-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} /></div>
            <div className="space-y-2"><Label htmlFor="scenario-intro">Вступление</Label><Textarea id="scenario-intro" value={intro} onChange={(event) => setIntro(event.target.value)} maxLength={1000} rows={2} /></div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div><h2 className="font-medium">Шаги</h2><p className="text-xs text-muted-foreground">Цель задаётся стабильным селектором data-tour; например {TARGET_HINT}.</p></div>
              <Button type="button" variant="outline" onClick={addStep} disabled={steps.length >= 40}><Plus className="mr-2 h-4 w-4" />Добавить шаг</Button>
            </div>
            {steps.map((step, index) => (
              <Card key={step.id}>
                <CardContent className="grid gap-3 p-4 md:grid-cols-2">
                  <div className="space-y-2"><Label>Короткий ID</Label><Input value={step.id} onChange={(event) => updateStep(index, { id: event.target.value })} /></div>
                  <div className="space-y-2"><Label>Цель в интерфейсе</Label><Input value={step.target} onChange={(event) => updateStep(index, { target: event.target.value })} placeholder={TARGET_HINT} /></div>
                  <div className="space-y-2"><Label>Заголовок</Label><Input value={step.title} onChange={(event) => updateStep(index, { title: event.target.value })} maxLength={120} /></div>
                  <div className="space-y-2"><Label>Права для показа (любое из списка)</Label><Input value={(step.requiredPermissions ?? (step.requiredPermission ? [step.requiredPermission] : [])).join(", ")} onChange={(event) => updateStep(index, { requiredPermission: undefined, requiredPermissions: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="reports.view, opt.view" /></div>
                  <div className="space-y-2 md:col-span-2"><Label>Пояснение</Label><Textarea value={step.description} onChange={(event) => updateStep(index, { description: event.target.value })} maxLength={1000} rows={2} /></div>
                  <div className="flex justify-end gap-1 md:col-span-2">
                    <Button type="button" variant="ghost" size="icon" aria-label="Переместить шаг выше" disabled={index === 0} onClick={() => moveStep(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Переместить шаг ниже" disabled={index === steps.length - 1} onClick={() => moveStep(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
                    <Button type="button" variant="ghost" size="sm" aria-label={`Удалить шаг ${step.title}`} onClick={() => setSteps((current) => current.filter((_, stepIndex) => stepIndex !== index))}><Trash2 className="mr-2 h-4 w-4" />Удалить шаг</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
            {!steps.length && <p className="rounded border border-dashed p-5 text-center text-sm text-muted-foreground">Добавьте хотя бы один шаг.</p>}
          </div>

          <div className="flex justify-end border-t pt-4">
            <Button onClick={() => saveMutation.mutate()} disabled={!selectedRoleId || !title.trim() || !intro.trim() || !steps.length || saveMutation.isPending}>
              {saveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Сохранить сценарий
            </Button>
          </div>
        </CardContent>
      </Card>
      <ErrorModalComponent />
    </div>
  );
}
