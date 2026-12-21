"use client";

/**
 * Lot 6 — avenants d'un projet (fiche du projet) : liste, chiffrage (montant AVANT TAXES), statut BROUILLON → ENVOYE →
 * ACCEPTE / REFUSE. « Envoyer au client pour signature » crée la demande d'approbation de l'envoi : le client signe (ou
 * refuse) en ligne sur sa page de suivi et l'avenant passe à Accepté tout seul. « Marquer envoyé » reste un suivi à la
 * main (signature sur papier). Un avenant accepté compte dans le revenu du projet ; s'il a un impact en jours, un bouton
 * propose de repousser la fin du projet (jamais automatique). Signé par le client = plus modifiable.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, CheckCircle2, Loader2, Send } from "lucide-react";
import { changerStatutAvenantProjet, chiffrerAvenantProjet, demanderEnvoiAvenant, repousserFinAvenant } from "@/app/(app)/projets/terrain-actions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCAD } from "@/lib/utils";

export interface AvenantVue {
  id: string;
  numero: string;
  description: string;
  /** null : pas un rôle des finances (jamais affiché). */
  montant: number | null;
  impactJours: number;
  statut: "BROUILLON" | "ENVOYE" | "ACCEPTE" | "REFUSE";
  photoDocumentId: string | null;
  finRepousseeLe: Date | string | null;
  /** Envoi au client pour signature en ligne, puis sa signature ou son refus. */
  envoyeLe?: Date | string | null;
  signeLe?: Date | string | null;
  signePar?: string | null;
  refuseLe?: Date | string | null;
  refusNote?: string | null;
}

const quand = (d: Date | string) => new Date(d).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Toronto" });

const LIBELLE = { BROUILLON: "Brouillon", ENVOYE: "Envoyé", ACCEPTE: "Accepté", REFUSE: "Refusé" } as const;
const VARIANTE = { BROUILLON: "muted", ENVOYE: "warning", ACCEPTE: "success", REFUSE: "destructive" } as const;
const SUIVANTS: Record<AvenantVue["statut"], { vers: AvenantVue["statut"]; libelle: string }[]> = {
  BROUILLON: [{ vers: "ENVOYE", libelle: "Marquer envoyé (papier)" }],
  ENVOYE: [{ vers: "ACCEPTE", libelle: "Accepté par le client" }, { vers: "REFUSE", libelle: "Refusé" }, { vers: "BROUILLON", libelle: "Retour au brouillon" }],
  ACCEPTE: [{ vers: "ENVOYE", libelle: "Annuler l'acceptation" }],
  REFUSE: [{ vers: "BROUILLON", libelle: "Retour au brouillon" }],
};

function Ligne({ a, peutChiffrer, peutRepousser }: { a: AvenantVue; peutChiffrer: boolean; peutRepousser: boolean }) {
  const router = useRouter();
  const [montant, setMontant] = useState(a.montant != null && a.montant > 0 ? String(a.montant) : "");
  const [enCours, lancer] = useTransition();
  const [proposer, setProposer] = useState(a.statut === "ACCEPTE" && a.impactJours > 0 && !a.finRepousseeLe);

  const statut = (vers: AvenantVue["statut"]) =>
    lancer(async () => {
      const r = await changerStatutAvenantProjet(a.id, vers);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setProposer("proposerRepousser" in r && r.proposerRepousser > 0);
      router.refresh();
    });
  const chiffrer = () =>
    lancer(async () => {
      const m = Number(montant.replace(/\s/g, "").replace(",", "."));
      if (!montant.trim() || !Number.isFinite(m)) { toast.error("Montant invalide."); return; }
      const r = await chiffrerAvenantProjet(a.id, m);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success("Avenant chiffré.");
      router.refresh();
    });
  const envoyer = () =>
    lancer(async () => {
      const r = await demanderEnvoiAvenant(a.id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(r.message);
      router.refresh();
    });
  const signe = !!a.signeLe;
  const repousser = () =>
    lancer(async () => {
      const r = await repousserFinAvenant(a.id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setProposer(false);
      toast.success(`Fin du projet repoussée au ${"nouvelleFin" in r ? r.nouvelleFin : ""}.`);
      router.refresh();
    });

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">{a.numero}</span>
        <Badge variant={VARIANTE[a.statut]}>{LIBELLE[a.statut]}</Badge>
        {a.impactJours > 0 && <span className="text-xs text-muted-foreground">+{a.impactJours} j</span>}
        {peutChiffrer && <span className="ml-auto text-sm font-medium">{a.montant && a.montant > 0 ? `${formatCAD(a.montant)} avant taxes` : "à chiffrer"}</span>}
      </div>
      <p className="whitespace-pre-line text-sm">{a.description}</p>
      {signe && <p className="flex items-center gap-1.5 text-xs font-medium text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> Signé en ligne{a.signePar ? ` par ${a.signePar}` : ""} le {quand(a.signeLe!)}</p>}
      {!signe && a.statut === "ENVOYE" && a.envoyeLe && <p className="text-xs text-muted-foreground">Envoyé au client le {quand(a.envoyeLe)} : en attente de sa signature sur sa page de suivi.</p>}
      {a.statut === "REFUSE" && a.refuseLe && <p className="text-xs text-destructive">Refusé par le client le {quand(a.refuseLe)}{a.refusNote ? ` : « ${a.refusNote} »` : "."}</p>}
      {a.photoDocumentId && (
        <a href={`/api/files/${a.photoDocumentId}`} target="_blank" rel="noreferrer" className="inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/files/${a.photoDocumentId}?w=96`} alt="Photo de l'imprévu" className="h-16 w-16 rounded object-cover" />
        </a>
      )}
      {peutChiffrer && !signe && (
        <div className="flex flex-wrap items-center gap-2">
          {a.statut !== "ACCEPTE" && (
            <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); chiffrer(); }}>
              <Input inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Montant avant taxes" className="h-8 w-40 text-sm" />
              <button type="submit" disabled={enCours} className="h-8 rounded-md border px-2 text-xs hover:bg-muted">Chiffrer</button>
            </form>
          )}
          {a.statut !== "ACCEPTE" && (
            <button type="button" disabled={enCours} onClick={envoyer} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50">
              <Send className="h-3.5 w-3.5" /> {a.envoyeLe ? "Renvoyer au client" : "Envoyer au client pour signature"}
            </button>
          )}
          {SUIVANTS[a.statut].map((s) => (
            <button key={s.vers} type="button" disabled={enCours} onClick={() => statut(s.vers)} className="h-8 rounded-md border px-2 text-xs hover:bg-muted disabled:opacity-50">{s.libelle}</button>
          ))}
          {enCours && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}
      {proposer && peutRepousser && (
        <button type="button" disabled={enCours} onClick={repousser} className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50">
          <CalendarPlus className="h-3.5 w-3.5" /> Repousser la fin du projet de {a.impactJours} jour{a.impactJours > 1 ? "s" : ""} ouvrable{a.impactJours > 1 ? "s" : ""}
        </button>
      )}
    </li>
  );
}

export function Avenants({ avenants, peutChiffrer, peutRepousser }: { avenants: AvenantVue[]; peutChiffrer: boolean; peutRepousser: boolean }) {
  if (!avenants.length) return <p className="text-sm text-muted-foreground">Aucun avenant. Un imprévu signalé du chantier en crée un en brouillon.</p>;
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-md border">{avenants.map((a) => <Ligne key={a.id} a={a} peutChiffrer={peutChiffrer} peutRepousser={peutRepousser} />)}</ul>
      <p className="text-xs text-muted-foreground">« Envoyer au client pour signature » : après ton approbation, le client reçoit un courriel sans prix avec le lien de sa page de suivi ; il y voit le montant et signe en ligne, et l&apos;avenant passe à « Accepté » tout seul (il compte alors dans le revenu du projet). Signé sur papier : « Marquer envoyé (papier) », puis « Accepté par le client ».</p>
    </div>
  );
}
