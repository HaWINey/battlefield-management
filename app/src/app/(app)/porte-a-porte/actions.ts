"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, chantier F) — découpe automatique d'un territoire en N secteurs
 * (« Charlesbourg en 6 secteurs d'environ 400 portes »). Aperçu (lecture), puis création des secteurs comme nouveaux
 * territoires par le service du cœur (lib/pap/territoires.ts creerTerritoire). Fonction pure : components/pap/gestion/decoupe.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { ROLES_GESTION_PAP } from "@/lib/pap/acces";
import { adressesDansPolygone } from "@/lib/pap/referentiels/adresses";
import { creerTerritoire, desactiverTerritoire, estResidentielle } from "@/lib/pap/territoires";
import type { PolygoneGeo } from "@/lib/pap/position";
import { decouperEnSecteurs, SECTEURS_MAX, type Secteur } from "@/components/pap/gestion/decoupe";
import { couleurSecteur } from "@/components/pap/gestion/palette";

interface Apercu { ok: true; nom: string; total: number; secteurs: { n: number; polygone: Secteur["polygone"] }[] }

async function calculer(territoireId: string, n: number): Promise<Apercu | { ok: false; error: string }> {
  if (!Number.isInteger(n) || n < 2 || n > SECTEURS_MAX) return { ok: false, error: `Nombre de secteurs invalide (2 à ${SECTEURS_MAX}).` };
  const { db } = await prismaOrg();
  const t = await db.territoire.findFirst({ where: { id: territoireId }, select: { nom: true, polygone: true } });
  if (!t) return { ok: false, error: "Territoire introuvable." };
  const adresses = (await adressesDansPolygone(t.polygone as unknown as PolygoneGeo)).filter((a) => estResidentielle(a.categorie));
  if (adresses.length < n) return { ok: false, error: `Seulement ${adresses.length} porte(s) résidentielle(s) dans ce territoire : impossible d'en faire ${n} secteurs.` };
  const secteurs = decouperEnSecteurs(adresses.map((a) => ({ lat: a.lat, lng: a.lng, cle: a.idBatiment || null })), n);
  return { ok: true, nom: t.nom, total: adresses.length, secteurs: secteurs.map((s) => ({ n: s.n, polygone: s.polygone })) };
}

/** Aperçu de la découpe (rien n'est créé) → { ok, nom, total, secteurs: { n, polygone }[] }. */
export const apercuDecoupeAction = action({ nom: "pap.territoires.apercuDecoupe", roles: ROLES_GESTION_PAP }, () => async (_user, territoireId: string, n: number) => {
  return calculer(territoireId, Math.round(Number(n)));
});

/**
 * Crée les secteurs (« <nom> 1 », « <nom> 2 »…, mêmes dates que le territoire d'origine) ; `desactiverOrigine` désactive
 * le territoire coupé (jamais effacé) → { ok, ids }.
 */
export const decouperTerritoireAction = action({ nom: "pap.territoires.decouper", roles: ROLES_GESTION_PAP }, () => async (user, territoireId: string, n: number, desactiverOrigine: boolean = true) => {
  const r = await calculer(territoireId, Math.round(Number(n)));
  if (!r.ok) return r;
  const orgId = await getOrgId();
  const { db } = await prismaOrg();
  const origine = await db.territoire.findFirst({ where: { id: territoireId }, select: { debut: true, fin: true } });
  const ids: string[] = [];
  for (const [i, s] of r.secteurs.entries()) {
    const c = await creerTerritoire(orgId, {
      nom: `${r.nom} ${i + 1}`.slice(0, 120),
      couleur: couleurSecteur(i),
      polygone: s.polygone,
      debut: origine?.debut?.toISOString() ?? null,
      fin: origine?.fin?.toISOString() ?? null,
    });
    ids.push(c.id);
  }
  if (desactiverOrigine) await desactiverTerritoire(orgId, territoireId);
  await recordAudit({ entityType: "ORGANISATION", entityId: territoireId, action: "UPDATE", user, summary: `Porte-à-porte : territoire « ${r.nom} » coupé en ${ids.length} secteurs (${r.total} portes)` });
  revalidatePath("/porte-a-porte");
  return { ok: true, ids };
});
