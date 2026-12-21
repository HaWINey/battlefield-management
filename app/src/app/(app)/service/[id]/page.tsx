import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Phone } from "lucide-react";
import { requireRole } from "@/lib/session";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { FicheDemande } from "@/components/service/fiche-demande";
import { LIBELLE_GARANTIE, LIBELLE_SOURCE, LIBELLE_STATUT_SERVICE, lireDemande } from "@/lib/service/service";

export const dynamic = "force-dynamic";

const TON_GARANTIE = { SOUS_GARANTIE: "success", HORS_GARANTIE: "destructive", A_EVALUER: "info" } as const;
const ETAT_LIGNE: Record<string, string> = { EN_VIGUEUR: "en vigueur", EN_ATTENTE_FIN_TRAVAUX: "commence à la fin des travaux", EXPIREE: "expirée", AUCUNE: "aucune" };

export default async function DemandeServicePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const d = await lireDemande(params.id);
  if (!d) notFound();
  const g = d.garantieActuelle;
  const sousGarantie = g.verdict === "SOUS_GARANTIE";
  const visitesRestantes = sousGarantie && g.visitesMax !== null ? g.visitesMax - d.visitesDejaCouvertes : null;
  const adresse = [d.project?.address ?? d.client.address, d.project?.city ?? d.client.city].filter(Boolean).join(", ");
  // J2 : endroit touché dans la 3D (page de suivi du client)
  const element = (d.element && typeof d.element === "object" ? d.element : null) as { libelle?: string; poste?: string | null } | null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/service" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Service après-vente
      </Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{d.numero}</p>
          <h1 className="text-xl font-bold tracking-tight">{d.titre}</h1>
          <p className="text-sm text-muted-foreground">
            Reçue le {formatDateTime(d.createdAt)} par {LIBELLE_SOURCE[d.source] ?? d.source}{d.creeParNom ? ` · notée par ${d.creeParNom}` : ""}
          </p>
        </div>
        <Badge variant={d.statut === "RESOLUE" ? "success-doux" : d.statut === "NOUVELLE" ? "warning-doux" : d.statut === "PLANIFIEE" ? "info-doux" : "muted"} className="text-sm">
          {LIBELLE_STATUT_SERVICE[d.statut]}
        </Badge>
      </div>

      <Encadre ton={TON_GARANTIE[g.verdict]} titre={`${LIBELLE_GARANTIE[g.verdict]} aujourd'hui`}>
        {g.explication}
        {d.garantie !== g.verdict && <> (À la création : {LIBELLE_GARANTIE[d.garantie] ?? d.garantie}.)</>}
      </Encadre>

      <div className="grid gap-5 md:grid-cols-[1fr_18rem]">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Suivi</CardTitle></CardHeader>
          <CardContent>
            {d.description && <p className="mb-4 whitespace-pre-line rounded-md bg-muted/40 p-3 text-sm">{d.description}</p>}
            {element?.libelle && (
              <div className="mb-4 rounded-md border border-dashed p-3 text-sm" data-endroit-touche>
                <p className="font-medium">Endroit touché par le client dans sa 3D : {element.libelle}</p>
                {element.poste && <p className="mt-1 text-muted-foreground">Fiche « installé » : {element.poste}</p>}
                {d.projectId && <p className="mt-1"><Link href={`/m/conception/${d.projectId}`} className="text-primary hover:underline">Ouvrir la conception 3D</Link></p>}
              </div>
            )}
            {d.photoIds.length > 0 && (
              <div className="mb-4 flex flex-wrap gap-2" data-photos-signalement>
                {d.photoIds.map((id) => (
                  <a key={id} href={`/api/files/${id}`} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- photo du dossier, servie par /api/files */}
                    <img src={`/api/files/${id}?w=480`} alt="Photo jointe par le client" className="h-28 w-auto rounded border object-cover" />
                  </a>
                ))}
              </div>
            )}
            <FicheDemande id={d.id} statut={d.statut} visiteLe={d.visiteLe?.toISOString() ?? null} couverte={d.couverte} resolution={d.resolution} sousGarantie={sousGarantie} visitesRestantes={visitesRestantes} />
            {d.resolueLe && <p className="mt-4 text-xs text-muted-foreground">Fermée le {formatDateTime(d.resolueLe)}.</p>}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Client</CardTitle></CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              <Link href={`/clients/${d.client.id}`} className="font-medium hover:underline">{d.client.name}</Link>
              {d.client.phone && <a href={`tel:${d.client.phone}`} className="flex items-center gap-1.5 text-primary hover:underline"><Phone className="h-3.5 w-3.5" />{d.client.phone}</a>}
              {adresse && <p className="text-muted-foreground">{adresse}</p>}
              {d.project && <p>Projet : <Link href={`/projets/${d.project.id}`} className="hover:underline">{d.project.name}</Link></p>}
              {d.quote && <p>Soumission : <Link href={`/devis/${d.quote.id}`} className="hover:underline">{d.quote.numero}</Link></p>}
            </CardContent>
          </Card>
          {g.lignes.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Garanties du contrat</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {g.lignes.map((l, i) => (
                    <li key={i}>
                      <p className="font-medium">{l.travaux}</p>
                      <p className="text-xs text-muted-foreground">{l.dureeMois} mois · {ETAT_LIGNE[l.etat] ?? l.etat}{l.expiration ? ` · jusqu'au ${l.expiration}` : ""} · {l.visitesMax} visite{l.visitesMax > 1 ? "s" : ""} incluse{l.visitesMax > 1 ? "s" : ""}</p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
