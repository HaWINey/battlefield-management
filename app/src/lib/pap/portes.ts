/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, §8, T1.5, T2.2, T2.9, T2.11, T2.12) — portes pour la carte et la fiche.
 *
 * Carte : adresses du RQA de la zone (lib/pap/referentiels/adresses) FUSIONNÉES avec l'état Porte de l'organisation et la
 * couleur du TYPE de travaux du lead (règle d'affichage : porte sans lead = couleur du statut, avec lead = couleur du type ;
 * un pictogramme double toujours la couleur). Vendeur : seulement les portes de SES territoires, et le lead seulement
 * s'il est le sien. Regroupement au-delà de 2 000 points.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { adressesDansZone, permisPres, type AdresseCarte } from "./referentiels/adresses";
import { listerTerritoires, dansUnTerritoire } from "./territoires";
import { pointsOuGroupes, type GroupeCarte, type PointCarte } from "./regroupement";
import { alertesGarde, evaluerGarde, permisDuVendeur, reglementDe, type AlerteGarde, type ResultatGarde } from "./gardes";
import { porteBloquee } from "./cognage";
import { distanceM } from "./position";

export interface Zone { minLat: number; minLng: number; maxLat: number; maxLng: number }
/** Zone maximale d'une requête (≈ 0,25° ≈ 25 km) : au-delà, 400. */
export const ETENDUE_MAX_DEG = 0.25;
export const JOURS_COLLEGUE = 7;
const JOUR_MS = 86_400_000;

export function zoneValide(z: Partial<Zone>): z is Zone {
  const ok = [z.minLat, z.minLng, z.maxLat, z.maxLng].every((v) => typeof v === "number" && Number.isFinite(v));
  return ok && z.minLat! < z.maxLat! && z.minLng! < z.maxLng! && z.maxLat! - z.minLat! <= ETENDUE_MAX_DEG && z.maxLng! - z.minLng! <= ETENDUE_MAX_DEG;
}

/** Couleur et pictogramme d'une épingle (pur) : avec lead → type de travaux ; sinon statut ; sinon neutre. */
export function apparence(statut: { couleur: string; icone: string | null } | null, categorie: { couleur: string; icone: string | null } | null): { couleur: string | null; pictogramme: string | null } {
  if (categorie) return { couleur: categorie.couleur, pictogramme: statut?.icone ?? categorie.icone };
  if (statut) return { couleur: statut.couleur, pictogramme: statut.icone };
  return { couleur: null, pictogramme: null };
}

export const libelleAdresse = (a: { numero: string; unite: string | null; rue: string }) => `${a.numero}${a.unite ? `-${a.unite}` : ""} ${a.rue}`;

/** Données d'une épingle (format PointCarte.donnees, contrat D → E/F). */
export interface DonneesPorte {
  porteId: string | null;
  adresseRefId: string | null;
  adresse: string;
  unite: string | null;
  idBatiment: string | null;
  codeMunicipalite: string | null;
  statutCode: string | null;
  statutType: string | null;
  couleur: string | null;
  pictogramme: string | null;
  tentatives: number;
  derniereVisite: string | null;
  prochaineVisite: string | null;
  bloquee: boolean;
  leadId: string | null;
  categorie: { code: string; libelle: string; couleur: string; icone: string | null } | null;
  anneeConstruction: number | null;
  nbLogements: number | null;
  /** Rôle d'évaluation (en vigueur) : ciblage par valeur (demande de l'admin, 2026-11-21). */
  valeur: number | null;
  valeurTerrain: number | null;
  valeurBatiment: number | null;
  aireTerrainM2: number | null;
  dateInscription: string | null;
}

/**
 * Filtre de ciblage sur les données du rôle (toutes les bornes facultatives). Une adresse SANS la donnée filtrée est
 * exclue (on cible). Les portes ajoutées à la main (sans adresse du RQA) ne sont gardées que s'il n'y a aucun filtre.
 */
export interface FiltreCible {
  valeurMin?: number; valeurMax?: number;
  valeurTerrainMin?: number; valeurTerrainMax?: number;
  valeurBatimentMin?: number; valeurBatimentMax?: number;
  aireTerrainMin?: number;
  anneeMin?: number; anneeMax?: number;
  /** Date d'inscription du propriétaire (≈ achat) à partir de AAAA-MM-JJ. */
  achatDepuis?: string;
}

const CLES_FILTRE = ["valeurMin", "valeurMax", "valeurTerrainMin", "valeurTerrainMax", "valeurBatimentMin", "valeurBatimentMax", "aireTerrainMin", "anneeMin", "anneeMax"] as const;

/** Lit le filtre depuis les paramètres d'URL (nombres positifs seulement ; achatDepuis = AAAA-MM-JJ). */
export function lireFiltreCible(q: URLSearchParams): FiltreCible {
  const f: FiltreCible = {};
  for (const k of CLES_FILTRE) {
    const v = Number(q.get(k));
    if (q.get(k) !== null && q.get(k) !== "" && Number.isFinite(v) && v >= 0) f[k] = v;
  }
  const d = q.get("achatDepuis");
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) f.achatDepuis = d;
  return f;
}

export const filtreVide = (f: FiltreCible) => Object.keys(f).length === 0;

/** true si l'adresse passe le filtre (pur, testé). */
export function passeFiltre(a: Pick<AdresseCarte, "valeur" | "valeurTerrain" | "valeurBatiment" | "aireTerrainM2" | "anneeConstruction" | "dateInscription">, f: FiltreCible): boolean {
  const borne = (x: number | null, min?: number, max?: number) =>
    (min === undefined && max === undefined) || (x !== null && (min === undefined || x >= min) && (max === undefined || x <= max));
  return borne(a.valeur, f.valeurMin, f.valeurMax)
    && borne(a.valeurTerrain, f.valeurTerrainMin, f.valeurTerrainMax)
    && borne(a.valeurBatiment, f.valeurBatimentMin, f.valeurBatimentMax)
    && borne(a.aireTerrainM2, f.aireTerrainMin)
    && borne(a.anneeConstruction, f.anneeMin, f.anneeMax)
    && (f.achatDepuis === undefined || (a.dateInscription !== null && a.dateInscription >= f.achatDepuis));
}

type PorteLue = Awaited<ReturnType<typeof lirePortes>>[number];
async function lirePortes(orgId: string, z: Zone) {
  return prismaPourOrg(prisma, orgId).porte.findMany({
    where: { lat: { gte: z.minLat, lte: z.maxLat }, lng: { gte: z.minLng, lte: z.maxLng } },
    select: {
      id: true, adresseRefId: true, adresseManuelle: true, unite: true, idBatiment: true, codeMunicipalite: true, lat: true, lng: true, tentatives: true,
      derniereVisite: true, prochaineVisite: true, bloqueeJusqua: true, bloqueeSansFin: true, leadId: true,
      statut: { select: { code: true, type: true, couleur: true, icone: true } },
    },
    take: 20_000,
  });
}

async function leadsDe(orgId: string, ids: string[]) {
  if (!ids.length) return new Map<string, { vendeurPapId: string | null; categorie: DonneesPorte["categorie"] }>();
  const leads = await prismaPourOrg(prisma, orgId).lead.findMany({
    where: { id: { in: ids } },
    select: { id: true, vendeurPapId: true, categorieTravaux: { select: { code: true, libelle: true, couleur: true, icone: true } } },
  });
  return new Map(leads.map((l) => [l.id, { vendeurPapId: l.vendeurPapId, categorie: l.categorieTravaux }]));
}

function donnees(p: PorteLue | null, a: AdresseCarte | null, lead: { vendeurPapId: string | null; categorie: DonneesPorte["categorie"] } | null, vendeurId: string | null, maintenant: Date): DonneesPorte {
  const look = apparence(p?.statut ?? null, lead?.categorie ?? null);
  const leadVisible = !!p?.leadId && (!vendeurId || lead?.vendeurPapId === vendeurId);
  return {
    porteId: p?.id ?? null,
    adresseRefId: a?.id ?? p?.adresseRefId ?? null,
    adresse: a ? libelleAdresse(a) : (p?.adresseManuelle ?? ""),
    unite: a?.unite ?? p?.unite ?? null,
    idBatiment: a?.idBatiment ?? p?.idBatiment ?? null,
    codeMunicipalite: a?.codeMunicipalite ?? p?.codeMunicipalite ?? null,
    statutCode: p?.statut?.code ?? null,
    statutType: p?.statut?.type ?? null,
    ...look,
    tentatives: p?.tentatives ?? 0,
    derniereVisite: p?.derniereVisite?.toISOString() ?? null,
    prochaineVisite: p?.prochaineVisite?.toISOString() ?? null,
    bloquee: p ? porteBloquee(p, maintenant) : false,
    leadId: leadVisible ? p!.leadId : null,
    categorie: lead?.categorie ?? null,
    anneeConstruction: a?.anneeConstruction ?? null,
    nbLogements: a?.nbLogements ?? null,
    valeur: a?.valeur ?? null,
    valeurTerrain: a?.valeurTerrain ?? null,
    valeurBatiment: a?.valeurBatiment ?? null,
    aireTerrainM2: a?.aireTerrainM2 ?? null,
    dateInscription: a?.dateInscription ?? null,
  };
}

/**
 * Contrat D → E/F (GET /api/pap/portes) : points de la zone, ou groupes. `vendeurId` non null = vue vendeur (filtrée par
 * ses territoires). Identifiant d'un point : id de la Porte, sinon « ref:<idRqa> » (porte jamais cognée).
 */
export async function pointsDeZone(orgId: string, vendeurId: string | null, z: Zone, zoom: number, maintenant = new Date(), filtre: FiltreCible = {}): Promise<{ regroupe: boolean; points: PointCarte[] | GroupeCarte[]; total: number }> {
  const [adresses, portes, territoires] = await Promise.all([
    adressesDansZone(z, 20_000),
    lirePortes(orgId, z),
    vendeurId ? listerTerritoires(orgId, { vendeurId }) : Promise.resolve(null),
  ]);
  const leads = await leadsDe(orgId, [...new Set(portes.map((p) => p.leadId).filter((x): x is string => !!x))]);
  const parRef = new Map(portes.filter((p) => p.adresseRefId).map((p) => [p.adresseRefId!, p]));
  const pts: PointCarte[] = [];
  for (const a of adresses) {
    if (!passeFiltre(a, filtre)) continue;
    const p = parRef.get(a.id) ?? null;
    const lat = p?.lat ?? a.lat;
    const lng = p?.lng ?? a.lng;
    if (territoires && !dansUnTerritoire(lat, lng, territoires)) continue;
    pts.push({ id: p?.id ?? `ref:${a.id}`, lat, lng, donnees: donnees(p, a, p?.leadId ? leads.get(p.leadId) ?? null : null, vendeurId, maintenant) as unknown as Record<string, unknown> });
  }
  for (const p of filtreVide(filtre) ? portes.filter((x) => !x.adresseRefId) : []) {
    if (territoires && !dansUnTerritoire(p.lat, p.lng, territoires)) continue;
    pts.push({ id: p.id, lat: p.lat, lng: p.lng, donnees: donnees(p, null, p.leadId ? leads.get(p.leadId) ?? null : null, vendeurId, maintenant) as unknown as Record<string, unknown> });
  }
  const r = pointsOuGroupes(pts, zoom);
  return { ...r, total: pts.length };
}

/** Lien « Voir au rôle » (pur) : gabarit direct ({matricule}, {adresse}) ou page de recherche + adresse à copier. */
export function lienVoirAuRole(r: { lienRole: string | null; lienRoleDirect: boolean } | null, a: { matricule: string | null; adresse: string }): { url: string; direct: boolean; adresseACopier: string } | null {
  if (!r?.lienRole) return null;
  const direct = r.lienRoleDirect && (!r.lienRole.includes("{matricule}") || !!a.matricule);
  const url = direct ? r.lienRole.replace("{matricule}", encodeURIComponent(a.matricule ?? "")).replace("{adresse}", encodeURIComponent(a.adresse)) : r.lienRole.replace(/[?&]?[^?&]*\{(matricule|adresse)\}[^&]*/g, "");
  return { url, direct, adresseACopier: a.adresse };
}

export interface FichePorte {
  porte: (DonneesPorte & { id: string | null; lat: number; lng: number; ville: string | null; codeMunicipalite: string | null; bloqueeJusqua: string | null; bloqueeSansFin: boolean; accrocheLaisse: boolean }) ;
  batiment: { idBatiment: string | null; logements: { id: string; unite: string | null; statutCode: string | null }[] };
  historique: { faitLe: string; vendeur: string; statut: { code: string; libelle: string }; aDistance: boolean; note: string | null }[];
  role: { anneeConstruction: number | null; nbLogements: number | null; etages: number | null; aireTerrainM2: number | null; valeur: number | null; valeurTerrain: number | null; valeurBatiment: number | null; dateInscription: string | null; utilisation: string | null; categorie: string | null } | null;
  permisProches: { date: string; raison: string | null; domaine: string | null }[];
  voirAuRole: { disponible: boolean };
  presDIci: { projetId: string; distance: string; photos: string[] }[];
  garde: ResultatGarde;
  alertes: AlerteGarde[];
  collegueRecent: { vendeur: string; faitLe: string } | null;
  lead: { id: string; titre: string; etape: string; rdvAt: string | null } | null;
}

/** « à environ 300 m » (pur), arrondi à 100 m — jamais l'adresse exacte (T2.12). */
export const distanceTexte = (m: number) => (m < 100 ? "tout près d'ici" : `à environ ${Math.round(m / 100) * 100} m`);

/** Résout « id » ou « ref:<idRqa> » → porte (peut être null) et adresse du RQA. */
export async function resoudrePorte(orgId: string, idOuRef: string) {
  const db = prismaPourOrg(prisma, orgId);
  if (idOuRef.startsWith("ref:")) {
    const refId = idOuRef.slice(4);
    const [a, p] = await Promise.all([prisma.adresseRef.findUnique({ where: { id: refId } }), db.porte.findFirst({ where: { organizationId: orgId, adresseRefId: refId } })]);
    return a ? { porte: p, adresse: a } : null;
  }
  const p = await db.porte.findFirst({ where: { id: idOuRef, organizationId: orgId } });
  if (!p) return null;
  return { porte: p, adresse: p.adresseRefId ? await prisma.adresseRef.findUnique({ where: { id: p.adresseRefId } }) : null };
}

/** Le vendeur peut-il voir cette position (dans un de ses territoires) ? */
export async function vendeurVoit(orgId: string, vendeurId: string, lat: number, lng: number): Promise<boolean> {
  return dansUnTerritoire(lat, lng, await listerTerritoires(orgId, { vendeurId }));
}

/** Contrat D → E/F (GET /api/pap/porte/[id]) : fiche complète. null = introuvable ou hors des territoires du vendeur. */
export async function fichePorte(orgId: string, vue: { userId: string; vendeur: boolean }, idOuRef: string, maintenant = new Date()): Promise<FichePorte | null> {
  const r = await resoudrePorte(orgId, idOuRef);
  if (!r) return null;
  const { porte, adresse: a } = r;
  const lat = porte?.lat ?? a!.lat;
  const lng = porte?.lng ?? a!.lng;
  if (vue.vendeur && !(await vendeurVoit(orgId, vue.userId, lat, lng))) return null;
  const db = prismaPourOrg(prisma, orgId);
  const vendeurId = vue.vendeur ? vue.userId : null;
  const statut = porte?.statutId ? await db.statutPorte.findFirst({ where: { id: porte.statutId }, select: { code: true, type: true, couleur: true, icone: true } }) : null;
  const leadsMap = await leadsDe(orgId, porte?.leadId ? [porte.leadId] : []);
  const lu = porte ? ({ ...porte, statut } as unknown as PorteLue) : null;
  const d = donnees(lu, a ? ({ ...a, dateInscription: a.dateInscription?.toISOString().slice(0, 10) ?? null } as AdresseCarte) : null, porte?.leadId ? leadsMap.get(porte.leadId) ?? null : null, vendeurId, maintenant);
  const codeMunicipalite = a?.codeMunicipalite ?? porte?.codeMunicipalite ?? null;

  const idBatiment = a?.idBatiment ?? porte?.idBatiment ?? null;
  const [voisins, cognages, reglement, permis, permisProches] = await Promise.all([
    idBatiment ? prisma.adresseRef.findMany({ where: { idBatiment }, select: { id: true, unite: true }, orderBy: { unite: "asc" }, take: 100 }) : Promise.resolve([]),
    porte ? db.cognage.findMany({ where: { porteId: porte.id }, orderBy: { faitLe: "desc" }, take: 20, select: { faitLe: true, vendeurId: true, aDistance: true, note: true, statut: { select: { code: true, libelle: true } } } }) : Promise.resolve([]),
    reglementDe(codeMunicipalite),
    permisDuVendeur(orgId, vue.userId),
    permisPres(lat, lng, 100, new Date(maintenant.getTime() - 730 * JOUR_MS)).catch(() => []),
  ]);
  const portesVoisines = voisins.length ? await db.porte.findMany({ where: { adresseRefId: { in: voisins.map((v) => v.id) } }, select: { id: true, adresseRefId: true, statut: { select: { code: true } } } }) : [];
  const vendeurs = await prisma.user.findMany({ where: { id: { in: [...new Set(cognages.map((c) => c.vendeurId))] } }, select: { id: true, name: true } });
  const nomVendeur = (id: string) => vendeurs.find((v) => v.id === id)?.name ?? "Vendeur";
  const reglementComplet = codeMunicipalite ? await prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite }, select: { lienRole: true, lienRoleDirect: true } }) : null;
  const recent = cognages.find((c) => c.vendeurId !== vue.userId && maintenant.getTime() - c.faitLe.getTime() <= JOURS_COLLEGUE * JOUR_MS);

  // « Près d'ici » : chantiers à moins de 1 km dont le client accepte que ses photos servent de référence. Ni nom ni adresse.
  const boite = { lat: { gte: lat - 0.009, lte: lat + 0.009 }, lng: { gte: lng - 0.013, lte: lng + 0.013 } };
  const projets = await db.project.findMany({ where: { ...boite, client: { photosReference: true } }, select: { id: true, lat: true, lng: true }, take: 30 });
  const proches = projets
    .map((p) => ({ id: p.id, d: distanceM({ lat, lng }, { lat: p.lat!, lng: p.lng! }) }))
    .filter((p) => p.d <= 1000)
    .sort((x, y) => x.d - y.d)
    .slice(0, 5);
  const photos = proches.length
    ? await db.document.findMany({ where: { projectId: { in: proches.map((p) => p.id) }, type: { startsWith: "image/" } }, select: { id: true, projectId: true }, orderBy: { createdAt: "desc" }, take: 40 })
    : [];

  const leadComplet = d.leadId ? await db.lead.findFirst({ where: { id: d.leadId }, select: { id: true, title: true, stage: true, rdvAt: true } }) : null;

  return {
    porte: {
      ...d, id: porte?.id ?? null, lat, lng, ville: a?.ville ?? porte?.ville ?? null, codeMunicipalite,
      bloqueeJusqua: porte?.bloqueeJusqua?.toISOString() ?? null, bloqueeSansFin: porte?.bloqueeSansFin ?? false, accrocheLaisse: porte?.accrocheLaisse ?? false,
    },
    batiment: {
      idBatiment,
      logements: voisins.map((v) => {
        const p = portesVoisines.find((x) => x.adresseRefId === v.id);
        return { id: p?.id ?? `ref:${v.id}`, unite: v.unite, statutCode: p?.statut?.code ?? null };
      }),
    },
    historique: cognages.map((c) => ({ faitLe: c.faitLe.toISOString(), vendeur: nomVendeur(c.vendeurId), statut: c.statut, aDistance: c.aDistance, note: c.note })),
    role: a ? { anneeConstruction: a.anneeConstruction, nbLogements: a.nbLogements, etages: a.etages, aireTerrainM2: a.aireTerrainM2, valeur: a.valeur, valeurTerrain: a.valeurTerrain, valeurBatiment: a.valeurBatiment, dateInscription: a.dateInscription?.toISOString().slice(0, 10) ?? null, utilisation: a.utilisation, categorie: a.categorie } : null,
    permisProches,
    voirAuRole: { disponible: !!reglementComplet?.lienRole },
    presDIci: proches.map((p) => ({ projetId: p.id, distance: distanceTexte(p.d), photos: photos.filter((x) => x.projectId === p.id).slice(0, 4).map((x) => x.id) })),
    garde: evaluerGarde(reglement, vue.vendeur ? permis : [], maintenant),
    alertes: alertesGarde(reglement, vue.vendeur ? permis : [], maintenant),
    collegueRecent: recent ? { vendeur: nomVendeur(recent.vendeurId), faitLe: recent.faitLe.toISOString() } : null,
    lead: leadComplet ? { id: leadComplet.id, titre: leadComplet.title, etape: leadComplet.stage, rdvAt: leadComplet.rdvAt?.toISOString() ?? null } : null,
  };
}

/** « Voir au rôle » (T2.11) : lien officiel, journalisé par la route. Le CRM ne lit ni ne garde rien de cette page. */
export async function voirAuRole(orgId: string, idOuRef: string) {
  const r = await resoudrePorte(orgId, idOuRef);
  if (!r) return null;
  const a = r.adresse;
  const code = a?.codeMunicipalite ?? r.porte?.codeMunicipalite ?? null;
  const reglement = code ? await prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite: code }, select: { lienRole: true, lienRoleDirect: true } }) : null;
  const adresse = a ? `${libelleAdresse(a)}, ${a.ville}` : (r.porte?.adresseManuelle ?? "");
  return { lien: lienVoirAuRole(reglement, { matricule: a?.matricule ?? null, adresse }), porte: r.porte, lat: r.porte?.lat ?? a!.lat, lng: r.porte?.lng ?? a!.lng };
}
