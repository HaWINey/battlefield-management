"use client";

/**
 * « Depuis une soumission » (en-tête de /projets) : soumissions ACCEPTÉES sans projet → aperçu du plan (dryRun) puis
 * génération par l'action existante demarrage-projet.demarrer. Montré seulement si la fonction « Démarrage de
 * projet » est active (la page ne le rend pas sinon). Aucun courriel ne part d'ici.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileSignature, Loader2 } from "lucide-react";
import { demarrerProjet } from "@/app/(app)/projets/demarrage-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { jourLocal } from "@/lib/jour-chantier";
import { formatCAD } from "@/lib/utils";

export interface SoumissionAcceptee {
  id: string;
  numero: string;
  titre: string | null;
  client: string | null;
  /** AAAA-MM-JJ */
  signeeLe: string | null;
  /** Total TTC : rôles des finances seulement. */
  total: number | null;
}

interface Apercu {
  nomProjet: string;
  dateDebut: string;
  dateFin: string;
  dateDebutStatut: string;
  resume: { taches: number; jalons: number; achats: number; equipements: number; locations: number; todos: number; avertissements: string[] };
}

const court = (j: string) => jourLocal(j).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" });

export function DepuisSoumission({ soumissions }: { soumissions: SoumissionAcceptee[] }) {
  const [ouvert, setOuvert] = useState(false);
  if (!soumissions.length) {
    return (
      <Button variant="outline" disabled title="Aucune soumission acceptée sans projet">
        <FileSignature className="h-4 w-4" /> Depuis une soumission
      </Button>
    );
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOuvert(true)}>
        <FileSignature className="h-4 w-4" /> Depuis une soumission ({soumissions.length})
      </Button>
      {ouvert && <Fenetre soumissions={soumissions} onClose={() => setOuvert(false)} />}
    </>
  );
}

function Fenetre({ soumissions, onClose }: { soumissions: SoumissionAcceptee[]; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [quoteId, setQuoteId] = useState<string | null>(soumissions.length === 1 ? soumissions[0].id : null);
  const [date, setDate] = useState("");
  const [offertes, setOffertes] = useState<{ numero: number; titre: string }[] | null>(null);
  const [choix, setChoix] = useState<number[]>([]);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const reinitialiser = () => { setApercu(null); setOffertes(null); setChoix([]); setErreur(null); };
  const options = offertes ? choix : null;
  const erreurDe = (r: unknown) => (r && typeof r === "object" && "error" in r && typeof (r as { error: unknown }).error === "string" ? (r as { error: string }).error : "Erreur");

  const voir = () =>
    demarrer(async () => {
      if (!quoteId) return;
      setErreur(null);
      if (offertes && !choix.length) return void setErreur("Coche au moins une option.");
      const r = await demarrerProjet({ quoteId, dateDebut: date || null, options, dryRun: true });
      if (!r.ok) return void setErreur(erreurDe(r));
      if (r.etat === "DEJA_GENERE") {
        toast.info("Le projet de cette soumission existe déjà.");
        onClose();
        return void router.push(`/projets/${r.projectId}`);
      }
      if (r.etat === "OPTIONS_A_PRECISER") { setOffertes(r.optionsOffertes); setApercu(null); return; }
      if (r.etat === "APERCU") setApercu({ nomProjet: r.nomProjet, dateDebut: r.plan.dateDebut, dateFin: r.plan.dateFin, dateDebutStatut: r.dateDebutStatut, resume: r.resume });
    });

  const generer = () =>
    demarrer(async () => {
      if (!quoteId) return;
      setErreur(null);
      const r = await demarrerProjet({ quoteId, dateDebut: date || null, options, dryRun: false });
      if (!r.ok) return void setErreur(erreurDe(r));
      if (r.etat === "OPTIONS_A_PRECISER") { setOffertes(r.optionsOffertes); setApercu(null); return void setErreur(r.message); }
      const id = "projectId" in r ? r.projectId : null;
      toast.success(r.etat === "GENERE" ? "Projet créé et plan généré." : "Le projet de cette soumission existe déjà.");
      onClose();
      if (id) router.push(`/projets/${id}`);
      else router.refresh();
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nouveau projet depuis une soumission acceptée</DialogTitle>
          <DialogDescription>Choisis la soumission : le projet est créé avec son plan (tâches, liste d&apos;achat, équipement, tâches de démarrage). Rien n&apos;est écrit avant « Créer le projet », et aucun courriel ne part d&apos;ici.</DialogDescription>
        </DialogHeader>

        <ul className="max-h-64 space-y-1 overflow-y-auto" role="listbox" aria-label="Soumissions acceptées sans projet">
          {soumissions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                role="option"
                aria-selected={quoteId === s.id}
                onClick={() => { setQuoteId(s.id); reinitialiser(); }}
                className={`flex w-full flex-wrap items-baseline gap-x-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${quoteId === s.id ? "border-primary bg-primary/10" : "hover:bg-muted"}`}
              >
                <span className="font-medium">{s.numero}</span>
                <span>{s.client ?? "Client inconnu"}</span>
                {s.titre && <span className="text-xs text-muted-foreground">· {s.titre}</span>}
                <span className="ml-auto text-xs text-muted-foreground">
                  {s.signeeLe ? `signée le ${court(s.signeeLe)}` : "acceptée"}{s.total != null ? ` · ${formatCAD(s.total)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {quoteId && (
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
            <label className="text-sm">
              Date de début (facultative)
              <Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setApercu(null); }} className="mt-1" />
            </label>
            <p className="text-xs text-muted-foreground">Vide : date convenue sur la soumission, sinon premier créneau libre (date « à confirmer »). Une date saisie ici est « confirmée ».</p>
          </div>
        )}

        {offertes && (
          <div className="rounded-md border p-3 text-sm">
            <p className="mb-2 font-medium">Options retenues par le client</p>
            {offertes.map((o) => (
              <label key={o.numero} className="flex items-center gap-2 py-0.5">
                <input type="checkbox" className="h-4 w-4" checked={choix.includes(o.numero)} onChange={(e) => { setApercu(null); setChoix((c) => (e.target.checked ? [...c, o.numero] : c.filter((x) => x !== o.numero))); }} />
                Option {o.numero} — {o.titre}
              </label>
            ))}
          </div>
        )}

        {apercu && (
          <div className="rounded-md border bg-muted/30 p-3 text-sm" data-apercu-demarrage>
            <p className="font-medium">{apercu.nomProjet}</p>
            <p className="text-muted-foreground">
              Du {court(apercu.dateDebut)} au {court(apercu.dateFin)}{apercu.dateDebutStatut === "A_CONFIRMER" ? " (date à confirmer avec le client)" : ""}
            </p>
            <p className="mt-1">
              {apercu.resume.taches} tâche(s), {apercu.resume.jalons} jalon(s), {apercu.resume.achats} article(s) à acheter, {apercu.resume.equipements + apercu.resume.locations} équipement(s), {apercu.resume.todos} tâche(s) de démarrage.
            </p>
            {apercu.resume.avertissements.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-warning">{apercu.resume.avertissements.map((a) => <li key={a}>{a}</li>)}</ul>
            )}
          </div>
        )}

        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          {!apercu ? (
            <Button disabled={enCours || !quoteId} onClick={voir}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />} Voir l&apos;aperçu</Button>
          ) : (
            <Button disabled={enCours} onClick={generer}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />} Créer le projet</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
