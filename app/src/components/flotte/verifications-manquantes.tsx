import Link from "next/link";
import { Truck } from "lucide-react";
import { Encadre } from "@/components/ui/encadre";
import { etatFonction } from "@/lib/acces/garde";
import { lireEtatSemaine } from "@/lib/flotte/rappel-inspection";
import { ignorerErreur } from "@/lib/journal";

/**
 * Bureau (étape b, 2026-12-11) : camions actifs dont la vérification hebdomadaire manque cette semaine.
 * Rien n'est affiché si la fonction « flotte » est inactive ou si toutes les vérifications sont faites.
 * Composant SERVEUR réutilisable (tableau de bord, liste des véhicules). `toujours` : affiche aussi « tout est fait ».
 */
export async function VerificationsManquantes({ toujours = false, className }: { toujours?: boolean; className?: string }) {
  const etat = await etatFonction("flotte").catch(() => "refuse" as const);
  if (etat === "refuse") return null;
  const lu = await lireEtatSemaine().catch((e) => { ignorerErreur("flotte.verifications-manquantes")(e); return null; });
  if (!lu || !lu.camions.length) return null;
  const manquants = lu.camions.filter((c) => !c.faite);
  const problemes = lu.camions.filter((c) => c.faite && c.problemeSignale);
  if (!manquants.length && !problemes.length) {
    return toujours ? (
      <Encadre ton="success" titre="Vérifications des camions : toutes faites cette semaine" className={className} />
    ) : null;
  }
  return (
    <Encadre
      ton="warning"
      className={className}
      titre={
        manquants.length
          ? `Vérification de la semaine manquante : ${manquants.length} camion${manquants.length > 1 ? "s" : ""}`
          : `Problème signalé à la vérification : ${problemes.length} camion${problemes.length > 1 ? "s" : ""}`
      }
    >
      <ul className="space-y-0.5">
        {manquants.map((c) => (
          <li key={c.vehicleId} className="flex items-center gap-1.5">
            <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <Link href={`/equipe/vehicules/${c.vehicleId}`}>{c.camion}</Link>
            <span className="text-muted-foreground">{c.conducteur ? `(${c.conducteur})` : "(aucun conducteur habituel)"}</span>
          </li>
        ))}
        {problemes.map((c) => (
          <li key={c.vehicleId} className="flex items-center gap-1.5">
            <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <Link href={`/equipe/vehicules/${c.vehicleId}`}>{c.camion}</Link>
            <span className="text-muted-foreground">: problème signalé{c.par ? ` par ${c.par}` : ""}</span>
          </li>
        ))}
      </ul>
    </Encadre>
  );
}
