"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, ScanLine, UserCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SelectOption } from "@/lib/queries";
import { LeadForm } from "../leads/lead-form";
import { ClientForm } from "../clients/client-form";

/**
 * Point d'entrée UNIQUE de création dans la section Clients. Il ne crée rien
 * lui-même : il oriente vers les trois chemins existants, inchangés.
 *   - Nouvelle demande   → formulaire de lead      (enregistrement Lead, comme avant)
 *   - Scanner une demande → scan IA (/scanner)     (enregistrement Lead, comme avant)
 *   - Client déjà acquis  → formulaire de client   (enregistrement Client, comme avant)
 */
export function NouveauClient({ clients, users }: { clients: SelectOption[]; users: SelectOption[] }) {
  const router = useRouter();
  const [choix, setChoix] = useState(false);
  const [demande, setDemande] = useState(false);
  const [acquis, setAcquis] = useState(false);

  const options = [
    {
      icone: UserPlus,
      titre: "Nouvelle demande",
      texte: "Une personne qui veut une soumission. Elle entre dans les Leads.",
      action: () => { setChoix(false); setDemande(true); },
    },
    {
      icone: ScanLine,
      titre: "Scanner une demande",
      texte: "Photo d'une carte, d'un courriel ou d'une note : l'IA remplit la demande.",
      action: () => { setChoix(false); router.push("/scanner?tab=lead"); },
    },
    {
      icone: UserCheck,
      titre: "Client déjà acquis",
      texte: "Un client avec qui vous travaillez déjà. Il est ajouté directement aux Clients acquis.",
      action: () => { setChoix(false); setAcquis(true); },
    },
  ];

  return (
    <>
      <Button onClick={() => setChoix(true)}>
        <Plus className="h-4 w-4" /> Nouveau client
      </Button>

      <Dialog open={choix} onOpenChange={setChoix}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nouveau client</DialogTitle>
            <DialogDescription>De quoi s&apos;agit-il ?</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {options.map((o) => (
              <button
                key={o.titre}
                type="button"
                onClick={o.action}
                className="flex w-full items-center gap-3 rounded-md border p-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <o.icone className="h-5 w-5 shrink-0 text-primary" />
                <span className="flex-1">
                  <span className="block text-sm font-medium">{o.titre}</span>
                  <span className="block text-xs text-muted-foreground">{o.texte}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Formulaires existants, ouverts par le choix ci-dessus — ce qu'ils enregistrent ne change pas. */}
      <LeadForm clients={clients} users={users} ouvert={demande} surChangementOuvert={setDemande} titre="Nouvelle demande" />
      <ClientForm ouvert={acquis} surChangementOuvert={setAcquis} titre="Client déjà acquis" />
    </>
  );
}
