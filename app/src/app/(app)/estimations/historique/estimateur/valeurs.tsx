"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CheckCheck, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accepterValeursAction, analyserHistoriqueAction, refuserValeursAction } from "../actions-estimateur";
import type { ValeurAffichee } from "./types";
import { confirmer } from "@/components/ui/confirmation";

const ORIGINE: Record<string, { texte: string; classe: string }> = {
  FACTURE: { texte: "Facture", classe: "bg-success-doux text-success" },
  DEDUITE: { texte: "Déduit", classe: "bg-warning-doux text-warning" },
  SOUMISSION: { texte: "Vos soumissions", classe: "bg-info-doux text-info" },
  RAPPORT: { texte: "Vos rapports", classe: "bg-violet-100 text-violet-900 dark:bg-violet-950/50 dark:text-violet-100" },
};
const STATUT: Record<string, string> = { PROPOSEE: "Proposée", ACCEPTEE: "Acceptée", REFUSEE: "Refusée", A_REVOIR: "À revoir" };
const SECTIONS: { cle: string; titre: string }[] = [
  { cle: "POLITIQUE", titre: "Taux, marges et frais" },
  { cle: "ASSEMBLAGE", titre: "Postes types (assemblages)" },
  { cle: "MATERIAU", titre: "Coûts des matériaux" },
  { cle: "TACHE", titre: "Taux de production" },
  { cle: "GABARIT", titre: "Vos textes de soumission (gabarit)" },
  { cle: "ECART", titre: "Écarts avec votre estimateur actuel (repères)" },
];

/** Relancer l'analyse (nouvelle version ; la précédente est remplacée). */
export function BoutonAnalyser({ libelle, desactive }: { libelle: string; desactive?: boolean }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" disabled={attente || desactive} data-analyser onClick={() => demarrer(async () => {
      const r = await analyserHistoriqueAction();
      if (r.ok) { toast.success(`Proposition d'estimateur prête (version ${r.version}).`); router.refresh(); } else toast.error(r.error ?? "Erreur");
    })}><RefreshCw className={cn("mr-1 size-4", attente && "animate-spin")} /> {attente ? "Analyse en cours…" : libelle}</Button>
  );
}

const valeurTexte = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "number" ? v.toLocaleString("fr-CA", { maximumFractionDigits: 4 }) : String(v));

/** Valeurs proposées : sélection, accepter la sélection, accepter tout (non indicatif), refuser. Rien n'entre sans clic. */
export function ValeursProposees({ propositionId, valeurs, peutDecider }: { propositionId: string; valeurs: ValeurAffichee[]; peutDecider: boolean }) {
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  const enBloc = useMemo(() => valeurs.filter((v) => v.statut === "PROPOSEE" && !v.indicative && v.section !== "ECART").length, [valeurs]);
  const basculer = (id: string) => setChoix((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const executer = (f: () => Promise<{ ok: boolean; error?: string; n?: number }>, message: (n: number) => string) => demarrer(async () => {
    const r = await f();
    if (r.ok) { toast.success(message(r.n ?? 0)); setChoix(new Set()); router.refresh(); } else toast.error(r.error ?? "Erreur");
  });
  return (
    <div className="space-y-4">
      {peutDecider && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 text-sm shadow-sm" data-barre-decision>
          <Button type="button" disabled={attente || enBloc === 0} data-accepter-tout onClick={async () => {
            if (!(await confirmer(`Accepter les ${enBloc} valeur(s) qui ont au moins 3 sources ? Elles seront écrites dans votre catalogue (nouvelle politique de prix datée d'aujourd'hui, matériaux, tâches, postes types), avec leur provenance.`))) return;
            executer(() => accepterValeursAction(propositionId, "tout"), (n) => `${n} valeur(s) acceptée(s) dans votre estimateur.`);
          }}><CheckCheck className="mr-1 size-4" /> Accepter tout ({enBloc})</Button>
          <Button type="button" variant="outline" disabled={attente || choix.size === 0} data-accepter-choix
            onClick={() => executer(() => accepterValeursAction(propositionId, [...choix]), (n) => `${n} valeur(s) acceptée(s).`)}><Check className="mr-1 size-4" /> Accepter la sélection ({choix.size})</Button>
          <Button type="button" variant="ghost" disabled={attente || choix.size === 0} data-refuser-choix
            onClick={() => executer(() => refuserValeursAction(propositionId, [...choix]), (n) => `${n} valeur(s) refusée(s).`)}><X className="mr-1 size-4" /> Refuser la sélection</Button>
          <span className="text-xs text-muted-foreground">« Accepter tout » laisse de côté les valeurs indicatives (moins de 3 sources) : acceptez-les une par une.</span>
        </div>
      )}
      {SECTIONS.map((s) => {
        const liste = valeurs.filter((v) => v.section === s.cle);
        if (!liste.length) return null;
        return (
          <section key={s.cle} className="space-y-2" data-section={s.cle}>
            <h2 className="text-sm font-semibold">{s.titre} <span className="font-normal text-muted-foreground">({liste.length})</span></h2>
            <ul className="space-y-2">
              {liste.map((v) => {
                const o = ORIGINE[v.origine] ?? ORIGINE.SOUMISSION;
                const choisissable = peutDecider && v.statut === "PROPOSEE" && v.section !== "ECART";
                return (
                  <li key={v.id} className={cn("rounded-lg border bg-card p-3 text-sm", v.statut === "ACCEPTEE" && "border-success/50", v.statut === "REFUSEE" && "opacity-60")} data-valeur={v.cle}>
                    <div className="flex flex-wrap items-start gap-2">
                      {choisissable && <input type="checkbox" className="mt-1 size-4" aria-label={`Choisir ${v.titre}`} checked={choix.has(v.id)} onChange={() => basculer(v.id)} />}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{v.titre}</p>
                        <p className="text-xs text-muted-foreground">{v.explication}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        <span className={cn("rounded px-1.5 py-0.5", o.classe)}>{o.texte}</span>
                        {v.confiance !== null && <span className="rounded bg-muted px-1.5 py-0.5" title="Confiance">confiance {Math.round(v.confiance * 100)} %</span>}
                        {v.indicative && v.section !== "ECART" && <span className="rounded bg-muted px-1.5 py-0.5">indicative</span>}
                        <span className="rounded border px-1.5 py-0.5">{STATUT[v.statut] ?? v.statut}</span>
                      </div>
                    </div>
                    {v.lignes && v.lignes.length > 0 && (
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs" data-lignes-gabarit>
                        {v.lignes.map((l, i) => <li key={i}>{l}</li>)}
                      </ul>
                    )}
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                      <div><dt className="text-muted-foreground">Actuel</dt><dd>{valeurTexte(v.actuel)}</dd></div>
                      <div><dt className="text-muted-foreground">Proposé</dt><dd className="font-medium">{valeurTexte(v.propose)}</dd></div>
                      <div><dt className="text-muted-foreground">Sources</dt><dd>d&apos;après {v.nbSources} document(s)</dd></div>
                      <div><dt className="text-muted-foreground">Période</dt><dd>{v.periode ?? "—"}</dd></div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
