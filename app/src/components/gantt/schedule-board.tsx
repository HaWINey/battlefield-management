"use client";

import { useMemo, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, X, AlertTriangle, Pencil, Trash2, Link2 } from "lucide-react";
import type { DependencyType, ResourceType } from "@prisma/client";
import { dependencyTypeLabel, resourceTypeLabel } from "@/lib/labels";
import { formatDateShort, toDateInputValue } from "@/lib/utils";
import type { GanttAFaire, GanttTaskData } from "./gantt-chart";
import {
  createTask,
  updateTask,
  deleteTask,
  addDependency,
  removeDependency,
  assignResource,
  unassignResource,
} from "@/lib/actions/schedule";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const GanttChart = dynamic(
  () => import("./gantt-chart").then((m) => m.GanttChart),
  {
    ssr: false,
    loading: () => <div className="h-64 animate-pulse rounded-xl border bg-muted/40" aria-label="Chargement du Gantt…" />,
  },
);

export interface BoardDep {
  id: string;
  predecessorId: string;
  predecessorNom: string;
  type: DependencyType;
  lagJours: number;
}
export interface BoardAssignment {
  id: string;
  resourceNom: string;
  resourceType: ResourceType;
}
export interface BoardTask {
  id: string;
  nom: string;
  dateDebut: string;
  dateFin: string;
  dureeJours: number;
  progression: number;
  isMilestone: boolean;
  couleur: string | null;
  assignedToUserName: string | null;
  incomingDeps: BoardDep[];
  assignments: BoardAssignment[];
}
export interface Overload {
  resourceNom: string;
  taskA: string;
  taskB: string;
}

interface Props {
  /** Tâches à faire du projet qui ont une échéance (affichées sous les barres du Gantt). */
  aFaire?: GanttAFaire[];
  projectId: string;
  tasks: BoardTask[];
  criticalIds: string[];
  resources: { id: string; nom: string; type: ResourceType }[];
  overloads: Overload[];
}

const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function ScheduleBoard({ projectId, tasks, criticalIds, resources, overloads, aFaire }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // Mémoïsé : le Gantt garde ses retouches optimistes tant que les données du serveur ne changent pas.
  const ganttTasks = useMemo<GanttTaskData[]>(
    () =>
      tasks.map((t) => ({
        id: t.id,
        nom: t.nom,
        start: t.dateDebut,
        end: t.dateFin,
        progression: t.progression,
        isMilestone: t.isMilestone,
        couleur: t.couleur,
        dependencies: t.incomingDeps.map((d) => d.predecessorId),
        assigne: t.assignedToUserName,
      })),
    [tasks],
  );
  // Tâche ouverte depuis le Gantt (clic sur une barre ou Entrée) : même boîte d'édition que le crayon de la liste.
  const [editionId, setEditionId] = useState<string | null>(null);
  const enEdition = editionId ? tasks.find((t) => t.id === editionId) : undefined;
  const nbCritiques = tasks.filter((t) => criticalIds.includes(t.id)).length;
  const nbJalons = tasks.filter((t) => t.isMilestone).length;

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, okMsg?: string) {
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        if (okMsg) toast.success(okMsg);
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Échéancier</h3>
          {tasks.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tasks.length} tâche{tasks.length > 1 ? "s" : ""}
              {nbJalons > 0 && ` · ${nbJalons} jalon${nbJalons > 1 ? "s" : ""}`}
              {nbCritiques > 0 && ` · ${nbCritiques} sur le chemin critique`}
              {" · glisse une barre pour la déplacer, tire un bord pour changer sa durée, clique pour la modifier"}
            </p>
          )}
        </div>
        <TaskDialog projectId={projectId} />
      </div>

      {overloads.length > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950">
          <p className="mb-1 flex items-center gap-2 font-medium text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4" /> Conflits de ressources
          </p>
          <ul className="list-disc pl-6 text-amber-700 dark:text-amber-300">
            {overloads.map((o, i) => (
              <li key={i}>
                <strong>{o.resourceNom}</strong> est affectée à « {o.taskA} » et « {o.taskB} »
                en même temps.
              </li>
            ))}
          </ul>
        </div>
      )}

      <GanttChart
        tasks={ganttTasks}
        criticalIds={criticalIds}
        aFaire={aFaire}
        onEdit={setEditionId}
        actionVide={<TaskDialog projectId={projectId} />}
      />
      {enEdition && (
        <TaskDialog
          key={enEdition.id}
          projectId={projectId}
          task={enEdition}
          open
          onOpenChange={(o) => {
            if (!o) setEditionId(null);
          }}
          sansDeclencheur
        />
      )}

      <div className="space-y-2">
        {tasks.map((t) => (
          <div key={t.id} className="rounded-md border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium">
                  {t.nom}
                  {t.isMilestone && <Badge variant="secondary" className="ml-2">Jalon</Badge>}
                  {criticalIds.includes(t.id) && (
                    <Badge variant="destructive" className="ml-2">Critique</Badge>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateShort(t.dateDebut)} → {formatDateShort(t.dateFin)} ·{" "}
                  {t.dureeJours} j · {t.progression}%
                  {t.assignedToUserName ? ` · ${t.assignedToUserName}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <TaskDialog projectId={projectId} task={t} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Supprimer la tâche ${t.nom}`}
                  onClick={async () => {
                    // L2B-12 : plus de suppression au premier clic.
                    if (!(await confirmer({ titre: "Supprimer la tâche ?", message: `« ${t.nom} » sera retirée de l'échéancier (ses liens et affectations aussi).`, action: "Supprimer", destructif: true }))) return;
                    run(() => deleteTask(t.id), "Tâche supprimée");
                  }}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>

            {/* Ressources affectées */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {t.assignments.map((a) => (
                <Badge key={a.id} variant="outline" className="gap-1">
                  {a.resourceNom}
                  <button onClick={() => run(() => unassignResource(a.id))}>
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              <select
                className={selectCls}
                value=""
                onChange={(e) => {
                  if (e.target.value) run(() => assignResource(t.id, e.target.value), "Ressource affectée");
                }}
              >
                <option value="">+ Ressource…</option>
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nom} ({resourceTypeLabel[r.type]})
                  </option>
                ))}
              </select>
            </div>

            {/* Dépendances */}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {t.incomingDeps.map((d) => (
                <Badge key={d.id} variant="muted" className="gap-1">
                  <Link2 className="h-3 w-3" />
                  {d.predecessorNom} ({dependencyTypeLabel[d.type]})
                  <button onClick={() => run(() => removeDependency(d.id))}>
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              <DependencyControl currentId={t.id} tasks={tasks} onAdd={run} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DependencyControl({
  currentId,
  tasks,
  onAdd,
}: {
  currentId: string;
  tasks: BoardTask[];
  onAdd: (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg?: string) => void;
}) {
  const [pred, setPred] = useState("");
  const [type, setType] = useState<DependencyType>("FS");
  const others = tasks.filter((t) => t.id !== currentId);
  if (others.length === 0) return null;

  return (
    <div className="flex items-center gap-1">
      <select className={selectCls} value={pred} onChange={(e) => setPred(e.target.value)}>
        <option value="">+ Dépend de…</option>
        {others.map((t) => (
          <option key={t.id} value={t.id}>
            {t.nom}
          </option>
        ))}
      </select>
      {pred && (
        <>
          <select
            className={selectCls}
            value={type}
            onChange={(e) => setType(e.target.value as DependencyType)}
          >
            {(["FS", "SS", "FF", "SF"] as DependencyType[]).map((tp) => (
              <option key={tp} value={tp}>
                {tp}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            onClick={() => {
              onAdd(() => addDependency(pred, currentId, type), "Dépendance ajoutée");
              setPred("");
            }}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </>
      )}
    </div>
  );
}

function TaskDialog({
  projectId,
  task,
  open: ouvertControle,
  onOpenChange,
  sansDeclencheur = false,
}: {
  projectId: string;
  task?: BoardTask;
  /** Ouverture pilotée par le parent (édition ouverte depuis le Gantt). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  sansDeclencheur?: boolean;
}) {
  const [ouvertLocal, setOuvertLocal] = useState(false);
  const open = ouvertControle ?? ouvertLocal;
  const setOpen = (o: boolean) => {
    setOuvertLocal(o);
    onOpenChange?.(o);
  };
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!task;

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = editing ? await updateTask(task!.id, formData) : await createTask(formData);
      if (res.ok) {
        toast.success(editing ? "Tâche mise à jour" : "Tâche créée");
        setOpen(false);
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!sansDeclencheur && (
        <DialogTrigger asChild>
          {editing ? (
            <Button variant="ghost" size="icon" aria-label={`Modifier « ${task?.nom ?? ""} »`}>
              <Pencil className="h-4 w-4" />
            </Button>
          ) : (
            <Button size="sm">
              <Plus className="h-4 w-4" /> Ajouter une tâche
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier la tâche" : "Nouvelle tâche"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <input type="hidden" name="projectId" value={projectId} />
          <div className="space-y-2">
            <Label htmlFor="nom">Nom *</Label>
            <Input id="nom" name="nom" defaultValue={task?.nom ?? ""} required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="dateDebut">Début *</Label>
              <Input
                id="dateDebut"
                name="dateDebut"
                type="date"
                defaultValue={toDateInputValue(task?.dateDebut) || toDateInputValue(new Date())}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dureeJours">Durée (jours ouvrables)</Label>
              <Input
                id="dureeJours"
                name="dureeJours"
                type="number"
                min={1}
                defaultValue={task?.dureeJours || 1}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="isMilestone"
              name="isMilestone"
              type="checkbox"
              defaultChecked={task?.isMilestone ?? false}
              className="h-4 w-4"
            />
            <Label htmlFor="isMilestone">Jalon (date unique)</Label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="couleur">Couleur (corps de métier)</Label>
            <input
              id="couleur"
              name="couleur"
              type="color"
              defaultValue={task?.couleur ?? "#db2777"}
              className="h-9 w-16 rounded border"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
