import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CalendarRange, CheckCircle2, Clock, FileText, Folder, MapPin, Ruler } from "lucide-react";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { nomEntreprise } from "@/lib/portail/entreprise";
import { detailProjet, type DeclarationPortail } from "@/lib/portail/lecture";
import { tracerPortail } from "@/lib/portail/trace";
import { libellesFichesPubliques } from "@/lib/portail/nom-chantier";
import { dateCourte, dateHeure, tailleLisible } from "@/lib/portail/format";
import { Badge } from "@/components/ui/badge";
import { DeclarerAvancement, EnvoyerPhotos, SignalerProbleme } from "../../formulaires";
import { MesPhotos } from "../../mes-photos";

export const dynamic = "force-dynamic";

const STATUT_DECL: Record<DeclarationPortail["statut"], string> = { EN_ATTENTE: "en attente de confirmation", APPROUVEE: "confirmée", REFUSEE: "refusée" };

function Section({ titre, icone, children }: { titre: string; icone: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">{icone}{titre}</h2>
      {children}
    </section>
  );
}

/** Un chantier attitré. Le rattachement est vérifié par la lecture : projet non attitré → introuvable. */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function ChantierPortail(a0: Parameters<typeof ChantierPortailOrg>[0]) {
  return dansPortail((compte, orgId) => ChantierPortailOrg(a0, compte, orgId));
}

async function ChantierPortailOrg({ params }: { params: { id: string } }, compte: ComptePortail, orgId: string) {
  const d = await detailProjet(compte.id, params.id);
  const nom = await nomEntreprise(orgId);
  if (!d) notFound();
  await tracerPortail(d.compte, `chantier consulté « ${d.projet.nom} »`, "UPDATE");
  const p = d.projet;
  // Fiches : type de pièce seulement (le nom de la fiche est un texte libre qui peut contenir le nom du client, L1-06).
  const libellesFiches = libellesFichesPubliques(d.fiches);

  return (
    <div className="space-y-5" data-page-chantier={p.id}>
      <Link href="/portail" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Mes chantiers
      </Link>
      <div>
        <h1 className="text-xl font-bold tracking-tight">{p.nom}</h1>
        <div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
          <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{[p.adresse, p.ville].filter(Boolean).join(", ") || "Adresse à venir"}</span>
          <span className="inline-flex items-center gap-1.5"><CalendarRange className="h-4 w-4" />{dateCourte(p.date_debut)} → {dateCourte(p.date_fin)}</span>
          <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" />Arrivée prévue à {p.heure_arrivee}</span>
        </div>
      </div>

      <Section titre="Mes tâches" icone={<CheckCircle2 className="h-4 w-4" />}>
        {d.taches.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune tâche ne vous est encore confiée sur ce chantier.</p>
        ) : (
          <ul className="space-y-4" data-mes-taches>
            {d.taches.map((t) => {
              const enAttente = t.declarations.find((x) => x.statut === "EN_ATTENTE");
              return (
                <li key={t.id} className="border-b pb-4 last:border-0 last:pb-0" data-tache={t.id}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <p className="font-medium">{t.nom}</p>
                    <span className="text-sm text-muted-foreground">{dateCourte(t.date_debut)} → {dateCourte(t.date_fin)}</span>
                    <Badge variant="outline" className="ml-auto">{t.progression} %</Badge>
                  </div>
                  {t.precedentes.length > 0 && (
                    <ul className="mt-1 text-xs text-muted-foreground" data-precedentes>
                      {t.precedentes.map((pr, i) => (
                        <li key={i}>
                          Avant vous : {pr.nom} — {pr.faite ? "terminé" : `fin prévue le ${dateCourte(pr.date_fin)}`}
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.declarations[0] && (
                    <p className="mt-1 text-xs" data-derniere-declaration>
                      Dernière déclaration : {t.declarations[0].terminee ? "terminé" : `${t.declarations[0].progression} %`} ({STATUT_DECL[t.declarations[0].statut]}
                      {t.declarations[0].motif_refus ? ` : ${t.declarations[0].motif_refus}` : ""})
                    </p>
                  )}
                  <div className="mt-2">
                    {enAttente ? (
                      <p className="text-xs text-muted-foreground">Une déclaration attend déjà la confirmation de {nom}.</p>
                    ) : (
                      <DeclarerAvancement tacheId={t.id} progressionActuelle={t.progression} nomEntreprise={nom} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section titre="Plans et documents" icone={<FileText className="h-4 w-4" />}>
        {d.documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun document partagé pour l&apos;instant.</p>
        ) : (
          <ul className="space-y-1 text-sm" data-documents>
            {d.dossiers
              .filter((x) => d.documents.some((doc) => doc.dossier_id === x.id))
              .map((x) => (
                <li key={x.id}>
                  {x.profondeur > 0 && <p className="mt-2 flex items-center gap-1 text-xs font-medium text-muted-foreground"><Folder className="h-3.5 w-3.5" />{x.nom}</p>}
                  <ul>
                    {d.documents.filter((doc) => doc.dossier_id === x.id).map((doc) => (
                      <li key={doc.id}>
                        <a href={`/api/portail/fichiers/${doc.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded px-1 py-1.5 hover:bg-muted" data-document={doc.id}>
                          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">{doc.nom}</span>
                          <span className="text-xs text-muted-foreground">{tailleLisible(doc.taille)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
          </ul>
        )}
      </Section>

      {d.fiches.length > 0 && (
        <Section titre="Fiches de mesures" icone={<Ruler className="h-4 w-4" />}>
          <ul className="space-y-1 text-sm" data-fiches>
            {d.fiches.map((f, i) => (
              <li key={f.id}>
                <Link href={`/portail/fiches/${f.id}`} className="block rounded px-1 py-1.5 text-primary hover:bg-muted">
                  {libellesFiches[i]}{f.mesure_le ? ` — mesurée le ${dateCourte(f.mesure_le)}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {d.punch.length > 0 && (
        <Section titre="Corrections à faire (punch list)" icone={<AlertTriangle className="h-4 w-4" />}>
          <ul className="list-disc space-y-1 pl-5 text-sm" data-punch>
            {d.punch.map((i) => (
              <li key={i.id}>{i.description} <span className="text-xs text-muted-foreground">({i.statut === "FAIT" ? "fait" : "à faire"})</span></li>
            ))}
          </ul>
        </Section>
      )}

      <Section titre="Photos du chantier" icone={<FileText className="h-4 w-4" />}>
        <EnvoyerPhotos projetId={p.id} />
        <MesPhotos photos={d.envois.slice(0, 120).map((e) => ({ id: e.id, nom: e.nom, quand: dateHeure(e.cree_le) }))} />
      </Section>

      <Section titre="Un problème sur le chantier?" icone={<AlertTriangle className="h-4 w-4" />}>
        <SignalerProbleme projetId={p.id} nomEntreprise={nom} />
        {d.signalements.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm" data-signalements>
            {d.signalements.map((s) => (
              <li key={s.id}>
                <Link href={`/portail/signalements/${s.id}`} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-muted">
                  <span className="min-w-0 flex-1 truncate">{s.titre}</span>
                  <Badge variant={s.statut === "RESOLU" ? "outline" : "default"}>{s.statut === "RESOLU" ? "réglé" : "ouvert"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
