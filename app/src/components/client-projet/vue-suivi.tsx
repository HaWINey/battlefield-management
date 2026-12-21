import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import type { DonneesSuivi } from "@/lib/projects/suivi-client";

/**
 * Corps de la page de suivi du client (lot 7.1) : rendu PUR des données de `lireSuiviClient`, partagé par la page
 * publique /suivi/<projet>/<sig> et l'aperçu « ce que le client voit » de la fiche du projet. Aucun composant `poste/`,
 * couleurs par les jetons du thème (la page publique les remplace par l'identité de l'entreprise).
 */

const jour = (j: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) =>
  new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { ...o, timeZone: "UTC" });
const jourLong = (j: string) => jour(j, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const argent = (n: number) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n);
const heure = (h: string) => (/^\d{2}:\d{2}$/.test(h) ? `${Number(h.slice(0, 2))} h${h.slice(3) === "00" ? "" : ` ${h.slice(3)}`}` : h);

function Puce({ etat }: { etat: "fait" | "en_cours" | "a_venir" }) {
  if (etat === "fait") return <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label="Fait" />;
  if (etat === "en_cours") return <CircleDot className="h-5 w-5 text-primary" aria-label="En cours" />;
  return <Circle className="h-5 w-5 text-muted-foreground" aria-label="À venir" />;
}

export function VueSuivi({ d, urlPhoto, telephone, telLien, courriel, conception3d }: {
  d: DonneesSuivi;
  /** Adresse d'une photo (route publique signée, ou /api/files dans le CRM). */
  urlPhoto: (id: string, largeur: 480 | 1600) => string;
  telephone: string;
  telLien: string;
  courriel: string | null;
  /** 3D signée en lecture seule (page publique, I5) ; ailleurs (aperçu du CRM), un lien vers la page de la conception. */
  conception3d?: React.ReactNode;
}) {
  return (
    <div className="space-y-6" data-vue-suivi>
      {/* Étape */}
      <section className="rounded-lg border bg-card p-5">
        <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">Où en sont vos travaux</p>
        <p className="mt-1 text-2xl font-light tracking-tight" data-etape>{d.etape.titre}</p>
        {d.etape.detail && <p className="mt-1 text-sm text-muted-foreground">{d.etape.detail}</p>}

        {d.jalons.length > 0 && (
          <ol className="mt-5 grid gap-3 sm:grid-flow-col sm:auto-cols-fr" data-jalons>
            {d.jalons.map((j) => (
              <li key={j.cle} className="flex items-start gap-2 sm:flex-col sm:items-center sm:text-center">
                <Puce etat={j.etat} />
                <div>
                  <p className={j.etat === "a_venir" ? "text-sm text-muted-foreground" : "text-sm font-medium"}>{j.libelle}</p>
                  <p className="text-xs text-muted-foreground">{[j.date ? jour(j.date) : null, j.detail].filter(Boolean).join(" · ") || " "}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Dates */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Début prévu</p>
          <p className="mt-1 font-medium">{d.dates.debut ? jourLong(d.dates.debut) : "À planifier"}</p>
          {d.dates.debut && d.dates.debutAConfirmer && <p className="text-xs text-primary">À confirmer</p>}
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Fin estimée</p>
          <p className="mt-1 font-medium">{d.dates.fin ? jourLong(d.dates.fin) : "À préciser"}</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Arrivée de l&apos;équipe</p>
          <p className="mt-1 font-medium">{d.dates.heureArrivee ? `Vers ${heure(d.dates.heureArrivee)}` : "À préciser"}</p>
          <p className="text-xs text-muted-foreground">les jours de travaux</p>
        </div>
      </section>

      {/* Déroulement */}
      {d.deroulement.length > 0 && (
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-lg font-semibold">Déroulement</h2>
          <ol className="mt-3 space-y-3" data-deroulement>
            {d.deroulement.map((e, i) => (
              <li key={i} className="flex items-start gap-3">
                <Puce etat={e.etat} />
                <div>
                  <p className={e.etat === "fait" ? "text-sm text-muted-foreground" : "text-sm font-medium"}>{e.libelle}</p>
                  <p className="text-xs text-muted-foreground">
                    {e.debut === e.fin ? jourLong(e.debut) : `Du ${jour(e.debut)} au ${jour(e.fin)}`}
                    {e.etat === "en_cours" ? " · en cours" : ""}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Votre conception (I5) : la 3D signée, à côté des photos du chantier */}
      {d.conception && (
        <section className="space-y-3" data-conception-suivi>
          <h2 className="text-lg font-semibold">Votre conception</h2>
          {conception3d ?? (
            <p className="text-sm"><a href={d.conception.lien} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Voir la conception en 3D</a> <span className="text-muted-foreground">({d.conception.libelle.toLowerCase()})</span></p>
          )}
        </section>
      )}

      {/* Photos */}
      {d.photos.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Photos d&apos;avancement</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-photos>
            {d.photos.map((p) => (
              <a key={p.id} href={urlPhoto(p.id, 1600)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- image servie par la route signée (vignette réduite) */}
                <img src={urlPhoto(p.id, 480)} alt={`Photo des travaux du ${jour(p.date)}`} loading="lazy" className="aspect-[4/3] w-full object-cover" />
              </a>
            ))}
          </div>
        </section>
      )}

      {/* À préparer */}
      {d.preparer.length > 0 && (
        <section className="rounded-lg border bg-card p-5">
          <h2 className="text-lg font-semibold">Ce que vous devez préparer</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {d.preparer.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </section>
      )}

      {/* Dépôt et soumission */}
      {(d.depot || d.soumission) && (
        <section className="rounded-lg border bg-card p-5 text-sm">
          <h2 className="text-lg font-semibold">Votre soumission</h2>
          {d.depot && (
            <p className="mt-2" data-depot>
              Dépôt prévu à la soumission : <strong>{argent(d.depot.montant)}</strong> —{" "}
              {d.depot.recu ? <span className="font-medium text-emerald-700">reçu{d.depot.recuLe ? ` le ${jour(d.depot.recuLe)}` : ""}, merci !</span> : <span className="font-medium">attendu</span>}
            </p>
          )}
          {d.soumission && (
            <p className="mt-2">
              <a href={d.soumission.lien} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Voir ma soumission signée ({d.soumission.numero})</a>
            </p>
          )}
        </section>
      )}

      {/* Nous joindre */}
      <section className="rounded-lg border bg-card p-5 text-sm">
        <h2 className="text-lg font-semibold">Une question ?</h2>
        <p className="mt-2">
          Appelez-nous au <a href={telLien} className="font-medium text-primary hover:underline">{telephone}</a>
          {courriel ? <> ou écrivez-nous à <a href={`mailto:${courriel}`} className="font-medium text-primary hover:underline">{courriel}</a></> : null}.
        </p>
      </section>
    </div>
  );
}
