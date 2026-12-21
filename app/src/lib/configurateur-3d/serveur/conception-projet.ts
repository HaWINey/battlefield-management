/**
 * Conception 3D de référence d'un PROJET, pour l'équipe sur le chantier (I2, /m/conception/<projet>) et pour la page de
 * suivi du client (I5). Référence = dernière ligne ConfigurateurSignature du projet (soumission signée, ou avenant signé).
 *
 *  - Client (`pour: "client"`) : scène, choix figés, catalogue des finis montrés au client (ni prix ni produit), le
 *    récapitulatif des choix. Rien d'autre.
 *  - Terrain (`pour: "terrain"`) : en plus, les spécifications par spécialité (devis-specialites, même texte que les
 *    demandes de prix : quantités et positions, aucun prix) et la liste des caissons du métré.
 *
 * null = aucune version signée pour ce projet (la page ne montre rien de nouveau). L'appelant contrôle l'accès
 * (projet visible, jeton du suivi).
 */
import type { FiniCatalogueEntree } from "../materials/catalogue";
import { catalogueClient } from "../scene/client";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "../scene/schema";
import { calculerMetre, type CaissonMetre } from "../metre";
import { devisParSpecialite } from "../devis-specialites";
import { sectionsTerrain, type SectionTerrain } from "../terrain";
export { sectionsTerrain, TITRES_SECTIONS, type SectionTerrain } from "../terrain";
import { sourceReference } from "../signee";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { catalogueOrg } from "./service";
import { signaturesDeProjet } from "./signature";
import { pertesOrg } from "./estimation";

export interface ConceptionProjet {
  scene: ConfigScene;
  choix: Choix;
  catalogue: FiniCatalogueEntree[];
  recap: string[];
  version: number;
  libelle: string;
  /** « soumission SOU-… » ou « avenant AV-… ». */
  source: string | null;
  signeeLe: string;
  /** Page en lecture seule, plein écran (lien signé, sans compte). */
  lien: string;
  chemin: string;
  sections?: SectionTerrain[];
  caissons?: CaissonMetre[];
}

/** Projet → a-t-il une conception de référence ? (bouton « Conception 3D » ; requête légère). */
export async function projetsAvecConception(projectIds: string[]): Promise<Set<string>> {
  if (!projectIds.length) return new Set();
  const { db } = await prismaOrg();
  const [directes, quotes] = await Promise.all([
    db.configurateurSignature.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true } }),
    db.quote.findMany({ where: { projectId: { in: projectIds } }, select: { id: true, projectId: true } }),
  ]);
  const parQuote = quotes.length ? await db.configurateurSignature.findMany({ where: { quoteId: { in: quotes.map((q) => q.id) } }, select: { quoteId: true } }) : [];
  const s = new Set(directes.map((d) => d.projectId!).filter(Boolean));
  for (const p of parQuote) { const q = quotes.find((x) => x.id === p.quoteId); if (q?.projectId) s.add(q.projectId); }
  return s;
}

export async function conceptionDeProjet(projectId: string, opts: { pour: "terrain" | "client" }): Promise<ConceptionProjet | null> {
  const [ref] = await signaturesDeProjet(projectId);
  if (!ref) return null;
  const { db } = await prismaOrg();
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: ref.configurateurId, version: ref.version } }, select: { scene: true } });
  if (!v) return null;
  const scene = configSceneSchema.parse(v.scene);
  const choix = completerChoix(scene, ref.choix);
  const tous = await catalogueOrg({ inclureInactifs: true });
  // finis montrés : nom, couleur, texture seulement (versEntree) ; pas de photo d'échantillon (lien du CRM)
  const catalogue = catalogueClient(scene, tous).map((f) => ({ ...f, imageUrl: null }));
  const base: ConceptionProjet = {
    scene, choix, catalogue, recap: ref.recapitulatif ? ref.recapitulatif.split("\n") : [], version: ref.version, libelle: ref.libelle,
    source: sourceReference(ref.cle, ref.numero), signeeLe: ref.signeeLe, lien: ref.lien, chemin: ref.chemin,
  };
  if (opts.pour === "client") return base;
  try {
    const metre = calculerMetre(scene, choix, tous, await pertesOrg());
    return { ...base, sections: sectionsTerrain(devisParSpecialite(scene, choix, tous, metre)), caissons: metre.caissons };
  } catch (e) {
    journal.warn(`[configurateur] spécifications terrain du projet ${projectId} : ${(e as Error).message}`);
    return { ...base, sections: [], caissons: [] };
  }
}

/** Version courte pour le MCP et le suivi (sans la scène). */
export function resumeConception(c: ConceptionProjet) {
  return { version: c.version, libelle: c.libelle, source: c.source, signeeLe: c.signeeLe, lien: c.lien, recapitulatif: c.recap, ...(c.sections ? { specifications: c.sections } : {}), ...(c.caissons ? { caissons: c.caissons } : {}) };
}

