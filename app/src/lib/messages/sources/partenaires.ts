/**
 * L7-09 — Réponses des PARTENAIRES (ReferrerMessage) pour la boîte Messages : lecture seulement. Seulement les partenaires
 * qui ont déjà répondu (aucune ligne pour la prospection sans réponse, nouveaux contacts arrêtés). Répondre : page
 * Référencement (échanges du partenaire), envoi existant.
 */
import type { PrismaClient } from "@prisma/client";
import { raisonSansReponse, CANAL_TRAITE_PARTENAIRE, aRepondreAutre, extrait, resumerParPersonne, type FilAutre } from "./commun";

const entrant = (sens: string) => sens === "ENTRANT";

export async function filsPartenaires(db: PrismaClient, limite: number): Promise<FilAutre[]> {
  // Partenaires ayant répondu, du plus récent au plus ancien (GROUP BY en base).
  const groupes = await db.referrerMessage.groupBy({
    by: ["referrerId"],
    where: { sens: "ENTRANT" },
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: "desc" } },
    take: limite,
  });
  const ids = groupes.map((g) => g.referrerId);
  if (!ids.length) return [];
  const [messages, personnes, traites] = await Promise.all([
    db.referrerMessage.findMany({ where: { referrerId: { in: ids } }, select: { referrerId: true, sens: true, sujet: true, corps: true, createdAt: true } }),
    db.referrer.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, agence: true } }),
    db.messageTraite.findMany({ where: { canal: CANAL_TRAITE_PARTENAIRE, refId: { in: ids } }, select: { refId: true, traiteLe: true } }),
  ]);
  const resume = resumerParPersonne(
    messages.map((m) => ({ cle: m.referrerId, sens: m.sens, sujet: m.sujet, corps: m.corps, texte: m.corps || m.sujet || "", le: m.createdAt })),
    entrant,
  );
  const parId = new Map(personnes.map((p) => [p.id, p]));
  const traiteLe = new Map(traites.map((t) => [t.refId, t.traiteLe]));
  const fils: FilAutre[] = [];
  for (const id of ids) {
    const r = resume.get(id);
    const p = parId.get(id);
    if (!r || !p) continue;
    const t = traiteLe.get(id) ?? null;
    const estEntrant = entrant(r.dernier.sens);
    // Passe 17 : STOP, réaction ou réponse automatique en dernier = rien à faire (règles existantes du CRM).
    const sansReponse = estEntrant ? raisonSansReponse({ sujet: r.dernier.sujet, corps: r.dernier.corps }) : null;
    fils.push({
      canal: "partenaires",
      refId: id,
      personne: p.nom,
      detail: p.agence ?? null,
      dernier: { entrant: estEntrant, auteur: estEntrant ? "client" : "nous", le: r.dernier.le, extrait: extrait(r.dernier.texte) },
      recuLe: r.recuLe,
      traiteLe: t,
      aRepondre: !sansReponse && aRepondreAutre(estEntrant, r.dernier.le, t),
      sansReponse,
      botActif: null,
      lien: `/referencement?partenaire=${encodeURIComponent(id)}`,
    });
  }
  return fils;
}
