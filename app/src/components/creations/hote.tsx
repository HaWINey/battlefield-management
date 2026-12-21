"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ListeCherchable, type OptionCherchable } from "@/components/ui/liste-cherchable";
import type { SelectOption } from "@/lib/queries";
import { EVENEMENT_CREER, estFenetreCreation, type FenetreCreation } from "@/lib/commandes";

// Fenêtres existantes chargées seulement quand on les ouvre (pas dans le paquet de chaque page du CRM).
const LeadForm = dynamic(() => import("@/app/(app)/leads/lead-form").then((m) => m.LeadForm), { ssr: false });
const ClientForm = dynamic(() => import("@/app/(app)/clients/client-form").then((m) => m.ClientForm), { ssr: false });
const AjouterRdvDialog = dynamic(() => import("@/app/(app)/leads/[id]/ajouter-rdv-dialog").then((m) => m.AjouterRdvDialog), { ssr: false });
const TodoQuickAdd = dynamic(() => import("@/components/todos/todo-quick-add").then((m) => m.TodoQuickAdd), { ssr: false });

interface LeadRdv {
  id: string;
  titre: string;
  ville: string | null;
  endroit: string;
  rdvAt: string | null;
  rdvType: string | null;
  aCourriel: boolean;
}

interface Donnees {
  clients?: SelectOption[];
  users?: SelectOption[];
  moiId?: string;
  leads?: LeadRdv[];
  signature?: string;
}

/**
 * Hôte des créations de ⌘K (L3-07), monté UNE fois dans la coque (bureau seulement). Écoute `bm-creer` et ouvre, sur la
 * page courante, les fenêtres EXISTANTES : formulaire de lead, de client, ajout de tâche, fenêtre de rendez-vous du lead
 * (même action `updateLeadRdv` que la fiche lead : aucun nouveau chemin de prise de RDV, rien d'envoyé de plus). Les
 * listes nécessaires se chargent à l'ouverture par GET `/api/creations/donnees`.
 */
export function HoteCreations() {
  const [fenetre, setFenetre] = useState<FenetreCreation | null>(null);
  const [donnees, setDonnees] = useState<Donnees | null>(null);
  const [leadRdvId, setLeadRdvId] = useState("");
  const ouverte = useRef<FenetreCreation | null>(null);
  ouverte.current = fenetre;

  useEffect(() => {
    function surCreer(e: Event) {
      const f = (e as CustomEvent<unknown>).detail;
      // Fenêtre déjà ouverte (même demande répétée) : rien à recharger.
      if (!estFenetreCreation(f) || f === ouverte.current) return;
      setDonnees(null);
      setLeadRdvId("");
      setFenetre(f);
    }
    window.addEventListener(EVENEMENT_CREER, surCreer);
    return () => window.removeEventListener(EVENEMENT_CREER, surCreer);
  }, []);

  useEffect(() => {
    if (!fenetre) return;
    if (fenetre === "client") {
      setDonnees({});
      return;
    }
    const ctrl = new AbortController();
    fetch(`/api/creations/donnees?f=${fenetre}`, { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json().catch(() => null)) as (Donnees & { ok?: boolean }) | null;
        if (!r.ok || !d?.ok) throw new Error("lecture");
        setDonnees(d);
      })
      .catch((e: unknown) => {
        if ((e as { name?: string })?.name === "AbortError") return;
        toast.error("Impossible d'ouvrir la fenêtre : listes non chargées. Réessayez.");
        setFenetre(null);
      });
    return () => ctrl.abort();
  }, [fenetre]);

  const fermer = (o: boolean) => {
    if (!o) setFenetre(null);
  };

  const optionsLeads = useMemo<OptionCherchable[]>(
    () => (donnees?.leads ?? []).map((l) => ({ valeur: l.id, libelle: l.titre, detail: l.ville ?? undefined, recherche: l.endroit })),
    [donnees?.leads],
  );
  const leadRdv = donnees?.leads?.find((l) => l.id === leadRdvId);

  return (
    <>
      {fenetre === "lead" && donnees && (
        <LeadForm clients={donnees.clients ?? []} users={donnees.users ?? []} ouvert surChangementOuvert={fermer} titre="Nouveau lead" />
      )}
      {fenetre === "client" && <ClientForm ouvert surChangementOuvert={fermer} titre="Nouveau client" />}

      <Dialog open={fenetre === "tache" || fenetre === "rdv"} onOpenChange={fermer}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{fenetre === "rdv" ? "Nouveau rendez-vous" : "Nouvelle tâche"}</DialogTitle>
            <DialogDescription>
              {fenetre === "rdv" ? "Choisissez le lead, puis la date et l'heure." : "La tâche est enregistrée tout de suite ; vous restez sur cette page."}
            </DialogDescription>
          </DialogHeader>
          {!donnees ? (
            <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Chargement…
            </p>
          ) : fenetre === "tache" ? (
            <TodoQuickAdd users={donnees.users} moiId={donnees.moiId} />
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="creer-rdv-lead">Lead</Label>
                <ListeCherchable
                  id="creer-rdv-lead"
                  options={optionsLeads}
                  value={leadRdvId}
                  onChange={setLeadRdvId}
                  placeholder="— Choisir un lead —"
                  aria-label="Lead du rendez-vous"
                />
                {optionsLeads.length === 0 && <p className="text-xs text-muted-foreground">Aucun lead actif.</p>}
              </div>
              {leadRdv && (
                <AjouterRdvDialog
                  key={leadRdv.id}
                  leadId={leadRdv.id}
                  currentRdvAt={leadRdv.rdvAt ? new Date(leadRdv.rdvAt) : null}
                  currentRdvType={leadRdv.rdvType}
                  hasEmail={leadRdv.aCourriel}
                  defaultEndroit={leadRdv.endroit}
                  signature={donnees.signature}
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
