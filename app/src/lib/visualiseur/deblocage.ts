/**
 * Déblocage du rendu : le visiteur laisse ses coordonnées, le lead est créé dans le CRM (source VISUALISEUR_IA),
 * le rendu net devient accessible (URL signée 30 jours). Les liens de réservation en ligne ne sont plus montrés
 * au visiteur (page du site et courriel) depuis le 2026-11-10 : l'équipe rappelle. La page /rdv reste utilisable à la main.
 */
import type { Prisma } from "@prisma/client";
import { reglagesOrg } from "@/lib/reglages";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { creerLeadEntrant, telephoneValide } from "@/lib/lead-intake";
import { planifierSuivisLead } from "@/lib/actions/lead-followup";
import { toE164 } from "@/lib/sms";
import { sendEmail } from "@/lib/gmail";
import { texterAdmin } from "@/lib/notify-admin";
import type { MetaWebContext } from "@/lib/marketing/meta-conversions";
import { compterTentative, purgerCompteurs } from "@/lib/securite/limite-base";
import { nettoyerTexte } from "@/lib/securite/texte-sur";
import { debutJourQuebec, hacherIp, jourQuebec, pieceConnue, urlFichier } from "./config";
import { ErreurVisualiseur } from "./rendu";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { lienRdv } from "./rdv-public";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";

const TRENTE_JOURS_S = 30 * 24 * 3600;
const TYPE_PROJET: Record<string, { long: string; court: string }> = {
  cuisine: { long: "Rénovation de cuisine", court: "Cuisine" },
  salle_de_bain: { long: "Rénovation de salle de bain", court: "Salle de bain" },
  sous_sol: { long: "Rénovation de sous-sol", court: "Sous-sol" },
  salon: { long: "Rénovation de salon et pièces de vie", court: "Salon / pièces de vie" },
};
const PROPRIETAIRE: Record<string, string> = { oui: "Oui", achat: "Achat en cours", non: "Non" };
/** Courriels du rendu par adresse et par jour (au-delà : lead créé et rendu débloqué, mais rien envoyé). */
export const MAX_COURRIELS_PAR_ADRESSE_JOUR = 3;
const MAX_LONGUEUR = { nom: 100, ville: 60, courriel: 120 } as const;

export interface DemandeDeblocage {
  id: string;
  deviceId: string;
  nom: string;
  telephone: string;
  ville: string;
  proprietaire: string;
  courriel?: string | null;
  consentTraitement: boolean;
  consentCommunications: boolean;
  metaWeb?: MetaWebContext | null;
}
export interface ReponseDeblocage { afterUrl: string; bookingVisitUrl: string; bookingCallUrl: string; leadId: string }

const echapper = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** Courriel du rendu. Pas de lien de réservation en ligne (retiré le 2026-11-10 à la demande de l'admin) : on rappelle. */
export function courrielRendu(identite: Identite, prenom: string, piece: string, afterUrl: string): string {
  const pied = [identite.nom, identite.rbq && `Licence ${identite.rbq}`, identite.site].filter(Boolean).map((t) => echapper(t as string)).join(" · ");
  return `<div style="font-family:Montserrat,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a1718;max-width:600px">
    <p>Bonjour ${echapper(prenom)},</p>
    <p>Voici le rendu de votre ${echapper(piece.toLowerCase())} préparé avec notre visualiseur.</p>
    <p><a href="${afterUrl}"><img src="${afterUrl}" alt="Rendu de votre ${echapper(piece.toLowerCase())}" style="max-width:100%;border-radius:6px" /></a></p>
    <p style="font-size:13px;color:#5b5557">Rendu généré par intelligence artificielle, à titre indicatif seulement. Il ne constitue pas une soumission. Le projet réel est confirmé lors de la visite.</p>
    <p>Pour passer de l'image au vrai projet, la prochaine étape est une visite gratuite à domicile, sans obligation. On vous rappelle en 24 h ouvrables pour la planifier.</p>
${identite.telephone ? `    <p>Vous préférez appeler ? ${telephoneFormate(identite.telephone, " ")}.</p>\n` : ""}    <p>${echapper(identite.signature)}<br/>${pied}</p>
    <p style="font-size:12px;color:#5b5557">Le lien vers votre rendu reste valide 30 jours. Votre photo et le rendu sont supprimés après 90 jours.</p>
  </div>`;
}

export async function debloquerRendu(d: DemandeDeblocage): Promise<ReponseDeblocage> {
  if (!d.consentTraitement) throw new ErreurVisualiseur(400, "consentement", "Cochez la case de consentement pour débloquer votre rendu.");
  if (d.nom.length > MAX_LONGUEUR.nom) throw new ErreurVisualiseur(400, "nom", "Le nom est trop long.");
  if (d.ville.length > MAX_LONGUEUR.ville) throw new ErreurVisualiseur(400, "ville", "Le nom de la ville est trop long.");
  if ((d.courriel ?? "").length > MAX_LONGUEUR.courriel) throw new ErreurVisualiseur(400, "courriel", "Le courriel est trop long.");
  const nom = nettoyerTexte(d.nom);
  const ville = nettoyerTexte(d.ville);
  if (nom.length < 2) throw new ErreurVisualiseur(400, "nom", "Entrez votre nom.");
  if (!telephoneValide(d.telephone)) throw new ErreurVisualiseur(400, "telephone", "Entrez un numéro de téléphone à 10 chiffres.");
  if (ville.length < 2) throw new ErreurVisualiseur(400, "ville", "Indiquez votre ville.");
  if (!(d.proprietaire in PROPRIETAIRE)) throw new ErreurVisualiseur(400, "proprietaire", "Indiquez si vous êtes propriétaire.");
  const courriel = (d.courriel ?? "").trim() || null;
  if (courriel && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(courriel)) throw new ErreurVisualiseur(400, "courriel", "Vérifiez votre courriel ou laissez-le vide.");

  const rendu = await (await prismaOrg()).db.visualiseurRendu.findUnique({ where: { id: d.id } });
  if (!rendu || rendu.status !== "done" || rendu.purgedAt) {
    throw new ErreurVisualiseur(404, "introuvable", "Ce rendu n'est plus disponible.");
  }
  // Le rendu appartient au témoin rv_id signé qui l'a créé : un autre appareil est refusé.
  if (rendu.deviceId !== d.deviceId) throw new ErreurVisualiseur(403, "interdit", "Ce rendu n'est pas accessible depuis cet appareil.");
  const liens = (leadId: string): ReponseDeblocage => ({
    afterUrl: urlFichier(rendu.id, "apres", TRENTE_JOURS_S),
    bookingVisitUrl: lienRdv(leadId, "visite"),
    bookingCallUrl: lienRdv(leadId, "appel"),
    leadId,
  });
  // Déjà débloqué (double envoi, retour sur la page) : mêmes liens, aucun nouveau lead.
  if (rendu.unlockedAt && rendu.leadId) return liens(rendu.leadId);

  const phone = toE164(d.telephone);
  // Un numéro = un seul rendu : si ce numéro en a déjà débloqué un autre, on débloque quand même, lead marqué en doublon.
  const autre = await (await prismaOrg()).db.visualiseurRendu.findFirst({ where: { phoneE164: phone, id: { not: rendu.id } }, select: { id: true } });
  const doublon = Boolean(autre);

  const piece = pieceConnue(rendu.room);
  const type = TYPE_PROJET[rendu.room] ?? { long: "Rénovation", court: "Autre rénovation" };
  const nomStyle = piece?.styles[rendu.style]?.nom ?? rendu.style;
  const options = (rendu.options as Record<string, string> | null) ?? {};
  const optionsTexte = Object.entries(options).map(([k, v]) => `${piece?.options[k]?.nom ?? k} : ${piece?.options[k]?.choix[v]?.nom ?? v}`).join(", ");
  const maintenant = new Date().toISOString();
  const [prenomBrut, ...reste] = nom.split(/\s+/);
  const prenom = prenomBrut.slice(0, 50);
  const avantUrl = urlFichier(rendu.id, "avant", TRENTE_JOURS_S);
  const apresUrl = urlFichier(rendu.id, "apres", TRENTE_JOURS_S);
  const message = [
    `Services : ${type.court}`,
    `Ville : ${ville}`,
    `Propriétaire : ${PROPRIETAIRE[d.proprietaire]}`,
    `Détails : Visualiseur IA. Style ${nomStyle}${optionsTexte ? " (" + optionsTexte + ")" : ""}.`,
    `Photo avant : ${avantUrl}`,
    `Rendu IA : ${apresUrl}`,
  ].join("\n");

  const extra: Prisma.InputJsonObject = {
    origine: "visualiseur-ia",
    visualiseur: { renduId: rendu.id, piece: rendu.room, style: rendu.style, options, photo_avant_url: avantUrl, rendu_url: apresUrl, urls_valides_jours: 30 },
    doublon_visualiseur: doublon,
    consent_traitement: { accepte: true, date: maintenant },
    consent_communications: { accepte: d.consentCommunications, date: maintenant },
  };
  const r = await creerLeadEntrant({
    prenom, nom: reste.join(" "), telephone: d.telephone, courriel, type_projet: type.long, message, consent: true,
    source: "VISUALISEUR_IA", consentSource: d.consentCommunications ? "visualiseur_ia_communications" : "visualiseur_ia_traitement",
    extra, metaWeb: d.metaWeb ?? null, sansPremierContact: true,
  });

  await (await prismaOrg()).db.visualiseurRendu.update({
    where: { id: rendu.id },
    data: { unlockedAt: new Date(), leadId: r.leadId, ...(doublon ? {} : { phoneE164: phone }) },
  });

  const rep = liens(r.leadId);
  // Au plus 3 courriels de rendu par adresse et par jour (compteur en base, adresse hachée ; en panne = pas d'envoi).
  const quota = courriel
    ? await compterTentative(`viz:courriel:${hacherIp("courriel:" + courriel.toLowerCase())}|${jourQuebec()}`, MAX_COURRIELS_PAR_ADRESSE_JOUR, new Date(debutJourQuebec().getTime() + 48 * 3600_000))
    : null;
  if (courriel && !quota?.ok) journal.warn(`[visualiseur] courriel du rendu non envoyé : plafond de ${MAX_COURRIELS_PAR_ADRESSE_JOUR} par adresse et par jour`);
  if (courriel && quota?.ok) {
    const identite = await getIdentite();
    const { db, orgId } = await prismaOrg();
    await sendEmail({ to: courriel, subject: `Votre ${type.court.toLowerCase()} en image — ${identite.nom}`, html: courrielRendu(identite, prenom, type.court, rep.afterUrl), envoi: { categorie: "CLIENT_TRANSACTION", leadId: r.leadId, source: "rendu du visualiseur (demandé par le visiteur)" } })
      .then(() => db.leadMessage.create({ data: { organizationId: orgId, leadId: r.leadId, channel: "EMAIL", direction: "OUTBOUND", body: "[Courriel] Rendu du visualiseur", aiGenerated: false } }))
      .catch((e) => journal.error("[visualiseur] courriel du rendu :", (e as Error).message));
  }

  // Relances automatiques seulement avec le consentement aux communications ; sinon un seul rappel manuel pour l'admin.
  if (d.consentCommunications) {
    await planifierSuivisLead(r.leadId).catch((e) => journal.error("[visualiseur] relances :", (e as Error).message));
  }
  const resume = `🖼️ Lead du visualiseur — ${nom} — ${type.court}, ${ville} — ${phone}${doublon ? " (numéro déjà vu)" : ""}`;
  await creerTacheSuiviLead({
      organizationId: await getOrgId(),
      titre: resume.slice(0, 100),
      description: d.consentCommunications
        ? `${resume}\nRelances automatiques planifiées (consentement aux communications accepté).`
        : `${resume}\nPAS de consentement aux communications : aucune relance automatique. Un seul rappel manuel à faire.`,
      priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(Date.now() + 24 * 3600_000), leadId: r.leadId,
  });
  await texterAdmin(resume).catch((e) => journal.error("[visualiseur] alerte l'admin :", (e as Error).message));
  return rep;
}

/**
 * Après 90 jours : fichiers supprimés, téléphone (phoneE164) et IP hachée (ipHash) effacés ; la ligne reste pour
 * le suivi des coûts. Les compteurs de limite expirés sont aussi supprimés.
 */
export async function purgerRendus(maintenant = new Date()): Promise<number> {
  const { supprimerFichiers } = await import("./image");
  const limite = new Date(maintenant.getTime() - 90 * 24 * 3600_000);
  const vieux = await (await prismaOrg()).db.visualiseurRendu.findMany({ where: { createdAt: { lt: limite }, purgedAt: null }, select: { id: true }, take: 200 });
  for (const v of vieux) {
    await supprimerFichiers(v.id);
    await (await prismaOrg()).db.visualiseurRendu.update({ where: { id: v.id }, data: { purgedAt: maintenant, beforeKey: null, afterKey: null, previewKey: null } });
  }
  // Données personnelles (y compris les lignes purgées avant cette règle) : effacées à 90 jours.
  await (await prismaOrg()).db.visualiseurRendu.updateMany({
    where: { createdAt: { lt: limite }, OR: [{ phoneE164: { not: null } }, { NOT: { ipHash: "" } }] },
    data: { phoneE164: null, ipHash: "" },
  });
  await purgerCompteurs(maintenant).catch((e) => journal.warn("[visualiseur] purge des compteurs :", (e as Error).message));
  return vieux.length;
}

/** Appelé par le worker : purge une fois par jour (AppSetting « visualiseur:purge » = jour de la dernière passe). */
export async function purgeQuotidienne(maintenant = new Date()): Promise<void> {
  const jour = maintenant.toISOString().slice(0, 10);
  const reglages = await reglagesOrg();
  if ((await reglages.lire("visualiseur:purge")) === jour) return;
  await reglages.ecrire("visualiseur:purge", jour);
  const n = await purgerRendus(maintenant);
  if (n > 0) journal.info(`[visualiseur] ${n} rendu(s) de plus de 90 jours supprimé(s)`);
}
