/**
 * Appels sans réponse (L'admin, 2026-11-25) : un bouton sur la fiche du lead enregistre chaque tentative d'appel,
 * et la carte du tableau montre combien d'appels et le dernier, pour ne pas se tromper (« je l'ai appelé hier ? »).
 *
 * Stockage : une Activity de type APPEL dont le contenu commence par un marqueur. Pas de migration.
 * Un lead encore à « Nouveau » ou « Contacté » passe à « Appelé, pas répondu ».
 *
 * L4-02 (fenêtre « Résultat de l'appel ») : un appel où le client a été REJOINT porte MARQUEUR_REJOINT ; le compteur
 * ne compte plus que les appels sans réponse faits APRÈS le dernier appel rejoint (avant : jamais remis à zéro).
 */
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import type { ResumeAppels } from "./appels-format";
import { lireDateRappel } from "./etapes";
import { validerPerte, type InfoPerte } from "./perdu";
import { lireDateHeureQuebec, type RdvAuPassage } from "./rdv-requis";

export { libelleAppels, quandAppel, type ResumeAppels } from "./appels-format";

export const MARQUEUR_APPEL = "📞 Appel sans réponse";
/** Début du contenu d'un appel où le client a répondu (« 📞 Appel : rejoint — RDV pris »). */
export const MARQUEUR_REJOINT = "📞 Appel : rejoint";
/** Appel tombé sur un mauvais numéro (ne remet pas le compteur à zéro). */
export const MARQUEUR_MAUVAIS_NUMERO = "📞 Appel : mauvais numéro";

/** Étapes d'où un appel sans réponse fait passer le lead à APPEL_SANS_REPONSE. */
export const ETAPES_VERS_APPEL: LeadStage[] = ["NOUVEAU", "CONTACTE"];

/**
 * Résumé par lead (code pur) : appels sans réponse postérieurs au dernier appel rejoint du lead.
 * Lead sans appel sans réponse depuis = absent de la carte.
 */
export function resumerAppels(sansReponse: { leadId: string | null; createdAt: Date }[], dernierRejoint: Map<string, Date>): Map<string, ResumeAppels> {
  const res = new Map<string, ResumeAppels>();
  for (const a of sansReponse) {
    if (!a.leadId) continue;
    const rejoint = dernierRejoint.get(a.leadId);
    if (rejoint && a.createdAt.getTime() <= rejoint.getTime()) continue;
    const avant = res.get(a.leadId);
    const iso = a.createdAt.toISOString();
    if (!avant) res.set(a.leadId, { n: 1, dernier: iso });
    else res.set(a.leadId, { n: avant.n + 1, dernier: iso > avant.dernier ? iso : avant.dernier });
  }
  return res;
}

/** Nombre d'appels sans réponse (depuis le dernier appel rejoint) et date du dernier, par lead. */
export async function appelsSansReponse(leadIds: string[]): Promise<Map<string, ResumeAppels>> {
  if (leadIds.length === 0) return new Map();
  const { db } = await prismaOrg();
  const [rejoints, sansReponse] = await Promise.all([
    db.activity.groupBy({
      by: ["leadId"],
      where: { leadId: { in: leadIds }, type: "APPEL", contenu: { startsWith: MARQUEUR_REJOINT } },
      _max: { createdAt: true },
    }),
    db.activity.findMany({
      where: { leadId: { in: leadIds }, type: "APPEL", contenu: { startsWith: MARQUEUR_APPEL } },
      select: { leadId: true, createdAt: true },
    }),
  ]);
  const dernierRejoint = new Map<string, Date>();
  for (const r of rejoints) if (r.leadId && r._max.createdAt) dernierRejoint.set(r.leadId, r._max.createdAt);
  return resumerAppels(sansReponse, dernierRejoint);
}

// ── Fenêtre « Résultat de l'appel » (L4-02) ─────────────────────────────────────────────────────────────────────────

/** Issues d'un appel : le client n'a pas répondu, a été rejoint (RDV, soumission à faire, à rappeler, pas intéressé), ou mauvais numéro. */
export type IssueAppel = "SANS_REPONSE" | "RDV" | "SOUMISSION_A_FAIRE" | "RAPPEL" | "PERDU" | "MAUVAIS_NUMERO";
export const ISSUES_APPEL: readonly IssueAppel[] = ["SANS_REPONSE", "RDV", "SOUMISSION_A_FAIRE", "RAPPEL", "PERDU", "MAUVAIS_NUMERO"];

export interface OptionsResultatAppel {
  /** Note de l'appel (300 caractères au plus). */
  note?: string | null;
  /** Pas répondu : un message vocal a été laissé. */
  vocal?: boolean;
  /** RDV pris : date (heure de Québec sans fuseau, ou ISO), genre (« Appel » / « Visite »), endroit, confirmation par courriel. */
  rdv?: RdvAuPassage | null;
  /** À rappeler : jour du rappel « AAAA-MM-JJ » (tâche à 9 h, heure de Québec). */
  rappelLe?: string | null;
  /** Pas intéressé : raison + explication obligatoires (comme le passage à « Perdu »). */
  perdu?: Partial<InfoPerte> | null;
}

/** Rappel dans 14 jours ou moins (le défaut de la fenêtre de rappel) : « À relancer » ; plus loin : « Plus tard ». */
export const JOURS_MAX_A_RELANCER = 14;
export const NOTE_APPEL_MAX = 300;

const SUITE_REJOINT: Partial<Record<IssueAppel, string>> = {
  RDV: "RDV pris",
  SOUMISSION_A_FAIRE: "soumission à faire",
  RAPPEL: "à rappeler",
  PERDU: "pas intéressé",
};

export type PlanResultatAppel =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Contenu de l'Activity APPEL (marqueur de l'issue, puis la note). */
      contenu: string;
      /** Étape visée (null = l'étape ne change pas). */
      etape: LeadStage | null;
      /** Jour du rappel (À relancer / Plus tard). */
      rappel: Date | null;
      perte: InfoPerte | null;
    };

/**
 * Ce que fait chaque issue (code pur, testé) ; les effets passent ensuite par les actions existantes (moveLeadStage,
 * updateLeadRdv → prendreRdv). Aucune étape ni raison de perte nouvelle : « mauvais numéro » laisse l'étape telle quelle
 * (question 5 du plan non tranchée : tâche « Trouver le bon numéro » seulement).
 */
export function planifierResultatAppel(issue: IssueAppel, etapeActuelle: LeadStage, opts: OptionsResultatAppel = {}, maintenant = new Date()): PlanResultatAppel {
  if (!ISSUES_APPEL.includes(issue)) return { ok: false, error: "Résultat d'appel inconnu." };
  const note = (opts.note ?? "").trim().slice(0, NOTE_APPEL_MAX);
  const avecNote = (base: string) => (note ? `${base} : ${note}` : base);
  switch (issue) {
    case "SANS_REPONSE":
      return {
        ok: true,
        contenu: avecNote(opts.vocal ? `${MARQUEUR_APPEL} (message vocal laissé)` : MARQUEUR_APPEL),
        etape: ETAPES_VERS_APPEL.includes(etapeActuelle) ? "APPEL_SANS_REPONSE" : null,
        rappel: null,
        perte: null,
      };
    case "MAUVAIS_NUMERO":
      return { ok: true, contenu: avecNote(MARQUEUR_MAUVAIS_NUMERO), etape: null, rappel: null, perte: null };
    case "RDV": {
      const quand = new Date(lireDateHeureQuebec(opts.rdv?.quand ?? ""));
      if (!opts.rdv?.quand || Number.isNaN(quand.getTime())) return { ok: false, error: "Choisis la date et l'heure du rendez-vous." };
      if (quand.getTime() <= maintenant.getTime()) return { ok: false, error: "Cette date est déjà passée : choisis un moment à venir." };
      return { ok: true, contenu: avecNote(`${MARQUEUR_REJOINT} — ${SUITE_REJOINT.RDV}`), etape: "RDV_BOOKE", rappel: null, perte: null };
    }
    case "SOUMISSION_A_FAIRE":
      return { ok: true, contenu: avecNote(`${MARQUEUR_REJOINT} — ${SUITE_REJOINT.SOUMISSION_A_FAIRE}`), etape: "SOUMISSION_A_FAIRE", rappel: null, perte: null };
    case "RAPPEL": {
      const le = lireDateRappel(opts.rappelLe, maintenant);
      if (!le) return { ok: false, error: "Choisis le jour du rappel." };
      const jours = Math.floor((le.getTime() - maintenant.getTime()) / 86_400_000);
      return { ok: true, contenu: avecNote(`${MARQUEUR_REJOINT} — ${SUITE_REJOINT.RAPPEL}`), etape: jours <= JOURS_MAX_A_RELANCER ? "A_RELANCER" : "PLUS_TARD", rappel: le, perte: null };
    }
    case "PERDU": {
      const v = validerPerte(opts.perdu);
      if (!v.ok) return { ok: false, error: v.error };
      return { ok: true, contenu: avecNote(`${MARQUEUR_REJOINT} — ${SUITE_REJOINT.PERDU}`), etape: "PERDU", rappel: null, perte: v.info };
    }
  }
}
