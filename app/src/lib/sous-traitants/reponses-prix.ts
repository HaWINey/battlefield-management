/**
 * Réponses des sous-traitants à la demande de prix (boîte info@, appelé par /api/worker/jobs aux 2 min).
 * Une vraie réponse : enregistrée sur la fiche (avec ses pièces jointes gardées dans le CRM), relances
 * arrêtées, confiée à l'IA (agent-prix.ts). Réponse automatique d'absence : gardée, rien d'autre (la
 * séquence continue). Indépendant du scanner des partenaires (curseur à part), ne marque rien comme lu.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe } from "@/lib/reglages";
import { prismaDuSousTraitant } from "./organisation";
import { journal } from "@/lib/journal";
import { sansCitation } from "@/lib/partenaires/gabarits";
import { estReponseAutomatique } from "@/lib/partenaires/absence";
import { estReponseACourrielPrix } from "./gabarits-prix";
import { annulerDemandePrix, garderPiece, journaliserSt, pieceAcceptee, type PieceJointeGardee } from "./demande-prix";
import { planifierReponseSt } from "./agent-prix";
import { refDansSujet } from "./travaux-specialites";
import { enregistrerCourrielPrixProjet } from "./prix-projet";
import { DOMAINES_GENERIQUES } from "@/lib/scrapers/website";
import type { Identite } from "@/lib/organisation/identite";

const CURSEUR = "sous-traitants:gmailCurseurMs";
const FENETRE_MS = 120 * 86_400_000;

/** Domaine d'entreprise d'une adresse (null pour Gmail, Hotmail, Vidéotron… : trop de gens partagent ces domaines). */
export function domaineEntreprise(email: string): string | null {
  const d = email.trim().toLowerCase().split("@")[1];
  if (!d || !d.includes(".") || DOMAINES_GENERIQUES.has(d)) return null;
  return d;
}

export async function sousTraitantParCourriel(email: string, maintenant: Date) {
  const { db } = await prismaOrg();
  if (!email.includes("@")) return null;
  const recent = { demandePrixAt: { gt: new Date(maintenant.getTime() - FENETRE_MS) } };
  const exact = await db.sousTraitant.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" }, ...recent },
    orderBy: { demandePrixAt: "desc" },
    select: { id: true, nom: true },
  });
  if (exact) return exact;
  // Autre adresse de la même entreprise (ex. samuel@ au lieu de info@) : seulement si une seule fiche a ce domaine.
  const domaine = domaineEntreprise(email);
  if (!domaine) return null;
  const memes = await db.sousTraitant.findMany({
    where: { email: { endsWith: `@${domaine}`, mode: "insensitive" }, ...recent },
    select: { id: true, nom: true },
    take: 2,
  });
  return memes.length === 1 ? memes[0] : null;
}

export async function enregistrerReponseSt(
  m: { sousTraitantId: string; gmailId: string; sujet: string; corps: string; automatique?: boolean; horsCampagne?: boolean },
  maintenant = new Date(),
): Promise<"doublon" | "enregistree" | "automatique"> {
  // Organisation de la réponse = celle de la fiche du sous-traitant trouvé (étape 7, lot 4).
  const { db, orgId } = await prismaDuSousTraitant(m.sousTraitantId);
  const providerId = `gmail:${m.gmailId}`;
  if (await db.sousTraitantMessage.findUnique({ where: { providerId }, select: { id: true } })) return "doublon";
  const corps = m.corps.trim().slice(0, 8000) || "(message vide)";

  const auto = estReponseAutomatique({ sujet: m.sujet, corps, entetes: m.automatique });
  let pieces: PieceJointeGardee[] = [];
  if (!auto) {
    try {
      const { piecesJointesCourriel } = await import("@/lib/gmail");
      for (const p of await piecesJointesCourriel(m.gmailId)) {
        if (pieceAcceptee(p.nom, p.mime, p.data.length)) pieces.push(await garderPiece(m.sousTraitantId, p.nom, p.mime, p.data));
      }
    } catch (e) {
      journal.warn("[sous-traitants] pièces jointes:", (e as Error).message);
      pieces = [];
    }
  }
  await db.sousTraitantMessage.create({
    data: { organizationId: orgId, sousTraitantId: m.sousTraitantId, sens: "ENTRANT", sujet: m.sujet || null, corps, providerId, piecesJointes: pieces.length ? (pieces as never) : undefined },
  });
  if (auto) {
    await journaliserSt(m.sousTraitantId, "Demande de prix — réponse automatique (absence) : relances inchangées");
    return "automatique";
  }
  // Courriel d'un autre fil (ex. il nous envoie un prix pour une de nos soumissions, fil parti de Gmail) :
  // gardé sur la fiche, mais l'IA de la demande de prix ne s'en mêle pas. Une tâche prévient l'équipe.
  if (m.horsCampagne) {
    await journaliserSt(m.sousTraitantId, `Courriel reçu hors demande de prix (« ${m.sujet.slice(0, 120)} ») : gardé sur la fiche, aucune réponse automatique`);
    const st = await db.sousTraitant.findUnique({ where: { id: m.sousTraitantId }, select: { nom: true } });
    await db.todo
      .create({
        data: {
          organizationId: orgId,
          titre: `📎 ${st?.nom ?? "Sous-traitant"} a écrit : ${m.sujet.slice(0, 120) || "(sans sujet)"}`,
          description: `Courriel hors demande de prix, aucune réponse automatique envoyée.${pieces.length ? ` ${pieces.length} pièce(s) jointe(s) gardée(s) sur la fiche.` : ""}\n\n« ${corps.slice(0, 1500)} »`,
          priorite: "NORMALE", statut: "A_FAIRE", echeance: new Date(maintenant.getTime() + 24 * 3600_000),
        },
      })
      .catch((e) => journal.error("[sous-traitants] tâche:", (e as Error).message));
    return "enregistree";
  }
  const annules = await annulerDemandePrix(m.sousTraitantId);
  await db.sousTraitant.update({ where: { id: m.sousTraitantId }, data: { derniereReponseAt: maintenant } });
  await journaliserSt(
    m.sousTraitantId,
    `Demande de prix — réponse reçue${pieces.length ? ` (${pieces.length} pièce(s) jointe(s) gardée(s))` : ""}${annules ? `, ${annules} relance(s) arrêtée(s)` : ""} : ${corps.slice(0, 200)}`,
  );
  await planifierReponseSt(m.sousTraitantId, "reponse", maintenant);
  return "enregistree";
}

/**
 * L'IA ne répond que dans un fil qu'ELLE a commencé : réponse (Re:) à un de nos courriels de campagne.
 * Un nouveau courriel du sous-traitant ou une réponse à un autre fil (« RE: Demande de soumission – … »
 * parti de Gmail) : gardé sur la fiche + tâche, aucune réponse automatique.
 */
export function suiteDeLaDemande(sujet: string, identite: Pick<Identite, "nom">): boolean {
  return estReponseACourrielPrix(sujet, identite);
}

export async function scannerReponsesSousTraitants(maintenant = new Date()): Promise<number> {
  const { db, orgId } = await prismaOrg();
  // Rien à surveiller tant qu'aucune demande n'est partie (évite des appels Gmail inutiles) : campagne, ou demande de prix
  // d'un projet (parcours matériaux lot 4) encore sans réponse.
  const actifs =
    (await db.sousTraitant.count({ where: { demandePrixAt: { gt: new Date(maintenant.getTime() - FENETRE_MS) } } })) +
    (await db.reponsePrixProjet.count({ where: { envoyeAt: { gt: new Date(maintenant.getTime() - FENETRE_MS) } } }));
  if (!actifs) return 0;
  const { courrielsRecusDepuis } = await import("@/lib/gmail");
  const reglages = reglagesDe(orgId);
  const reglage = await reglages.lire(CURSEUR);
  const depuis = reglage !== null ? Number(reglage) : maintenant.getTime() - 6 * 3600_000;
  const trouves = new Map<string, { id: string; nom: string }>();
  const identite = await (await import("@/lib/organisation/parametres")).getIdentite();
  const { messages, plusRecentMs } = await courrielsRecusDepuis(depuis, async (de, sujet) => {
    if (refDansSujet(sujet)) return true;
    const st = de ? await sousTraitantParCourriel(de, maintenant) : null;
    if (st) trouves.set(de, st);
    return !!st || estReponseACourrielPrix(sujet, identite);
  });
  /** Traite UN message ; vrai s'il compte. */
  const traiter = async (m: (typeof messages)[number]): Promise<boolean> => {
    // Réponse à une demande de prix de PROJET (référence « DP-XXXXX » dans le sujet) : rangée dans la demande, aucune IA.
    if (refDansSujet(m.sujet) && (await enregistrerCourrielPrixProjet({ de: m.de, sujet: m.sujet, corps: sansCitation(m.corps), gmailId: m.gmailId }, maintenant))) {
      return true;
    }
    const st = trouves.get(m.de);
    if (st) {
      const issue = await enregistrerReponseSt({ sousTraitantId: st.id, gmailId: m.gmailId, sujet: m.sujet, corps: sansCitation(m.corps), automatique: m.automatique, horsCampagne: !suiteDeLaDemande(m.sujet, identite) }, maintenant);
      return issue !== "doublon";
    }
    // Réponse à notre courriel depuis une autre adresse : tâche (une seule fois par message).
    const cle = `sous-traitant:reponse-inconnue:${m.gmailId}`;
    if (!(await reglages.creerSiAbsent(cle, maintenant.toISOString()))) return false;
    await db.todo
      .create({
        data: {
          organizationId: orgId,
          titre: `🔧 Réponse à la demande de prix à identifier : ${m.de || "adresse inconnue"}`,
          description: `Sujet : ${m.sujet}\n\n« ${sansCitation(m.corps).slice(0, 1500)} »\n\nAdresse absente des sous-traitants : ajoutez-la sur la bonne fiche.`,
          priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(maintenant.getTime() + 24 * 3600_000),
        },
      })
      .catch((e) => journal.error("[sous-traitants] tâche:", (e as Error).message));
    return true;
  };
  // L2B-41 : le curseur n'avance que jusqu'au dernier message réellement traité ; un échec l'arrête juste avant ce
  // message (repris au passage suivant, « doublon » si déjà enregistré) puis remonte comme avant.
  let n = 0;
  let traiteJusqua = depuis;
  for (const m of messages) {
    try {
      if (await traiter(m)) n++;
    } catch (e) {
      await reglages.ecrire(CURSEUR, String(traiteJusqua));
      throw e;
    }
    traiteJusqua = m.recuMs;
  }
  await reglages.ecrire(CURSEUR, String(plusRecentMs));
  return n;
}
