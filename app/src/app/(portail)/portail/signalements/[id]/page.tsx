import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { nomEntreprise } from "@/lib/portail/entreprise";
import { signalementAMoi } from "@/lib/portail/lecture";
import { dateHeure } from "@/lib/portail/format";
import { Badge } from "@/components/ui/badge";
import { RepondreSignalement } from "../../formulaires";

export const dynamic = "force-dynamic";

/** Fil d'un signalement (séparé du chat interne de Exemple). */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function SignalementPortail(a0: Parameters<typeof SignalementPortailOrg>[0]) {
  return dansPortail((compte, orgId) => SignalementPortailOrg(a0, compte, orgId));
}

async function SignalementPortailOrg({ params }: { params: { id: string } }, compte: ComptePortail, orgId: string) {
  const r = await signalementAMoi(compte.id, params.id);
  const nom = await nomEntreprise(orgId);
  if (!r) notFound();
  const { signalement: s, messages } = r;
  return (
    <div className="space-y-4" data-page-signalement={s.id}>
      <Link href={`/portail/projets/${s.projet_id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Retour au chantier
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold tracking-tight">{s.titre}</h1>
        <Badge variant={s.statut === "RESOLU" ? "outline" : "default"}>{s.statut === "RESOLU" ? "réglé" : "ouvert"}</Badge>
      </div>
      <ul className="space-y-2">
        {messages.map((m) => (
          <li key={m.id} className={`rounded-lg border p-3 text-sm ${m.de_operatrice ? "bg-primary/5" : "bg-card"}`}>
            <p className="mb-1 text-xs text-muted-foreground">{m.de_operatrice ? nom : "Vous"} · {dateHeure(m.cree_le)}</p>
            <p className="whitespace-pre-wrap">{m.texte}</p>
          </li>
        ))}
      </ul>
      {s.statut !== "RESOLU" && <RepondreSignalement signalementId={s.id} />}
    </div>
  );
}
