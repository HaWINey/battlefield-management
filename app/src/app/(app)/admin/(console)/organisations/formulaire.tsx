"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { creerOrganisationAdmin, renvoyerInvitationAdmin } from "./actions";

export function FormulaireOrganisation() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className="grid gap-4 sm:grid-cols-2"
      action={(fd) =>
        start(async () => {
          const r = await creerOrganisationAdmin(fd);
          if (r.ok) {
            if (r.envoye === false) toast.warning("Organisation créée, mais le courriel n'est pas parti : renvoyez l'invitation.");
            else toast.success(r.invitation ? "Organisation créée, invitation envoyée" : r.envoye ? "Organisation créée, avis envoyé au propriétaire" : "Organisation créée");
            ref.current?.reset();
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        })
      }
    >
      <div className="space-y-1">
        <Label htmlFor="nom">Nom commercial</Label>
        <Input id="nom" name="nom" required minLength={2} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="raisonSociale">Raison sociale (facultatif)</Label>
        <Input id="raisonSociale" name="raisonSociale" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="courrielProprietaire">Courriel du propriétaire</Label>
        <Input id="courrielProprietaire" name="courrielProprietaire" type="email" required />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nomProprietaire">Nom du propriétaire (nouveau compte)</Label>
        <Input id="nomProprietaire" name="nomProprietaire" />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>Créer l&apos;organisation</Button>
      </div>
    </form>
  );
}

export function BoutonRenvoyer({ organizationId }: { organizationId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await renvoyerInvitationAdmin(organizationId);
          if (r.ok) {
            if (r.envoye) toast.success("Nouvelle invitation envoyée (l'ancien lien ne fonctionne plus)");
            else toast.warning("Nouveau lien créé, mais le courriel n'est pas parti");
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        })
      }
    >
      Renvoyer l&apos;invitation
    </Button>
  );
}
