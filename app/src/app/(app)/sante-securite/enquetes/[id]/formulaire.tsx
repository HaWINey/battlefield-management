"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Correctif } from "@/lib/sst/regles";
import { sstEnqueteModifier } from "../../actions";

interface LigneCorrectif {
  id: string | null;
  description: string;
  responsableId: string;
  echeance: string;
  faitLe: string;
}

const versLigne = (c: Correctif): LigneCorrectif => ({ id: c.id, description: c.description, responsableId: c.responsableId ?? "", echeance: c.echeance ?? "", faitLe: c.faitLe ?? "" });
const vide = (): LigneCorrectif => ({ id: null, description: "", responsableId: "", echeance: "", faitLe: "" });

/** Faits, causes et correctifs d'une enquête. Signée : faits et causes en lecture, correctifs encore modifiables (fait le, nouveaux). */
export function FormulaireEnquete(props: {
  id: string;
  signee: boolean;
  faits: string;
  causesTache: string;
  causesOrganisation: string;
  correctifs: Correctif[];
  membres: { id: string; nom: string }[];
}) {
  const router = useRouter();
  const [faits, setFaits] = useState(props.faits);
  const [causesTache, setCausesTache] = useState(props.causesTache);
  const [causesOrganisation, setCausesOrganisation] = useState(props.causesOrganisation);
  const [lignes, setLignes] = useState<LigneCorrectif[]>([...props.correctifs.map(versLigne), vide()]);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, demarrer] = useTransition();
  const majLigne = (i: number, champ: keyof LigneCorrectif, v: string) => setLignes((ls) => ls.map((l, j) => (j === i ? { ...l, [champ]: v } : l)));

  function enregistrer() {
    setMessage(null);
    const correctifs = lignes
      .filter((l) => l.id || l.description.trim())
      .map((l) => ({ id: l.id, description: l.description, responsableId: l.responsableId || null, echeance: l.echeance || null, faitLe: l.faitLe || null }));
    demarrer(async () => {
      const r: { ok: boolean; error?: string } = await sstEnqueteModifier(props.id, props.signee ? { correctifs } : { faits, causesTache, causesOrganisation, correctifs });
      if (!r.ok) return setMessage({ ok: false, texte: r.error ?? "Erreur" });
      setMessage({ ok: true, texte: "Enquête enregistrée. Les tâches des correctifs sont à jour." });
      router.refresh();
    });
  }

  const zone = (titre: string, valeur: string, set: (v: string) => void) => (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{titre}</span>
      {props.signee ? <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{valeur || "(vide)"}</p> : <Textarea rows={4} value={valeur} onChange={(e) => set(e.target.value)} />}
    </label>
  );

  return (
    <div className="space-y-5">
      {zone("Faits (ce qui s'est passé, dans l'ordre)", faits, setFaits)}
      {zone("Causes liées à la tâche, à l'outil ou au matériel", causesTache, setCausesTache)}
      {zone("Causes liées au lieu, à l'organisation ou à la formation", causesOrganisation, setCausesOrganisation)}

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Correctifs</h2>
        <p className="text-sm text-muted-foreground">Chaque correctif crée une tâche assignée au responsable, avec son échéance. Un correctif ne se retire pas : coche « fait le ».</p>
        <div className="space-y-3">
          {lignes.map((l, i) => (
            <div key={l.id ?? `n${i}`} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[2fr_1fr_auto_auto]">
              <Input placeholder="Correctif" value={l.description} disabled={props.signee && !!l.id} onChange={(e) => majLigne(i, "description", e.target.value)} />
              <select className="h-10 rounded-md border bg-background px-2 text-sm" value={l.responsableId} disabled={props.signee && !!l.id} onChange={(e) => majLigne(i, "responsableId", e.target.value)} aria-label="Responsable">
                <option value="">Responsable</option>
                {props.membres.map((m) => (
                  <option key={m.id} value={m.id}>{m.nom}</option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                Échéance
                <input type="date" className="h-10 rounded-md border bg-background px-2 text-sm text-foreground" value={l.echeance} disabled={props.signee && !!l.id} onChange={(e) => majLigne(i, "echeance", e.target.value)} />
              </label>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                Fait le
                <input type="date" className="h-10 rounded-md border bg-background px-2 text-sm text-foreground" value={l.faitLe} onChange={(e) => majLigne(i, "faitLe", e.target.value)} />
              </label>
            </div>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setLignes((ls) => [...ls, vide()])}>Ajouter un correctif</Button>
      </section>

      {message ? <p role="status" className={`text-sm font-medium ${message.ok ? "text-success" : "text-destructive"}`}>{message.texte}</p> : null}
      <Button type="button" disabled={enCours} onClick={enregistrer}>{enCours ? "Enregistrement…" : "Enregistrer l'enquête"}</Button>
    </div>
  );
}
