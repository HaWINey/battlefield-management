"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { validerSansAlerteAction } from "../actions";
import { supprimerDocumentAction, supprimerToutAction } from "../actions-donnees";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

/** « Valider les N documents sans alerte » (dans le type et le lot filtrés) : le choix reste celui de l'entreprise. */
export function BoutonValiderSansAlerte({ n, type, lot }: { n: number; type: string | null; lot: string | null }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" disabled={n === 0 || attente} data-valider-lot onClick={async () => {
      if (!(await demanderConfirmation(`Valider les ${n} document(s) sans alerte (totaux qui balancent, confiance haute, aucune version douteuse) ? Leurs données serviront à votre estimateur.`))) return;
      demarrer(async () => {
        const r = await validerSansAlerteAction(type, lot);
        if (r.ok) { toast.success(`${r.n ?? 0} document(s) validé(s).`); router.refresh(); } else toast.error(r.error ?? "Erreur");
      });
    }}><CheckCheck className="mr-1 size-4" /> Valider les {n} document(s) sans alerte</Button>
  );
}

/** Supprimer TOUT l'historique de l'entreprise : confirmation tapée (SUPPRIMER). */
export function SupprimerToutHistorique() {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [effacerValeurs, setEffacerValeurs] = useState(false);
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  if (!ouvert) return <Button type="button" variant="outline" className="text-destructive" onClick={() => setOuvert(true)}><Trash2 className="mr-1 size-4" /> Supprimer tout l&apos;historique</Button>;
  return (
    <div className="space-y-2 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm" data-supprimer-tout>
      <p>Tous les lots, documents, fichiers originaux stockés et données extraites (validées ou non) seront <strong>effacés définitivement</strong>.
        Les pages déjà analysées ne sont pas remboursées.</p>
      <label className="flex items-start gap-2" data-effacer-valeurs>
        <input type="checkbox" className="mt-0.5 size-4" checked={effacerValeurs} onChange={(e) => setEffacerValeurs(e.target.checked)} />
        <span>Effacer aussi les valeurs déjà acceptées dans mon catalogue (prix, tâches, postes types, politique de prix, textes de soumission) et leur provenance.
          <span className="block text-xs text-muted-foreground">Sans cette case, elles restent dans votre estimateur, marquées « historique supprimé ». Avec elle, votre politique de prix revient à la version d&apos;avant l&apos;historique.</span></span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Tapez SUPPRIMER pour confirmer</span>
        <input className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={texte} onChange={(e) => setTexte(e.target.value)} autoComplete="off" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="destructive" disabled={attente || texte.trim().toUpperCase() !== "SUPPRIMER"} onClick={() => demarrer(async () => {
          const r = await supprimerToutAction(texte, effacerValeurs);
          if (r.ok) { toast.success("Historique supprimé."); setOuvert(false); router.push("/estimations/historique"); router.refresh(); } else toast.error(r.error ?? "Erreur");
        })}>Tout supprimer</Button>
        <Button type="button" variant="ghost" onClick={() => { setOuvert(false); setTexte(""); }}>Annuler</Button>
      </div>
    </div>
  );
}

/** Supprimer un document depuis une liste. */
export function BoutonSupprimerDocument({ documentId, nom }: { documentId: string; nom: string }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={attente} aria-label={`Supprimer ${nom}`} title="Supprimer ce document (original et extraction)"
      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
      onClick={async () => {
        if (!(await demanderConfirmation(`Supprimer « ${nom} » ? L'original stocké et tout ce qui en a été extrait sont effacés. Irréversible.`))) return;
        demarrer(async () => {
          const r = await supprimerDocumentAction(documentId);
          if (r.ok) { toast.success("Document supprimé."); router.refresh(); } else toast.error(r.error ?? "Erreur");
        });
      }}><Trash2 className="size-4" /></button>
  );
}
