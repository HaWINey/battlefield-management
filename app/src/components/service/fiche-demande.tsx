"use client";

/** Après-vente : suivi d'une demande de service (statut, visite, couverture par la garantie, résolution). */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { confirmer } from "@/components/ui/confirmation";
import { serviceModifier } from "@/app/(app)/service/actions";
import { cn } from "@/lib/utils";

type Statut = "NOUVELLE" | "PLANIFIEE" | "RESOLUE" | "REFUSEE";

/** ISO → valeur d'un champ datetime-local dans le fuseau du navigateur. */
function versChamp(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function FicheDemande({ id, statut, visiteLe, couverte, resolution, sousGarantie, visitesRestantes }: {
  id: string; statut: Statut; visiteLe: string | null; couverte: boolean | null; resolution: string | null;
  sousGarantie: boolean; visitesRestantes: number | null;
}) {
  const [visite, setVisite] = useState(versChamp(visiteLe));
  const [texte, setTexte] = useState(resolution ?? "");
  const [pending, start] = useTransition();
  const router = useRouter();

  const faire = (m: Parameters<typeof serviceModifier>[1], ok: string) =>
    start(async () => {
      const r = await serviceModifier(id, m);
      if (r.ok) { toast.success(ok); router.refresh(); } else toast.error(r.error);
    });

  const fermee = statut === "RESOLUE" || statut === "REFUSEE";

  return (
    <div className="space-y-5" data-fiche-demande>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Visite</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="sav-visite" className="text-xs text-muted-foreground">Date et heure</Label>
            <Input id="sav-visite" type="datetime-local" value={visite} onChange={(e) => setVisite(e.target.value)} className="h-9 w-auto" disabled={fermee} />
          </div>
          <Button size="sm" disabled={pending || fermee || !visite} onClick={() => faire({ visiteLe: new Date(visite).toISOString() }, "Visite planifiée (tâche créée)")}>
            {visiteLe ? "Déplacer la visite" : "Planifier la visite"}
          </Button>
          {visiteLe && !fermee && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={async () => { if (await confirmer("Retirer la visite ? La tâche de visite est supprimée.")) { setVisite(""); faire({ visiteLe: null }, "Visite retirée"); } }}>
              Retirer
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">La visite devient une tâche à cette date. Rien n&apos;est envoyé au client : appelez-le pour confirmer.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Couverte par la garantie ?</h2>
        <div className="flex flex-wrap gap-2">
          {([[true, "Oui, sans frais"], [false, "Non, facturable"], [null, "À décider"]] as const).map(([v, l]) => (
            <Button key={String(v)} size="sm" variant={couverte === v ? "default" : "outline"} disabled={pending} onClick={() => faire({ couverte: v }, "Couverture enregistrée")} aria-pressed={couverte === v}>
              {l}
            </Button>
          ))}
        </div>
        {!sousGarantie && couverte === true && <p className="text-xs text-warning">Le contrat ne montre aucune garantie en vigueur : geste commercial ?</p>}
        {sousGarantie && visitesRestantes !== null && (
          <p className={cn("text-xs", visitesRestantes <= 0 ? "text-warning" : "text-muted-foreground")}>
            {visitesRestantes <= 0 ? "Toutes les visites incluses dans la garantie sont déjà utilisées." : `${visitesRestantes} visite${visitesRestantes > 1 ? "s" : ""} de service encore incluse${visitesRestantes > 1 ? "s" : ""} dans la garantie.`}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Résolution</h2>
        <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={3} placeholder="Ce qui a été fait, pièces remplacées, suite à donner…" />
        <div className="flex flex-wrap gap-2">
          {!fermee ? (
            <>
              <Button size="sm" disabled={pending} onClick={() => faire({ statut: "RESOLUE", resolution: texte }, "Demande résolue")} data-resoudre>Marquer résolue</Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => faire({ resolution: texte }, "Notes enregistrées")}>Enregistrer les notes</Button>
              <Button size="sm" variant="ghost" className="text-destructive" disabled={pending}
                onClick={async () => { if (await confirmer({ titre: "Refuser cette demande ?", message: "Par exemple : hors garantie et le client ne veut pas de visite facturable. La tâche de visite est fermée.", action: "Refuser", destructif: true })) faire({ statut: "REFUSEE", resolution: texte }, "Demande refusée"); }}>
                Refuser
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => faire({ resolution: texte }, "Notes enregistrées")}>Enregistrer les notes</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => faire({ statut: visiteLe ? "PLANIFIEE" : "NOUVELLE" }, "Demande rouverte")}>Rouvrir</Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
