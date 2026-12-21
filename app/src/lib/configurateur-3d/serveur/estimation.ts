/**
 * Métré (G1) et choix du client → estimation (G2), côté serveur. Organisation de la session (prismaOrg). L'appelant
 * contrôle le rôle (action de l'éditeur, entrée MCP). Rien n'est envoyé au client.
 *
 * Choix utilisés : un choix reçu précis (`choixId`), sinon le dernier choix reçu du client, sinon les choix par défaut
 * de la scène, toujours appliqués à la scène COURANTE du configurateur (completerChoix écarte ce qui n'existe plus).
 */

import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { recalculerEstimation } from "@/lib/estimate/recalcul";
import { modifierEstimationOperations } from "@/lib/mcp/outils-estimation";
import { calculerMetre, CLE_REGLAGE_PERTES, pertesValides, type Metre, type Pertes } from "../metre";
import { CODE_RECETTE_3D, ecartsEstimation, lignesPrevues, operationsDe, RECETTE_3D, refusMiseAJour, TITRE_OPTION_3D, type Ecart, type MateriauLie } from "../estimation-3d";
import type { Choix } from "../scene/schema";
import { catalogueOrg, chargerConfigurateur, choixDeLigne, ErreurConfigurateur } from "./service";

// ------------------------------------------------------------------ pertes

export async function pertesOrg(): Promise<Pertes> {
  return pertesValides(await (await reglagesOrg()).lire(CLE_REGLAGE_PERTES));
}

/** Enregistre les pertes de l'entreprise (fusionnées ; 0 à 50 %). */
export async function modifierPertes(p: Partial<Record<string, unknown>>): Promise<Pertes> {
  const actuelles = await pertesOrg();
  const nouvelles = pertesValides({ ...actuelles, ...p });
  await (await reglagesOrg()).ecrire(CLE_REGLAGE_PERTES, JSON.stringify(nouvelles));
  return nouvelles;
}

// ------------------------------------------------------------------ métré

export interface SourceChoix { genre: "client" | "defaut"; choixId?: string; libelle?: string | null; le?: string }

async function choixPourMetre(id: string, choixId?: string | null) {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const { db } = await prismaOrg();
  const ligne = choixId
    ? await db.configurateurChoix.findFirst({ where: { id: choixId, configurateurId: id } })
    : await db.configurateurChoix.findFirst({ where: { configurateurId: id }, orderBy: { createdAt: "desc" } });
  if (choixId && !ligne) throw new ErreurConfigurateur("Choix reçu introuvable pour ce configurateur.");
  const choix: Partial<Choix> | null = ligne ? choixDeLigne(c.scene, ligne) : null;
  const source: SourceChoix = ligne ? { genre: "client", choixId: ligne.id, libelle: ligne.libelle, le: ligne.createdAt.toISOString() } : { genre: "defaut" };
  return { c, choix, source };
}

/** Métré du configurateur (choix reçus, sinon défaut) avec les pertes de l'entreprise. */
export async function metreConfigurateur(id: string, opts: { choixId?: string | null } = {}): Promise<{ metre: Metre; source: SourceChoix; titre: string }> {
  const { c, choix, source } = await choixPourMetre(id, opts.choixId);
  const [catalogue, pertes] = await Promise.all([catalogueOrg({ inclureInactifs: true }), pertesOrg()]);
  try {
    return { metre: calculerMetre(c.scene, choix, catalogue, pertes), source, titre: c.titre };
  } catch (e) {
    throw new ErreurConfigurateur(`Métré impossible : ${(e as Error).message}`);
  }
}

// ------------------------------------------------------------------ estimation

/** Matériau relié à chaque fini du catalogue (« famille/clé ») : matériau direct, sinon par le produit relié. */
async function liensFinis(): Promise<Map<string, MateriauLie | null>> {
  const { db } = await prismaOrg();
  const finis = await db.finiCatalogue.findMany({ where: { OR: [{ materialId: { not: null } }, { productListingId: { not: null } }] }, select: { famille: true, cle: true, materialId: true, productListingId: true } });
  const produits = finis.map((f) => f.productListingId).filter((x): x is string => !!x);
  const [materiaux, liensProduits] = await Promise.all([
    db.material.findMany({ where: { id: { in: finis.map((f) => f.materialId).filter((x): x is string => !!x) } }, select: { id: true, code: true, nom: true, unite: true, actif: true } }),
    produits.length ? db.materialProductLink.findMany({ where: { productListingId: { in: produits } }, select: { productListingId: true, material: { select: { id: true, code: true, nom: true, unite: true, actif: true } } } }) : Promise.resolve([]),
  ]);
  const out = new Map<string, MateriauLie | null>();
  for (const f of finis) {
    const m = (f.materialId ? materiaux.find((x) => x.id === f.materialId) : undefined) ?? liensProduits.find((l) => l.productListingId === f.productListingId)?.material;
    out.set(`${f.famille}/${f.cle}`, m && m.actif ? { code: m.code, nom: m.nom, unite: m.unite } : null);
  }
  return out;
}

/** Recette « FOURNITURE_3D » de l'entreprise (créée au premier usage). */
async function assurerRecette(): Promise<void> {
  const { db, orgId } = await prismaOrg();
  if (await db.assembly.findFirst({ where: { code: CODE_RECETTE_3D } })) return;
  const r = RECETTE_3D;
  await db.assembly.create({
    data: {
      organizationId: orgId, code: r.code, nom: r.nom, typeSoumission: r.typeSoumission, uniteMesure: r.uniteMesure, parametres: r.parametres as unknown as Prisma.InputJsonValue,
      description: r.description, etapesClient: r.etapesClient,
      lignes: { create: r.lignes.map((l) => ({ organizationId: orgId, type: l.type, ref: l.ref, quantiteFormule: l.quantiteFormule, ordre: l.ordre })) },
    },
  });
}

export interface ResultatEstimation3d {
  mode: "apercu" | "applique";
  source: SourceChoix;
  /** null en aperçu : une estimation sera créée (brouillon, rattachée au lead ou au client). */
  estimation: { id: string; titre: string; lien: string } | null;
  creee: boolean;
  ecarts: { genre: Ecart["genre"]; texte: string }[];
  /** Finis sans matériau du catalogue : à relier (catalogue des finis → materialId / productListingId). */
  aRelier: string[];
  avertissements: string[];
  rienAChanger: boolean;
  /** Après application : opérations faites, erreurs, calcul (prix, bloquants) de l'estimateur. */
  application?: unknown;
}

/** Estimation visée : celle du configurateur, sinon la plus récente du lead (ou du client). */
async function estimationVisee(c: { estimateId: string | null; leadId: string | null; clientId: string | null }, nouvelle: boolean) {
  if (nouvelle) return null;
  const { db } = await prismaOrg();
  const select = { id: true, titre: true, statut: true, quoteId: true, options: { select: { id: true, titre: true, lignes: { select: { id: true, assemblyCode: true, mesures: true } } } } } as const;
  if (c.estimateId) {
    const e = await db.estimate.findUnique({ where: { id: c.estimateId }, select });
    if (e) return e;
  }
  const ou: Prisma.EstimateWhereInput[] = [];
  if (c.leadId) ou.push({ leadId: c.leadId });
  if (c.clientId) ou.push({ clientId: c.clientId });
  if (!ou.length) return null;
  return db.estimate.findFirst({ where: { OR: ou }, orderBy: { updatedAt: "desc" }, select });
}

/**
 * Crée ou met à jour l'estimation depuis le configurateur, en deux temps : `appliquer: false` (aperçu : écarts, rien
 * n'est écrit) puis `appliquer: true`. Refus sur une estimation dont la soumission n'est plus un brouillon.
 * `nouvelle: true` : nouvelle estimation même s'il en existe une.
 */
export async function estimationDepuisConfigurateur(id: string, opts: { appliquer?: boolean; choixId?: string | null; nouvelle?: boolean } = {}): Promise<ResultatEstimation3d> {
  const { metre, source } = await metreConfigurateur(id, { choixId: opts.choixId });
  const c = (await chargerConfigurateur(id))!;
  const { db, orgId } = await prismaOrg();
  const e = await estimationVisee(c, !!opts.nouvelle);
  if (e) {
    const q = e.quoteId ? await db.quote.findUnique({ where: { id: e.quoteId }, select: { status: true } }) : null;
    const refus = refusMiseAJour({ statut: e.statut, statutSoumission: q?.status ?? null });
    if (refus) throw new ErreurConfigurateur(refus);
  } else if (!c.leadId && !c.clientId) {
    throw new ErreurConfigurateur("Rattacher d'abord le configurateur à un lead ou à un client (configurateur.rattacher) : l'estimation se crée dans son dossier.");
  }
  const option = e?.options.find((o) => o.titre === TITRE_OPTION_3D) ?? null;
  const existantes = (option?.lignes ?? []).filter((l) => l.assemblyCode === CODE_RECETTE_3D).map((l) => ({ id: l.id, mesures: (l.mesures ?? {}) as Record<string, unknown> }));
  const { lignes, aRelier } = lignesPrevues(metre, c.scene, await liensFinis());
  const ecarts = ecartsEstimation(lignes, existantes);
  const avertissements = lignes.filter((l) => l.avertissement).map((l) => `${l.poste} : ${l.avertissement}`);
  const rienAChanger = !!e && !!option && ecarts.every((x) => x.genre === "inchange");
  const base = {
    source, ecarts: ecarts.map((x) => ({ genre: x.genre, texte: x.texte })), aRelier, avertissements, rienAChanger,
  };
  if (!opts.appliquer) return { mode: "apercu", ...base, estimation: e ? { id: e.id, titre: e.titre, lien: `/estimations/${e.id}` } : null, creee: false };

  await assurerRecette();
  let estimationId = e?.id ?? null, titre = e?.titre ?? "";
  if (!estimationId) {
    titre = `${c.titre} (configurateur 3D)`.slice(0, 200);
    const cree = await db.estimate.create({ data: { organizationId: orgId, titre, typeSoumission: "RENOVATION_INTERIEURE", leadId: c.leadId, clientId: c.clientId ?? null, facteurs: {} }, select: { id: true } });
    estimationId = cree.id;
  }
  if (c.estimateId !== estimationId) await db.configurateur.update({ where: { id }, data: { estimateId: estimationId } });
  let optionId = option?.id ?? null;
  if (!optionId) {
    const n = ((await db.estimateOption.aggregate({ where: { estimateId: estimationId }, _max: { numero: true } }))._max.numero ?? 0) + 1;
    optionId = (await db.estimateOption.create({ data: { organizationId: orgId, estimateId: estimationId, numero: n, titre: TITRE_OPTION_3D, description: "Matériaux choisis dans le configurateur 3D, quantités du métré (pertes comprises)." }, select: { id: true } })).id;
  }
  const ops = operationsDe(ecarts, optionId);
  const application = ops.length ? await modifierEstimationOperations(estimationId, ops) : await recalculerEstimation(estimationId).then((r) => (r.ok ? { faits: [], erreurs: [] } : { faits: [], erreurs: [r.error] }));
  return { mode: "applique", ...base, estimation: { id: estimationId, titre, lien: `/estimations/${estimationId}` }, creee: !e, application };
}
