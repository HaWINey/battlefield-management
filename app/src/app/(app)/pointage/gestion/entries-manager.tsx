"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, X, Pencil, Trash2, AlertTriangle, ImageIcon, Plus, Clock } from "lucide-react";
import { updateEntry, deleteEntry, approveEntry, createEntry } from "@/lib/actions/timeclock";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import { EtatVide } from "@/components/ui/etat-vide";
import { COLONNES_POINTAGE, valeursPointage } from "./pointage-colonnes";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export interface ManagedEntry {
  id: string;
  employeeId: string;
  employeeNom: string;
  projectId: string | null;
  projectName: string | null;
  clockIn: string;
  clockOut: string | null;
  heures: number | null;
  approved: boolean;
  withinGeofence: boolean | null;
  clockInPhoto: string | null;
  clockOutPhoto: string | null;
  note: string | null;
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}

export function EntriesManager({
  entries,
  projects,
  employees,
}: {
  entries: ManagedEntry[];
  projects: { id: string; name: string }[];
  employees: { id: string; nom: string }[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<ManagedEntry | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, msg?: string) {
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        if (msg) toast.success(msg);
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  const lignes: LigneTableau[] = entries.map((e) => {
    const v = valeursPointage(e);
    return {
      id: e.id,
      cellules: {
        employe: {
          v: v.employe,
          aff: (
            <span className="font-medium">
              <Link href={`/equipe/employes/${e.employeeId}`} className="hover:underline">{e.employeeNom}</Link>
              {e.withinGeofence === false && (
                <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-warning" aria-label="Pointé hors du chantier" />
              )}
            </span>
          ),
        },
        chantier: v.chantier,
        date: v.date,
        plage: {
          v: v.plage,
          aff: (
            <span className="whitespace-nowrap text-sm">
              {v.plage}
              {(e.clockInPhoto || e.clockOutPhoto) && (
                <span className="ml-2 inline-flex gap-1">
                  {e.clockInPhoto && (
                    <a href={`/api/timeclock/photo/${e.clockInPhoto}`} target="_blank" rel="noreferrer" aria-label="Photo d'entrée">
                      <ImageIcon className="inline h-4 w-4 text-muted-foreground" />
                    </a>
                  )}
                  {e.clockOutPhoto && (
                    <a href={`/api/timeclock/photo/${e.clockOutPhoto}`} target="_blank" rel="noreferrer" aria-label="Photo de sortie">
                      <ImageIcon className="inline h-4 w-4 text-muted-foreground" />
                    </a>
                  )}
                </span>
              )}
            </span>
          ),
        },
        heures: v.heures,
        statut: { v: v.statut, aff: e.approved ? <Badge variant="success">Approuvé</Badge> : <Badge variant="muted">À approuver</Badge> },
        actions: {
          v: null,
          aff: (
            <span className="flex justify-end gap-1">
              <Button
                variant={e.approved ? "outline" : "default"}
                size="icon"
                title={e.approved ? "Retirer l'approbation" : "Approuver"}
                aria-label={`${e.approved ? "Retirer l'approbation" : "Approuver"} : ${e.employeeNom}`}
                onClick={() => run(() => approveEntry(e.id, !e.approved), e.approved ? "Retiré" : "Approuvé")}
              >
                {e.approved ? <X className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Corriger l'entrée de ${e.employeeNom}`} onClick={() => setEditing(e)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Supprimer l'entrée de ${e.employeeNom}`} onClick={() => run(() => deleteEntry(e.id), "Supprimé")}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </span>
          ),
        },
      },
    };
  });

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={() => setAddOpen(true)}>
          <Plus className="h-4 w-4" /> Nouvelle entrée manuelle
        </Button>
      </div>
      <TableauDonnees
        data-tableau="pointage"
        colonnes={COLONNES_POINTAGE}
        lignes={lignes}
        recherche="Rechercher (employé, chantier…)"
        triInitial={{ cle: "date", sens: "desc" }}
        vide={<EtatVide icone={<Clock />} titre="Aucune entrée terminée sur la période" />}
      />

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Corriger l&apos;entrée — {editing?.employeeNom}</DialogTitle>
          </DialogHeader>
          {editing && (
            <EditForm
              entry={editing}
              projects={projects}
              onDone={() => { setEditing(null); router.refresh(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouvelle entrée manuelle</DialogTitle>
          </DialogHeader>
          <AddForm
            employees={employees}
            projects={projects}
            onDone={() => { setAddOpen(false); router.refresh(); }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function AddForm({
  employees,
  projects,
  onDone,
}: {
  employees: { id: string; nom: string }[];
  projects: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const todayLocal = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [resourceId, setResourceId] = useState(employees[0]?.id ?? "");
  const [clockIn, setClockIn]   = useState(todayLocal.slice(0, 11) + "07:00");
  const [clockOut, setClockOut] = useState(todayLocal.slice(0, 11) + "15:30");
  const [projectId, setProjectId] = useState("");
  const [note, setNote] = useState("");
  const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await createEntry({
        resourceId,
        clockIn:  new Date(clockIn).toISOString(),
        clockOut: new Date(clockOut).toISOString(),
        projectId: projectId || null,
        note: note || null,
      });
      if (res.ok) { toast.success("Entrée créée"); onDone(); }
      else setError(res.error ?? "Erreur");
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Employé</Label>
        <select value={resourceId} onChange={(e) => setResourceId(e.target.value)} className={selectCls}>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.nom}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Entrée</Label>
          <Input type="datetime-local" value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Sortie</Label>
          <Input type="datetime-local" value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <Label>Chantier</Label>
        <ListeCherchable value={projectId} onChange={setProjectId} vide="— Aucun —" options={projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
      </div>
      <div className="space-y-2">
        <Label>Note</Label>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Raison de la correction…" />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button onClick={save} disabled={pending}>
          {pending ? "Enregistrement…" : "Créer l'entrée"}
        </Button>
      </DialogFooter>
    </div>
  );
}

function EditForm({
  entry,
  projects,
  onDone,
}: {
  entry: ManagedEntry;
  projects: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clockIn, setClockIn] = useState(toLocalInput(entry.clockIn));
  const [clockOut, setClockOut] = useState(entry.clockOut ? toLocalInput(entry.clockOut) : "");
  const [projectId, setProjectId] = useState(entry.projectId ?? "");
  const [note, setNote] = useState(entry.note ?? "");

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await updateEntry(entry.id, {
        clockIn: new Date(clockIn).toISOString(),
        clockOut: new Date(clockOut).toISOString(),
        projectId: projectId || null,
        note: note || null,
      });
      if (res.ok) {
        toast.success("Entrée corrigée");
        onDone();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Entrée</Label>
          <Input type="datetime-local" value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Sortie</Label>
          <Input type="datetime-local" value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <Label>Chantier</Label>
        <ListeCherchable value={projectId} onChange={setProjectId} vide="— Aucun —" options={projects.map((p) => ({ valeur: p.id, libelle: p.name }))} />
      </div>
      <div className="space-y-2">
        <Label>Note</Label>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button onClick={save} disabled={pending}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </DialogFooter>
    </div>
  );
}
