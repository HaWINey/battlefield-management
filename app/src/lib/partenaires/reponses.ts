import { journal, ignorerErreur } from "@/lib/journal";
/**
 * Réponses des partenaires (courriel ou texto) au suivi automatique.
 *
 * Une réponse :
 *   1. est enregistrée (ReferrerMessage ENTRANT — visible sur la fiche, bouton Échanges);
 *   2. arrête les relances automatiques restantes;
 *   3. est confiée à l'IA des partenaires (agent.ts), qui répond au nom de l'admin;
 *      sauf une simple demande de désabonnement (STOP) : désabonné, journalisé, sans réponse.
 *   PARTENAIRE_IA=false → ancien comportement : texto + courriel à l'admin et tâche « à rappeler ».
 */

import { sqlOrg } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { sendEmail } from "@/lib/gmail";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { analyserDesabonnement } from "@/lib/envoi/mots-desabonnement";
import { annulerSuivisPartenaire } from "@/lib/actions/partenaire-followup";
import { echapper } from "@/lib/partenaires/gabarits";
import { urlApp } from "@/lib/config/url-app";

/** Un partenaire qu'on a contacté il y a moins de 120 jours (sinon : traité comme avant). */
const FENETRE_MS = 120 * 86_400_000;

type PartenaireTrouve = { id: string; nom: string; agence: string | null; type: string; email: string | null; phone: string | null };
const CHAMPS = { id: true, nom: true, agence: true, type: true, email: true, phone: true } as const;

export async function partenaireParTelephone(phone: string, maintenant = new Date()): Promise<PartenaireTrouve | null> {
  const last10 = phone.replace(/\D/g, "").slice(-10);
  if (last10.length !== 10) return null;
  const org = await getOrgId();
  const ids = await sqlOrg(org).$queryRaw<{ id: string }[]>`
    SELECT id FROM "Referrer"
    WHERE "organizationId" = ${org}
      AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ${last10}
      AND "dernierContactAt" > ${new Date(maintenant.getTime() - FENETRE_MS)}
    ORDER BY "dernierContactAt" DESC
    LIMIT 1`;
  return ids[0] ? (await prismaOrg()).db.referrer.findUnique({ where: { id: ids[0].id }, select: CHAMPS }) : null;
}

export async function partenaireParCourriel(email: string, maintenant = new Date()): Promise<PartenaireTrouve | null> {
  const e = email.trim();
  if (!e.includes("@")) return null;
  return (await prismaOrg()).db.referrer.findFirst({
    where: { email: { equals: e, mode: "insensitive" }, dernierContactAt: { gt: new Date(maintenant.getTime() - FENETRE_MS) } },
    orderBy: { dernierContactAt: "desc" },
    select: CHAMPS,
  });
}

/** Enregistre un message envoyé par le CRM (courriel ou texto du suivi). */
export async function enregistrerSortant(m: { referrerId: string; canal: "EMAIL" | "SMS"; sujet?: string | null; corps: string; providerId?: string | null }) {
  try {
    await (await prismaOrg()).db.referrerMessage.create({
      data: { organizationId: await getOrgId(), referrerId: m.referrerId, canal: m.canal, sens: "SORTANT", sujet: m.sujet ?? null, corps: m.corps.slice(0, 5000), providerId: m.providerId ?? null },
    });
  } catch (e) {
    journal.error("[partenaire] historique sortant:", (e as Error).message);
  }
}

function lienReferencement(): string {
  return `${urlApp()}/referencement`;
}

export type IssueReponse = "doublon" | "enregistree" | "desabonne" | "automatique";

export async function enregistrerReponsePartenaire(m: {
  referrerId: string;
  canal: "EMAIL" | "SMS";
  corps: string;
  sujet?: string | null;
  providerId: string;
  /** Adresse/numéro d'où vient la réponse (affiché dans l'alerte). */
  de?: string;
  /** En-têtes Gmail de réponse automatique. */
  automatique?: boolean;
}): Promise<IssueReponse> {
  const deja = await (await prismaOrg()).db.referrerMessage.findUnique({ where: { providerId: m.providerId }, select: { id: true } });
  if (deja) return "doublon";

  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: m.referrerId } });
  if (!r) return "doublon";
  const corps = m.corps.trim().slice(0, 5000) || "(message vide)";
  const maintenant = new Date();

  await (await prismaOrg()).db.referrerMessage.create({
    data: { organizationId: await getOrgId(), referrerId: r.id, canal: m.canal, sens: "ENTRANT", sujet: m.sujet ?? null, corps, providerId: m.providerId },
  });

  // Réaction iMessage (« Adore », « Aime »…) ou avis de réservation de l'outil du partenaire :
  // enregistrés dans l'historique, mais ni réponse de l'IA, ni tâche, ni relances arrêtées.
  const { estReactionImessage, estAvisReservation } = await import("@/lib/partenaires/reactions");
  const reaction = m.canal === "SMS" && estReactionImessage(corps);
  const reservation = m.canal === "EMAIL" && estAvisReservation(corps);
  if (reaction || reservation) {
    await (await prismaOrg()).db.auditLog
      .create({
        data: {
          organizationId: await getOrgId(),
          entityType: "REFERENCEMENT",
          entityId: r.id,
          action: "UPDATE",
          userId: null,
          userName: "Suivi automatique",
          summary: reaction ? `Réaction iMessage reçue (ignorée) : ${corps.slice(0, 160)}` : `Avis de réservation reçu (ignoré) : ${corps.replace(/\s+/g, " ").slice(0, 160)}`,
        },
      })
      .catch((e) => journal.error("[partenaire] journal:", (e as Error).message));
    return "automatique";
  }

  // Réponse automatique d'absence : pas une vraie réponse (bug du 2026-11-05, l'IA y répondait).
  const { estReponseAutomatique } = await import("@/lib/partenaires/absence");
  if (m.canal === "EMAIL" && estReponseAutomatique({ sujet: m.sujet, corps, entetes: m.automatique })) {
    await traiterAbsence(r, corps, maintenant);
    return "automatique";
  }

  const annules = await annulerSuivisPartenaire(r.id);
  const canalTxt = m.canal === "SMS" ? "texto" : "courriel";

  // Un texto « STOP » tout court (ou « arrêtez de m'écrire ») = désabonnement, pas une conversation (L1-02).
  // Un « stop » / « arrête » au milieu d'une phrase = douteux : pas de désabonnement ni de réponse de l'IA,
  // la tâche « à rappeler » (plus bas) le confie à l'admin.
  const analyse = m.canal === "SMS" ? analyserDesabonnement(corps) : null;
  const desabonnement = analyse === "DESABONNEMENT";
  const douteux = analyse === "DOUTEUX";
  await (await prismaOrg()).db.referrer.update({
    where: { id: r.id },
    data: desabonnement
      ? { emailOptOut: true, derniereReponseAt: maintenant, statut: "INACTIF" }
      : { derniereReponseAt: maintenant, rappelContactAt: maintenant },
  });
  await (await prismaOrg()).db.auditLog
    .create({
      data: {
        organizationId: await getOrgId(),
        entityType: "REFERENCEMENT",
        entityId: r.id,
        action: "UPDATE",
        userId: null,
        userName: "Suivi automatique",
        summary: desabonnement
          ? `Désabonnement par ${canalTxt} (« ${corps.slice(0, 60)} »)${annules ? ` — ${annules} relance(s) arrêtée(s)` : ""}`
          : `Réponse reçue par ${canalTxt}${annules ? ` — ${annules} relance(s) automatique(s) arrêtée(s)` : ""} : ${corps.slice(0, 200)}`,
      },
    })
    .catch((e) => journal.error("[partenaire] journal:", (e as Error).message));
  if (desabonnement) return "desabonne";

  // L'IA répond (au nom de l'admin) ; l'admin voit tout dans la liste du matin et n'est
  // texté que pour un client référé ou quand l'IA bloque (lib/partenaires/agent.ts).
  const { iaActive, iaCoupeePour, planifierReponseIa } = await import("@/lib/partenaires/agent");
  if (!douteux && iaActive() && !(await iaCoupeePour(r.id))) {
    await planifierReponseIa(r.id, maintenant);
    return "enregistree";
  }

  const qui = `${r.nom}${r.agence ? ` (${r.agence})` : ""}`;
  const coords = [r.phone ? `tél. ${r.phone}` : null, r.email].filter(Boolean).join(" · ");
  // Une seule tâche « à rappeler » ouverte par partenaire (Julie Gagnon : 5 tâches le 2026-11-05).
  const titreTache = `🤝 ${qui} a répondu par ${canalTxt} : à rappeler`;
  const tacheOuverte = await (await prismaOrg()).db.todo.findFirst({ where: { statut: "A_FAIRE", titre: { startsWith: `🤝 ${qui} a répondu par` } }, select: { id: true } });
  if (tacheOuverte) return "enregistree";
  await (await prismaOrg()).db.todo
    .create({
      data: {
        organizationId: await getOrgId(),
        titre: titreTache,
        description: `${r.type} — ${coords}\n\nRéponse : « ${corps.slice(0, 1500)} »\n\nLe suivi automatique est arrêté. Historique : Référencement → Échanges.`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        echeance: new Date(maintenant.getTime() + 24 * 3600_000),
      },
    })
    .catch((e) => journal.error("[partenaire] tâche:", (e as Error).message));

  await texterAdminSeulement(`🤝 ${qui} — ${r.type} a répondu par ${canalTxt} : « ${corps.slice(0, 300)} » ${coords}. Suivi auto arrêté, à toi de jouer.`);
  try {
    if (process.env.NOTIFY_ADMIN_EMAIL) await sendEmail({
      to: process.env.NOTIFY_ADMIN_EMAIL,
      subject: `🤝 ${qui} a répondu (${canalTxt})`,
      html:
        `<p><strong>${echapper(qui)}</strong> — ${echapper(r.type)}<br/>${echapper(coords)}</p>` +
        `<p style="white-space:pre-wrap;border-left:3px solid #d04c6c;padding-left:12px">${echapper(corps)}</p>` +
        `<p>Le suivi automatique est arrêté. Une tâche « à rappeler » est créée.</p>` +
        `<p><a href="${lienReferencement()}">Ouvrir Référencement</a></p>`,
      envoi: { categorie: "INTERNE", automatique: true, source: "alerte réponse partenaire à l'admin" },
    });
  } catch (e) {
    journal.error("[partenaire] alerte courriel:", (e as Error).message);
  }
  return "enregistree";
}

/**
 * Réponse à un de nos courriels partenaires d'une adresse INCONNUE (ex. courriel
 * perso au lieu du professionnel) : on ne sait pas à quelle fiche l'attacher,
 * on alerte l'admin une seule fois par message.
 */
/**
 * Absence : la séquence continue, décalée après la date de retour (+1 jour ouvrable environ).
 * Absence longue (congé parental, > 60 jours) : même chose, les relances partent à son retour (plus de tâche pour l'admin).
 * Rien n'est envoyé au partenaire; derniereReponseAt n'est pas touché.
 */
export async function traiterAbsence(r: { id: string; nom: string; agence: string | null; type: string; email?: string | null }, corps: string, maintenant: Date): Promise<void> {
  const { dateRetour, absenceLongue, nouvelleAdresse, decalageReprise } = await import("@/lib/partenaires/absence");
  // Avis de changement d'adresse : on prend la nouvelle, la séquence continue vers elle.
  const { getIdentite } = await import("@/lib/organisation/parametres");
  const nouvelle = nouvelleAdresse(corps, r.email ?? null, (await getIdentite()).courriel);
  if (nouvelle) {
    await (await prismaOrg()).db.referrer.update({ where: { id: r.id }, data: { email: nouvelle } }).catch(ignorerErreur("partenaires/reponses"));
    await (await prismaOrg()).db.auditLog
      .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: r.id, action: "UPDATE", userId: null, userName: "Suivi automatique", summary: `Courriel changé (avis automatique) : ${r.email ?? "?"} → ${nouvelle}` } })
      .catch(ignorerErreur("partenaires/reponses"));
    return;
  }
  const retour = dateRetour(corps, maintenant);
  const longue = absenceLongue(corps, retour, maintenant);
  const jour = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "long" }).format(d);
  // Absence courte ou longue : même règle (L'admin, 2026-11-09 : « s'ils sont en vacances, tu leur envoies
  // de quoi à leur retour ») — les relances restantes repartent le lendemain du retour, sans tâche pour l'admin.
  // Congé long sans date lisible : on réessaie dans 90 jours.
  const reprise = retour ?? (longue ? new Date(maintenant.getTime() + 90 * 86_400_000) : null);
  const pending = await (await prismaOrg()).db.scheduledJob.findMany({
    where: { type: "SUIVI_PARTENAIRE", status: "PENDING", payload: { path: ["referrerId"], equals: r.id } },
    orderBy: { runAt: "asc" },
  });
  const decalage = decalageReprise(reprise, pending[0]?.runAt ?? null);
  for (const j of pending) {
    if (decalage > 0) await (await prismaOrg()).db.scheduledJob.update({ where: { id: j.id }, data: { runAt: new Date(j.runAt.getTime() + decalage) } });
  }
  if (longue && reprise) await (await prismaOrg()).db.referrer.update({ where: { id: r.id }, data: { rappelContactAt: reprise } }).catch(ignorerErreur("partenaires/reponses"));
  const resume = reprise
    ? `${longue ? "absence longue, retour" : "absent jusqu'au"} ${jour(reprise)} : ${decalage > 0 ? `${pending.length} relance(s) décalée(s) de ${Math.round(decalage / 86_400_000)} jour(s), envoyée(s) à son retour` : "relances inchangées (déjà après son retour)"}`
    : "réponse automatique sans date de retour : relances inchangées";
  await (await prismaOrg()).db.auditLog
    .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: r.id, action: "UPDATE", userId: null, userName: "Suivi automatique", summary: `Réponse automatique d'absence — ${resume}`.slice(0, 1000) } })
    .catch(ignorerErreur("partenaires/reponses"));
}

export async function alerterReponseInconnue(m: { providerId: string; de: string; sujet: string; corps: string }): Promise<boolean> {
  const cle = `partenaire:reponse-inconnue:${m.providerId}`;
  if (!(await (await reglagesOrg()).creerSiAbsent(cle, new Date().toISOString()))) return false;
  await (await prismaOrg()).db.todo
    .create({
      data: {
        organizationId: await getOrgId(),
        titre: `🤝 Réponse partenaire à identifier : ${m.de}`,
        description: `Sujet : ${m.sujet}\n\n« ${m.corps.slice(0, 1500)} »\n\nAdresse absente du Référencement : ajoutez-la sur la bonne fiche.`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        echeance: new Date(Date.now() + 24 * 3600_000),
      },
    })
    .catch((e) => journal.error("[partenaire] tâche:", (e as Error).message));
  // Pas de texto : la tâche ressort dans la liste du matin (demande de l'admin, 2026-11-04).
  return true;
}

// ── Lecture de la boîte info@ (appelée par /api/worker/jobs, aux 2 minutes) ──

const CURSEUR_GMAIL = "partenaires:gmailCurseurMs";

/**
 * Cherche dans la boîte les réponses des partenaires contactés. Indépendant de
 * /api/worker/gmail-poll (création de leads) : ne marque rien comme lu, ne crée
 * aucun lead. Premier passage : regarde les 6 dernières heures.
 */
export async function scannerReponsesCourriel(maintenant = new Date()): Promise<number> {
  const { courrielsRecusDepuis } = await import("@/lib/gmail");
  const { sansCitation, estReponseACourrielPartenaire } = await import("@/lib/partenaires/gabarits");
  const identite = await (await import("@/lib/organisation/parametres")).getIdentite();
  const reglages = await reglagesOrg();
  const reglage = await reglages.lire(CURSEUR_GMAIL);
  const depuis = reglage !== null ? Number(reglage) : maintenant.getTime() - 6 * 3600_000;

  const partenaires = new Map<string, PartenaireTrouve>();
  const { messages, plusRecentMs } = await courrielsRecusDepuis(depuis, async (de, sujet) => {
    const p = de ? await partenaireParCourriel(de, maintenant) : null;
    if (p) partenaires.set(de, p);
    return !!p || estReponseACourrielPartenaire(sujet, identite);
  });

  // L2B-41 : le curseur n'avance que jusqu'au dernier message réellement traité ; un échec l'arrête juste avant ce
  // message (repris au passage suivant, « doublon » si déjà enregistré) puis remonte comme avant.
  let n = 0;
  let traiteJusqua = depuis;
  for (const m of messages) {
    try {
      const corps = sansCitation(m.corps).slice(0, 5000);
      const p = partenaires.get(m.de);
      if (p) {
        const issue = await enregistrerReponsePartenaire({ referrerId: p.id, canal: "EMAIL", sujet: m.sujet, corps, providerId: `gmail:${m.gmailId}`, de: m.de, automatique: m.automatique });
        if (issue !== "doublon") n++;
      } else if (await alerterReponseInconnue({ providerId: m.gmailId, de: m.de || "adresse inconnue", sujet: m.sujet, corps })) {
        n++;
      }
    } catch (e) {
      await reglages.ecrire(CURSEUR_GMAIL, String(traiteJusqua));
      throw e;
    }
    traiteJusqua = m.recuMs;
  }
  await reglages.ecrire(CURSEUR_GMAIL, String(plusRecentMs));
  return n;
}
