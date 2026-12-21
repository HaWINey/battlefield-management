/**
 * Désabonnement par LIEN SIGNÉ (L1-10), sans session : page publique /infolettre/desabonner/<type>/<id>/<sig> (au clic,
 * jamais à l'affichage) et en-tête List-Unsubscribe en un clic (POST /api/public/desabonner, RFC 8058).
 *
 *  - client | partenaire | soustraitant : l'infolettre seulement (fiche.infolettreOptOut), comme avant ;
 *  - destinataire (campagne) : l'ADRESSE du destinataire va dans la table des désabonnements (desabonnerAdresse), lue
 *    par la garde d'envoi : plus aucune campagne, relance ni prospection par courriel (le transactionnel continue).
 *
 * Organisation : celle de la ligne du lien (dansOrgDeLigne), jamais getOrgId() à l'aveugle.
 * « Annuler » (clic par erreur, filtre anti-pourriel) : permis pendant DELAI_ANNULATION_MS après le désabonnement.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { resultatIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { adressesDe } from "@/lib/envoi/garde";
import { desabonnerAdresse, reabonner } from "@/lib/envoi/desabonnements";
import { lienDesabonnementValide, type TypeLienDesabonnement } from "./liens";

export type ResultatDesabonnement = { ok: boolean; error?: string };

export const DELAI_ANNULATION_MS = 10 * 60_000;

/** Préfixe de la source inscrite dans DesabonnementContact (l'annulation ne retire que ces lignes-là). */
export const SOURCE_LIEN = "lien de désabonnement";

const LIEN_INVALIDE = "Lien invalide.";
const LIEN_PERIME = "Ce lien n'est plus valide. Pour ne plus recevoir nos courriels, répondez simplement « désabonner ».";

/** Exécute fn dans l'organisation de la ligne visée par le lien. */
function dansOrgDuLien(type: TypeLienDesabonnement, id: string, fn: () => Promise<ResultatDesabonnement>): Promise<ResultatDesabonnement> {
  switch (type) {
    case "client":
      return dansOrgDeLigne("Client", "id", id, fn, resultatIndisponible);
    case "partenaire":
      return dansOrgDeLigne("Referrer", "id", id, fn, resultatIndisponible);
    case "soustraitant":
      return dansOrgDeLigne("SousTraitant", "id", id, fn, resultatIndisponible);
    case "destinataire":
      return dansOrgDeLigne("CampagneDestinataire", "id", id, fn, resultatIndisponible);
  }
}

async function destinataire(id: string) {
  return (await prismaOrg()).db.campagneDestinataire.findUnique({
    where: { id },
    select: { email: true, clientId: true, campagne: { select: { nom: true } } },
  });
}

async function infolettreOptOut(type: Exclude<TypeLienDesabonnement, "destinataire">, id: string, valeur: boolean, depuis?: Date): Promise<number> {
  const db = (await prismaOrg()).db;
  const where = valeur ? { id, infolettreOptOut: false } : { id, infolettreOptOut: true, infolettreOptOutAt: { gte: depuis } };
  const data = valeur ? { infolettreOptOut: true, infolettreOptOutAt: new Date() } : { infolettreOptOut: false, infolettreOptOutAt: null };
  if (type === "client") return (await db.client.updateMany({ where, data })).count;
  if (type === "partenaire") return (await db.referrer.updateMany({ where, data })).count;
  return (await db.sousTraitant.updateMany({ where, data })).count;
}

/** Désabonne la cible du lien. `origine` : « page » (bouton) ou « un clic » (List-Unsubscribe). */
export async function desabonnerParLien(type: string, id: string, sig: string, origine: "page" | "un clic"): Promise<ResultatDesabonnement> {
  if (!lienDesabonnementValide(type, id, sig)) return { ok: false, error: LIEN_INVALIDE };
  const t: TypeLienDesabonnement = type;
  return dansOrgDuLien(t, id, async () => {
    if (t !== "destinataire") {
      await infolettreOptOut(t, id, true);
      journal.info(`[infolettre] désabonnement ${t} ${id} (${origine})`);
      return { ok: true };
    }
    const d = await destinataire(id);
    if (!d) return { ok: false, error: LIEN_PERIME };
    const r = await desabonnerAdresse(d.email, {
      source: `${SOURCE_LIEN} (${origine}, campagne « ${d.campagne.nom} »)`,
      clientId: d.clientId,
    });
    if (r.issue === "invalide") return { ok: false, error: LIEN_PERIME };
    return { ok: true };
  });
}

/** Annule un désabonnement fait par ce lien depuis moins de DELAI_ANNULATION_MS (un désabonnement plus ancien reste). */
export async function annulerDesabonnementParLien(type: string, id: string, sig: string): Promise<ResultatDesabonnement> {
  if (!lienDesabonnementValide(type, id, sig)) return { ok: false, error: LIEN_INVALIDE };
  const depuis = new Date(Date.now() - DELAI_ANNULATION_MS);
  const trop = { ok: false, error: "Le délai pour annuler (10 minutes) est passé. Écrivez-nous pour vous réabonner." };
  const t: TypeLienDesabonnement = type;
  return dansOrgDuLien(t, id, async () => {
    if (t !== "destinataire") {
      if (!(await infolettreOptOut(t, id, false, depuis))) return trop;
      journal.info(`[infolettre] désabonnement annulé ${t} ${id}`);
      return { ok: true };
    }
    const d = await destinataire(id);
    const adresse = d ? adressesDe(d.email)[0] : undefined;
    if (!adresse) return { ok: false, error: LIEN_PERIME };
    const ligne = await (await prismaOrg()).db.desabonnementContact.findFirst({
      where: { canal: "COURRIEL", valeur: adresse, retireLe: null, createdAt: { gte: depuis }, source: { startsWith: SOURCE_LIEN } },
      select: { id: true },
    });
    if (!ligne) return trop;
    await reabonner("COURRIEL", adresse, { source: "annulation sur la page de désabonnement" });
    return { ok: true };
  });
}
