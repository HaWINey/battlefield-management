/**
 * Outil MCP « modifier_estimation » (estimateur V2) : Claude (Cowork) modifie une estimation EXISTANTE — options,
 * lignes et mesures, ajustements (heures, quantité, prix unitaire, montant +/−), titre, facteurs, contingence, lead —
 * puis elle est recalculée. Mêmes règles que l'écran : une estimation VERROUILLÉE (soumission envoyée) ne se modifie
 * pas ; mesures non confirmées = « à confirmer » (IA) ; motif obligatoire pour un ajustement (validé par le moteur).
 * Rien n'est envoyé au client.
 */

import { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import type { McpTool } from "@/lib/mcp/tools";
import { recalculerEstimation } from "@/lib/estimate/recalcul";
import type { AjustementLigne } from "@/lib/estimate/types";
import { etapesPersoValides } from "@/lib/estimate/etapes-client";

type Mesures = Record<string, number | string | boolean>;
const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const champParDefaut = (t: string): AjustementLigne["champ"] => (t === "TACHE" ? "heures" : t === "PRIX" ? "montant" : "quantite");

async function ligneDe(estimateId: string, ligneId: string) {
  const l = await (await prismaOrg()).db.estimateLine.findUnique({ where: { id: ligneId }, include: { option: { select: { estimateId: true } } } });
  if (!l || l.option.estimateId !== estimateId) throw new Error(`Ligne ${ligneId} introuvable dans cette estimation`);
  return l;
}
async function optionDe(estimateId: string, optionId: string) {
  const o = await (await prismaOrg()).db.estimateOption.findUnique({ where: { id: optionId } });
  if (!o || o.estimateId !== estimateId) throw new Error(`Option ${optionId} introuvable dans cette estimation`);
  return o;
}

/** Applique UNE opération ; renvoie une phrase (ce qui a été fait). */
async function appliquer(id: string, op: Record<string, unknown>): Promise<string> {
  const { db } = await prismaOrg();
  switch (s(op.op)) {
    case "ajouter_option": {
      const n = ((await (await prismaOrg()).db.estimateOption.aggregate({ where: { estimateId: id }, _max: { numero: true } }))._max.numero ?? 0) + 1;
      const o = await (await prismaOrg()).db.estimateOption.create({ data: { organizationId: await getOrgId(), estimateId: id, numero: n, titre: s(op.titre).slice(0, 200) || `Option ${n}`, description: s(op.description) || null } });
      return `option ${n} ajoutée (id ${o.id})`;
    }
    case "modifier_option": {
      const o = await optionDe(id, s(op.option_id));
      await (await prismaOrg()).db.estimateOption.update({
        where: { id: o.id },
        data: {
          ...(op.titre !== undefined ? { titre: s(op.titre).slice(0, 200) } : {}),
          ...(op.description !== undefined ? { description: s(op.description) || null } : {}),
          ...(typeof op.inclusDansForfait === "boolean" ? { inclusDansForfait: op.inclusDansForfait } : {}),
          // Étapes « Travaux inclus » écrites à la main (null ou [] = revenir aux étapes des recettes).
          ...(op.etapesClient !== undefined ? { etapesClientPerso: etapesPersoValides(op.etapesClient) ?? Prisma.DbNull } : {}),
        },
      });
      return `option ${o.numero} modifiée${op.etapesClient !== undefined ? (etapesPersoValides(op.etapesClient) ? " (étapes client personnalisées)" : " (étapes client automatiques)") : ""}`;
    }
    case "supprimer_option": {
      const o = await optionDe(id, s(op.option_id));
      await (await prismaOrg()).db.estimateOption.delete({ where: { id: o.id } });
      return `option ${o.numero} supprimée`;
    }
    case "ajouter_ligne": {
      const o = await optionDe(id, s(op.option_id));
      const a = await db.assembly.findFirst({ where: { code: s(op.recette), actif: true }, orderBy: { version: "desc" } });
      if (!a) throw new Error(`Recette « ${s(op.recette)} » inconnue — voir l'outil assemblages`);
      const ordre = ((await (await prismaOrg()).db.estimateLine.aggregate({ where: { optionId: o.id }, _max: { ordre: true } }))._max.ordre ?? 0) + 1;
      const l = await (await prismaOrg()).db.estimateLine.create({
        data: { organizationId: await getOrgId(), optionId: o.id, assemblyCode: a.code, assemblyVersion: a.version, mesures: ((op.mesures ?? {}) as Mesures) as Prisma.InputJsonValue, sourceMesure: op.confirme === true ? "SAISIE" : "IA", ordre },
      });
      return `ligne ${a.code} ajoutée à l'option ${o.numero} (id ${l.id})${op.confirme === true ? "" : ", mesures à confirmer"}`;
    }
    case "modifier_ligne": {
      const l = await ligneDe(id, s(op.ligne_id));
      const mesures = { ...((l.mesures as Mesures) ?? {}), ...((op.mesures ?? {}) as Mesures) };
      await (await prismaOrg()).db.estimateLine.update({ where: { id: l.id }, data: { mesures: mesures as Prisma.InputJsonValue, sourceMesure: op.confirme === true ? "SAISIE" : "IA", sourceRef: null } });
      return `mesures de ${l.assemblyCode} modifiées`;
    }
    case "supprimer_ligne": {
      const l = await ligneDe(id, s(op.ligne_id));
      await (await prismaOrg()).db.estimateLine.delete({ where: { id: l.id } });
      return `ligne ${l.assemblyCode} supprimée`;
    }
    case "ajuster": {
      const l = await ligneDe(id, s(op.ligne_id));
      const type = (["TACHE", "MATERIAU", "PRIX"].includes(s(op.type)) ? s(op.type) : "TACHE") as AjustementLigne["type"];
      const champ = (type === "MATERIAU" && s(op.champ) === "prixUnitaire" ? "prixUnitaire" : champParDefaut(type)) as AjustementLigne["champ"];
      const ref = type === "PRIX" ? "LIGNE" : s(op.ref);
      const actuels = ((l.ajustements as AjustementLigne[] | null) ?? []).filter((x) => !(x.type === type && x.ref === ref && (x.champ ?? champParDefaut(x.type)) === champ));
      const retirer = op.valeur === null || op.valeur === undefined;
      if (!retirer) {
        const v = Number(op.valeur);
        if (!Number.isFinite(v) || (champ !== "montant" && v < 0)) throw new Error("valeur d'ajustement invalide");
        if (!s(op.motif)) throw new Error("motif obligatoire pour un ajustement");
        actuels.push({ type, ref, champ, valeur: v, motif: s(op.motif).slice(0, 300), par: "Claude (connecteur)", le: new Date().toISOString() });
      }
      await (await prismaOrg()).db.estimateLine.update({ where: { id: l.id }, data: { ajustements: actuels.length ? (actuels as unknown as Prisma.InputJsonValue) : Prisma.DbNull } });
      return retirer ? `ajustement ${champ} de ${ref} retiré` : `${champ} de ${ref} ajusté à ${op.valeur} (${s(op.motif)})`;
    }
    case "modifier_estimation": {
      const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id }, select: { facteurs: true } });
      const num = (k: string) => (typeof op[k] === "number" && Number.isFinite(op[k]) ? (op[k] as number) : undefined);
      // Client : vérifié dans l'entreprise du jeton (vide = détacher) ; inconnu = erreur, rien n'est changé.
      let clientId: string | null | undefined;
      if (op.clientId !== undefined) {
        clientId = s(op.clientId) || null;
        if (clientId && !(await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) throw new Error("client introuvable");
      }
      await (await prismaOrg()).db.estimate.update({
        where: { id },
        data: {
          ...(op.titre !== undefined ? { titre: s(op.titre).slice(0, 200) } : {}),
          ...(op.facteurs && typeof op.facteurs === "object" ? { facteurs: { ...((e.facteurs as Record<string, string>) ?? {}), ...(op.facteurs as Record<string, string>) } } : {}),
          ...(num("contingencePct") !== undefined ? { contingencePct: num("contingencePct") } : {}),
          ...(num("distanceKm") !== undefined ? { distanceKm: num("distanceKm") } : {}),
          ...(num("tempsTrajetMin") !== undefined ? { tempsTrajetMin: Math.round(num("tempsTrajetMin")!) } : {}),
          ...(op.adresse !== undefined ? { adresse: s(op.adresse) || null } : {}),
          ...(op.leadId !== undefined ? { leadId: s(op.leadId) || null } : {}),
          ...(clientId !== undefined ? { clientId } : {}),
        },
      });
      return "estimation modifiée (titre / facteurs / contingence / distance / lead / client)";
    }
    default:
      throw new Error(`opération inconnue : ${s(op.op)}`);
  }
}

/**
 * Opérations de modifier_estimation sur une estimation non verrouillée, puis recalcul. Partagé par l'outil et par
 * l'entrée du pont estimations.modifierEtRegenerer (modifier puis refaire le PDF en un appel).
 */
export async function modifierEstimationOperations(id: string, operations: unknown) {
  const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id }, select: { statut: true, titre: true } });
  if (!e) return { error: "Estimation introuvable" };
  if (e.statut === "VERROUILLE") return { error: "Estimation verrouillée (soumission envoyée au client ou signée) : créer une nouvelle version (estimations.nouvelleVersion, via executer_action_crm) pour la modifier." };
  const ops = (Array.isArray(operations) ? operations : []).slice(0, 50) as Record<string, unknown>[];
  if (!ops.length) return { error: "operations vide" };
  const faits: string[] = [];
  const erreurs: string[] = [];
  for (const [i, op] of ops.entries()) {
    try {
      faits.push(await appliquer(id, op));
    } catch (err) {
      erreurs.push(`opération ${i + 1} (${s(op.op)}) : ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const r = await recalculerEstimation(id);
  const lignes = await (await prismaOrg()).db.estimateOption.findMany({ where: { estimateId: id }, orderBy: { numero: "asc" }, select: { id: true, numero: true, titre: true, lignes: { orderBy: { ordre: "asc" }, select: { id: true, assemblyCode: true, mesures: true, sourceMesure: true } } } });
  return {
    faits, erreurs, lien: `/estimations/${id}`,
    options: lignes.map((o) => ({ id: o.id, numero: o.numero, titre: o.titre, lignes: o.lignes.map((l) => ({ id: l.id, recette: l.assemblyCode, mesures: l.mesures, aConfirmer: l.sourceMesure === "IA" })) })),
    calcul: r.ok
      ? { verrouillable: r.resultat.verrouillable, options: r.resultat.options.map((o) => ({ numero: o.numero, titre: o.titre, prixAvantTaxes: o.prix.avantTaxes, total: o.prix.total, jours: o.planification.jours, margeBrutePct: o.prix.margeBrutePct, ajustements: o.ajustements ?? [], bloquants: o.bloquants })) }
      : { erreur: r.error },
  };
}

/** Schéma de `contenuPdf` (creer_estimation_brouillon, modifier_estimation). */
export const CONTENU_PDF = { type: "object", description: "Contenu du PDF détaillé (format détaillé), MÊME forme que soumission.contenuModifier (actions_crm → exemple complet) : { soumission?: { titre, sousTitre, introCouverture, imageCouverture, rabaisEnsemble, rabaisNote, lireCesPrix, nonInclus, conditionsExtra, introEtapes, etapes, photosAvant }, options?: [{ numero, parent?, role?, parDefaut?, titrePdf, nomCourt, intro, descCourte, dureeJours, sections, faitParClient, images, surfaces, note, materiauxId }] }. Enregistré sur l'estimation (le PDF est produit à generer_soumission / regenerer_soumission).", properties: { soumission: { type: "object" }, options: { type: "array", items: { type: "object" } } } };

/** Plan 25 : enregistre `contenuPdf` sur l'estimation (sans refaire de PDF) ; null = rien demandé. */
export async function appliquerContenuPdf(estimationId: string, v: unknown): Promise<unknown> {
  if (v == null) return null;
  const c = (typeof v === "string" ? JSON.parse(v) : v) as { soumission?: unknown; options?: unknown };
  const { modifierContenu } = await import("@/lib/soumissions/contenu-service");
  const { systemUserId } = await import("@/lib/mcp/tools");
  const r = await modifierContenu({ id: await systemUserId(), name: "Claude (connecteur)" }, { estimationId, soumission: c.soumission ?? null, options: c.options ?? null, regenerer: false });
  return r.ok ? { ok: true, parties: r.parties, ajouts: r.ajouts, rabaisEnsemble: r.rabaisEnsemble } : { erreur: r.error };
}

export const OUTILS_ESTIMATION: McpTool[] = [
  {
    name: "modifier_estimation",
    description:
      "Estimateur V2 : modifie une estimation EXISTANTE (id de creer_estimation_brouillon ou de detail_estimation) puis la recalcule et renvoie prix, jours et bloquants. Rien n'est envoyé au client. " +
      "`operations` (dans l'ordre) : {op:\"ajouter_option\", titre} · {op:\"modifier_option\", option_id, titre?, description?, inclusDansForfait?, etapesClient? (liste « Travaux inclus » imprimée telle quelle dans l'ordre, remplace les étapes des recettes ; null = automatique)} · {op:\"supprimer_option\", option_id} · " +
      "{op:\"ajouter_ligne\", option_id, recette, mesures, confirme?} · {op:\"modifier_ligne\", ligne_id, mesures (fusionnées), confirme?} · {op:\"supprimer_ligne\", ligne_id} · " +
      "{op:\"ajuster\", ligne_id, type:\"TACHE\"|\"MATERIAU\"|\"PRIX\", ref (code tâche / code matériau), champ:\"heures\"|\"quantite\"|\"prixUnitaire\"|\"montant\", valeur (null = retirer), motif} · " +
      "{op:\"modifier_estimation\", titre?, facteurs?, contingencePct?, distanceKm?, tempsTrajetMin?, adresse?, leadId?, clientId?}. " +
      "`confirme: true` seulement pour des mesures données par l'admin (sinon « à confirmer »). Avant de supprimer quelque chose, le dire à l'admin (même règle que estimations.supprimerLigne : interne tant que l'estimation n'est pas verrouillée). " +
      "Permis tant que la soumission générée est un BROUILLON (verrouillée seulement à l'envoi) : ensuite regenerer_soumission refait le PDF avec le même numéro ; les deux en UN appel : estimations.modifierEtRegenerer (executer_action_crm). " +
      "`contenuPdf` (facultatif, seul ou avec des opérations) : contenu du PDF détaillé, même forme que soumission.contenuModifier.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Id de l'estimation" },
        operations: { type: "array", items: { type: "object" }, description: "Opérations appliquées dans l'ordre" },
        contenuPdf: CONTENU_PDF,
      },
    },
    handler: async (a) => {
      const avecOps = Array.isArray(a.operations) && a.operations.length > 0;
      if (!avecOps && a.contenuPdf == null) return { error: "Donnez `operations` et/ou `contenuPdf`." };
      const r = avecOps ? await modifierEstimationOperations(s(a.id), a.operations) : null;
      if (r && "error" in r) return r;
      const contenuPdf = await appliquerContenuPdf(s(a.id), a.contenuPdf);
      return { ...(r ?? { ok: true }), ...(contenuPdf ? { contenuPdf } : {}) };
    },
  },
  {
    name: "historique_semblable",
    description: "Historique VALIDÉ de l'entreprise (fonction « Historique et calibration ») : jusqu'à 3 de ses soumissions passées semblables à une demande " +
      "(titres d'options, postes et unités, dans l'ordre), ses titres d'options habituels et des fourchettes AGRÉGÉES de ses prix vendus par poste (P25–P75, au moins 3 soumissions). " +
      "Jamais de prix d'une soumission précise, ni de nom ou d'adresse. Sert à découper l'estimation comme l'entreprise le fait ; les prix viennent toujours du moteur (estimer).",
    inputSchema: { type: "object", required: ["demande"], properties: { demande: { type: "string", description: "Demande du client ou travaux à estimer" }, typeSoumission: { type: "string", enum: ["EXTERIEUR", "RENOVATION_INTERIEURE"] } } },
    handler: async (a) => {
      const { exemplesHistorique } = await import("@/lib/historique/exemples-ia");
      const type = s(a.typeSoumission) === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : s(a.typeSoumission) === "EXTERIEUR" ? "EXTERIEUR" : null;
      const ex = await exemplesHistorique(await getOrgId(), s(a.demande).slice(0, 4000), type);
      return ex ?? { exemples: [], fourchettes: [], sections: [], note: "Aucune soumission validée dans l'historique de l'entreprise." };
    },
  },
  {
    name: "calculer_estimation",
    description: "Estimateur V2 : recalcule une estimation enregistrée avec le catalogue et les prix à jour (après avoir enregistré des prix, relié des produits…) et renvoie prix, jours, marge et bloquants.",
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
    handler: async (a) => {
      const r = await recalculerEstimation(s(a.id));
      if (!r.ok) return { error: r.error };
      return { verrouillable: r.resultat.verrouillable, forfait: r.resultat.forfait, options: r.resultat.options.map((o) => ({ numero: o.numero, titre: o.titre, prix: o.prix, jours: o.planification.jours, bloquants: o.bloquants, avertissements: o.avertissements })) };
    },
  },
];
