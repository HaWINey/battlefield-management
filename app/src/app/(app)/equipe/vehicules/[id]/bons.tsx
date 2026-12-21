"use client";

/** Carte « Réparation » de la fiche bureau (L9-05) : bons de travail ouverts (inspection avant usage, bris) et fermeture. */
import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { demander } from "@/components/ui/confirmation";
import { fermerBonTravail } from "@/app/(app)/m/machine/actions";

interface Props {
  vehicleId: string;
  enReparation: boolean;
  bons: { id: string; quand: string; description: string | null; par: string | null }[];
  inspections: { id: string; quand: string; par: string | null; problemes: string[] }[];
  aUnQr: boolean;
}

export function CarteReparation({ vehicleId, enReparation, bons, inspections, aUnQr }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();

  async function fermer(id: string) {
    const note = await demander({ titre: "Fermer le bon de travail", libelle: "Ce qui a été réparé (facultatif)", action: "Fermer le bon" });
    if (note === null) return;
    start(async () => {
      const r = await fermerBonTravail(id, note);
      if (!r.ok) return void toast.error(r.error ?? "Erreur");
      toast.success("Bon de travail fermé");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 text-sm">
      {enReparation ? (
        <p className="font-semibold text-destructive">En réparation : la machine ne doit pas être utilisée.</p>
      ) : (
        <p className="text-muted-foreground">Aucun bon de travail ouvert.</p>
      )}
      {bons.length > 0 && (
        <ul className="space-y-2">
          {bons.map((b) => (
            <li key={b.id} className="space-y-1 rounded-md border p-2">
              <p className="text-muted-foreground">{b.quand}{b.par ? ` · ${b.par}` : ""}</p>
              <p className="whitespace-pre-line">{b.description ?? "Bon de travail"}</p>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => fermer(b.id)}>Fermer le bon</Button>
            </li>
          ))}
        </ul>
      )}
      {inspections.length > 0 && (
        <div className="space-y-1 border-t pt-3">
          <p className="font-medium">Inspections avant usage</p>
          <ul className="space-y-1">
            {inspections.map((i) => (
              <li key={i.id}>
                {i.quand}{i.par ? ` · ${i.par}` : ""} : {i.problemes.length ? <span className="text-destructive">{i.problemes.join(", ")}</span> : "tout est OK"}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Link href={`/equipe/vehicules/${vehicleId}/etiquette`} className="inline-flex items-center gap-1 border-t pt-3 text-primary hover:underline">
        <Printer className="h-4 w-4" /> {aUnQr ? "Étiquette QR à imprimer" : "Créer l'étiquette QR"}
      </Link>
    </div>
  );
}
