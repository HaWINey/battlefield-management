/**
 * Fabricants d'armoires (plan Milmonde) — accès à la base : installation du catalogue, lecture, corrections, traduction
 * d'un configurateur réel. Toujours par prismaOrg() (entreprise de la session ou du jeton MCP).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import type { AccessoireCatalogue, EnteteFabricant, ModuleCatalogue, TraductionFabricant } from "./types";
import {
  CLE_MILMONDE, COURRIEL_SOUMISSION_MILMONDE, ENTETE_DEFAUT_MILMONDE, GABARIT_MILMONDE,
  accessoiresMilmonde, modulesMilmonde, referentielMilmonde,
} from "./milmonde/catalogue";
import { traduireMilmonde, type FiniChoisi, type RefFiniMilmonde } from "./milmonde/traduire";

/** Fabricants connus du code (un dossier lib/fabricants/<cle>/ chacun). */
export const FABRICANTS_CONNUS = [CLE_MILMONDE] as const;
export type CleFabricant = (typeof FABRICANTS_CONNUS)[number];

export const estCleFabricant = (c: string): c is CleFabricant => (FABRICANTS_CONNUS as readonly string[]).includes(c);

export class ErreurFabricant extends Error {}

/**
 * Installe (ou complète) un fabricant : fiche fournisseur, profil du fabricant, modules et accessoires du catalogue.
 * Ne remplace JAMAIS une ligne déjà validée ou corrigée par l'admin : seules les lignes manquantes sont ajoutées.
 */
export async function installerFabricant(cle: string): Promise<{ fabricantId: string; vendorId: string; modulesAjoutes: number; accessoiresAjoutes: number; dejaInstalle: boolean }> {
  if (!estCleFabricant(cle)) throw new ErreurFabricant(`Fabricant inconnu : ${cle} (connus : ${FABRICANTS_CONNUS.join(", ")}).`);
  const { db, orgId } = await prismaOrg();
  const ref = referentielMilmonde();
  let vendor = await db.vendor.findFirst({ where: { nom: { equals: "Milmonde", mode: "insensitive" } } });
  if (!vendor) {
    vendor = await db.vendor.create({
      data: {
        organizationId: orgId, nom: "Milmonde", courriel: ref.contact.courrielInfo, telephone: ref.contact.sansFrais, adresse: ref.contact.adresse,
        typeFournisseur: "ARMOIRES_COMPTOIRS", siteWeb: "https://exemple.ca", ville: "Ville-Exemple", source: "CATALOGUE",
        notes: "Fabricant d'armoires sur mesure. Soumissions : soumission@exemple.ca (page de présentation + liste des modules et des accessoires).",
      },
    });
  }
  let fab = await db.fabricantArmoires.findUnique({ where: { organizationId_cle: { organizationId: orgId, cle } } });
  const dejaInstalle = !!fab;
  if (!fab) {
    fab = await db.fabricantArmoires.create({
      data: {
        organizationId: orgId, vendorId: vendor.id, cle, nom: "Milmonde", courrielSoumission: COURRIEL_SOUMISSION_MILMONDE,
        gabaritPresentation: GABARIT_MILMONDE, enteteDefaut: ENTETE_DEFAUT_MILMONDE as Prisma.InputJsonValue,
        referentiel: ref as unknown as Prisma.InputJsonValue,
      },
    });
  }
  const existants = new Set((await db.fabricantModule.findMany({ where: { fabricantId: fab.id }, select: { code: true } })).map((m) => m.code));
  const nouveaux = modulesMilmonde().filter((m) => !existants.has(m.code));
  if (nouveaux.length) {
    await db.fabricantModule.createMany({
      data: nouveaux.map((m) => ({
        organizationId: orgId, fabricantId: fab!.id, code: m.code, nom: m.nom, categorie: m.categorie, pageSpecBook: m.pageSpecBook ?? null, notes: m.notes,
        largeurMin: m.largeur?.[0] ?? null, largeurMax: m.largeur?.[1] ?? null, hauteurMin: m.hauteur?.[0] ?? null, hauteurMax: m.hauteur?.[1] ?? null,
        profondeurMin: m.profondeur?.[0] ?? null, profondeurMax: m.profondeur?.[1] ?? null,
      })),
    });
  }
  const accExistants = new Set((await db.fabricantAccessoire.findMany({ where: { fabricantId: fab.id }, select: { code: true } })).map((a) => a.code));
  const accNouveaux = accessoiresMilmonde().filter((a) => !accExistants.has(a.code));
  if (accNouveaux.length) {
    await db.fabricantAccessoire.createMany({ data: accNouveaux.map((a) => ({ organizationId: orgId, fabricantId: fab!.id, code: a.code, nom: a.nom, famille: a.famille, pageSpecBook: a.pageSpecBook ?? null })) });
  }
  journal.info(`[fabricants] ${cle} : ${dejaInstalle ? "complété" : "installé"} (${nouveaux.length} modules, ${accNouveaux.length} accessoires ajoutés)`);
  return { fabricantId: fab.id, vendorId: vendor.id, modulesAjoutes: nouveaux.length, accessoiresAjoutes: accNouveaux.length, dejaInstalle };
}

type LigneModuleDb = Prisma.FabricantModuleGetPayload<object>;

export const versModuleCatalogue = (m: LigneModuleDb): ModuleCatalogue & { notes: string[]; id: string } => ({
  id: m.id, code: m.code, nom: m.nom, categorie: m.categorie, pageSpecBook: m.pageSpecBook, valide: m.valide, notes: m.notes,
  largeur: m.largeurMin !== null && m.largeurMax !== null ? [m.largeurMin, m.largeurMax] : null,
  hauteur: m.hauteurMin !== null && m.hauteurMax !== null ? [m.hauteurMin, m.hauteurMax] : null,
  profondeur: m.profondeurMin !== null && m.profondeurMax !== null ? [m.profondeurMin, m.profondeurMax] : null,
});

export async function fabricantParCle(cle: string) {
  const { db } = await prismaOrg();
  return db.fabricantArmoires.findFirst({ where: { cle }, include: { vendor: { select: { id: true, nom: true } } } });
}

export async function listerFabricants() {
  const { db } = await prismaOrg();
  const fabs = await db.fabricantArmoires.findMany({ orderBy: { nom: "asc" }, include: { vendor: { select: { id: true, nom: true } } } });
  const comptes = await Promise.all(fabs.map(async (f) => ({
    modules: await db.fabricantModule.count({ where: { fabricantId: f.id } }),
    valides: await db.fabricantModule.count({ where: { fabricantId: f.id, valide: true } }),
    accessoires: await db.fabricantAccessoire.count({ where: { fabricantId: f.id } }),
  })));
  return {
    branches: fabs.map((f, i) => ({ id: f.id, cle: f.cle, nom: f.nom, actif: f.actif, vendor: f.vendor, courrielSoumission: f.courrielSoumission, livraisonDefaut: f.livraisonDefaut, ...comptes[i] })),
    nonInstalles: FABRICANTS_CONNUS.filter((c) => !fabs.some((f) => f.cle === c)),
  };
}

export interface FiltreCatalogue {
  code?: string;
  categorie?: string;
  nonValides?: boolean;
}

export async function lireCatalogue(cle: string, f: FiltreCatalogue = {}) {
  const fab = await fabricantParCle(cle);
  if (!fab) throw new ErreurFabricant(`${cle} n'est pas installé : fournisseurs.fabricantInstaller d'abord.`);
  const { db } = await prismaOrg();
  const [modules, accessoires] = await Promise.all([
    db.fabricantModule.findMany({
      where: {
        fabricantId: fab.id,
        ...(f.code ? { code: { contains: f.code, mode: "insensitive" as const } } : {}),
        ...(f.categorie ? { categorie: f.categorie } : {}),
        ...(f.nonValides ? { valide: false } : {}),
      },
      orderBy: [{ pageSpecBook: "asc" }, { code: "asc" }],
    }),
    db.fabricantAccessoire.findMany({ where: { fabricantId: fab.id }, orderBy: [{ pageSpecBook: "asc" }, { code: "asc" }] }),
  ]);
  return {
    fabricant: { id: fab.id, cle: fab.cle, nom: fab.nom, vendor: fab.vendor, courrielSoumission: fab.courrielSoumission, livraisonDefaut: fab.livraisonDefaut, enteteDefaut: fab.enteteDefaut, correspondance: fab.correspondance, referentiel: fab.referentiel },
    modules: modules.map(versModuleCatalogue),
    accessoires: accessoires.map((a): AccessoireCatalogue => ({ code: a.code, nom: a.nom, famille: a.famille, pageSpecBook: a.pageSpecBook })),
  };
}

const plage = (v: unknown): [number, number] | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && Number.isFinite(x)) && v[0] <= v[1]) return [v[0], v[1]];
  throw new ErreurFabricant("Plage invalide : [min, max] en pouces (min ≤ max), ou null.");
};

export interface PatchModule {
  nom?: string;
  categorie?: string;
  largeur?: unknown;
  hauteur?: unknown;
  profondeur?: unknown;
  pageSpecBook?: number | null;
  notes?: string[];
  valide?: boolean;
}

/** Corrige une ligne du catalogue (plages, nom, notes) et / ou la marque validée. */
export async function modifierModule(cle: string, code: string, p: PatchModule) {
  const fab = await fabricantParCle(cle);
  if (!fab) throw new ErreurFabricant(`${cle} n'est pas installé.`);
  const { db } = await prismaOrg();
  const m = await db.fabricantModule.findUnique({ where: { fabricantId_code: { fabricantId: fab.id, code } } });
  if (!m) throw new ErreurFabricant(`Module ${code} introuvable au catalogue ${fab.nom}.`);
  const L = plage(p.largeur), H = plage(p.hauteur), P = plage(p.profondeur);
  const data: Prisma.FabricantModuleUpdateInput = {
    ...(p.nom !== undefined ? { nom: p.nom } : {}),
    ...(p.categorie !== undefined ? { categorie: p.categorie } : {}),
    ...(p.pageSpecBook !== undefined ? { pageSpecBook: p.pageSpecBook } : {}),
    ...(p.notes !== undefined ? { notes: p.notes } : {}),
    ...(p.valide !== undefined ? { valide: p.valide } : {}),
    ...(L !== undefined ? { largeurMin: L?.[0] ?? null, largeurMax: L?.[1] ?? null } : {}),
    ...(H !== undefined ? { hauteurMin: H?.[0] ?? null, hauteurMax: H?.[1] ?? null } : {}),
    ...(P !== undefined ? { profondeurMin: P?.[0] ?? null, profondeurMax: P?.[1] ?? null } : {}),
  };
  const maj = await db.fabricantModule.update({ where: { id: m.id }, data });
  return versModuleCatalogue(maj);
}

export interface PatchFabricant {
  enteteDefaut?: Partial<EnteteFabricant>;
  livraisonDefaut?: "OPERATRICE" | "CHANTIER";
  courrielSoumission?: string;
  correspondance?: Record<string, unknown> | null;
  actif?: boolean;
}

export async function modifierFabricant(cle: string, p: PatchFabricant) {
  const fab = await fabricantParCle(cle);
  if (!fab) throw new ErreurFabricant(`${cle} n'est pas installé.`);
  if (p.livraisonDefaut && p.livraisonDefaut !== "OPERATRICE" && p.livraisonDefaut !== "CHANTIER") throw new ErreurFabricant("livraisonDefaut : OPERATRICE ou CHANTIER.");
  if (p.courrielSoumission !== undefined && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.courrielSoumission)) throw new ErreurFabricant("Courriel de soumission invalide.");
  const { db } = await prismaOrg();
  const entete = p.enteteDefaut ? { ...((fab.enteteDefaut as object) ?? {}), ...p.enteteDefaut } : undefined;
  const maj = await db.fabricantArmoires.update({
    where: { id: fab.id },
    data: {
      ...(entete ? { enteteDefaut: entete as Prisma.InputJsonValue } : {}),
      ...(p.livraisonDefaut ? { livraisonDefaut: p.livraisonDefaut } : {}),
      ...(p.courrielSoumission ? { courrielSoumission: p.courrielSoumission } : {}),
      ...(p.correspondance !== undefined ? { correspondance: p.correspondance === null ? Prisma.DbNull : (p.correspondance as Prisma.InputJsonValue) } : {}),
      ...(p.actif !== undefined ? { actif: p.actif } : {}),
    },
  });
  return { id: maj.id, cle: maj.cle, enteteDefaut: maj.enteteDefaut, livraisonDefaut: maj.livraisonDefaut, courrielSoumission: maj.courrielSoumission, actif: maj.actif };
}

/** Traduction Milmonde d'un fini d'armoires (FiniCatalogue famille « armoires ») ; null = l'effacer. */
export async function modifierRefFini(finiCle: string, cleFabricant: string, ref: RefFiniMilmonde | null) {
  if (!estCleFabricant(cleFabricant)) throw new ErreurFabricant(`Fabricant inconnu : ${cleFabricant}.`);
  const { db } = await prismaOrg();
  const f = await db.finiCatalogue.findFirst({ where: { famille: "armoires", cle: finiCle } });
  if (!f) throw new ErreurFabricant(`Fini d'armoires « ${finiCle} » introuvable.`);
  const actuel = (f.refFabricant && typeof f.refFabricant === "object" ? (f.refFabricant as Record<string, unknown>) : {}) as Record<string, unknown>;
  const suivant = { ...actuel };
  if (ref === null) delete suivant[cleFabricant];
  else suivant[cleFabricant] = ref;
  await db.finiCatalogue.update({ where: { id: f.id }, data: { refFabricant: suivant as Prisma.InputJsonValue } });
  return { cle: f.cle, nom: f.nom, refFabricant: suivant };
}

/** Finis d'armoires et leur traduction pour un fabricant (pour savoir lesquels compléter). */
export async function finisArmoiresEtRefs(cleFabricant: string) {
  const { db } = await prismaOrg();
  const finis = await db.finiCatalogue.findMany({ where: { famille: "armoires", actif: true }, orderBy: { ordre: "asc" }, select: { cle: true, nom: true, refFabricant: true } });
  return finis.map((f) => ({ cle: f.cle, nom: f.nom, ref: ((f.refFabricant as Record<string, unknown> | null)?.[cleFabricant] as RefFiniMilmonde | undefined) ?? null }));
}

export interface SourceConfigurateur {
  scene: ConfigScene;
  choix: Choix;
  version: number;
  source: "signee" | "courante";
}

/** Version figée : la signée si elle existe (ou celle demandée), sinon la version courante avec le dernier choix reçu. */
export async function sourceFigee(configurateurId: string, version?: number | null): Promise<SourceConfigurateur> {
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id: configurateurId }, select: { id: true, version: true } });
  if (!c) throw new ErreurFabricant("Configurateur introuvable.");
  const signee = await db.configurateurSignature.findFirst({ where: { configurateurId, ...(version ? { version } : {}) }, orderBy: { createdAt: "desc" } });
  if (signee) {
    const { sourceDeSignature } = await import("@/lib/configurateur-3d/serveur/chantier");
    const s = await sourceDeSignature(signee);
    return { scene: s.scene, choix: s.choix, version: s.version, source: "signee" };
  }
  const v = version ?? c.version;
  const ligne = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId, version: v } }, select: { scene: true } });
  if (!ligne) throw new ErreurFabricant(`Version ${v} du configurateur introuvable.`);
  const scene = configSceneSchema.parse(ligne.scene);
  const { choixDeLigne } = await import("@/lib/configurateur-3d/serveur/service");
  const recu = await db.configurateurChoix.findFirst({ where: { configurateurId }, orderBy: { createdAt: "desc" } });
  return { scene, choix: completerChoix(scene, recu ? choixDeLigne(scene, recu) : null), version: v, source: "courante" };
}

/** Traduit un configurateur réel en dossier du fabricant (aucune écriture). */
export async function traduireConfigurateur(configurateurId: string, cle: string, version?: number | null): Promise<TraductionFabricant & { version: number; source: "signee" | "courante" }> {
  const fab = await fabricantParCle(cle);
  if (!fab) throw new ErreurFabricant(`${cle} n'est pas installé : fournisseurs.fabricantInstaller d'abord.`);
  const { db } = await prismaOrg();
  const src = await sourceFigee(configurateurId, version);
  const modules = (await db.fabricantModule.findMany({ where: { fabricantId: fab.id } })).map(versModuleCatalogue);
  const refs = await db.finiCatalogue.findMany({ where: { famille: "armoires" }, select: { cle: true, nom: true, refFabricant: true } });
  const finis: Partial<Record<"armoiresHaut" | "armoiresBas" | "armoiresIlot", FiniChoisi>> = {};
  for (const role of ["armoiresHaut", "armoiresBas", "armoiresIlot"] as const) {
    const fr = src.scene.finis[role];
    if (!fr || fr.catalogue !== "armoires") continue;
    const k = src.choix.finis[role] ?? fr.defaut;
    const ligne = refs.find((r) => r.cle === k);
    finis[role] = { cle: k, nom: ligne?.nom ?? k, ref: ((ligne?.refFabricant as Record<string, unknown> | null)?.[cle] as RefFiniMilmonde | undefined) ?? null };
  }
  const t = traduireMilmonde({ scene: src.scene, choix: src.choix, catalogue: modules, enteteDefaut: (fab.enteteDefaut ?? {}) as Partial<EnteteFabricant>, finis });
  return { ...t, version: src.version, source: src.source };
}
