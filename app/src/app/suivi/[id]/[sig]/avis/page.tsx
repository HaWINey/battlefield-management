import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { getIdentite } from "@/lib/organisation/parametres";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { identiteDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { themeDeLOrganisation } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { lavis } from "@/lib/marque/marque";
import { ouvrirAvisPublic } from "@/lib/projects/avis";
import { verifyProjectToken } from "@/lib/public-link";

/** Identité du site public, comme la page de suivi et la page de signature. */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { id: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("Project", "id", params.id, verifyProjectToken(params.id, params.sig));
  return { title: { absolute: identite ? `Votre avis | ${identite.nom}` : "Votre avis" }, robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
}

/**
 * Page PUBLIQUE « votre avis » : les photos avant / après choisies par l'entreprise, à enregistrer pour les joindre à
 * l'avis Google, et le bouton de l'avis. Lecture seule, lien signé du projet (le même jeton que la page de suivi).
 * Jeton invalide ou projet inconnu : le même 404. Aucun prix, aucune donnée interne.
 */
async function PageAvisOrg({ params }: { params: { id: string; sig: string } }) {
  noStore();
  const d = await ouvrirAvisPublic(params.id, params.sig);
  if (!d) notFound();
  const identite = await getIdentite();
  const marque = identite.marque;
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const base = `/api/public/suivi/${encodeURIComponent(params.id)}/${encodeURIComponent(params.sig)}/avis-photo`;
  const groupes = [{ titre: "Avant", ids: d.avant }, { titre: "Après", ids: d.apres }].filter((g) => g.ids.length > 0);

  return (
    <div style={marque.operatrice ? THEME_OPERATRICE : undefined} className="flex min-h-screen flex-col bg-background text-foreground" data-page-avis>
      <StyleMarque theme={themeOrg} />
      <header className="border-b" style={{ backgroundColor: lavis(marque) }}>
        <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">{identite.nom}</p>
          <h1 className="mt-2 text-3xl font-light tracking-tight sm:text-4xl">Merci{d.prenom ? `, ${d.prenom}` : ""} !</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Ça a été un plaisir de réaliser votre projet ({d.nomProjet}). Si vous êtes satisfait, un avis Google nous aide énormément.
            {groupes.length > 0 ? " Voici vos photos avant / après : enregistrez celles que vous aimez, puis ajoutez-les à votre avis." : ""}
          </p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-8">
        {groupes.length > 0 && (
          <ol className="space-y-1 rounded-lg border bg-card p-4 text-sm">
            <li><strong>1.</strong> Enregistrez vos photos préférées (bouton sous chaque photo).</li>
            <li><strong>2.</strong> Touchez « Laisser mon avis sur Google ».</li>
            <li><strong>3.</strong> Dans Google, touchez « Ajouter des photos » et choisissez-les.</li>
          </ol>
        )}
        {groupes.map((g) => (
          <section key={g.titre}>
            <h2 className="mb-3 text-lg font-semibold">{g.titre}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {g.ids.map((id) => (
                <figure key={id} className="overflow-hidden rounded-lg border bg-card">
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo servie par la route publique signée */}
                  <img src={`${base}/${id}?w=480`} alt={`Photo ${g.titre.toLowerCase()} les travaux`} loading="lazy" className="aspect-square w-full object-cover" />
                  <a href={`${base}/${id}?dl=1`} download className="flex min-h-11 items-center justify-center border-t text-sm font-medium text-primary hover:bg-muted">Enregistrer la photo</a>
                </figure>
              ))}
            </div>
          </section>
        ))}
        {d.lienGoogle ? (
          <a href={d.lienGoogle} target="_blank" rel="noreferrer noopener" className="flex min-h-14 items-center justify-center rounded-lg bg-primary px-6 text-base font-semibold text-primary-foreground">
            ⭐ Laisser mon avis sur Google
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">Le lien de l&apos;avis Google n&apos;est pas encore configuré : écrivez-nous et nous vous l&apos;enverrons.</p>
        )}
        <p className="text-center text-xs text-muted-foreground">Merci de votre confiance. {identite.signature}</p>
      </main>
    </div>
  );
}

export default async function PageAvis(a: { params: { id: string; sig: string } }) {
  if (!verifyProjectToken(a.params.id, a.params.sig)) notFound();
  return dansOrgDeLigne("Project", "id", a.params.id, () => PageAvisOrg(a), pageIndisponible);
}
