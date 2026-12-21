/**
 * Lien 3D anonyme pour les sous-traitants (H1, plan suite 2026-12-03).
 *
 * Quand une demande de prix vise une estimation dont le lead / client a un configurateur 3D, la demande garde le
 * configurateur et la version montrés (DemandePrixProjet.configurateurId / configVersion) ; chaque sous-traitant reçoit
 * un lien PROPRE (/conception/st/<réponse>/<sig>, HMAC « conception-st: ») vers la 3D en LECTURE SEULE : vues, plan 2D
 * coté, ouvrir les armoires. Le lien expire avec la demande (90 jours après l'envoi) et l'équipe peut le couper.
 *
 * AUCUNE info du client : titre neutre « Cuisine, secteur <ville> » posé côté serveur (titre, sous-titre, intro et
 * contact de la scène remplacés), aucune note, aucun envoi de choix, aucun suivi, aucune image du client ; toutes les
 * chaînes de la scène montrée passent par infosClientTrouvees() : une fuite = pas de 3D (préparation : avertissement,
 * envoi : lien non joint, page : introuvable).
 *
 * Choix montrés : ceux de la version signée si la version montrée est celle de la signature (I1), sinon les choix par
 * défaut de la version (l'équipe y reporte ce qui est retenu). Rien de ce que le client a écrit n'est montré.
 *
 * H2 (devis technique par spécialité tiré du métré) se branchera dans prix-projet.ts (preparerDemandesPrix : `devis`
 * de chaque groupe) à partir de la MÊME scène que `conceptionDeEstimation()` choisit ici : même configurateur, même
 * version, mêmes choix (`choixMontres`).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { libelleTypePiece } from "@/lib/fiches/types";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { catalogueClient, texteChoix } from "@/lib/configurateur-3d/scene/client";
import { infosClientTrouvees } from "./travaux-specialites";
import { calculerMetre, type Pertes } from "@/lib/configurateur-3d/metre";
import { devisParSpecialite, type SectionDevis } from "@/lib/configurateur-3d/devis-specialites";
import { lienProjetExpire, verifierLien3d } from "./liens-prix";

export type InfosClient = Parameters<typeof infosClientTrouvees>[1];

// ── Code pur (testé) ─────────────────────────────────────────────────────────

/** « Cuisine, secteur Lévis » (pièce inconnue : « Projet »). */
export function titreAnonyme(piece: string | null | undefined, secteur: string | null | undefined): string {
  const p = (piece ?? "").trim() || "Projet";
  const s = (secteur ?? "").trim();
  return (s ? `${p}, secteur ${s}` : p).slice(0, 120);
}

/** Scène montrée au sous-traitant : titre neutre, sans sous-titre, intro ni contact du client. */
export function sceneAnonyme(scene: ConfigScene, titre: string): ConfigScene {
  return { ...scene, client: { titre, sousTitre: "Demande de prix" } };
}

/** Toutes les chaînes d'un objet (titres de zones, noms de murs, vues…), pour le garde-fou. */
export function textesDe(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) for (const v of x) textesDe(v, out);
  else if (x && typeof x === "object") for (const v of Object.values(x)) textesDe(v, out);
  return out;
}

/** Infos du client retrouvées dans la scène montrée et le récapitulatif (vide = OK). */
export function fuitesConception(scene: ConfigScene, recap: string[], infos: InfosClient): string[] {
  return [...new Set(infosClientTrouvees([...textesDe(scene), ...recap].join("\n"), infos))];
}

/** Catalogue réduit aux finis de la scène, SANS image d'échantillon (rien à servir par une autre route). */
export function catalogueAnonyme(scene: ConfigScene, catalogue: FiniCatalogueEntree[]): FiniCatalogueEntree[] {
  return catalogueClient(scene, catalogue).map((f) => ({ ...f, imageUrl: null }));
}

// ── Dossier ──────────────────────────────────────────────────────────────────

/** Infos du client (pour le garde-fou) et secteur (ville seulement) d'une estimation. */
export async function clientDeEstimation(e: { leadId: string | null; clientId: string | null; adresse: string | null }): Promise<{ infos: InfosClient; secteur: string | null }> {
  const { db } = await prismaOrg();
  const lead = e.leadId
    ? await db.lead.findUnique({ where: { id: e.leadId }, select: { title: true, phone: true, address: true, city: true, clientId: true, contacts: { select: { nom: true, email: true, telephone: true } } } })
    : null;
  const clientId = e.clientId ?? lead?.clientId ?? null;
  const client = clientId ? await db.client.findUnique({ where: { id: clientId }, select: { name: true, email: true, phone: true, address: true, city: true } }) : null;
  return {
    infos: {
      noms: [client?.name, ...(lead?.contacts.map((c) => c.nom) ?? [])],
      telephones: [client?.phone, lead?.phone, ...(lead?.contacts.map((c) => c.telephone) ?? [])],
      courriels: [client?.email, ...(lead?.contacts.map((c) => c.email) ?? [])],
      adresses: [client?.address, lead?.address, e.adresse],
    },
    secteur: (lead?.city || client?.city || "").trim() || null,
  };
}

/** Configurateur d'une estimation : celui de l'estimation, sinon le plus récent du lead, sinon du client (jamais archivé). */
export async function configurateurDeEstimation(e: { id: string; leadId: string | null; clientId: string | null }) {
  const { db } = await prismaOrg();
  const select = { id: true, titre: true, version: true, ficheId: true, statut: true } as const;
  const actifs = { statut: { not: "ARCHIVE" as const } };
  for (const where of [{ estimateId: e.id }, e.leadId ? { leadId: e.leadId } : null, e.clientId ? { clientId: e.clientId } : null]) {
    if (!where) continue;
    const c = await db.configurateur.findFirst({ where: { ...where, ...actifs }, orderBy: { updatedAt: "desc" }, select });
    if (c) return c;
  }
  return null;
}

async function pieceDe(c: { ficheId: string | null }, repli: string | null): Promise<string | null> {
  if (c.ficheId) {
    const f = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id: c.ficheId }, select: { type: true } });
    if (f) return libelleTypePiece(f.type);
  }
  return repli;
}

/** Choix montrés pour une version : ceux de la signature de CETTE version (I1), sinon les choix par défaut. */
async function choixMontres(configurateurId: string, version: number, scene: ConfigScene): Promise<Choix> {
  const { db } = await prismaOrg();
  const s = await db.configurateurSignature.findFirst({ where: { configurateurId, version }, orderBy: { createdAt: "desc" }, select: { choix: true } });
  return completerChoix(scene, (s?.choix as Partial<Choix> | null) ?? null);
}

export interface Conception3d {
  configurateurId: string;
  /** Titre INTERNE du configurateur (montré à l'équipe seulement). */
  titreInterne: string;
  version: number;
  versionCourante: number;
  versionSignee: number | null;
  /** Titre montré au sous-traitant. */
  titre: string;
  /** Infos du client trouvées dans la scène ou le devis 3D : le lien 3D ne sera pas joint tant qu'il y en a. */
  fuites: string[];
  /**
   * Devis technique par spécialité tiré de la 3D (H2) : même scène, version et choix que le lien 3D, quantités du métré
   * (pertes de l'entreprise). Vide si le métré échoue ; jamais d'info du client (désignations neutres + garde-fou).
   */
  devis3d: Partial<Record<SectionDevis, string[]>>;
}

export interface ScenePourSt { scene: ConfigScene; choix: Choix; catalogue: FiniCatalogueEntree[]; recap: string[] }

/** Scène anonyme d'une version (titre neutre, choix montrés, catalogue sans image) + récapitulatif. */
export async function scenePourSousTraitant(configurateurId: string, version: number, titre: string, catalogue: FiniCatalogueEntree[]): Promise<ScenePourSt | null> {
  const { db } = await prismaOrg();
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId, version } }, select: { scene: true } });
  if (!v) return null;
  const brute = configSceneSchema.parse(v.scene);
  const scene = sceneAnonyme(brute, titre);
  const choix = await choixMontres(configurateurId, version, brute);
  const cat = catalogueAnonyme(scene, catalogue);
  return { scene, choix, catalogue: cat, recap: texteChoix(scene, cat, choix) };
}

/**
 * La 3D qu'on joindrait à une demande de prix de cette estimation (préparation et envoi). `version` : celle demandée
 * (doit exister), sinon la version courante. null = aucun configurateur.
 */
export async function conceptionDeEstimation(
  e: { id: string; leadId: string | null; clientId: string | null; adresse: string | null },
  opts: { version?: number | null; secteur?: string | null; piece?: string | null; catalogue: FiniCatalogueEntree[]; pertes?: Partial<Pertes> | null },
): Promise<Conception3d | null> {
  const c = await configurateurDeEstimation(e);
  if (!c) return null;
  const { db } = await prismaOrg();
  const signee = await db.configurateurSignature.findFirst({ where: { configurateurId: c.id }, orderBy: { createdAt: "desc" }, select: { version: true } });
  const version = opts.version ?? c.version;
  const { infos, secteur } = await clientDeEstimation(e);
  const titre = titreAnonyme(await pieceDe(c, opts.piece ?? null), opts.secteur ?? secteur);
  const s = await scenePourSousTraitant(c.id, version, titre, opts.catalogue);
  if (!s) throw new Error(`Version ${version} du configurateur introuvable.`);
  let devis3d: Partial<Record<SectionDevis, string[]>> = {};
  try {
    devis3d = devisParSpecialite(s.scene, s.choix, opts.catalogue, calculerMetre(s.scene, s.choix, opts.catalogue, opts.pertes ?? null));
  } catch {
    devis3d = {}; // scène que le métré ne sait pas lire : le devis reste celui de l'estimation
  }
  return {
    configurateurId: c.id, titreInterne: c.titre, version, versionCourante: c.version, versionSignee: signee?.version ?? null, titre,
    fuites: fuitesConception(s.scene, [...s.recap, titre, ...Object.values(devis3d).flat()], infos),
    devis3d,
  };
}

// ── Page publique ────────────────────────────────────────────────────────────

/**
 * Ce que montre /conception/st/<réponse>/<sig> (organisation déjà posée par la ligne). null = lien invalide, pas encore
 * envoyé, expiré, coupé, configurateur supprimé ou archivé, ou info du client trouvée dans la scène.
 */
export async function chargerConception3dSt(reponseId: string, sig: string, maintenant = new Date()): Promise<(ScenePourSt & { ref: string; specialite: string; version: number }) | null> {
  if (!verifierLien3d(reponseId, sig)) return null;
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: reponseId }, select: { envoyeAt: true, demande: { select: { ref: true, specialite: true, secteur: true, configurateurId: true, configVersion: true, lien3dRevoqueLe: true, ficheIds: true, estimate: { select: { id: true, leadId: true, clientId: true, adresse: true } } } } } });
  if (!r || !r.envoyeAt || lienProjetExpire(r.envoyeAt, maintenant)) return null;
  const d = r.demande;
  if (!d.configurateurId || d.configVersion == null || d.lien3dRevoqueLe) return null;
  const c = await db.configurateur.findUnique({ where: { id: d.configurateurId }, select: { id: true, ficheId: true, statut: true } });
  if (!c || c.statut === "ARCHIVE") return null;
  const { catalogueOrg } = await import("@/lib/configurateur-3d/serveur/service");
  const repli = d.ficheIds.length ? await db.fichePiece.findFirst({ where: { id: { in: d.ficheIds } }, select: { type: true } }) : null;
  const titre = titreAnonyme(await pieceDe(c, repli ? libelleTypePiece(repli.type) : null), d.secteur);
  const s = await scenePourSousTraitant(c.id, d.configVersion, titre, await catalogueOrg({ inclureInactifs: true }));
  if (!s) return null;
  const { infos } = await clientDeEstimation(d.estimate);
  if (fuitesConception(s.scene, [...s.recap, titre], infos).length) return null;
  return { ...s, ref: d.ref, specialite: d.specialite, version: d.configVersion };
}
