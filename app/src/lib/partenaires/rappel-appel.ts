/**
 * Job RAPPEL_APPEL : rappel envoyé avant un appel prévu (appelPrevuAt) avec un partenaire du
 * référencement ou un sous-traitant, planifié par lib/jobs/rappels-rdv.ts (24 h et 2 h avant).
 *   - partenaire : sur le canal de sa conversation (texto ou courriel), au « je » comme l'IA partenaire ;
 *   - sous-traitant : par courriel (ses échanges se font par courriel).
 * Rien ne part si l'appel a été déplacé ou retiré, si la fiche est inactive ou désabonnée,
 * ni pendant les heures de silence (QUIET_HOURS) : pas de message à 7 h pour un appel de 9 h.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { sendEmail } from "@/lib/gmail";
import { sendText, toE164 } from "@/lib/sms";
import { dansHeuresSilence } from "@/lib/heures-silence";
import { dateToujoursPrevue } from "@/lib/jobs/rappels-rdv";
import { nomExpediteur, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { canalConversation, courrielHtml, libelleMoment, prenomDe } from "@/lib/partenaires/agent";

type Issue = "envoye" | "rien";

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Texte du rappel au partenaire (c'est le représentant qui parle, comme dans le reste de la conversation). */
export function texteRappelPartenaire(appel: Date, maintenant: Date): string {
  return `Petit rappel : je vous appelle ${libelleMoment(appel, maintenant)}. Si le moment ne vous convient plus, répondez-moi et on en trouve un autre.`;
}

const expediteur = async (): Promise<IdentiteExpediteur> => (await import("@/lib/actions/partenaire-followup")).identiteExpediteur();

/** Texte du rappel au sous-traitant (ses courriels parlent du représentant à la 3e personne). */
export function texteRappelSousTraitant(appel: Date, maintenant: Date, prenom: string): string {
  return `Petit rappel : ${prenom} vous appelle ${libelleMoment(appel, maintenant)}. Si le moment ne vous convient plus, répondez à ce courriel et on en trouve un autre.`;
}

export const sujetRappelAppel = (appel: Date, maintenant: Date) => `Rappel : notre appel ${libelleMoment(appel, maintenant)}`;

async function rappelPartenaire(referrerId: string, prevuA: string | undefined, maintenant: Date): Promise<Issue> {
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId } });
  if (!r || r.statut === "INACTIF" || !dateToujoursPrevue(r.appelPrevuAt, prevuA)) return "rien";
  const appel = r.appelPrevuAt as Date;
  const hist = await (await prismaOrg()).db.referrerMessage.findMany({
    where: { referrerId },
    orderBy: { createdAt: "asc" },
    select: { sens: true, canal: true, sujet: true, corps: true },
  });
  const voulu = canalConversation(hist) ?? (r.phone ? "SMS" : "EMAIL");
  // Repli sur l'autre canal si celui de la conversation n'a plus de coordonnée.
  const canal = voulu === "SMS" ? (r.phone ? "SMS" : "EMAIL") : r.email && !r.emailOptOut ? "EMAIL" : "SMS";
  const texte = texteRappelPartenaire(appel, maintenant);
  const identite = await expediteur();
  const sig = signataire(identite);

  if (canal === "SMS") {
    if (!r.phone) return "rien";
    const prenom = prenomDe(r.nom);
    const corps = `${prenom ? `Bonjour ${prenom}, petit rappel` : "Petit rappel"}${texte.slice("Petit rappel".length)} — ${sig.nom}, ${sig.entreprise}`;
    await sendText(toE164(r.phone), corps, { categorie: "PARTENAIRE", automatique: true, source: "rappel d'appel partenaire" });
    await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId, canal: "SMS", sens: "SORTANT", corps } });
    return "envoye";
  }
  if (!r.email || r.emailOptOut) return "rien";
  const sujet = majuscule(sujetRappelAppel(appel, maintenant));
  await sendEmail({
    to: r.email,
    subject: sujet,
    html: courrielHtml(prenomDe(r.nom), texte, identite),
    text: texte,
    fromName: nomExpediteur(identite),
    envoi: { categorie: "PARTENAIRE", automatique: true, source: "rappel d'appel partenaire" },
  });
  await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId, canal: "EMAIL", sens: "SORTANT", sujet, corps: texte } });
  return "envoye";
}

async function rappelSousTraitant(sousTraitantId: string, prevuA: string | undefined, maintenant: Date): Promise<Issue> {
  const st = await (await prismaOrg()).db.sousTraitant.findUnique({ where: { id: sousTraitantId } });
  if (!st || !dateToujoursPrevue(st.appelPrevuAt, prevuA)) return "rien";
  if (!st.email || st.emailOptOut) return "rien";
  const appel = st.appelPrevuAt as Date;
  const [{ courrielReponseSt }, { lienTarifs, lienDesabonnementSt }, identite] = await Promise.all([
    import("@/lib/sous-traitants/gabarits-prix"),
    import("@/lib/sous-traitants/liens-prix"),
    expediteur(),
  ]);
  const texte = texteRappelSousTraitant(appel, maintenant, signataire(identite).prenom);
  const sujet = sujetRappelAppel(appel, maintenant);
  await sendEmail({
    to: st.email,
    subject: sujet,
    html: courrielReponseSt({ contactNom: st.contactNom, texte, demandePrix: false, lienTarifs: lienTarifs(st.id), identite, lienDesabonnement: lienDesabonnementSt(st.id) }),
    text: texte,
    fromName: nomExpediteur(identite),
    envoi: { categorie: "PARTENAIRE", automatique: true, source: "rappel d'appel sous-traitant" },
  });
  await (await prismaOrg()).db.sousTraitantMessage.create({ data: { organizationId: await getOrgId(), sousTraitantId, sens: "SORTANT", sujet, corps: texte } });
  return "envoye";
}

/** Handler du job RAPPEL_APPEL. Une erreur d'envoi remonte → nouvel essai différé par le répartiteur. */
export async function traiterRappelAppel(job: { id: string; payload: unknown }, maintenant = new Date()): Promise<Issue> {
  const p = job.payload as { referrerId?: string; sousTraitantId?: string; prevuA?: string };
  // L2A-39 : silence du réglage ET, toujours, de 20 h à 8 h (heure de Québec).
  if (dansHeuresSilence(maintenant, process.env.QUIET_HOURS ?? "21-09") || dansHeuresSilence(maintenant, "20-08")) {
    journal.info(`[jobs] rappel d'appel ${job.id} non envoyé (heures de silence)`);
    return "rien";
  }
  if (p.referrerId) return rappelPartenaire(p.referrerId, p.prevuA, maintenant);
  if (p.sousTraitantId) return rappelSousTraitant(p.sousTraitantId, p.prevuA, maintenant);
  return "rien";
}
