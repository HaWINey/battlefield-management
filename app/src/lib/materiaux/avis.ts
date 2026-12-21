/**
 * Avis du client sur la direction proposée (lot 2 du parcours matériaux) : lien public signé vers /apercu/<id>/<sig>,
 * réponse « J'aime cette direction » / « J'aimerais des changements ».
 */
import { createHmac } from "node:crypto";
import { secretsEgaux } from "@/lib/securite/secret";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { texterAdmin } from "@/lib/notify-admin";
import { ignorerErreur } from "@/lib/journal";
import { urlApp } from "@/lib/config/url-app";

export function signerPlanche(id: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`planche:${id}`).digest("hex").slice(0, 24);
}

export function verifierPlanche(id: string, sig: string): boolean {
  return !!sig && secretsEgaux(signerPlanche(id), sig);
}

export function urlApercu(id: string): string {
  const base = urlApp();
  return `${base}/apercu/${id}/${signerPlanche(id)}`;
}

/** Un lien envoyé reste valide 60 jours. */
export const DUREE_LIEN_JOURS = 60;
export const lienExpire = (envoyeLe: Date | null, maintenant = new Date()) =>
  !envoyeLe || maintenant.getTime() - envoyeLe.getTime() > DUREE_LIEN_JOURS * 86_400_000;

export class ErreurAvis extends Error {}

/** Réponse du client depuis la page publique (organisation déjà posée par la ligne de la planche). */
export async function repondreAvis(id: string, choix: string, commentaire: string): Promise<void> {
  if (choix !== "APPROUVEE" && choix !== "CHANGEMENTS") throw new ErreurAvis("Choix invalide.");
  const texte = commentaire.trim().slice(0, 2000);
  if (choix === "CHANGEMENTS" && !texte) throw new ErreurAvis("Dites-nous ce que vous aimeriez changer.");
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id }, include: { lead: { select: { title: true } }, client: { select: { name: true } } } });
  if (!p || p.avisStatut === "BROUILLON" || lienExpire(p.avisEnvoyeAt)) throw new ErreurAvis("Ce lien n'est plus valide.");
  await db.plancheMateriaux.update({ where: { id }, data: { avisStatut: choix, avisCommentaire: texte || null, avisReponduAt: new Date() } });
  const qui = p.client?.name ?? p.lead?.title ?? "Le client";
  const resume = choix === "APPROUVEE" ? `aime la direction proposée (${p.nom})` : `demande des changements (${p.nom})`;
  await db.activity.create({
    data: { organizationId: await getOrgId(), type: "NOTE", contenu: `Avis du client sur la planche « ${p.nom} » : ${choix === "APPROUVEE" ? "j'aime cette direction" : "j'aimerais des changements"}${texte ? ` — « ${texte} »` : ""}`, leadId: p.leadId, clientId: p.leadId ? null : p.clientId },
  });
  await texterAdmin(`🎨 ${qui} ${resume}${texte ? ` : « ${texte.slice(0, 200)} »` : ""}`).catch(ignorerErreur("planche-avis"));
}
