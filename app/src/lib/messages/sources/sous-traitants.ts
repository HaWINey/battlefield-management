/**
 * L7-09 — Réponses des SOUS-TRAITANTS (SousTraitantMessage) pour la boîte Messages : lecture seulement. Seulement ceux qui
 * ont déjà répondu (réponse ou formulaire « Vos tarifs ») : rien pour la prospection sans réponse. Répondre : fiche du
 * sous-traitant, envoi existant. Jamais d'infos de client ici (seulement le message du sous-traitant).
 */
import type { PrismaClient } from "@prisma/client";
import { raisonSansReponse, CANAL_TRAITE_SOUS_TRAITANT, aRepondreAutre, extrait, resumerParPersonne, type FilAutre } from "./commun";

const SENS_ENTRANTS = ["ENTRANT", "FORMULAIRE"];
const entrant = (sens: string) => SENS_ENTRANTS.includes(sens);

export async function filsSousTraitants(db: PrismaClient, limite: number): Promise<FilAutre[]> {
  const groupes = await db.sousTraitantMessage.groupBy({
    by: ["sousTraitantId"],
    where: { sens: { in: SENS_ENTRANTS } },
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: "desc" } },
    take: limite,
  });
  const ids = groupes.map((g) => g.sousTraitantId);
  if (!ids.length) return [];
  const [messages, personnes, traites] = await Promise.all([
    db.sousTraitantMessage.findMany({ where: { sousTraitantId: { in: ids } }, select: { sousTraitantId: true, sens: true, sujet: true, corps: true, createdAt: true } }),
    db.sousTraitant.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } }),
    db.messageTraite.findMany({ where: { canal: CANAL_TRAITE_SOUS_TRAITANT, refId: { in: ids } }, select: { refId: true, traiteLe: true } }),
  ]);
  const resume = resumerParPersonne(
    messages.map((m) => ({ cle: m.sousTraitantId, sens: m.sens, sujet: m.sujet, corps: m.corps, texte: m.corps || m.sujet || "", le: m.createdAt })),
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
      canal: "sous-traitants",
      refId: id,
      personne: p.nom,
      detail: r.dernier.sens === "FORMULAIRE" ? "formulaire « Vos tarifs »" : null,
      dernier: { entrant: estEntrant, auteur: estEntrant ? "client" : "nous", le: r.dernier.le, extrait: extrait(r.dernier.texte) },
      recuLe: r.recuLe,
      traiteLe: t,
      aRepondre: !sansReponse && aRepondreAutre(estEntrant, r.dernier.le, t),
      sansReponse,
      botActif: null,
      lien: `/sous-traitants/${id}`,
    });
  }
  return fils;
}
