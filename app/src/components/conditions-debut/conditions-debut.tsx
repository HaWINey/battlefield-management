"use client";

/**
 * L9-10 (vague 22) — carte « Avant de commencer » de la fiche projet : Info-Excavation, permis, sols contaminés, autre.
 * Avertit seulement (rien n'est bloqué). Aucun appel à Info-Excavation : on note le n°, la validité et une pièce jointe
 * (document déjà téléversé dans le projet).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardCheck, Loader2, Paperclip, Plus } from "lucide-react";
import {
  LIBELLE_NUMERO, LIBELLE_STATUT_CONDITION, LIBELLE_TYPE_CONDITION, STATUTS_CONDITION, TYPES_CONDITION, nomCondition,
  type EntreeCondition, type LigneConditionResumee, type ResumeConditions, type TypeCondition,
} from "@/lib/projects/conditions-debut";
import type { ConditionLue } from "@/lib/projects/conditions-debut-serveur";
import { ajouterConditionDebut, ajouterConditionsHabituelles, modifierConditionDebut } from "@/lib/projects/conditions-debut-actions";
import { confirmer } from "@/components/ui/confirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const COULEUR = {
  ok: "bg-muted/40",
  attention: "border-warning-bord bg-warning-doux text-warning",
  alerte: "border-destructive-bord bg-destructive-doux text-destructive",
} as const;

const choix = "h-9 rounded-md border bg-background px-2 text-sm";

interface Props {
  projectId: string;
  conditions: ConditionLue[];
  resume: ResumeConditions;
  suggerees: TypeCondition[];
  documents: { id: string; nom: string }[];
  peutModifier: boolean;
}

export function ConditionsDebut({ projectId, conditions, resume, suggerees, documents, peutModifier }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [type, setType] = useState<TypeCondition>("INFO_EXCAVATION");
  const [libelle, setLibelle] = useState("");

  const lancer = (fn: () => Promise<{ ok: boolean; error?: string }>, apres?: () => void) =>
    demarrer(async () => {
      const r = await fn();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      apres?.();
      router.refresh();
    });

  if (!conditions.length && !peutModifier) return null;
  const ligneDe = (i: number): LigneConditionResumee | undefined => resume.lignes.find((l) => l.index === i);
  return (
    <div className="mb-6 rounded-lg border bg-card p-4" data-conditions-debut>
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
        <ClipboardCheck className="h-4 w-4" /> Avant de commencer
        {resume.niveau === "alerte" && <span className="rounded-full bg-destructive-doux px-2 py-0.5 text-xs text-destructive">à régler</span>}
        {resume.niveau === "attention" && <span className="rounded-full bg-warning-doux px-2 py-0.5 text-xs text-warning">à surveiller</span>}
        <span className="text-xs font-normal text-muted-foreground">Info-Excavation, permis, sols contaminés : un rappel, rien n&apos;est bloqué</span>
      </p>

      {conditions.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {conditions.map((c, i) => {
            const l = ligneDe(i);
            return (
              <li key={c.id} className={cn("rounded-md border px-2.5 py-1.5 text-sm", COULEUR[l?.niveau ?? "ok"])}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">{l?.texte ?? nomCondition(c)}</span>
                  {c.documentId && (
                    <a href={`/api/files/${c.documentId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline">
                      <Paperclip className="h-3.5 w-3.5" /> {c.documentNom ?? "pièce jointe"}
                    </a>
                  )}
                  {peutModifier && (
                    <button type="button" className="text-xs underline-offset-2 hover:underline" onClick={() => setOuverte(ouverte === c.id ? null : c.id)}>
                      {ouverte === c.id ? "Fermer" : "Modifier"}
                    </button>
                  )}
                </div>
                {peutModifier && ouverte === c.id && (
                  <FormulaireCondition
                    c={c}
                    documents={documents}
                    enCours={enCours}
                    enregistrer={(e) => lancer(() => modifierConditionDebut(c.id, e), () => setOuverte(null))}
                    retirer={async () => {
                      if (await confirmer(`Retirer la condition « ${nomCondition(c)} » ?`)) lancer(() => modifierConditionDebut(c.id, { retirer: true }), () => setOuverte(null));
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {peutModifier && (
        <div className="flex flex-wrap items-center gap-2">
          {suggerees.length > 0 && (
            <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => lancer(() => ajouterConditionsHabituelles(projectId))}>
              <Plus className="h-4 w-4" /> Ajouter : {suggerees.map((t) => LIBELLE_TYPE_CONDITION[t]).join(", ")}
            </Button>
          )}
          <select className={choix} value={type} onChange={(e) => setType(e.target.value as TypeCondition)} aria-label="Type de condition">
            {TYPES_CONDITION.map((t) => <option key={t} value={t}>{LIBELLE_TYPE_CONDITION[t]}</option>)}
          </select>
          {type === "AUTRE" && <Input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={120} placeholder="Nom de la condition" className="w-56" />}
          <Button type="button" size="sm" disabled={enCours || (type === "AUTRE" && !libelle.trim())} onClick={() => lancer(() => ajouterConditionDebut(projectId, { type, libelle: type === "AUTRE" ? libelle : null }), () => setLibelle(""))}>
            {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ajouter
          </Button>
        </div>
      )}
    </div>
  );
}

function FormulaireCondition({ c, documents, enCours, enregistrer, retirer }: {
  c: ConditionLue;
  documents: { id: string; nom: string }[];
  enCours: boolean;
  enregistrer: (e: EntreeCondition) => void;
  retirer: () => void;
}) {
  const [e, setE] = useState<EntreeCondition>({
    statut: c.statut, numero: c.numero ?? "", obtenueLe: c.obtenueLe ?? "", valideJusquau: c.valideJusquau ?? "",
    organisme: c.organisme ?? "", note: c.note ?? "", documentId: c.documentId ?? "", libelle: c.libelle ?? "",
  });
  const champ = (k: keyof EntreeCondition) => ({ value: (e[k] as string) ?? "", onChange: (ev: { target: { value: string } }) => setE({ ...e, [k]: ev.target.value }) });
  return (
    <form className="mt-2 grid gap-2 text-foreground sm:grid-cols-2 lg:grid-cols-3" onSubmit={(ev) => { ev.preventDefault(); enregistrer(e); }}>
      {c.type === "AUTRE" && <label className="grid gap-1 text-xs">Nom<Input {...champ("libelle")} maxLength={120} /></label>}
      <label className="grid gap-1 text-xs">Statut
        <select className={choix} {...champ("statut")}>
          {STATUTS_CONDITION.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_CONDITION[s]}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs">{LIBELLE_NUMERO[c.type]}<Input {...champ("numero")} maxLength={80} /></label>
      <label className="grid gap-1 text-xs">Obtenue le<Input type="date" {...champ("obtenueLe")} /></label>
      <label className="grid gap-1 text-xs">Valide jusqu&apos;au<Input type="date" {...champ("valideJusquau")} /></label>
      <label className="grid gap-1 text-xs">{c.type === "PERMIS" ? "Municipalité" : "Organisme"}<Input {...champ("organisme")} maxLength={120} /></label>
      <label className="grid gap-1 text-xs">Pièce jointe (document du projet)
        <select className={choix} {...champ("documentId")}>
          <option value="">Aucune</option>
          {documents.map((d) => <option key={d.id} value={d.id}>{d.nom}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs sm:col-span-2 lg:col-span-3">Note<Input {...champ("note")} maxLength={300} /></label>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
        <Button type="submit" size="sm" disabled={enCours}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer</Button>
        <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={retirer}>Retirer</Button>
      </div>
    </form>
  );
}
