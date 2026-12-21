/* eslint-disable @next/next/no-img-element -- photos servies par /api/public/prix-projet (taille inconnue, réencodées) */
import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { getIdentite } from "@/lib/organisation/parametres";
import { libelleTypePiece } from "@/lib/fiches/types";
import { mmEnTexte } from "@/lib/fiches/unites";
import { lien3dActif, lienProjetExpire, verifierReponseProjet } from "@/lib/sous-traitants/prix-projet";
import { lien3dSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { plansAnonymes } from "@/lib/sous-traitants/plans-projet";
import type { TravailDemande } from "@/lib/sous-traitants/travaux-specialites";
import { CadreSousTraitant } from "../../../cadre";
import { FormulairePrixProjet } from "./formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Demande de prix", robots: { index: false, follow: false } };

const DIRECTION: Record<string, string> = { N: "nord", S: "sud", E: "est", O: "ouest" };
const pieds = (mm: number) => {
  const po = Math.round(mm / 25.4);
  return `${Math.floor(po / 12)} pi ${po % 12} po`;
};

/**
 * Page publique du PROJET pour un sous-traitant (lien signé du courriel de demande de prix, 90 jours) : dossier
 * technique (secteur, photos avant, résultat visé, mesures, devis) et formulaire « prix + délai + conditions + pièce
 * jointe ». JAMAIS d'info du client : ni nom, ni adresse, ni coordonnées ; les photos sont réencodées sans métadonnées
 * et servies sous un nom neutre ; le nom de la fiche n'est pas montré (type de pièce seulement).
 */
async function PageProjetOrg({ params }: { params: { id: string; sig: string } }) {
  if (!verifierReponseProjet(params.id, params.sig)) notFound();
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: params.id }, include: { demande: true, sousTraitant: { select: { nom: true } } } });
  if (!r || !r.envoyeAt || lienProjetExpire(r.envoyeAt)) notFound();
  const d = r.demande;
  const identite = await getIdentite();
  const travaux = d.travaux as unknown as TravailDemande[];
  const fiches = d.ficheIds.length
    ? await db.fichePiece.findMany({ where: { id: { in: d.ficheIds } }, select: { id: true, type: true, hauteurPlafondMm: true, murs: { orderBy: { ordre: "asc" }, select: { direction: true, longueurMm: true } } } })
    : [];
  // Plans cotés et élévations tirés de la copie neutre du relevé (aucune info du client ; absents au moindre doute).
  const plans = await plansAnonymes(fiches.map((f) => f.id));
  const img = (docId: string) => `/api/public/prix-projet/${r.id}/${params.sig}/image/${docId}`;
  // 3D anonyme en lecture seule (H1) : lien propre, coupé par l'équipe ou expiré avec la demande
  const lien3d = lien3dActif(d, r.envoyeAt) ? lien3dSousTraitant(r.id) : null;
  const reponse = r.statut === "REPONDUE" || r.statut === "REFUSEE" ? { statut: r.statut, montant: r.montant === null ? null : Number(r.montant), delai: r.delai } : null;

  return (
    <CadreSousTraitant sousTitre={`Demande de prix · réf. ${d.ref}`} identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm" data-projet-sous-traitant>
        <h1 className="text-xl font-bold tracking-tight">Projet : {d.specialite.toLowerCase()}{d.secteur ? ` à ${d.secteur}` : ""}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {r.sousTraitant.nom} — voici le dossier du projet pour lequel {identite.nom} aimerait votre prix.
          {d.delaiSouhaite ? ` Délai souhaité : ${d.delaiSouhaite}.` : ""}
        </p>
        <ul className="mt-4 space-y-2 text-sm">
          {travaux.map((t, i) => (
            <li key={i}>
              <span className="font-medium">{t.libelle}</span>
              {t.details.length > 0 && <span className="text-muted-foreground"> — {t.details.join(" · ")}</span>}
              {t.materiaux.length > 0 && <ul className="ml-4 list-disc text-muted-foreground">{t.materiaux.map((m) => <li key={m}>{m}</li>)}</ul>}
            </li>
          ))}
        </ul>
      </section>

      {lien3d && (
        <section className="space-y-2 rounded-xl border bg-card p-6 shadow-sm" data-lien-3d>
          <h2 className="font-semibold">La pièce en 3D</h2>
          <p className="text-sm text-muted-foreground">Tournez autour de la pièce, ouvrez les armoires et consultez le plan coté. Maquette d&apos;intention : les mesures sur place font foi.</p>
          <a href={lien3d} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">Voir la pièce en 3D</a>
        </section>
      )}

      {d.photoIds.length > 0 && (
        <section className="space-y-3 rounded-xl border bg-card p-6 shadow-sm">
          <h2 className="font-semibold">La pièce aujourd&apos;hui</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {d.photoIds.map((id) => <img key={id} src={img(id)} alt="Photo de la pièce avant les travaux" className="w-full rounded-lg border" loading="lazy" />)}
          </div>
        </section>
      )}

      {d.renduIds.length > 0 && (
        <section className="space-y-3 rounded-xl border bg-card p-6 shadow-sm">
          <h2 className="font-semibold">Le résultat visé</h2>
          <p className="text-xs text-muted-foreground">Images d&apos;inspiration générées par IA à partir de la pièce et des matériaux choisis : la direction, pas un plan exact.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {d.renduIds.map((id) => <img key={id} src={img(id)} alt="Image d'inspiration du résultat visé" className="w-full rounded-lg border" loading="lazy" />)}
          </div>
        </section>
      )}

      {fiches.some((f) => f.murs.some((m) => m.longueurMm) || f.hauteurPlafondMm) && (
        <section className="space-y-3 rounded-xl border bg-card p-6 shadow-sm">
          <h2 className="font-semibold">Mesures</h2>
          {fiches.map((f) => (
            <div key={f.id} className="text-sm">
              <p className="font-medium">{libelleTypePiece(f.type)}</p>
              <ul className="ml-4 list-disc text-muted-foreground">
                {f.hauteurPlafondMm ? <li>Hauteur du plafond : {pieds(f.hauteurPlafondMm)} ({mmEnTexte(f.hauteurPlafondMm, "po")})</li> : null}
                {f.murs.filter((m) => m.longueurMm).map((m, i) => (
                  <li key={i}>Mur {i + 1} ({DIRECTION[m.direction] ?? m.direction}) : {pieds(m.longueurMm!)}</li>
                ))}
              </ul>
              {plans.get(f.id) && (
                <div className="mt-3 space-y-3" data-plans-releve={f.id}>
                  <div className="overflow-x-auto rounded-lg border bg-white p-2 [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-2xl" dangerouslySetInnerHTML={{ __html: plans.get(f.id)!.plan }} />
                  {plans.get(f.id)!.elevations.length > 0 && (
                    <details className="rounded-lg border p-2">
                      <summary className="cursor-pointer text-sm font-medium">Vue de face de chaque mur ({plans.get(f.id)!.elevations.length})</summary>
                      <div className="mt-2 space-y-3">
                        {plans.get(f.id)!.elevations.map((svg, i) => (
                          <div key={i} className="overflow-x-auto rounded border bg-white p-2 [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-2xl" dangerouslySetInnerHTML={{ __html: svg }} />
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Mesures prises sur place ; à confirmer lors de votre visite si nécessaire.</p>
        </section>
      )}

      <section className="space-y-2 rounded-xl border bg-card p-6 shadow-sm">
        <h2 className="font-semibold">Devis technique</h2>
        <pre className="whitespace-pre-wrap font-sans text-sm">{d.devis}</pre>
      </section>

      <FormulairePrixProjet id={r.id} sig={params.sig} reponse={reponse} />
    </CadreSousTraitant>
  );
}

export default async function PageProjet(props: { params: { id: string; sig: string } }) {
  return dansOrgDeLigne("ReponsePrixProjet", "id", props.params.id, () => PageProjetOrg(props), pageIndisponible);
}
