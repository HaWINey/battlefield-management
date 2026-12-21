import { imagesConception, mentionConception, type ConceptionSoumission } from "@/lib/configurateur-3d/conception-soumission";

/**
 * « Votre conception » sur la page de signature (G3) : image réaliste, vues 3D, choix en mots, correspondance options ↔
 * combinaisons du client. Affichée seulement quand la soumission est liée à un configurateur 3D. Jamais de prix.
 * `base` : adresse des images (route publique signée, …/conception/<n>).
 */
export function ConceptionSignature({ conception, base, entreprise }: { conception: ConceptionSoumission; base: string; entreprise: string }) {
  return (
    <section className="rounded-lg border bg-card p-4" data-votre-conception>
      <h2 className="text-lg font-semibold">Votre conception{conception.titre ? ` · ${conception.titre}` : ""}</h2>
      {imagesConception(conception).length > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {imagesConception(conception).map((im, i) => (
            <figure key={i} className={i === 0 && conception.realiste ? "sm:col-span-3" : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element -- image de la soumission servie par la route publique signée */}
              <img src={`${base}/${i + 1}`} alt={im.legende || `Conception, image ${i + 1}`} loading="lazy" className="h-auto w-full rounded-md border" />
              {im.legende && <figcaption className="mt-1 text-xs text-muted-foreground">{im.legende}</figcaption>}
            </figure>
          ))}
        </div>
      )}
      {conception.recap.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-muted-foreground">Vos choix</p>
          <ul className="mt-1 grid list-disc gap-x-6 gap-y-0.5 pl-5 text-sm sm:grid-cols-2">
            {conception.recap.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
        </div>
      )}
      {conception.correspondances.map((x) => (
        <div key={x.option} className="mt-3 text-sm">
          <p className="font-medium">Option {x.option} · {x.combinaison}</p>
          <ul className="list-disc pl-5 text-muted-foreground">{x.lignes.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      ))}
      <p className="mt-3 text-xs text-muted-foreground">{mentionConception(entreprise)}</p>
    </section>
  );
}
