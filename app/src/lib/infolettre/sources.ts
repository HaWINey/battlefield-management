/**
 * Sources de contenu de l'infolettre :
 *  - projets : photos du dossier « Infolettre » des Fichiers du CRM (L'admin y dépose « Cuisine Lévis - avant.jpg »,
 *    « Cuisine Lévis - après.jpg »…), sinon les réalisations publiques du site de l'entreprise (identite.siteUrl);
 *  - recettes : <site>/recettes (sitemap + og:image);
 *  - historique : numéros précédents (anti-répétition).
 * Les photos des projets du CRM ne sont JAMAIS prises au hasard (reçus, adresses, noms de clients dedans).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { lienImage } from "@/lib/infolettre/liens";
import type { ContenuInfolettre } from "@/lib/infolettre/gabarit";
import type { Historique } from "@/lib/infolettre/controles";
import { getIdentite } from "@/lib/organisation/parametres";

/** Adresse du site public de l'entreprise (pages de réalisations, recettes). */
const siteEntreprise = async () => (await getIdentite()).siteUrl ?? "";

export interface ProjetSource {
  cle: string;
  indice: string; // ce que l'IA sait du projet (nom du fichier / type de réalisation)
  avant: string | null;
  apres: string;
  lien: string;
}

/** Réalisations publiques du site (images vérifiées, aucun client nommé). */
const realisationsSite = (site: string): ProjetSource[] => [
  ...[1, 2, 3].map((n) => ({
    cle: `site:cuisine-${n}`,
    indice: `Rénovation de cuisine (réalisation ${n} du site) : armoires, comptoir, éclairage`,
    avant: lienImage(`site:assets/img/cuisine-avant-${n}-800.webp`),
    apres: lienImage(`site:assets/img/cuisine-apres-${n}-800.webp`),
    lien: `${site}/renovation-cuisine-quebec`,
  })),
  {
    cle: "site:sdb",
    indice: "Rénovation de salle de bain : douche, céramique, vanité",
    avant: lienImage("site:assets/img/sdb-avant-800.webp"),
    apres: lienImage("site:assets/img/sdb-apres-800.webp"),
    lien: `${site}/renovation-salle-de-bain-quebec`,
  },
  {
    cle: "site:pave",
    indice: "Entrée en pavé uni et bordures",
    avant: null,
    apres: lienImage("site:assets/img/pave-apres-800.webp"),
    lien: `${site}/terrassement-quebec`,
  },
  {
    cle: "site:terrassement",
    indice: "Aménagement paysager et terrassement",
    avant: null,
    apres: lienImage("site:assets/img/og-terrassement.jpg"),
    lien: `${site}/terrassement-quebec`,
  },
];

const estImage = (d: { type: string | null; nom: string }) => /^image\//.test(d.type ?? "") || /\.(jpe?g|png|webp|heic)$/i.test(d.nom);
const baseNom = (nom: string) =>
  nom
    .replace(/^.*\//, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/\s*[-_–]\s*(avant|apr[eè]s|after|before)\s*\d*$/i, "")
    .trim();

/** Projets déposés par l'admin dans un dossier nommé « Infolettre » (n'importe où dans les Fichiers). */
async function projetsDuDossier(site: string): Promise<ProjetSource[]> {
  const dossiers = await (await prismaOrg()).db.folder.findMany({ where: { nom: { equals: "Infolettre", mode: "insensitive" } }, select: { id: true } });
  if (!dossiers.length) return [];
  const docs = await (await prismaOrg()).db.document.findMany({
    where: { folderId: { in: dossiers.map((d) => d.id) } },
    select: { id: true, nom: true, type: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const groupes = new Map<string, typeof docs>();
  for (const d of docs.filter(estImage)) {
    const k = baseNom(d.nom);
    groupes.set(k, [...(groupes.get(k) ?? []), d]);
  }
  return [...groupes].map(([nom, ds]) => {
    const avant = ds.find((d) => /avant|before/i.test(d.nom));
    const apres = ds.find((d) => /apr[eè]s|after/i.test(d.nom)) ?? ds.filter((d) => d !== avant).at(-1) ?? ds[0];
    return {
      cle: `doc:${nom.toLowerCase()}`,
      indice: nom,
      avant: avant && avant !== apres ? lienImage(`doc:${avant.id}`) : null,
      apres: lienImage(`doc:${apres.id}`),
      lien: `${site}/#realisations`,
    };
  });
}

export async function projetsDisponibles(): Promise<ProjetSource[]> {
  const site = await siteEntreprise();
  const crm = await projetsDuDossier(site).catch((e) => {
    journal.error("[infolettre] dossier Infolettre:", (e as Error).message);
    return [];
  });
  // Les photos de l'admin d'abord : le site sert de réserve.
  return [...crm, ...realisationsSite(site)];
}

export interface RecetteSource {
  slug: string;
  titre: string;
  url: string;
  image: string;
}

async function lire(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "BattlefieldCRM-infolettre" } });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.text();
}

export async function recettesDisponibles(): Promise<RecetteSource[]> {
  const site = await siteEntreprise();
  if (!site) return [];
  const plan = await lire(`${site}/sitemap.xml`);
  const urls = [...plan.matchAll(/<loc>([^<]*\/recettes\/[^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const res: RecetteSource[] = [];
  for (const url of urls) {
    try {
      const page = await lire(url);
      const titre = /<title>([^<|]+)/.exec(page)?.[1]?.trim();
      const image = /property="og:image" content="([^"]+)"/.exec(page)?.[1] ?? /og:image" content="([^"]+)"/.exec(page)?.[1];
      if (titre && image) res.push({ slug: url.replace(/^.*\/recettes\//, "").replace(/\.html$/, "").replace(/\/$/, ""), titre, url, image });
    } catch (e) {
      journal.error("[infolettre] recette:", (e as Error).message);
    }
  }
  return res;
}

/** Anti-répétition : fenêtre plus courte que le choix disponible, pour ne jamais tout bloquer. */
export async function historique(nbProjets: number, nbRecettes: number): Promise<Historique> {
  const passes = await (await prismaOrg()).db.infolettre.findMany({ where: { statut: "ENVOYEE" }, orderBy: { numero: "desc" }, take: 52, select: { contenu: true } });
  const c = passes.map((p) => p.contenu as unknown as ContenuInfolettre);
  return {
    projets: c.slice(0, Math.max(0, Math.min(8, nbProjets - 1))).map((x) => x.projet?.cle).filter(Boolean),
    recettes: c.slice(0, Math.max(0, Math.min(8, nbRecettes - 1))).map((x) => x.recette?.slug).filter(Boolean),
    sujetsConseil: c.slice(0, 26).map((x) => x.conseil?.sujet).filter(Boolean),
  };
}

/** Noms complets des clients : ils ne doivent jamais apparaître dans le texte. */
export async function nomsClients(): Promise<string[]> {
  const cl = await (await prismaOrg()).db.client.findMany({ select: { name: true } });
  return cl.map((c) => c.name.trim()).filter((n) => n.includes(" "));
}

/** Ce qui s'en vient (pour l'édition sous-traitants) : secteurs des projets planifiés ou en cours. */
export async function chantiersAVenir(): Promise<string[]> {
  const p = await (await prismaOrg()).db.project.findMany({ where: { status: { in: ["PLANIFIE", "EN_COURS"] } }, select: { secteur: true, description: true } });
  const noms: Record<string, string> = { PAYSAGEMENT: "aménagement paysager", EXCAVATION: "excavation", PAVAGE: "pavé", CONSTRUCTION: "rénovation intérieure" };
  return [...new Set(p.map((x) => (x.secteur ? noms[x.secteur] : null)).filter((x): x is string => !!x))];
}
