/**
 * Chat « Faire la soumission avec Claude » dans l'écran d'une estimation (estimateur V2).
 *
 * Claude (OpenRouter, modèle OPENROUTER_MODEL) lit et MODIFIE l'estimation par des outils : options, lignes
 * (recettes + mesures), ajustements (heures, quantité, prix unitaire, montant +/−), facteurs, catalogue des
 * fournisseurs. Tout passe par les mêmes actions que l'écran (verrou R29, rôles, traçabilité) : après chaque
 * réponse, l'écran se rafraîchit et chaque élément reste modifiable à la main.
 *
 * Garde-fous : aucun prix inventé (catalogue, ou prix donné par l'admin avec motif) ; rien n'est envoyé au client
 * (pas d'outil d'envoi) ; mesures supposées = marquées « à confirmer » (IA) ; conversation gardée dans
 * AppSetting « estimation-chat:<id> » (aucune migration). Durée d'un tour bornée (Cloudflare coupe à ~100 s).
 */

import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { appelOpenRouterChat, type MessageOpenRouter, type OutilOpenRouter } from "@/lib/llm";
import { OUTILS_CATALOGUE } from "@/lib/mcp/outils-catalogue";
import { Prisma } from "@prisma/client";
import type { AjustementLigne, AjustementOption, Parametre, ResultatEstimation } from "@/lib/estimate/types";
import { fourchettePrix, proposerGammes, type MemoGammes } from "@/lib/estimate/gammes";
import {
  ajouterLigne, ajouterOption, ajusterLigne, ajusterOption, calculerEstimation, genererGammes, majEstimation, majLigne, majOption, retirerGammes, supprimerLigne, supprimerOption,
} from "@/app/(app)/estimations/actions";

export interface MessageChat {
  role: "user" | "assistant";
  texte: string;
  /** Ce que Claude a changé pendant ce tour (affiché sous sa réponse). */
  actions?: string[];
  /** Nombre d'images jointes au message (les images elles-mêmes ne sont pas gardées). */
  images?: number;
  /** Prix avant taxes (minimum–maximum avec des gammes) avant et après le tour, quand Claude a modifié l'estimation. */
  prixAvant?: { min: number; max: number } | null;
  prixApres?: { min: number; max: number } | null;
  /** Tour annulé par « Annuler ces changements ». */
  annule?: boolean;
  le: string;
}

const CLE = (id: string) => `estimation-chat:${id}`;
/** État de l'estimation juste avant le dernier tour qui l'a modifiée (pour « Annuler ces changements »). */
const CLE_AVANT = (id: string) => `estimation-chat-avant:${id}`;
const MAX_IMAGES = 4;
const MAX_OCTETS_IMAGE = 4_000_000;
const RX_IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_MESSAGES = 60;
const MAX_TOURS_OUTILS = 14;
const BUDGET_MS = 80_000;

export async function lireChat(estimateId: string): Promise<MessageChat[]> {
  const r = await (await reglagesOrg()).lire(CLE(estimateId));
  if (r === null) return [];
  try {
    const v = JSON.parse(r) as MessageChat[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function ecrireChat(estimateId: string, messages: MessageChat[]) {
  await (await reglagesOrg()).ecrire(CLE(estimateId), JSON.stringify(messages.slice(-MAX_MESSAGES)));
}

export async function effacerChat(estimateId: string) {
  await (await reglagesOrg()).supprimer(CLE(estimateId), CLE_AVANT(estimateId));
}

// ── Annulation du dernier tour ───────────────────────────────────────────────

interface Instantane {
  titre: string; facteurs: unknown; contingencePct: string | null; distanceKm: string | null; tempsTrajetMin: number | null;
  options: { numero: number; titre: string; description: string | null; inclusDansForfait: boolean; ajustements: unknown; gamme: string | null; groupeGamme: string | null;
    lignes: { assemblyCode: string; assemblyVersion: number; mesures: unknown; sourceMesure: string; sourceRef: string | null; facteursLigne: unknown; ajustements: unknown; ordre: number }[] }[];
}

async function instantane(id: string): Promise<Instantane> {
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  return {
    titre: e.titre, facteurs: e.facteurs, contingencePct: e.contingencePct === null ? null : String(e.contingencePct), distanceKm: e.distanceKm === null ? null : String(e.distanceKm), tempsTrajetMin: e.tempsTrajetMin,
    options: e.options.map((o) => ({
      numero: o.numero, titre: o.titre, description: o.description, inclusDansForfait: o.inclusDansForfait, ajustements: o.ajustements, gamme: o.gamme, groupeGamme: o.groupeGamme,
      lignes: o.lignes.map((l) => ({ assemblyCode: l.assemblyCode, assemblyVersion: l.assemblyVersion, mesures: l.mesures, sourceMesure: l.sourceMesure, sourceRef: l.sourceRef, facteursLigne: l.facteursLigne, ajustements: l.ajustements, ordre: l.ordre })),
    })),
  };
}

const json = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));

/**
 * Annule le dernier tour de Claude qui a modifié l'estimation : options, lignes, mesures, ajustements, titre et
 * conditions reviennent à leur état d'avant. NON annulé : ce que Claude a enregistré dans la bibliothèque (prix de
 * matériau, matériau créé, tarif d'équipement, produit relié), qui sert aussi aux autres soumissions.
 */
export async function annulerDernierTour(estimateId: string): Promise<{ ok: true; messages: MessageChat[] } | { ok: false; error: string }> {
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id: estimateId }, select: { statut: true } });
  if (e.statut === "VERROUILLE") return { ok: false, error: "Estimation verrouillée : rien à annuler." };
  const r = await (await reglagesOrg()).lire(CLE_AVANT(estimateId));
  if (r === null) return { ok: false, error: "Rien à annuler : le dernier changement de Claude a déjà été annulé, ou l'estimation a été modifiée depuis." };
  let avant: Instantane;
  try { avant = JSON.parse(r) as Instantane; } catch { return { ok: false, error: "État d'avant illisible." }; }
  const { db, orgId: organizationId } = await prismaOrg();
  await db.$transaction(async (tx) => {
    await tx.estimateOption.deleteMany({ where: { estimateId } });
    for (const o of avant.options) {
      await tx.estimateOption.create({ data: {
        organizationId, estimateId, numero: o.numero, titre: o.titre, description: o.description, inclusDansForfait: o.inclusDansForfait, ajustements: json(o.ajustements), gamme: o.gamme, groupeGamme: o.groupeGamme,
        lignes: { create: o.lignes.map((l) => ({ organizationId, assemblyCode: l.assemblyCode, assemblyVersion: l.assemblyVersion, mesures: (l.mesures ?? {}) as Prisma.InputJsonValue, sourceMesure: l.sourceMesure, sourceRef: l.sourceRef, facteursLigne: json(l.facteursLigne), ajustements: json(l.ajustements), ordre: l.ordre })) },
      } });
    }
    await tx.estimate.update({ where: { id: estimateId }, data: { titre: avant.titre, facteurs: (avant.facteurs ?? {}) as Prisma.InputJsonValue, contingencePct: avant.contingencePct, distanceKm: avant.distanceKm, tempsTrajetMin: avant.tempsTrajetMin } });
    await tx.appSetting.deleteMany({ where: { key: CLE_AVANT(estimateId) } });
  });
  await calculerEstimation(estimateId);
  const messages = await lireChat(estimateId);
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant" && messages[i].actions?.length && !messages[i].annule) { messages[i] = { ...messages[i], annule: true }; break; }
  await ecrireChat(estimateId, messages);
  return { ok: true, messages };
}

const prixDe = (r: ResultatEstimation | null | undefined) => (r ? fourchettePrix(r.options.map((o) => ({ numero: o.numero, groupeGamme: o.groupeGamme, prix: o.prix.avantTaxes })), r.forfait) : null);

// ── Outils ───────────────────────────────────────────────────────────────────

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const outil = (name: string, description: string, parameters: Record<string, unknown>): OutilOpenRouter => ({ type: "function", function: { name, description, parameters } });
const catalogue = (nom: string) => OUTILS_CATALOGUE.find((o) => o.name === nom)!;

export const OUTILS_CHAT: OutilOpenRouter[] = [
  outil("voir_estimation", "État COMPLET de l'estimation : options, lignes (id, recette, mesures, ajustements), facteurs, et le dernier calcul (prix, marge, jours, tâches et heures, matériaux et prix, équipement, bloquants). À appeler avant de modifier.", obj({})),
  outil("recettes", "Recettes (assemblages) disponibles pour ce type de soumission : code, nom, unité, paramètres à mesurer (clé, type, unité, défaut).", obj({ recherche: { type: "string" } })),
  outil("ajouter_option", "Ajoute une option (ex. « Option 2 — avec dosseret »). Retourne son id.", obj({ titre: { type: "string" } }, ["titre"])),
  outil("modifier_option", "Renomme une option ou change sa description / son inclusion dans le forfait.", obj({ option_id: { type: "string" }, titre: { type: "string" }, description: { type: "string" }, inclusDansForfait: { type: "boolean" } }, ["option_id"])),
  outil("supprimer_option", "Supprime une option et ses lignes.", obj({ option_id: { type: "string" } }, ["option_id"])),
  outil("ajouter_ligne", "Ajoute une ligne (une recette) à une option, avec ses mesures. `confirme` = vrai SEULEMENT si l'admin a donné ces mesures ; sinon elles sont marquées « à confirmer ».", obj({ option_id: { type: "string" }, recette: { type: "string", description: "code de la recette" }, mesures: { type: "object" }, confirme: { type: "boolean" } }, ["option_id", "recette", "mesures"])),
  outil("modifier_ligne", "Change des mesures d'une ligne (fusionnées avec les actuelles). `confirme` comme ajouter_ligne.", obj({ ligne_id: { type: "string" }, mesures: { type: "object" }, confirme: { type: "boolean" } }, ["ligne_id", "mesures"])),
  outil("supprimer_ligne", "Supprime une ligne.", obj({ ligne_id: { type: "string" } }, ["ligne_id"])),
  outil(
    "ajuster",
    "Ajustement manuel d'une ligne, motif OBLIGATOIRE : TACHE/heures (heures-personne, ref = code de tâche) ; MATERIAU/quantite ou MATERIAU/prixUnitaire (ref = code du matériau, prix coûtant par unité) ; PRIX/montant (+ ou − $ sur le prix de vente de la ligne). valeur null = retirer l'ajustement.",
    obj({ ligne_id: { type: "string" }, type: { type: "string", enum: ["TACHE", "MATERIAU", "PRIX"] }, ref: { type: "string" }, champ: { type: "string", enum: ["heures", "quantite", "prixUnitaire", "montant"] }, valeur: { type: ["number", "null"] }, motif: { type: "string" } }, ["ligne_id", "type", "champ", "valeur"]),
  ),
  outil(
    "ajuster_option",
    "Ajustement au niveau d'une OPTION : PRIX_CIBLE (prix de vente avant taxes voulu : la marge se recalcule ; ex. « descends à 12 000 $ ») ; EQUIPE (nombre de personnes, replanifie les jours) ; EQUIPEMENT (ref = id de l'équipement, champ jours ou cout) ; SOUS_TRAITANCE (ref = clé, coût total). valeur null = revenir au calcul. La marge minimale reste bloquante : si le prix cible la fait tomber sous le minimum, dis-le à l'admin.",
    obj({ option_id: { type: "string" }, type: { type: "string", enum: ["PRIX_CIBLE", "EQUIPE", "EQUIPEMENT", "SOUS_TRAITANCE"] }, ref: { type: "string" }, champ: { type: "string", enum: ["jours", "cout"] }, valeur: { type: ["number", "null"] }, motif: { type: "string" } }, ["option_id", "type", "valeur"]),
  ),
  outil(
    "creer_gammes",
    "Crée les 3 gammes d'une option : elle devient « Standard », et deux copies « Économique » et « Haut de gamme » sont créées avec d'autres matériaux (mêmes travaux et mesures). `choix` (facultatif) : pour chaque paramètre « materiau » d'une ligne, le code du matériau Économique et Haut de gamme (codes de materiaux_estimateur) ; sans `choix`, les derniers matériaux utilisés pour cette recette (ou la grille ECO / SUP) sont repris. Les 3 options sont AU CHOIX du client (jamais additionnées).",
    obj({ option_id: { type: "string" }, choix: { type: "array", items: { type: "object", properties: { ligne_id: { type: "string" }, cle: { type: "string" }, eco: { type: "string" }, haut: { type: "string" } }, required: ["ligne_id", "cle", "eco", "haut"] } } }, ["option_id"]),
  ),
  outil("retirer_gammes", "Retire un groupe de gammes : garde l'option donnée (elle redevient une option ordinaire) et supprime les deux autres.", obj({ option_id: { type: "string" } }, ["option_id"])),
  outil("modifier_estimation", "Titre, facteurs globaux (ex. {\"MAISON_HABITEE\":\"oui\"}), contingence %, distance km, temps de trajet min.", obj({ titre: { type: "string" }, facteurs: { type: "object" }, contingencePct: { type: "number" }, distanceKm: { type: "number" }, tempsTrajetMin: { type: "number" } })),
  outil("chercher_prix_web", "Lance en arrière-plan la recherche sur le web (Claude sur le poste local, 2 à 5 minutes) des prix qui manquent dans le dernier calcul : matériaux sans prix, sous-traitance sans prix, équipement sans tarif. Le résultat arrive tout seul dans l'estimation et dans ce chat. Prix de magasin trouvé = gardé avec son lien ; sinon prix « estimé par l'IA », marqué comme tel.", obj({})),
  outil("calculer", "Recalcule l'estimation et renvoie le résumé (prix, marge, jours, bloquants). Fait automatiquement à la fin de chaque réponse.", obj({})),
  ...(["chercher_produits", "materiaux_estimateur", "lier_produit_materiau", "enregistrer_prix_materiau", "creer_materiau", "enregistrer_tarif_equipement"] as const).map((n) => {
    const o = catalogue(n);
    return outil(n, o.description, o.inputSchema);
  }),
];

const n2 = (x: number) => Math.round(x * 100) / 100;

function resume(r: ResultatEstimation | null) {
  if (!r) return null;
  return {
    verrouillable: r.verrouillable,
    forfait: r.forfait ?? null,
    options: r.options.map((o) => ({
      numero: o.numero, titre: o.titre, prix: o.prix, jours: o.planification.jours,
      equipe: o.planification.equipe ?? null,
      taches: o.taches.map((t) => ({ code: t.code, nom: t.nom, quantite: t.quantite, unite: t.unite, heures: n2(t.heuresPersonne), ajuste: !!t.ajuste })),
      materiaux: o.materiaux.map((m) => ({ code: m.materialId, nom: m.nom, achat: m.quantiteAchat, unite: m.uniteAchat, prixUnitaire: m.prixUnitaire, fournisseur: m.vendorNom, montant: m.montant })),
      gamme: o.gamme ?? null,
      equipement: o.equipement.map((e) => ({ id: e.equipmentTypeId, nom: e.nom, jours: e.jours, cout: e.cout })),
      ajustementsOption: o.ajustementsOption ?? [],
      sousTraitance: o.sousTraitance.map((x) => ({ cle: x.cle, cout: x.cout })),
      couts: o.couts,
      ajustements: o.ajustements ?? [],
      bloquants: o.bloquants,
      avertissements: o.avertissements,
    })),
  };
}

async function etat(id: string) {
  const { db } = await prismaOrg();
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  const noms = new Map((await db.assembly.findMany({ select: { code: true, nom: true } })).map((a) => [a.code, a.nom]));
  return {
    titre: e.titre, type: e.typeSoumission, statut: e.statut, facteurs: e.facteurs, contingencePct: e.contingencePct === null ? null : Number(e.contingencePct),
    distanceKm: e.distanceKm === null ? null : Number(e.distanceKm),
    options: e.options.map((o) => ({
      id: o.id, numero: o.numero, titre: o.titre, description: o.description, inclusDansForfait: o.inclusDansForfait,
      gamme: o.gamme, groupeGamme: o.groupeGamme, ajustements: (o.ajustements as AjustementOption[] | null) ?? [],
      lignes: o.lignes.map((l) => ({ id: l.id, recette: l.assemblyCode, nom: noms.get(l.assemblyCode) ?? l.assemblyCode, mesures: l.mesures, aConfirmer: l.sourceMesure === "IA", ajustements: (l.ajustements as AjustementLigne[] | null) ?? [] })),
    })),
    calcul: resume(e.resultat as unknown as ResultatEstimation | null),
  };
}

type Execution = { resultat: unknown; action?: string };

async function executer(id: string, type: string, nom: string, a: Record<string, unknown>): Promise<Execution> {
  const { db } = await prismaOrg();
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const ok = (r: { ok: boolean; error?: string; id?: string }, action: string): Execution => (r.ok ? { resultat: { ok: true, id: r.id }, action } : { resultat: { erreur: r.error } });
  switch (nom) {
    case "voir_estimation":
      return { resultat: await etat(id) };
    case "recettes": {
      const q = str(a.recherche).toLowerCase();
      const rows = await db.assembly.findMany({ where: { actif: true, typeSoumission: type }, orderBy: [{ code: "asc" }, { version: "desc" }] });
      const vus = new Set<string>();
      return { resultat: rows.filter((r) => (vus.has(r.code) ? false : (vus.add(r.code), true))).filter((r) => !q || `${r.code} ${r.nom}`.toLowerCase().includes(q)).map((r) => ({ code: r.code, nom: r.nom, unite: r.uniteMesure, parametres: r.parametres, description: r.description })) };
    }
    case "ajouter_option": {
      const r = await ajouterOption(id);
      if (!r.ok) return { resultat: { erreur: r.error } };
      const o = await (await prismaOrg()).db.estimateOption.findFirst({ where: { estimateId: id }, orderBy: { numero: "desc" } });
      if (o && str(a.titre)) await majOption(o.id, { titre: str(a.titre).slice(0, 200) });
      return { resultat: { ok: true, option_id: o?.id }, action: `Option ajoutée : ${str(a.titre) || o?.titre}` };
    }
    case "modifier_option":
      return ok(await majOption(str(a.option_id), {
        ...(a.titre !== undefined ? { titre: str(a.titre).slice(0, 200) } : {}),
        ...(a.description !== undefined ? { description: str(a.description) || null } : {}),
        ...(typeof a.inclusDansForfait === "boolean" ? { inclusDansForfait: a.inclusDansForfait } : {}),
      }), `Option modifiée${a.titre ? ` : ${str(a.titre)}` : ""}`);
    case "supprimer_option":
      return ok(await supprimerOption(str(a.option_id)), "Option supprimée");
    case "ajouter_ligne": {
      const code = str(a.recette);
      const r = await ajouterLigne(str(a.option_id), code);
      if (!r.ok || !r.id) return { resultat: { erreur: r.error ?? "Recette inconnue — voir l'outil recettes" } };
      const m = await majLigne(r.id, { mesures: (a.mesures ?? {}) as Record<string, number | string | boolean>, sourceMesure: a.confirme === true ? "SAISIE" : "IA" });
      if (!m.ok) return { resultat: { erreur: m.error } };
      return { resultat: { ok: true, ligne_id: r.id }, action: `Ligne ajoutée : ${code} ${JSON.stringify(a.mesures ?? {})}${a.confirme === true ? "" : " (à confirmer)"}` };
    }
    case "modifier_ligne": {
      const l = await (await prismaOrg()).db.estimateLine.findUnique({ where: { id: str(a.ligne_id) }, select: { mesures: true, assemblyCode: true } });
      if (!l) return { resultat: { erreur: "Ligne introuvable" } };
      const mesures = { ...((l.mesures as Record<string, number | string | boolean>) ?? {}), ...((a.mesures ?? {}) as Record<string, number | string | boolean>) };
      return ok(await majLigne(str(a.ligne_id), { mesures, sourceMesure: a.confirme === true ? "SAISIE" : "IA" }), `Mesures modifiées (${l.assemblyCode}) : ${JSON.stringify(a.mesures ?? {})}`);
    }
    case "supprimer_ligne":
      return ok(await supprimerLigne(str(a.ligne_id)), "Ligne supprimée");
    case "ajuster": {
      const t = str(a.type) as "TACHE" | "MATERIAU" | "PRIX";
      const champ = str(a.champ) as AjustementLigne["champ"];
      const valeur = a.valeur === null || a.valeur === undefined ? null : Number(a.valeur);
      const r = await ajusterLigne(str(a.ligne_id), { type: t, ref: t === "PRIX" ? "LIGNE" : str(a.ref), champ, valeur, motif: str(a.motif) });
      const quoi = { heures: "heures", quantite: "quantité", prixUnitaire: "prix unitaire", montant: "prix de la ligne" }[champ] ?? champ;
      return ok(r, valeur === null ? `Ajustement retiré (${quoi} ${str(a.ref)})` : `Ajusté : ${quoi}${t === "PRIX" ? "" : ` de ${str(a.ref)}`} = ${valeur}${champ === "heures" ? " h" : champ === "quantite" ? "" : " $"} — ${str(a.motif)}`);
    }
    case "ajuster_option": {
      const t = str(a.type) as AjustementOption["type"];
      const valeur = a.valeur === null || a.valeur === undefined ? null : Number(a.valeur);
      const champ = a.champ === "jours" ? "jours" as const : a.champ === "cout" ? "cout" as const : undefined;
      const r = await ajusterOption(str(a.option_id), { type: t, ref: str(a.ref) || undefined, champ, valeur, motif: str(a.motif) || "Demandé dans le chat" });
      const quoi = { PRIX_CIBLE: "prix de vente", EQUIPE: "équipe", EQUIPEMENT: `équipement ${str(a.ref)} (${champ === "jours" ? "jours" : "coût"})`, SOUS_TRAITANCE: `sous-traitance ${str(a.ref)} (coût)` }[t] ?? t;
      return ok(r, valeur === null ? `Retour au calcul : ${quoi}` : `Fixé : ${quoi} = ${valeur}${t === "EQUIPE" ? " personne(s)" : t === "EQUIPEMENT" && champ === "jours" ? " j" : " $"}`);
    }
    case "creer_gammes": {
      const optionId = str(a.option_id);
      let choix = Array.isArray(a.choix) ? (a.choix as Record<string, unknown>[]).map((c) => ({ ligneId: str(c.ligne_id), cle: str(c.cle), eco: str(c.eco), haut: str(c.haut) })).filter((c) => c.ligneId && c.cle) : [];
      if (!choix.length) {
        // Sans choix : derniers matériaux gardés pour la recette, sinon la grille ECO / SUP, sinon le matériau courant.
        const o = await (await prismaOrg()).db.estimateOption.findUnique({ where: { id: optionId }, include: { lignes: true } });
        if (!o) return { resultat: { erreur: "Option introuvable" } };
        const [assemblages, materiaux, reglages] = await Promise.all([
          db.assembly.findMany({ where: { code: { in: o.lignes.map((l) => l.assemblyCode) }, actif: true }, orderBy: { version: "desc" } }),
          db.material.findMany({ where: { actif: true }, select: { code: true, nom: true, categorie: true } }),
          (await reglagesOrg()).parPrefixe("gammes:"),
        ]);
        const memo: MemoGammes = {};
        for (const r of reglages) { try { memo[r.key] = JSON.parse(r.value); } catch { /* valeur illisible : ignorée */ } }
        choix = o.lignes.flatMap((l) => {
          const params = ((assemblages.find((x) => x.code === l.assemblyCode)?.parametres as unknown as Parametre[] | undefined) ?? []).filter((p): p is Extract<Parametre, { type: "materiau" }> => p.type === "materiau");
          return params.map((p) => ({ ligneId: l.id, cle: p.cle, ...proposerGammes(l.assemblyCode, p, String((l.mesures as Record<string, unknown>)?.[p.cle] ?? p.defaut ?? ""), materiaux, memo) }));
        });
      }
      const r = await genererGammes(optionId, choix);
      return r.ok ? { resultat: { ok: true, materiaux: choix }, action: `3 gammes créées (Économique, Standard, Haut de gamme)${choix.length ? ` : ${choix.map((c) => `${c.cle} → ${c.eco} / ${c.haut}`).join(" ; ")}` : ""}` } : { resultat: { erreur: r.error } };
    }
    case "retirer_gammes":
      return ok(await retirerGammes(str(a.option_id)), "Gammes retirées (une seule option gardée)");
    case "modifier_estimation":
      return ok(await majEstimation(id, {
        ...(a.titre !== undefined ? { titre: str(a.titre) } : {}),
        ...(a.facteurs && typeof a.facteurs === "object" ? { facteurs: { ...(((await (await prismaOrg()).db.estimate.findUnique({ where: { id }, select: { facteurs: true } }))?.facteurs as Record<string, string>) ?? {}), ...(a.facteurs as Record<string, string>) } } : {}),
        ...(typeof a.contingencePct === "number" ? { contingencePct: a.contingencePct } : {}),
        ...(typeof a.distanceKm === "number" ? { distanceKm: a.distanceKm } : {}),
        ...(typeof a.tempsTrajetMin === "number" ? { tempsTrajetMin: Math.round(a.tempsTrajetMin) } : {}),
      }), "Estimation modifiée (titre / facteurs / contingence / distance)");
    case "chercher_prix_web": {
      const { planifierRecherchePrix } = await import("@/lib/estimate/prix-web-serveur");
      const r = await planifierRecherchePrix(id, { force: true });
      return { resultat: r, ...(r.ok && /lancée/.test(r.message) ? { action: r.message } : {}) };
    }
    case "calculer": {
      const r = await calculerEstimation(id);
      return { resultat: r.ok ? resume(r.resultat) : { erreur: r.error } };
    }
    case "chercher_produits":
    case "materiaux_estimateur":
      return { resultat: await catalogue(nom).handler(a) };
    case "lier_produit_materiau": {
      const r = (await catalogue(nom).handler(a)) as { ok?: boolean; produit?: string; materiau?: string; error?: string };
      return { resultat: r, ...(r.ok ? { action: `Produit relié : ${r.produit} → ${r.materiau}` } : {}) };
    }
    case "enregistrer_prix_materiau": {
      const r = (await catalogue(nom).handler(a)) as { ok?: boolean; materiau?: string; prix?: string; fournisseur?: string | null };
      return { resultat: r, ...(r.ok ? { action: `Prix enregistré pour les prochaines soumissions : ${r.materiau} = ${r.prix}${r.fournisseur ? ` (${r.fournisseur})` : ""} — ${str(a.provenance)}` } : {}) };
    }
    case "creer_materiau": {
      const r = (await catalogue(nom).handler(a)) as { ok?: boolean; code?: string; nom?: string };
      return { resultat: r, ...(r.ok ? { action: `Matériau créé : ${r.code} — ${r.nom}` } : {}) };
    }
    case "enregistrer_tarif_equipement": {
      const r = (await catalogue(nom).handler(a)) as { ok?: boolean; nom?: string; tarifs?: unknown };
      return { resultat: r, ...(r.ok ? { action: `Tarif d'équipement enregistré : ${r.nom} ${JSON.stringify(r.tarifs)} — ${str(a.provenance)}` } : {}) };
    }
    default:
      return { resultat: { erreur: `Outil inconnu : ${nom}` } };
  }
}

/**
 * Consigne de l'estimateur. Exemple : texte d'origine, mot pour mot. Autre organisation : ni les métiers ni la région de
 * Exemple, et « l'utilisateur » au lieu de l'admin.
 */
export function consigne(identite: IdentiteConsigne, type: string): string {
  const lignes = consigneOperatrice(identite, type);
  if (identite.marque.operatrice) return lignes.join("\n");
  lignes[0] = `Tu es l'estimateur de ${entrepriseEnMots(identite)}. Tu bâtis la soumission AVEC l'utilisateur, dans l'estimation ouverte à l'écran, en français québécois simple et bref.`;
  return lignes
    .map((l) => l.replace("« L'admin, <date> »", "« <nom de l'utilisateur>, <date> »").replace(/L'admin peut/g, "L'utilisateur peut").replace(/\bl'admin\b/g, "l'utilisateur"))
    .join("\n");
}

function consigneOperatrice(identite: Pick<Identite, "nom">, type: string): string[] {
  return [
    `Tu es l'estimateur de ${identite.nom} (rénovation et terrassement, région de Québec). Tu bâtis la soumission AVEC l'admin, dans l'estimation ouverte à l'écran, en français québécois simple et bref.`,
    `Type de soumission : ${type}.`,
    "Méthode : appelle voir_estimation avant de modifier ; choisis des recettes existantes (outil recettes) ; mets les mesures que l'admin donne (confirme: true) ; si tu supposes une mesure, dis-le et laisse-la « à confirmer » (confirme: false).",
    "PRIX MANQUANT : une recherche sur le web se lance toute seule après le calcul (sinon chercher_prix_web) ; son résultat arrive en 2 à 5 minutes, marqué « trouvé chez <magasin> » ou « estimé par l'IA ». Ne l'attends pas : dis à l'admin quels prix sont en recherche. Les prix « estimé par l'IA » ne bloquent pas l'envoi ; signale-les quand tu résumes le prix.",
    "PRIX : JAMAIS de prix inventé par toi. Un prix vient du catalogue (chercher_produits puis lier_produit_materiau, en montrant le produit choisi), de la recherche web, ou de l'admin. Un prix que l'admin donne et qui resservira : enregistrer_prix_materiau (source MANUEL, provenance « L'admin, <date> ») plutôt qu'un simple ajustement ; un prix propre à ce chantier seulement : ajuster MATERIAU/prixUnitaire. Tarif d'équipement donné par l'admin : enregistrer_tarif_equipement.",
    "HEURES : si l'admin donne le temps prévu, ajuster TACHE/heures (motif « temps prévu par l'admin ») ; pour du temps facturé à l'heure, la recette TEMPS_HEURES (ou TEMPS_HEURES_EXT). Rabais ou supplément : ajuster PRIX/montant (+/−) avec motif.",
    "Grille : taux, repas, frais fixes et markup viennent de la politique de prix ; ne les recalcule pas à la main.",
    "PRIX VOULU : si l'admin demande un prix (« descends à 12 000 $ », « arrondis »), ajuster_option PRIX_CIBLE sur l'option ; donne la marge qui en résulte et préviens si elle passe sous le minimum. ÉQUIPE, jours ou coût d'un équipement, coût d'un sous-traitant : ajuster_option aussi.",
    "GAMMES : « fais 3 gammes », « propose bon / mieux / meilleur » → creer_gammes sur l'option (au besoin, choisis les matériaux de chaque gamme avec materiaux_estimateur). Les gammes sont au choix du client : donne le prix de chacune, ne les additionne jamais. Si l'Économique coûte autant ou plus que la Standard, dis-le et propose un autre matériau.",
    "IMAGES : L'admin peut joindre des photos du chantier, un plan, un croquis ou une image d'inspiration. Sers-t'en pour comprendre les travaux, le matériau ou le style voulu et les conditions du chantier (accès, pente, état). Une mesure lue ou estimée sur une image n'est JAMAIS confirmée : dis d'où elle vient et laisse-la « à confirmer » (confirme: false). Ne devine pas un prix d'après une photo.",
    "Tu ne peux rien envoyer au client : la soumission se génère avec le bouton de l'écran, une fois les bloquants réglés.",
    "Après tes changements, réponds en 3 à 6 lignes : ce que tu as fait, le prix avant taxes et les jours, les bloquants qui restent, et au besoin UNE ou DEUX questions précises. Pas de tirets longs.",
  ];
}

/** Un tour de conversation : Claude lit/modifie l'estimation par ses outils, puis répond. */
export async function tourDeChat(estimateId: string, message: string, images: string[] = []): Promise<{ reponse: string; actions: string[]; messages: MessageChat[] }> {
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id: estimateId }, select: { typeSoumission: true, statut: true, resultat: true } });
  const jointes = images.slice(0, MAX_IMAGES);
  for (const img of jointes) {
    if (!RX_IMAGE.test(img)) throw new Error("Image refusée : formats acceptés JPEG, PNG ou WebP.");
    if (img.length * 0.75 > MAX_OCTETS_IMAGE) throw new Error("Image trop lourde (4 Mo au plus par image).");
  }
  const avant = await instantane(estimateId);
  const prixAvant = prixDe(e.resultat as unknown as ResultatEstimation | null);
  if (e.statut === "VERROUILLE") throw new Error("Estimation verrouillée (soumission envoyée) : créez une nouvelle version pour la modifier.");
  const historique = await lireChat(estimateId);
  const maintenant = new Date().toISOString();
  // Lot H6 : exemples et fourchettes agrégées de l'historique VALIDÉ de CETTE organisation (rien sans historique).
  const { blocHistoriquePourIa } = await import("@/lib/historique/exemples-ia");
  const { getOrgId } = await import("@/lib/organisation/contexte");
  const historiqueIa = await blocHistoriquePourIa(await getOrgId(), "estimation-chat", message, e.typeSoumission === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR", { fourchettes: true });
  const llm: MessageOpenRouter[] = [
    { role: "system", content: consigne(await getIdentite(), e.typeSoumission) },
    ...(historiqueIa.bloc ? [{ role: "system", content: historiqueIa.bloc } as MessageOpenRouter] : []),
    ...historique.slice(-20).map((m) => ({ role: m.role, content: m.actions?.length ? `${m.texte}\n\n[Changements faits : ${m.actions.join(" ; ")}]` : m.texte }) as MessageOpenRouter),
    { role: "user", content: jointes.length ? [{ type: "text", text: message }, ...jointes.map((url) => ({ type: "image_url" as const, image_url: { url } }))] : message },
  ];
  const actions: string[] = [];
  const debut = Date.now();
  let reponse = "";
  let modifie = false;
  for (let tour = 0; tour < MAX_TOURS_OUTILS; tour++) {
    const reste = BUDGET_MS - (Date.now() - debut);
    if (reste < 8000) { reponse = "Je manque de temps pour ce tour. Écris « continue » et je reprends où j'en étais."; break; }
    const r = await appelOpenRouterChat({
      outil: "estimation-chat", model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
      messages: llm, tools: OUTILS_CHAT, maxTokens: 2500, temperature: 0.2, timeoutMs: Math.min(60_000, reste - 2000),
    });
    if (!r.appelsOutils.length) { reponse = r.contenu.trim(); break; }
    llm.push({ role: "assistant", content: r.contenu || null, tool_calls: r.appelsOutils });
    for (const appel of r.appelsOutils) {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(appel.function.arguments || "{}"); } catch { /* arguments illisibles : outil appelé sans arguments */ }
      let x: Execution;
      try {
        x = await executer(estimateId, e.typeSoumission, appel.function.name, args);
      } catch (err) {
        x = { resultat: { erreur: err instanceof Error ? err.message : String(err) } };
      }
      if (x.action) { actions.push(x.action); modifie = true; }
      llm.push({ role: "tool", tool_call_id: appel.id, content: JSON.stringify(x.resultat).slice(0, 30_000) });
    }
  }
  let prixApres: MessageChat["prixApres"] = null;
  if (modifie) {
    const c = await calculerEstimation(estimateId);
    prixApres = c.ok ? prixDe(c.resultat) : null;
    // État d'avant gardé pour « Annuler ces changements » (un seul niveau : le dernier tour qui a modifié).
    await (await reglagesOrg()).ecrire(CLE_AVANT(estimateId), JSON.stringify(avant));
  }
  if (!reponse) reponse = actions.length ? "C'est fait (voir les changements ci-dessous)." : "Je n'ai pas de réponse. Reformule ta demande ?";
  const messages: MessageChat[] = [
    ...historique,
    { role: "user", texte: message, ...(jointes.length ? { images: jointes.length } : {}), le: maintenant },
    { role: "assistant", texte: reponse, actions, ...(modifie ? { prixAvant, prixApres } : {}), le: new Date().toISOString() },
  ];
  await ecrireChat(estimateId, messages);
  return { reponse, actions, messages: messages.slice(-MAX_MESSAGES) };
}
