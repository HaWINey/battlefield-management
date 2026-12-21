/**
 * Rapport d'accident de véhicule en LECTURE (étape c, 2026-12-11) : téléphone de l'employé (/m/sst/accident/[id]) et
 * bureau (/sante-securite/accidents/[id]). Composant serveur, données de lireAccident() (accès déjà vérifié).
 */
import { formatDateTime } from "@/lib/utils";
import { CATEGORIES_PHOTOS, LIBELLE_CATEGORIE_PHOTO } from "@/lib/flotte/accident-regles";
import type { lireAccident } from "@/lib/flotte/accident";

export type RapportLu = NonNullable<Awaited<ReturnType<typeof lireAccident>>>;

export const LIBELLE_STATUT_ACCIDENT: Record<string, string> = { BROUILLON: "Brouillon", SOUMIS: "Soumis", TRAITE: "Traité" };

const jourLong = (d: Date | null) =>
  d ? new Date(d).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "Date non précisée";
const ouiNon = (b: boolean) => (b ? "Oui" : "Non");

function Ligne({ libelle, valeur }: { libelle: string; valeur: React.ReactNode }) {
  const vide = valeur === null || valeur === undefined || valeur === "";
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{libelle}</dt>
      <dd className="whitespace-pre-wrap break-words">{vide ? <span className="text-muted-foreground">Non précisé</span> : valeur}</dd>
    </div>
  );
}

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{titre}</h2>
      <dl>{children}</dl>
    </section>
  );
}

export function RapportLecture({ a }: { a: RapportLu }) {
  return (
    <div className="space-y-4">
      <Bloc titre="Quand et où">
        <Ligne libelle="Date" valeur={`${jourLong(a.date)}${a.heure ? `, ${a.heure.replace(":", " h ")}` : ""}`} />
        <Ligne libelle="Lieu" valeur={a.lieu} />
        <Ligne libelle="Météo et chaussée" valeur={a.meteoChaussee} />
      </Bloc>
      <Bloc titre="Notre véhicule">
        <Ligne libelle="Camion" valeur={a.camion} />
        {a.vehicle?.assureur && <Ligne libelle="Assureur" valeur={`${a.vehicle.assureur}${a.vehicle.numeroPolice ? `, police ${a.vehicle.numeroPolice}` : ""}`} />}
        {a.vehicle?.ligneReclamation && <Ligne libelle="Réclamations" valeur={<a href={`tel:${a.vehicle.ligneReclamation.replace(/[^\d+]/g, "")}`} className="underline">{a.vehicle.ligneReclamation}</a>} />}
        <Ligne libelle="Conducteur" valeur={a.conducteurNom} />
        <Ligne libelle="Passagers" valeur={a.passagers} />
        <Ligne libelle="Remorque attelée" valeur={ouiNon(a.remorqueAttelee)} />
        <Ligne libelle="Camion remorqué" valeur={ouiNon(a.camionRemorque)} />
      </Bloc>
      <Bloc titre="L'autre véhicule">
        <Ligne libelle="Conducteur" valeur={a.autreConducteur} />
        <Ligne libelle="Téléphone" valeur={a.autreTelephone ? <a href={`tel:${a.autreTelephone.replace(/[^\d+]/g, "")}`} className="underline">{a.autreTelephone}</a> : null} />
        <Ligne libelle="Permis" valeur={a.autrePermis} />
        <Ligne libelle="Propriétaire" valeur={a.autreProprietaire} />
        <Ligne libelle="Véhicule" valeur={a.autreVehicule} />
        <Ligne libelle="Plaque" valeur={a.autrePlaque} />
        <Ligne libelle="Assureur" valeur={a.autreAssureur} />
        <Ligne libelle="N° de police" valeur={a.autrePolice} />
      </Bloc>
      <Bloc titre="Police">
        <Ligne libelle="Sur place" valeur={ouiNon(a.policeSurPlace)} />
        {a.policeSurPlace && <Ligne libelle="N° d'événement" valeur={a.numeroEvenement} />}
        {a.policeSurPlace && <Ligne libelle="Agent" valeur={a.agent} />}
      </Bloc>
      <Bloc titre="Blessés">
        <Ligne libelle="Blessés" valeur={ouiNon(a.blesses)} />
        {a.blesses && <Ligne libelle="Détail" valeur={a.blessesDetail} />}
        {a.registre.length > 0 && <Ligne libelle="Registre" valeur={a.registre.map((r) => `n° ${r.numero} (${r.travailleurNom})`).join(", ")} />}
      </Bloc>
      <Bloc titre="Témoins">
        {a.temoins.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun témoin noté.</p>
        ) : (
          a.temoins.map((t, i) => (
            <Ligne key={i} libelle={`Témoin ${i + 1}`} valeur={<>{t.nom}{t.telephone && <>, <a href={`tel:${t.telephone.replace(/[^\d+]/g, "")}`} className="underline">{t.telephone}</a></>}</>} />
          ))
        )}
      </Bloc>
      <Bloc titre="Ce qui s'est passé">
        <Ligne libelle="Description" valeur={a.description} />
        <Ligne libelle="Dommages" valeur={a.dommages} />
        <Ligne libelle="Constat amiable" valeur={ouiNon(a.constatRempli)} />
      </Bloc>
      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Photos ({a.photos.length})</h2>
        {a.photos.length === 0 && <p className="text-sm text-muted-foreground">Aucune photo.</p>}
        {CATEGORIES_PHOTOS.map((cat) => {
          const liste = a.photos.filter((p) => p.categorie === cat);
          if (!liste.length) return null;
          return (
            <div key={cat} className="mb-3">
              <p className="mb-1 text-sm font-medium">{LIBELLE_CATEGORIE_PHOTO[cat]}</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {liste.map((p) => (
                  <a key={p.id} href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-md border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/files/${p.id}?w=320`} alt={p.nom} className="h-full w-full object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
            </div>
          );
        })}
      </section>
      <Bloc titre="Signature">
        <Ligne libelle="Statut" valeur={LIBELLE_STATUT_ACCIDENT[a.statut] ?? a.statut} />
        <Ligne libelle="Signé par" valeur={a.signedName} />
        <Ligne libelle="Signé le" valeur={a.signedAt ? formatDateTime(a.signedAt) : null} />
        {a.signatureImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.signatureImage} alt="Signature du conducteur" className="mt-2 h-24 rounded border bg-white" />
        )}
        <Ligne libelle="Rempli par" valeur={a.creeParNom} />
      </Bloc>
    </div>
  );
}
