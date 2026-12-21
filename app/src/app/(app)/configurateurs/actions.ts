"use server";

/**
 * Actions du configurateur 3D (éditeur interne + pont MCP, modules/configurateur.ts). Toute action qui sort vers le
 * client (envoyerLien) passe par l'approbation de l'admin quand elle vient du connecteur (catégorie « sortant »).
 */

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import type { SessionUser } from "@/lib/session";
import {
  ajouterNote, changerStatut, comparerVersions, enregistrerCapture, creerConfigurateur, enregistrerGabarit, ErreurConfigurateur, modifierConfigurateur, modifierFini,
  partager, renommer, resoudreNote, revenirVersion, revoquerPartage, supprimerConfigurateur, supprimerNote, STATUTS,
  type EntreeCreation, type EntreeNote, type ModifFini, type ResultatModification, type Statut,
} from "@/lib/configurateur-3d/serveur/service";
import { appliquerChoix, envoyerLien, preparerEnvoi, type Canal, type MessagesPrepares } from "@/lib/configurateur-3d/serveur/flux";
import { versFiche, versRendu } from "@/lib/configurateur-3d/serveur/apercu";
import { enregistrerGabaritsMessages, type GabaritsMessages } from "@/lib/configurateur-3d/serveur/messages";
import { prismaOrg } from "@/lib/organisation/db";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { estimationDepuisConfigurateur, modifierPertes, type ResultatEstimation3d } from "@/lib/configurateur-3d/serveur/estimation";
import { appliquerReglagesConfigurateur, ecrireReglagesOptions } from "@/lib/configurateur-3d/serveur/reglages-options";

const ROLES = ["ADMIN", "OFFICE"] as const;
type R<T = object> = Promise<{ ok: boolean; error?: string } & Partial<T>>;

const auteur = (u: SessionUser) => ({ id: u.id, nom: u.name ?? u.email ?? "Équipe" });
/** Erreurs métier lisibles ; le reste remonte (action() en fait un message générique). */
async function attraper<T extends object>(f: () => Promise<T>): R<T> {
  try {
    return { ok: true, ...(await f()) };
  } catch (e) {
    if (e instanceof ErreurConfigurateur || (e instanceof Error && e.name === "ErreurOperation")) return { ok: false, error: e.message } as { ok: boolean; error?: string } & Partial<T>;
    throw e;
  }
}
/**
 * Audit 2e organisation (M1) : chaque lien reçu (lead, client, projet, fiche, planche, estimation) est vérifié dans
 * l'organisation courante AVANT l'écriture. Rend « X introuvable. » ou null.
 */
async function liensIntrouvables(l: { leadId?: string | null; clientId?: string | null; projectId?: string | null; ficheId?: string | null; plancheId?: string | null; estimateId?: string | null }): Promise<string | null> {
  return premierIntrouvable((await prismaOrg()).db, [
    ["lead", l.leadId, "Lead"],
    ["client", l.clientId, "Client"],
    ["project", l.projectId, "Projet"],
    ["fichePiece", l.ficheId, "Fiche"],
    ["plancheMateriaux", l.plancheId, "Planche"],
    ["estimate", l.estimateId, "Estimation"],
  ]);
}
const rafraichir = (id?: string) => { revalidatePath("/configurateurs"); if (id) revalidatePath(`/configurateurs/${id}`); };

/** Crée un configurateur depuis une fiche de mesures (coquille), un gabarit ou une scène complète. */
export const creerConfigurateurAction = action({ nom: "configurateur.creer", roles: [...ROLES] }, () => async (user, e: EntreeCreation) =>
  attraper(async () => {
    const introuvable = await liensIntrouvables(e ?? {});
    if (introuvable) throw new ErreurConfigurateur(introuvable);
    const r = await creerConfigurateur(auteur(user), e); rafraichir(); return r;
  }));

/** Applique une liste d'opérations (tout ou rien) ; refuse sans enregistrer si la scène devient invalide. */
export const modifierConfigurateurAction = action({ nom: "configurateur.modifier", roles: [...ROLES] }, () => async (user, id: string, operations: unknown, resume: string | null = null): Promise<ResultatModification & { error?: string }> => {
  const r = await attraper(() => modifierConfigurateur(auteur(user), id, operations, resume));
  rafraichir(id);
  if ("erreurs" in r && r.erreurs?.length && !r.error) return { ...r, ok: false, error: r.erreurs.join("\n") } as ResultatModification & { error?: string };
  return r as ResultatModification & { error?: string };
});

/** Revient à une version précédente (crée une nouvelle version identique). */
/** Compare deux versions (changements + scènes pour les plans côte à côte). Rien n'est modifié. */
export const comparerVersionsAction = action({ nom: "configurateur.comparerVersions", roles: [...ROLES] }, () => async (_u, id: string, va: number, vb: number) =>
  attraper(() => comparerVersions(id, Number(va), Number(vb))));

export const revenirVersionAction = action({ nom: "configurateur.revenirVersion", roles: [...ROLES] }, () => async (user, id: string, version: number) =>
  attraper(async () => { const r = await revenirVersion(auteur(user), id, Number(version)); rafraichir(id); return r; }));

export const renommerConfigurateurAction = action({ nom: "configurateur.renommer", roles: [...ROLES] }, () => async (_u, id: string, titre: string) =>
  attraper(async () => { await renommer(id, titre); rafraichir(id); return {}; }));

/** Change le statut (BROUILLON, COQUILLE_VALIDEE, PRET, ENVOYE, CHOIX_RECUS, ARCHIVE). */
export const statutConfigurateurAction = action({ nom: "configurateur.statut", roles: [...ROLES] }, () => async (_u, id: string, statut: string) =>
  attraper(async () => {
    if (!(STATUTS as readonly string[]).includes(statut)) throw new ErreurConfigurateur(`Statut inconnu (${STATUTS.join(", ")}).`);
    await changerStatut(id, statut as Statut); rafraichir(id); return {};
  }));

/** La coquille (murs, ouvertures, pièces voisines) est validée par l'admin : on peut passer aux armoires et aux options. */
export const validerCoquilleAction = action({ nom: "configurateur.validerCoquille", roles: [...ROLES] }, () => async (_u, id: string) =>
  attraper(async () => { await changerStatut(id, "COQUILLE_VALIDEE"); rafraichir(id); return {}; }));

export const supprimerConfigurateurAction = action({ nom: "configurateur.supprimer", roles: ["ADMIN"] }, () => async (_u, id: string) =>
  attraper(async () => { await supprimerConfigurateur(id); rafraichir(); return {}; }));

/** Rattache le configurateur à un lead, un client, un projet, une planche ou une estimation. */
export const rattacherConfigurateurAction = action({ nom: "configurateur.rattacher", roles: [...ROLES] }, () => async (_u, id: string, liens: { leadId?: string | null; clientId?: string | null; projectId?: string | null; plancheId?: string | null; estimateId?: string | null }) =>
  attraper(async () => {
    const { db } = await prismaOrg();
    const data = Object.fromEntries(Object.entries(liens).filter(([k, v]) => ["leadId", "clientId", "projectId", "plancheId", "estimateId"].includes(k) && v !== undefined));
    const introuvable = await liensIntrouvables(data as Parameters<typeof liensIntrouvables>[0]);
    if (introuvable) throw new ErreurConfigurateur(introuvable);
    await db.configurateur.update({ where: { id }, data });
    rafraichir(id);
    return {};
  }));

// ---------------------------------------------------------------- notes

/** Pose une note dans la 3D (position en po sur le plan : x, y, hauteur z). */
export const ajouterNoteAction = action({ nom: "configurateur.notesAjouter", roles: [...ROLES] }, () => async (user, id: string, n: EntreeNote) =>
  attraper(async () => { const note = await ajouterNote(auteur(user), id, n); rafraichir(id); return { id: note.id, numero: note.numero }; }));

/** Marque une note APPLIQUEE ou REJETEE (ou la rouvre) avec la réponse. */
export const resoudreNoteAction = action({ nom: "configurateur.notesResoudre", roles: [...ROLES] }, () => async (_u, noteId: string, statut: string, reponse: string | null = null) =>
  attraper(async () => {
    if (statut !== "APPLIQUEE" && statut !== "REJETEE" && statut !== "OUVERTE") throw new ErreurConfigurateur("Statut : APPLIQUEE, REJETEE ou OUVERTE.");
    const n = await resoudreNote(noteId, statut, reponse); rafraichir(n.configurateurId); return {};
  }));

export const supprimerNoteAction = action({ nom: "configurateur.notesSupprimer", roles: [...ROLES] }, () => async (_u, noteId: string) =>
  attraper(async () => { await supprimerNote(noteId); rafraichir(); return {}; }));

// ---------------------------------------------------------------- client

/** Fige la version courante et crée le lien client (rien n'est envoyé). */
export const partagerConfigurateurAction = action({ nom: "configurateur.partager", roles: [...ROLES] }, () => async (_u, id: string, jours: number | null = null) =>
  attraper(async () => { const r = await partager(id, { jours }); rafraichir(id); return r; }));

export const revoquerPartageAction = action({ nom: "configurateur.revoquerLien", roles: [...ROLES] }, () => async (_u, partageId: string) =>
  attraper(async () => { await revoquerPartage(partageId); rafraichir(); return {}; }));

/** Courriel et texto qui seraient envoyés (lien client créé au besoin) ; rien n'est envoyé. */
export const apercuEnvoiAction = action({ nom: "configurateur.apercuEnvoi", roles: [...ROLES] }, () => async (_u, id: string, relance: boolean = false) =>
  attraper<MessagesPrepares>(async () => { const r = await preparerEnvoi(id, { relance }); rafraichir(id); return r; }));

/** ENVOIE le lien au client (courriel et/ou texto, signés, sans montant). */
export const envoyerLienAction = action({ nom: "configurateur.envoyer", roles: [...ROLES] }, () => async (_u, id: string, e: { canal: Canal; objet?: string | null; courriel?: string | null; texto?: string | null; relance?: boolean }) =>
  attraper(async () => { const r = await envoyerLien(id, e); rafraichir(id); if (!r.envoyes.length) throw new ErreurConfigurateur(r.erreurs.join(" ; ") || "Rien envoyé."); return r; }));

/** Copie les choix reçus vers la planche de matériaux (et une variante de la fiche, l'estimation). */
export const appliquerChoixAction = action({ nom: "configurateur.choixAppliquer", roles: [...ROLES] }, () => async (_u, choixId: string) =>
  attraper(async () => { const r = await appliquerChoix(choixId); rafraichir(); return r; }));

/** Rendu IA photoréaliste depuis la capture 3D d'une vue (crédits IA). */
export const versRenduAction = action({ nom: "configurateur.versRendu", roles: [...ROLES] }, () => async (user, id: string, opts: { vue?: string | null; consigne?: string | null; qualite?: string | null; enregistrer?: boolean } = {}) =>
  attraper(async () => { const r = await versRendu(user, id, opts); rafraichir(id); return r; }));

/** Renvoie la longueur des murs corrigés dans la fiche de mesures source. */
export const versFicheAction = action({ nom: "configurateur.versFiche", roles: [...ROLES] }, () => async (_u, id: string) =>
  attraper(async () => { const r = await versFiche(id); rafraichir(id); return r; }));

// ---------------------------------------------------------------- gabarits, catalogue, messages

export const enregistrerGabaritAction = action({ nom: "configurateur.gabaritsEnregistrer", roles: [...ROLES] }, () => async (_u, id: string, nom: string, description: string | null = null, piece: string | null = null) =>
  attraper(async () => { const r = await enregistrerGabarit(id, nom, description, piece); rafraichir(); return r; }));

export const supprimerGabaritAction = action({ nom: "configurateur.gabaritsSupprimer", roles: ["ADMIN"] }, () => async (_u, gabaritId: string) =>
  attraper(async () => { const { db } = await prismaOrg(); await db.configurateurGabarit.delete({ where: { id: gabaritId } }); rafraichir(); return {}; }));

/** Ajoute ou modifie un fini du catalogue de l'organisation. */
export const modifierFiniAction = action({ nom: "configurateur.catalogueModifier", roles: [...ROLES] }, () => async (_u, m: ModifFini) =>
  attraper(async () => { const r = await modifierFini(m); rafraichir(); return r; }));

/** Gabarits du courriel et du texto d'envoi ({{prenom}}, {{piece}}, {{lien}}, {{contact_nom}}, {{contact_tel}}, {{signature}}). */
export const gabaritsMessagesAction = action({ nom: "configurateur.messagesEnregistrer", roles: [...ROLES] }, () => async (_u, g: Partial<GabaritsMessages>) =>
  attraper(async () => {
    try { await enregistrerGabaritsMessages(g); } catch (e) { throw new ErreurConfigurateur((e as Error).message); }
    return {};
  }));

/** Capture 3D d'une vue (base64 PNG ou JPEG) envoyée par l'interface MCP Apps ou l'éditeur. */
export const enregistrerCaptureAction = action({ nom: "configurateur.capture", roles: [...ROLES] }, () => async (_u, id: string, vue: string, version: number, base64: string) =>
  attraper(async () => {
    if (base64.length > 7_500_000) throw new ErreurConfigurateur("Capture trop lourde.");
    return enregistrerCapture(id, vue, Buffer.from(base64, "base64"), Number(version));
  }));

/**
 * Fige la conception 3D de référence d'une soumission SIGNÉE (I1) : fait tout seul à la signature ; ici pour une
 * soumission signée avant, ou si la signature n'a rien trouvé. Idempotent (rien n'est refait si déjà figée).
 */
export const figerVersionSigneeAction = action({ nom: "configurateur.figerVersionSignee", roles: [...ROLES] }, () => async (_u, quoteId: string) =>
  attraper(async () => {
    const { figerVersionSignee } = await import("@/lib/configurateur-3d/serveur/signature");
    const r = await figerVersionSignee(quoteId);
    if (!r) throw new ErreurConfigurateur("Rien à figer : soumission non signée, ou aucun configurateur pour son estimation, son lead ou son client.");
    rafraichir(r.configurateurId);
    return r;
  }));

// ---------------------------------------------------------------- métré et estimation (équipe seulement)

/** Pertes du métré de l'entreprise (%, 0 à 50) : ceramique, poseComplexe, plancher, peinture, comptoir, moulures. */
export const pertesMetreAction = action({ nom: "configurateur.pertesModifier", roles: [...ROLES] }, () => async (_u, pertes: Record<string, unknown>) =>
  attraper(async () => { const r = await modifierPertes(pertes ?? {}); rafraichir(); return { pertes: r }; }));

/**
 * Crée ou met à jour l'estimation depuis le configurateur (choix reçus, sinon défaut ; quantités du métré). Deux temps :
 * appliquer false = aperçu des écarts, true = écrit. Brouillon seulement ; rien n'est envoyé au client.
 */
export const estimationConfigurateurAction = action({ nom: "configurateur.estimation", roles: [...ROLES] }, () => async (_u, id: string, opts: { appliquer?: boolean; choixId?: string | null; nouvelle?: boolean } = {}) =>
  attraper<ResultatEstimation3d>(async () => {
    const r = await estimationDepuisConfigurateur(id, { appliquer: opts?.appliquer === true, choixId: opts?.choixId ?? null, nouvelle: opts?.nouvelle === true });
    if (r.mode === "applique") { rafraichir(id); revalidatePath("/estimations"); }
    return r;
  }));

// ---------------------------------------------------------------- chantier : la 3D signée (I3, I4)

/**
 * Liste d'achat du projet depuis la 3D signée (I3) : aperçu des écarts (`appliquer` faux), puis ajout / mise à jour des
 * lignes « Configurateur 3D » par les actions de la liste d'achat. Relancer ne fait aucun doublon.
 */
export const achats3dAction = action({ nom: "configurateur.achatsProjet", roles: [...ROLES] }, () => async (user, projectId: string, appliquer: boolean = false) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { achatsDepuis3d } = await import("@/lib/configurateur-3d/serveur/chantier");
    const r = await achatsDepuis3d(projectId, { appliquer: appliquer === true });
    if (r.mode === "applique") revalidatePath(`/projets/${projectId}`);
    return r;
  }));

/**
 * Tâches du Gantt proposées depuis la 3D signée (I4) : aperçu (`appliquer` faux), puis « Ajouter au plan » : seules les
 * tâches 3D absentes sont créées (jamais d'écrasement), avec leurs dépendances.
 */
export const taches3dAction = action({ nom: "configurateur.tachesProjet", roles: [...ROLES] }, () => async (user, projectId: string, opts: { appliquer?: boolean; dateDebut?: string | null; demolition?: boolean; delaiComptoirJours?: number | null } = {}) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { tachesDepuis3d } = await import("@/lib/configurateur-3d/serveur/chantier");
    const delai = Number(opts?.delaiComptoirJours);
    const r = await tachesDepuis3d(projectId, {
      appliquer: opts?.appliquer === true, dateDebut: opts?.dateDebut ?? null, demolition: opts?.demolition !== false,
      delaiComptoirJours: Number.isFinite(delai) && delai >= 0 && delai <= 120 ? delai : undefined,
    });
    if (r.mode === "applique") { revalidatePath(`/projets/${projectId}`); revalidatePath("/planification"); }
    return r;
  }));

// ---------------------------------------------------------------- changement après signature → avenant (I6)

/**
 * Prépare un BROUILLON d'avenant dans le module d'avenant du projet : changements depuis la version signée (plan,
 * choix, écarts du métré), montant 0 à chiffrer par l'admin, tâche « Chiffrer ». Brouillon déjà préparé = mis à jour.
 * Rien n'est envoyé au client ; aucun prix inventé.
 */
export const preparerAvenantAction = action({ nom: "configurateur.preparerAvenant", roles: [...ROLES] }, () => async (user, id: string) =>
  attraper(async () => {
    const { preparerAvenantConfigurateur } = await import("@/lib/configurateur-3d/serveur/avenant");
    const r = await preparerAvenantConfigurateur(id, auteur(user));
    rafraichir(id);
    revalidatePath(`/projets/${r.projectId}`);
    return r;
  }));

/**
 * Avenant ACCEPTÉ (signé en ligne ou passé à « Accepté ») : la version préparée devient la conception de référence.
 * Fait tout seul à l'acceptation ; ici pour reprendre si ça n'a pas pu se faire. Idempotent.
 */
export const referenceAvenantAction = action({ nom: "configurateur.referenceAvenant", roles: [...ROLES] }, () => async (_u, changeOrderId: string) =>
  attraper(async () => {
    const { referenceApresAvenant } = await import("@/lib/configurateur-3d/serveur/avenant");
    const r = await referenceApresAvenant(changeOrderId);
    if (!r) throw new ErreurConfigurateur("Rien à faire : avenant non préparé depuis le configurateur, ou pas encore accepté.");
    rafraichir(r.configurateurId);
    return r;
  }));

// ---------------------------------------------------------------- réglages des options (Réglages → Configurateur 3D)

/**
 * Réglages des options de l'entreprise (remplacent les actuels) : styles offerts d'office, valeurs, défauts, visibilité,
 * finis par rôle, règles de goût désactivées. Valent pour les NOUVEAUX configurateurs (coquille, gabarit intégré).
 */
export const reglagesOptionsAction = action({ nom: "configurateur.reglagesModifier", roles: ["ADMIN"] }, () => async (_u, reglages: Record<string, unknown>) =>
  attraper(async () => { const r = await ecrireReglagesOptions(reglages ?? {}); revalidatePath("/reglages/configurateur"); return { reglages: r }; }));

/** Applique les réglages de l'entreprise à CE configurateur (nouvelle version) ; jamais fait tout seul. */
export const appliquerReglagesAction = action({ nom: "configurateur.reglagesAppliquer", roles: [...ROLES] }, () => async (user, id: string) =>
  attraper(async () => {
    const r = await appliquerReglagesConfigurateur(auteur(user), id);
    rafraichir(id);
    if (!r.ok) throw new ErreurConfigurateur((r.erreurs ?? []).join("\n") || "Réglages non appliqués.");
    return r;
  }));

// ---------------------------------------------------------------- après-vente (J1 fiche « installé », J3 portfolio)

/** J1 : fige (ou refige) la fiche « installé » du projet depuis la conception de référence ; les saisies sont gardées. */
export const installeFigerAction = action({ nom: "configurateur.installeFiger", roles: [...ROLES] }, () => async (user, projectId: string) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { figerInstalle } = await import("@/lib/configurateur-3d/serveur/installe");
    const fiche = await figerInstalle(projectId, { par: auteur(user).nom });
    if (!fiche) throw new ErreurConfigurateur("Aucune conception 3D signée pour ce projet : rien à figer.");
    revalidatePath(`/projets/${projectId}`);
    return { fiche };
  }));

/** J1 : complète un poste de la fiche « installé » (lot, code du produit, fournisseur, note ; vide = effacer). */
export const installeModifierAction = action({ nom: "configurateur.installeModifier", roles: [...ROLES] }, () => async (user, projectId: string, configurateurId: string | null, cle: string, modif: { lot?: string | null; code?: string | null; fournisseur?: string | null; note?: string | null }) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { modifierPosteInstalle } = await import("@/lib/configurateur-3d/serveur/installe");
    const fiche = await modifierPosteInstalle(projectId, configurateurId, cle, modif ?? {});
    revalidatePath(`/projets/${projectId}`);
    return { fiche };
  }));

/** J3 : permission du client pour le portfolio, notée par l'équipe (accord donné de vive voix, ou retrait). */
export const portfolioPermissionAction = action({ nom: "configurateur.portfolioPermission", roles: [...ROLES] }, () => async (user, projectId: string, permis: boolean) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { changerPermissionPortfolio } = await import("@/lib/configurateur-3d/serveur/portfolio");
    const portfolio = await changerPermissionPortfolio(projectId, permis === true, { genre: "EQUIPE", nom: auteur(user).nom });
    revalidatePath(`/projets/${projectId}`);
    return { portfolio };
  }));

/** J3 : prépare le lot « avant / 3D / après » dans le dossier « Portfolio » du projet (job ; rien n'est publié). */
export const portfolioPreparerAction = action({ nom: "configurateur.portfolioPreparer", roles: [...ROLES] }, () => async (user, projectId: string) =>
  attraper(async () => {
    const { exigerProjetVisible } = await import("@/lib/securite/acces-projet");
    await exigerProjetVisible(user, projectId);
    const { demanderLotPortfolio } = await import("@/lib/configurateur-3d/serveur/portfolio");
    const r = await demanderLotPortfolio(projectId);
    revalidatePath(`/projets/${projectId}`);
    return r;
  }));
