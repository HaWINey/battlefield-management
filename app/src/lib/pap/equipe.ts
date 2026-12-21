/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.4, T2.1, T4.1) — vue de l'équipe (gestion) et « ma journée » (vendeur).
 * Équipe : dernière position PENDANT un quart, fil d'activité, alertes (immobile plus de 30 min, hors de son secteur).
 * Ma journée : ce que le téléphone garde hors ligne (territoires, portes, statuts, catégories, réglages, permis, revisites).
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { distanceM, boitePolygone } from "./position";
import { dansUnTerritoire, listerTerritoires, type TerritoireVue } from "./territoires";
import { statutsDe } from "./statuts";
import { lireReglagesPap } from "./reglages";
import { quartOuvert } from "./quart";
import { pointsDeZone } from "./portes";
import { alertesGarde, permisDuVendeur, type AlerteGarde } from "./gardes";
import type { PointCarte } from "./regroupement";

export const MINUTES_IMMOBILE = 30;
export const RAYON_IMMOBILE_M = 40;

/** Immobile (pur) : toutes les positions des 30 dernières minutes dans un rayon de 40 m, sur au moins 30 min. */
export function estImmobile(positions: { at: Date; lat: number; lng: number }[], maintenant: Date): boolean {
  const depuis = maintenant.getTime() - MINUTES_IMMOBILE * 60_000;
  const recentes = positions.filter((p) => p.at.getTime() >= depuis - 5 * 60_000).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (recentes.length < 2 || recentes[0].at.getTime() > depuis) return false;
  const ref = recentes[recentes.length - 1];
  return recentes.every((p) => distanceM(p, ref) <= RAYON_IMMOBILE_M);
}

export interface MembreEquipe {
  id: string;
  nom: string;
  enQuart: boolean;
  quart: { id: string; debut: string; territoireId: string | null } | null;
  position: { lat: number; lng: number; at: string; precisionM: number | null } | null;
  aujourdhui: { portes: number; cognages: number; rdv: number };
  alertes: ("IMMOBILE" | "HORS_SECTEUR")[];
}

export interface Activite { faitLe: string; vendeurId: string; vendeur: string; statut: { code: string; libelle: string; type: string }; porteId: string; adresse: string | null; aDistance: boolean }

/** Contrat D → F (GET /api/pap/equipe). */
export async function equipePap(orgId: string, maintenant = new Date()): Promise<{ membres: MembreEquipe[]; activite: Activite[] }> {
  const db = prismaPourOrg(prisma, orgId);
  const membres = await prisma.membership.findMany({ where: { organizationId: orgId, role: "VENDEUR_PAP", actif: true, user: { active: true } }, select: { user: { select: { id: true, name: true, email: true } } } });
  const ids = membres.map((m) => m.user.id);
  const debutJour = new Date(maintenant.getTime() - 24 * 3_600_000);
  const [quarts, cognages] = await Promise.all([
    db.quartPap.findMany({ where: { vendeurId: { in: ids }, fin: null } }),
    db.cognage.findMany({
      where: { vendeurId: { in: ids }, faitLe: { gte: debutJour } },
      orderBy: { faitLe: "desc" },
      select: { faitLe: true, vendeurId: true, porteId: true, aDistance: true, statut: { select: { code: true, libelle: true, type: true } }, porte: { select: { adresseManuelle: true, adresseRefId: true } } },
    }),
  ]);
  const refs = await prisma.adresseRef.findMany({ where: { id: { in: [...new Set(cognages.slice(0, 50).map((c) => c.porte.adresseRefId).filter((x): x is string => !!x))] } }, select: { id: true, numero: true, unite: true, rue: true } });
  const nom = (id: string) => membres.find((m) => m.user.id === id)?.user.name ?? membres.find((m) => m.user.id === id)?.user.email ?? "Vendeur";
  const resultat: MembreEquipe[] = [];
  for (const id of ids) {
    const q = quarts.find((x) => x.vendeurId === id) ?? null;
    const positions = q ? await db.positionVendeur.findMany({ where: { vendeurId: id, quartId: q.id, at: { gte: new Date(maintenant.getTime() - 40 * 60_000) } }, orderBy: { at: "asc" } }) : [];
    const derniere = q ? (positions[positions.length - 1] ?? (await db.positionVendeur.findFirst({ where: { vendeurId: id, quartId: q.id }, orderBy: { at: "desc" } }))) : null;
    const alertes: MembreEquipe["alertes"] = [];
    if (q && estImmobile(positions, maintenant)) alertes.push("IMMOBILE");
    if (q && derniere) {
      const ts = await listerTerritoires(orgId, { vendeurId: id });
      if (ts.length && !dansUnTerritoire(derniere.lat, derniere.lng, ts)) alertes.push("HORS_SECTEUR");
    }
    const siens = cognages.filter((c) => c.vendeurId === id);
    resultat.push({
      id, nom: nom(id), enQuart: !!q,
      quart: q ? { id: q.id, debut: q.debut.toISOString(), territoireId: q.territoireId } : null,
      position: derniere ? { lat: derniere.lat, lng: derniere.lng, at: derniere.at.toISOString(), precisionM: derniere.precisionM } : null,
      aujourdhui: { portes: new Set(siens.map((c) => c.porteId)).size, cognages: siens.length, rdv: siens.filter((c) => c.statut.type === "RDV").length },
      alertes,
    });
  }
  const activite = cognages.slice(0, 50).map((c) => {
    const a = c.porte.adresseRefId ? refs.find((r) => r.id === c.porte.adresseRefId) : null;
    return { faitLe: c.faitLe.toISOString(), vendeurId: c.vendeurId, vendeur: nom(c.vendeurId), statut: c.statut, porteId: c.porteId, adresse: a ? `${a.numero}${a.unite ? `-${a.unite}` : ""} ${a.rue}` : c.porte.adresseManuelle, aDistance: c.aDistance };
  });
  return { membres: resultat, activite };
}

export interface MaJournee {
  genereLe: string;
  vendeur: { id: string; nom: string | null };
  quart: { id: string; debut: string; territoireId: string | null } | null;
  territoires: TerritoireVue[];
  portes: PointCarte[];
  /** Portes à revisiter aujourd'hui (Revenir du jour, Pas là dont la revisite est due). */
  revisites: string[];
  statuts: { code: string; libelle: string; couleur: string; icone: string | null; type: string; grosBouton: boolean; ordre: number }[];
  categories: { code: string; libelle: string; couleur: string; icone: string | null }[];
  reglages: { aideMemoire: string };
  villes: { codeMunicipalite: string; ville: string; etat: string; jours: number[]; heureDebut: string; heureFin: string; permisRequis: boolean }[];
  permis: { codeMunicipalite: string; debut: string | null; fin: string }[];
  alertes: AlerteGarde[];
}

/** Contrat D → E (GET /api/pap/ma-journee) : la journée du vendeur, à garder hors ligne (au plus 5 000 portes). */
export async function maJournee(orgId: string, vendeur: { id: string; name?: string | null }, maintenant = new Date()): Promise<MaJournee> {
  const db = prismaPourOrg(prisma, orgId);
  const [territoires, statuts, categories, reglages, quart, permis] = await Promise.all([
    listerTerritoires(orgId, { vendeurId: vendeur.id }),
    statutsDe(orgId, true),
    db.categorieTravaux.findMany({ where: { actif: true }, orderBy: { ordre: "asc" }, select: { code: true, libelle: true, couleur: true, icone: true } }),
    lireReglagesPap(orgId),
    quartOuvert(orgId, vendeur.id),
    permisDuVendeur(orgId, vendeur.id),
  ]);
  const portes: PointCarte[] = [];
  const vus = new Set<string>();
  for (const t of territoires) {
    const b = boitePolygone(t.polygone);
    const r = await pointsDeZone(orgId, vendeur.id, b, 22, maintenant).catch(() => null);
    if (!r || r.regroupe) continue;
    for (const p of r.points as PointCarte[]) if (!vus.has(p.id) && portes.length < 5000) { vus.add(p.id); portes.push(p); }
  }
  const finJour = new Date(maintenant.getTime() + 24 * 3_600_000);
  const revisites = portes
    .filter((p) => {
      const d = p.donnees as { prochaineVisite?: string | null; bloquee?: boolean };
      return !d.bloquee && !!d.prochaineVisite && new Date(d.prochaineVisite).getTime() <= finJour.getTime();
    })
    .map((p) => p.id);
  const codes = [...new Set(portes.map((p) => (p.donnees as { codeMunicipalite?: string }).codeMunicipalite).filter(Boolean))];
  const villes = await prisma.reglementMunicipal.findMany({
    where: { codeMunicipalite: { in: [...new Set([...codes, ...permis.map((p) => p.codeMunicipalite)])] as string[] } },
    select: { codeMunicipalite: true, ville: true, etat: true, jours: true, heureDebut: true, heureFin: true, permisRequis: true },
  });
  const alertes = villes.flatMap((v) => alertesGarde(v, permis, maintenant));
  return {
    genereLe: maintenant.toISOString(),
    vendeur: { id: vendeur.id, nom: vendeur.name ?? null },
    quart: quart ? { id: quart.id, debut: quart.debut.toISOString(), territoireId: quart.territoireId } : null,
    territoires,
    portes,
    revisites,
    statuts: statuts.map((s) => ({ code: s.code, libelle: s.libelle, couleur: s.couleur, icone: s.icone, type: s.type, grosBouton: s.grosBouton, ordre: s.ordre })),
    categories,
    reglages: { aideMemoire: reglages.aideMemoire },
    villes,
    permis: permis.map((p) => ({ codeMunicipalite: p.codeMunicipalite, debut: p.debut?.toISOString().slice(0, 10) ?? null, fin: p.fin.toISOString().slice(0, 10) })),
    alertes,
  };
}
