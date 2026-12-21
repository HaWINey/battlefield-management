/**
 * Moteur d'envoi des campagnes courriel : un job CAMPAGNE (phase ENVOI ou
 * RELANCE) traite un lot de destinataires à chaque passage du worker, puis se
 * replanifie une minute plus tard jusqu'à épuisement — l'envoi en masse est
 * ainsi étalé (~16 courriels/min) et survit aux redémarrages. Handler partagé
 * des deux workers, même patron que les suivis : « reporte » = job replanifié.
 */

import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { aEcritDepuis, sendEmail } from "@/lib/gmail";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { estEnvoiRefuse, refusEnvoi, type ContexteEnvoi } from "@/lib/envoi/garde";
import { lienDesabonnement, lienDesabonnementUnClic, type TypeLienDesabonnement } from "@/lib/infolettre/liens";
import { ignorerErreur } from "@/lib/journal";
import { jourQuebecA } from "@/lib/heures-silence";

const LOT = 8; // courriels par passage de worker

/** Destinataire tel que le job le lit (CampagneDestinataire). */
interface DestCampagne {
  id: string;
  nom: string;
  email: string;
  clientId: string | null;
  referrerId: string | null;
  sousTraitantId: string | null;
}

/** Type du destinataire pour le pied LCAP : un partenaire n'a jamais « fait affaire avec » l'entreprise. */
export type TypeDestinataire = "client" | "partenaire" | "soustraitant" | "autre";

export function typeDestinataire(dest: Pick<DestCampagne, "clientId" | "referrerId" | "sousTraitantId">): TypeDestinataire {
  return dest.clientId ? "client" : dest.referrerId ? "partenaire" : dest.sousTraitantId ? "soustraitant" : "autre";
}

/** Raison de l'envoi, selon le destinataire (pied LCAP). */
const RAISONS: Record<TypeDestinataire, (nom: string) => string> = {
  client: (nom) => `Vous recevez ce courriel parce que vous avez fait affaire avec ${nom}.`,
  partenaire: (nom) => `Vous recevez ce courriel en tant que partenaire d'affaires (ou partenaire potentiel) de ${nom}.`,
  soustraitant: (nom) => `Vous recevez ce courriel en tant que sous-traitant ou fournisseur avec qui ${nom} travaille ou souhaite travailler.`,
  autre: (nom) => `Vous recevez ce courriel de ${nom} à titre professionnel, à l'adresse publiée de votre entreprise.`,
};

/**
 * Pied de page LCAP : provenance (selon le destinataire) + désabonnement. Avec `lien` : lien « se désabonner » (un clic
 * sur la page) ; sans lien (corps qui porte déjà le sien, courriel de test) : réponse « désabonner ». Aucune adresse postale.
 */
export const piedCasl = (identite: Pick<Identite, "nom">, type: TypeDestinataire = "autre", lien?: string) =>
  `<hr style="margin:24px 0;border:none;border-top:1px solid #e5e7eb;" />` +
  `<p style="font-size:12px;color:#6b7280">${RAISONS[type](identite.nom)} ` +
  (lien
    ? `Pour ne plus recevoir nos courriels : <a href="${lien}" style="color:#6b7280">se désabonner</a>.</p>`
    : `Pour ne plus recevoir ce type de courriel, répondez simplement « désabonner ».</p>`);

export function personnaliser(gabarit: string, nom: string): string {
  const prenom = nom.split(" ")[0];
  return gabarit.replaceAll("{prenom}", prenom).replaceAll("{nom}", nom);
}

/** Le corps porte son propre lien de désabonnement (infolettre) : {lien_desabonnement}. */
const aSonLien = (corps: string) => corps.includes("{lien_desabonnement}");

/**
 * Cible du lien de désabonnement (L1-10) : infolettre (corps avec son lien) d'une fiche → l'infolettre seulement
 * (client | partenaire | soustraitant) ; sinon le destinataire de campagne → son adresse dans la table des désabonnements.
 */
export function cibleDesabonnement(corps: string, dest: DestCampagne): { type: TypeLienDesabonnement; id: string } {
  if (aSonLien(corps)) {
    if (dest.clientId) return { type: "client", id: dest.clientId };
    if (dest.referrerId) return { type: "partenaire", id: dest.referrerId };
    if (dest.sousTraitantId) return { type: "soustraitant", id: dest.sousTraitantId };
  }
  return { type: "destinataire", id: dest.id };
}

/**
 * Jetons propres à chaque destinataire : {lien_desabonnement} TOUJOURS (pied et en-tête List-Unsubscribe), plus pour
 * l'infolettre (corps avec des jetons {lien_…}) {salut} et {lien_cta}.
 */
export async function jetonsDestinataire(corps: string, dest: DestCampagne): Promise<Record<string, string>> {
  const cible = cibleDesabonnement(corps, dest);
  const jetons: Record<string, string> = { lien_desabonnement: lienDesabonnement(cible.type, cible.id) };
  if (!corps.includes("{lien_")) return jetons;
  const identite = await getIdentite();
  const { salutation } = await import("@/lib/infolettre/salutation");
  jetons.salut = salutation(dest.nom);
  jetons.lien_cta = identite.siteUrl ? `${identite.siteUrl}/#soumission` : "";
  // Toujours la page de référencement : si l'entente n'est pas signée, elle propose de la signer d'abord.
  if (dest.referrerId && corps.includes("{lien_cta}")) {
    const { lienReferer } = await import("@/lib/partenaires/reference");
    jetons.lien_cta = lienReferer(dest.referrerId);
  }
  return jetons;
}

/** Corps final d'un destinataire ; l'infolettre (jetons {lien_…} dans le corps) est en plus instrumentée (ouvertures, clics). */
async function htmlDestinataire(corps: string, dest: DestCampagne, estHtml: boolean): Promise<string> {
  const jetons = await jetonsDestinataire(corps, dest);
  const html = corpsHtml(await getIdentite(), corps, dest.nom, estHtml, jetons, typeDestinataire(dest));
  if (!corps.includes("{lien_")) return html;
  const { instrumenter } = await import("@/lib/infolettre/suivi");
  return instrumenter(html, dest.id);
}

export function corpsHtml(
  identite: Pick<Identite, "nom">,
  corps: string,
  nom: string,
  estHtml: boolean,
  jetons: Record<string, string> = {},
  type: TypeDestinataire = "autre",
): string {
  let perso = personnaliser(corps, nom);
  for (const [k, v] of Object.entries(jetons)) perso = perso.replaceAll(`{${k}}`, v);
  const sonLien = aSonLien(corps);
  // Document complet qui porte déjà son pied (provenance + lien : l'infolettre) : tel quel.
  if (sonLien && /<\/html>/i.test(corps)) return perso;
  // HTML brandé : on l'utilise tel quel (le client a fourni son propre gabarit).
  // Texte simple : chaque paragraphe (double saut de ligne) devient un <p>.
  const contenu = estHtml
    ? perso
    : perso
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replaceAll("\n", "<br/>")}</p>`)
        .join("");
  // Corps avec son propre lien : le pied garde la provenance, sans doubler le lien.
  return contenu + piedCasl(identite, type, sonLien ? undefined : jetons.lien_desabonnement);
}

/** Catégorie de l'envoi : partenaire ou sous-traitant = PARTENAIRE ; client (ou adresse libre) = CLIENT_RELATION. */
function contexteEnvoi(dest: DestCampagne): ContexteEnvoi {
  return dest.sousTraitantId || dest.referrerId
    ? { categorie: "PARTENAIRE", automatique: true, source: "campagne courriel" }
    : { categorie: "CLIENT_RELATION", automatique: true, source: "campagne courriel" };
}

/** Désabonné de l'infolettre depuis la création de la campagne (fiche.infolettreOptOut). */
async function desabonneInfolettre(dest: DestCampagne): Promise<boolean> {
  const db = (await prismaOrg()).db;
  const where = { infolettreOptOut: true };
  if (dest.clientId) return !!(await db.client.findFirst({ where: { id: dest.clientId, ...where }, select: { id: true } }));
  if (dest.referrerId) return !!(await db.referrer.findFirst({ where: { id: dest.referrerId, ...where }, select: { id: true } }));
  if (dest.sousTraitantId) return !!(await db.sousTraitant.findFirst({ where: { id: dest.sousTraitantId, ...where }, select: { id: true } }));
  return false;
}

/** A écrit depuis l'envoi (au mieux : Gmail lent ou en panne = non, sans bloquer la relance plus de 10 s). */
async function aReponduDepuis(email: string, depuis: Date): Promise<boolean> {
  const delai = new Promise<boolean>((r) => setTimeout(() => r(false), 10_000));
  const lu = aEcritDepuis(email, depuis.getTime()).catch((e) => {
    ignorerErreur("campagne")(e);
    return false;
  });
  return Promise.race([lu, delai]);
}

/**
 * Désabonnement REVÉRIFIÉ au moment de l'envoi et de la relance (L1-10), quel que soit le mode de la garde : la liste
 * des destinataires est figée à la création. Relance : sautée aussi pour qui a écrit depuis l'envoi. null = envoyer.
 */
export async function raisonExclusion(dest: DestCampagne & { envoyeAt?: Date | null }, corps: string, relance: boolean): Promise<string | null> {
  if ((await refusEnvoi("COURRIEL", dest.email, "", contexteEnvoi(dest))) === "DESABONNE") return "désabonné (vérifié à l'envoi)";
  if (aSonLien(corps) && (await desabonneInfolettre(dest))) return "désabonné de l'infolettre";
  if (relance && dest.envoyeAt && (await aReponduDepuis(dest.email, dest.envoyeAt))) return "a écrit depuis l'envoi : relance sautée";
  return null;
}

/** Heure de la relance d'une campagne : 10 h, heure de Québec, dans `jours` jours (L2A-38 ; avant : 10 h UTC = 5 h ou 6 h à Québec). */
export const HEURE_RELANCE_CAMPAGNE = 10;
export function dateRelanceCampagne(maintenant: Date, jours: number): Date {
  return jourQuebecA(maintenant, jours, HEURE_RELANCE_CAMPAGNE);
}

export async function planifierEnvoiCampagne(campagneId: string, phase: "ENVOI" | "RELANCE", runAt: Date): Promise<void> {
  await (await prismaOrg()).db.scheduledJob.create({
    data: {
      organizationId: await getOrgId(),
      type: "CAMPAGNE",
      runAt,
      status: "PENDING",
      payload: { campagneId, phase } as unknown as Prisma.InputJsonValue,
    },
  });
}

export type IssueCampagne = "saute" | "reporte";

export async function traiterCampagne(job: { id: string; payload: unknown }): Promise<IssueCampagne> {
  const { campagneId, phase } = job.payload as { campagneId: string; phase: "ENVOI" | "RELANCE" };
  const campagne = await (await prismaOrg()).db.campagne.findUnique({ where: { id: campagneId } });
  if (!campagne || campagne.statut === "BROUILLON" || campagne.statut === "TERMINEE") return "saute";

  const enRelance = phase === "RELANCE";
  // Envoi planifié qui démarre : bascule PLANIFIEE → EN_COURS et horodate le lancement.
  if (!enRelance && campagne.statut === "PLANIFIEE") {
    await (await prismaOrg()).db.campagne.update({
      where: { id: campagneId },
      data: { statut: "EN_COURS", lanceeAt: campagne.lanceeAt ?? new Date() },
    });
  }
  const lot = await (await prismaOrg()).db.campagneDestinataire.findMany({
    where: enRelance
      ? { campagneId, statut: "ENVOYE", relanceEnvoyeAt: null }
      : { campagneId, statut: "EN_ATTENTE" },
    take: LOT,
    orderBy: { id: "asc" },
  });

  const sujet = enRelance ? campagne.relanceSujet ?? campagne.sujet : campagne.sujet;
  const corps = enRelance ? campagne.relanceCorps ?? campagne.corps : campagne.corps;

  for (const dest of lot) {
    const exclure = (raison: string) =>
      prismaOrg().then(({ db }) => db.campagneDestinataire.update({ where: { id: dest.id }, data: { statut: "EXCLU", erreur: raison.slice(0, 180) } }));
    try {
      const raison = await raisonExclusion(dest, corps, enRelance);
      if (raison) {
        await exclure(raison);
        continue;
      }
      const cible = cibleDesabonnement(corps, dest);
      const envoi = contexteEnvoi(dest);
      await sendEmail({
        to: dest.email,
        subject: personnaliser(sujet, dest.nom),
        html: await htmlDestinataire(corps, dest, campagne.estHtml),
        listUnsubscribe: lienDesabonnementUnClic(cible.type, cible.id),
        envoi,
      });
      await (await prismaOrg()).db.campagneDestinataire.update({
        where: { id: dest.id },
        data: enRelance
          ? { relanceEnvoyeAt: new Date() }
          : { statut: "ENVOYE", envoyeAt: new Date() },
      });
    } catch (e) {
      // Garde en mode bloquant : un désabonné est EXCLU (pas un échec) ; les autres refus restent des échecs expliqués.
      if (estEnvoiRefuse(e) && e.raison === "DESABONNE") {
        await exclure("désabonné (refusé par la garde d'envoi)");
        continue;
      }
      await (await prismaOrg()).db.campagneDestinataire.update({
        where: { id: dest.id },
        data: enRelance
          ? { relanceEnvoyeAt: new Date(), erreur: `relance : ${(e as Error).message.slice(0, 180)}` }
          : { statut: "ECHEC", erreur: (e as Error).message.slice(0, 180) },
      });
    }
  }

  if (lot.length === LOT) {
    // Il en reste probablement — prochain lot dans une minute.
    await (await prismaOrg()).db.scheduledJob.update({
      where: { id: job.id },
      data: { status: "PENDING", runAt: new Date(Date.now() + 60_000) },
    });
    return "reporte";
  }

  // Phase terminée.
  if (!enRelance && campagne.relanceJours) {
    await planifierEnvoiCampagne(campagneId, "RELANCE", dateRelanceCampagne(new Date(), campagne.relanceJours));
    await (await prismaOrg()).db.campagne.update({ where: { id: campagneId }, data: { statut: "RELANCE_PLANIFIEE" } });
  } else {
    await (await prismaOrg()).db.campagne.update({ where: { id: campagneId }, data: { statut: "TERMINEE" } });
  }
  return "saute";
}
