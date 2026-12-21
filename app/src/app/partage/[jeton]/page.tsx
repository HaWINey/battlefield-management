import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText, Film, Folder, Image as ImageIcon, Music } from "lucide-react";
import { compterVue, contenuPublic, resoudrePartage } from "@/lib/fichiers/partage";
import { formatDate } from "@/lib/utils";
import { getIdentite } from "@/lib/organisation/parametres";
import { themeDeLOrganisation } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { organisationDisponible } from "@/lib/organisation/statut";
import { orgDeLigne } from "@/lib/organisation/ligne";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fichiers partagés", robots: { index: false, follow: false } };

/**
 * Page PUBLIQUE d'un lien de partage (sans compte) : aperçu des fichiers partagés, téléchargement
 * seulement si le lien le permet. Lien inconnu, révoqué ou expiré → le même message (on ne dit pas
 * lequel). N'affiche que le nom, la taille et la date des fichiers — aucune autre donnée du CRM.
 */
export default async function PartagePublic({ params, searchParams }: { params: { jeton: string }; searchParams?: { d?: string } }) {
  const p = await resoudrePartage(params.jeton);
  if (p && !(await organisationDisponible(p.organizationId))) return <PageIndisponible />; // module 13 R15/R17
  // Organisation du lien (module 13 R23 : le nom et le thème de l'entreprise qui partage). Lien révoqué ou expiré :
  // l'organisation de la ligne ; jeton inconnu → nom neutre (audit M3 : jamais l'opératrice par défaut, jamais de 500).
  const orgLien = p?.organizationId ?? (/^[A-Za-z0-9_-]{20,64}$/.test(params.jeton) ? await orgDeLigne("PartageFichier", "jeton", params.jeton) : null);
  const nom = orgLien ? (await getIdentite(orgLien)).nom : "l'entreprise qui vous l'a envoyé";
  const theme = p ? await themeDeLOrganisation(p.organizationId) : null;
  const contenu = p ? await contenuPublic(p, searchParams?.d && /^[A-Za-z0-9_-]{1,64}$/.test(searchParams.d) ? searchParams.d : null) : null;
  if (!p || !contenu) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-2 p-6 text-center" data-partage="invalide">
        <h1 className="text-xl font-semibold">Ce lien n&apos;est plus valide</h1>
        <p className="text-sm text-muted-foreground">Il a peut-être expiré ou été retiré. Demandez un nouveau lien à {nom}.</p>
      </main>
    );
  }
  if (!searchParams?.d) await compterVue(p.id, p.organizationId);
  const base = `/api/public/partage/${params.jeton}`;
  const lien = (dossier: string | null) => (dossier ? `/partage/${params.jeton}?d=${dossier}` : `/partage/${params.jeton}`);
  return (
    <main className="mx-auto min-h-dvh max-w-6xl p-4 md:p-8" data-partage={contenu.telechargement ? "telechargement" : "lecture"}>
      <StyleMarque theme={theme} />
      <header className="mb-6 border-b pb-4">
        <p className="text-xs font-medium uppercase tracking-widest text-primary">{nom} · Fichiers partagés</p>
        <h1 className="mt-1 text-2xl font-semibold">{contenu.titre}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {contenu.telechargement ? "Vous pouvez consulter et télécharger ces fichiers." : "Consultation seulement."}
          {contenu.expireLe && ` Lien valide jusqu'au ${formatDate(contenu.expireLe)}.`}
        </p>
        {contenu.fil.length > 1 && (
          <nav aria-label="Dossiers" className="mt-3 flex flex-wrap gap-1 text-sm">
            {contenu.fil.map((f, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <span className="text-muted-foreground">›</span>}
                <Link href={lien(f.dossier)} className="hover:underline">{f.nom}</Link>
              </span>
            ))}
          </nav>
        )}
      </header>

      {contenu.dossiers.length > 0 && (
        <div className="mb-4 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2">
          {contenu.dossiers.map((d) => (
            <Link key={d.id} href={lien(d.id)} className="flex items-center gap-2 rounded-lg border p-3 hover:border-primary/50">
              <Folder className="h-5 w-5 text-primary/70" /> <span className="truncate text-sm font-medium">{d.nom}</span>
            </Link>
          ))}
        </div>
      )}

      {contenu.fichiers.length === 0 && contenu.dossiers.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Aucun fichier pour l&apos;instant.</p>}

      <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
        {contenu.fichiers.map((f) => {
          const I = f.apercu === "video" ? Film : f.apercu === "audio" ? Music : f.apercu === "image" ? ImageIcon : FileText;
          return (
            <li key={f.id} className="overflow-hidden rounded-lg border bg-card" data-fichier-partage>
              <a href={`${base}/${f.id}`} target="_blank" rel="noreferrer" className="block">
                <span className="flex aspect-[4/3] items-center justify-center bg-muted/40">
                  {f.apercu === "image" ? <img src={`${base}/${f.id}?w=480`} alt={f.nom} loading="lazy" className="h-full w-full object-cover" /> : <I className="h-10 w-10 text-muted-foreground" />}
                </span>
              </a>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium" title={f.nom}>{f.nom}</span>
                  <span className="block text-[11px] text-muted-foreground">{formatDate(f.date)}</span>
                </span>
                {contenu.telechargement && (
                  <a href={`${base}/${f.id}?download=1`} aria-label={`Télécharger ${f.nom}`} className="rounded p-1 hover:bg-muted"><Download className="h-4 w-4" /></a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
