/**
 * Recherche du courriel des partenaires importés de Google Places (qui ne donne
 * aucun courriel) : on lit l'accueil du site de l'entreprise (repli /contact),
 * en respectant robots.txt — même moteur que l'import de courtiers par site.
 * Job ENRICH_PARTENAIRES : quelques sites par passage du worker, puis il se
 * replanifie 1 min plus tard tant qu'il en reste (handler partagé /jobs et /poll).
 */

import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { importerCourtiersDepuisSites } from "@/lib/scrapers/courtiers";

export const TYPE_JOB_ENRICH_PARTENAIRES = "ENRICH_PARTENAIRES";
const LOT = 5;

const aChercher: Prisma.ReferrerWhereInput = { website: { not: null }, email: null, webVerifieAt: null };

/**
 * Adresses qui ne sont JAMAIS un contact. Vu le 2026-10-31 sur de vrais sites de designers :
 * un site Wix contient ~15 clés techniques « <empreinte>@sentry-next.wixpress.com » dans son
 * code, et des formulaires affichent « exemple@domaine.com » comme modèle.
 */
const DOMAINE_TECHNIQUE =
  /(^|\.)(sentry\.io|wixpress\.com|wix\.com|example\.(com|org|net)|exemple\.(com|ca)|domain\.com|domaine\.com|yourdomain\.com|votredomaine\.com|mydomain\.com|test\.com)$/i;
const LOCAL_FACTICE = /^(exemple|example|votre|your|prenom|johndoe|john\.doe|jane\.doe)([._-]|$)/i;

export function courrielPlausible(email: string): boolean {
  const [local, domaine] = email.toLowerCase().split("@");
  if (!local || !domaine || !domaine.includes(".")) return false;
  if (DOMAINE_TECHNIQUE.test(domaine)) return false;
  if (/^[a-f0-9]{16,}$/.test(local)) return false; // empreinte / clé technique (ex. Sentry)
  return !LOCAL_FACTICE.test(local);
}

/** Courriel le plus plausible : celui du domaine du site, sinon le premier VRAI courriel trouvé. */
export function choisirCourriel(emails: string[], site: string): string | null {
  const valables = emails.filter(courrielPlausible);
  if (valables.length === 0) return null;
  let hote = "";
  try {
    hote = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    /* site illisible : premier courriel */
  }
  return valables.find((e) => hote && e.toLowerCase().endsWith(`@${hote}`)) ?? valables[0];
}

export async function planifierRechercheCourriels(): Promise<void> {
  const deja = await (await prismaOrg()).db.scheduledJob.count({ where: { type: TYPE_JOB_ENRICH_PARTENAIRES, status: "PENDING" } });
  if (deja > 0) return;
  await (await prismaOrg()).db.scheduledJob.create({
    data: { organizationId: await getOrgId(), type: TYPE_JOB_ENRICH_PARTENAIRES, runAt: new Date(), status: "PENDING", payload: {} },
  });
}

/** "reporte" = il en reste : job remis PENDING dans 1 min (NE PAS clore). */
export async function traiterRechercheCourriels(
  job: { id: string },
  chercher: (urls: string[]) => Promise<{ email: string }[]> = importerCourtiersDepuisSites,
): Promise<"termine" | "reporte"> {
  const lot = await (await prismaOrg()).db.referrer.findMany({ where: aChercher, take: LOT, orderBy: { createdAt: "asc" } });
  for (const r of lot) {
    let email: string | null = null;
    try {
      const trouves = await chercher([r.website!]);
      email = choisirCourriel(trouves.map((t) => t.email), r.website!);
    } catch {
      /* site en erreur : marqué vérifié quand même (pas de boucle) */
    }
    // Un courriel déjà présent ailleurs dans Référencement n'est pas recopié (doublon).
    if (email) {
      const doublon = await (await prismaOrg()).db.referrer.findFirst({
        where: { id: { not: r.id }, email: { equals: email, mode: "insensitive" } },
        select: { id: true },
      });
      if (doublon) email = null;
    }
    await (await prismaOrg()).db.referrer.update({ where: { id: r.id }, data: { webVerifieAt: new Date(), ...(email ? { email } : {}) } });
  }
  const reste = await (await prismaOrg()).db.referrer.count({ where: aChercher });
  if (reste === 0) return "termine";
  await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: new Date(Date.now() + 60_000) } });
  return "reporte";
}
