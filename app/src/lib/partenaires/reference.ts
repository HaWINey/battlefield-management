import { journal as journalApp, ignorerErreur } from "@/lib/journal";
/**
 * Formulaire de référence en ligne (annexe A de l'entente), demandé par l'admin le 2026-11-05.
 *
 * Un partenaire qui a SIGNÉ son entente reçoit un lien personnel permanent
 * (lienReferer → /partenaire/referer/<rid>/<sig>) : il y inscrit les coordonnées d'un client,
 * l'adresse, le projet et l'échéance. Le consentement du client (déclaration de l'annexe A)
 * se signe de deux façons :
 *   - « sur place » : le client signe au doigt sur l'appareil du partenaire;
 *   - « par lien »  : le client reçoit un texto (ou courriel) avec /partenaire/consentement/<leadId>/<sig>
 *                     et signe lui-même.
 * Le lead est créé tout de suite (source REFERENCE, engagementStatus HANDOFF : l'IA texto ne
 * l'aborde pas) ; la date de réception (= priorité entre deux sources) est celle du formulaire.
 * Tant que le client n'a pas signé, le lead porte « consentement en attente » et Exemple ne
 * l'appelle pas. Aucune migration : tout est dans Lead.qualificationData.reference.
 */

import { randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { signerPartenaire, verifierPartenaire } from "@/lib/partenaires/liens";
import { courrielPartenaire, prenomDe } from "@/lib/partenaires/entente";
import { nomExpediteur, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import type { Identite } from "@/lib/organisation/identite";
import { classerALArrivee } from "@/lib/leads/categorie";
import { urlApp } from "@/lib/config/url-app";

const expediteur = async (): Promise<IdentiteExpediteur> => (await import("@/lib/actions/partenaire-followup")).identiteExpediteur();

const base = () => urlApp();

export const lienReferer = (referrerId: string) => `${base()}/partenaire/referer/${referrerId}/${signerPartenaire(`referer:${referrerId}`)}`;
export const verifierLienReferer = (referrerId: string, sig: string) => verifierPartenaire(`referer:${referrerId}`, sig);
export const lienConsentement = (leadId: string) => `${base()}/partenaire/consentement/${leadId}/${signerPartenaire(`consentement:${leadId}`)}`;
export const verifierLienConsentement = (leadId: string, sig: string) => verifierPartenaire(`consentement:${leadId}`, sig);

export const PROJETS = ["Cuisine", "Salle de bain", "Terrassement", "Autre"] as const;

export interface ChampsReference {
  prenom: string;
  nom: string;
  telephone: string;
  courriel: string;
  adresse: string;
  projets: string[];
  autre: string;
  echeance: string;
  notes: string;
}

export interface InfoReference {
  referrerId: string;
  recueAt: string;
  mode: "sur_place" | "lien";
  consentement: "SIGNE" | "EN_ATTENTE";
  signeAt?: string;
  signatureFichier?: string;
  signeIp?: string | null;
  signataire?: string;
  declaration?: string;
}

/** Texte de la déclaration du client (annexe A), au nom du partenaire. */
export function declarationClient(partenaire: string, identite: Identite): string {
  const marque = identite.signature;
  return (
    `J'accepte que ${partenaire} transmette mes coordonnées et la description de mon projet à ${marque} — Rénovation et Terrassement (${identite.raisonSociale || identite.nom}), qui pourra me contacter au sujet de ce projet. ` +
    `J'ai été informé par écrit que ${partenaire} recevra une commission de ${marque} si je signe un contrat de travaux avec elle. ` +
    `Je reste entièrement libre de choisir un autre entrepreneur, et cette commission ne s'ajoute pas à un prix différent de celui offert à un client non référé.`
  );
}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const chiffres = (t: string) => t.replace(/\D/g, "");

export function nettoyerChamps(brut: Record<string, unknown>): ChampsReference {
  const projets = Array.isArray(brut.projets) ? brut.projets.filter((p): p is string => typeof p === "string" && (PROJETS as readonly string[]).includes(p)) : [];
  return {
    prenom: txt(brut.prenom, 80),
    nom: txt(brut.nom, 80),
    telephone: txt(brut.telephone, 40),
    courriel: txt(brut.courriel, 160),
    adresse: txt(brut.adresse, 240),
    projets: Array.from(new Set(projets)),
    autre: txt(brut.autre, 160),
    echeance: txt(brut.echeance, 80),
    notes: txt(brut.notes, 1500),
  };
}

export function validerReference(c: ChampsReference, mode: string, signaturePng: string): string[] {
  const e: string[] = [];
  if (!c.prenom && !c.nom) e.push("Le nom du client est requis.");
  const tel = chiffres(c.telephone);
  const courrielOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.courriel);
  if (c.courriel && !courrielOk) e.push("Le courriel du client n'est pas valide.");
  if (c.telephone && tel.length < 10) e.push("Le téléphone du client n'est pas valide.");
  if (tel.length < 10 && !courrielOk) e.push("Un téléphone ou un courriel du client est requis.");
  if (c.projets.length === 0) e.push("Cochez au moins un type de projet.");
  if (c.projets.includes("Autre") && !c.autre) e.push("Précisez le projet « Autre ».");
  if (mode !== "sur_place" && mode !== "lien") e.push("Choisissez comment le client signe son consentement.");
  if (mode === "lien" && tel.length < 10 && !courrielOk) e.push("Pour envoyer le lien au client, il faut son téléphone ou son courriel.");
  if (mode === "sur_place" && !pngValide(signaturePng)) e.push("Le client doit signer dans le cadre.");
  return e;
}

function pngValide(dataUrl: string): Buffer | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  const octets = m ? Buffer.from(m[1], "base64") : null;
  return octets && octets.length >= 500 && octets.length <= 2_000_000 ? octets : null;
}

async function enregistrerSignature(dataUrl: string): Promise<string> {
  const { nouvelleCle, stockage } = await import("@/lib/storage");
  const fichier = await nouvelleCle(`signature-reference-${randomUUID()}.png`);
  await stockage().put(fichier, pngValide(dataUrl)!, "image/png");
  return fichier;
}

const qc = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" }).format(d);

async function journal(referrerId: string, summary: string) {
  await (await prismaOrg()).db.auditLog
    .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "Formulaire de référence", summary: `Référence — ${summary}`.slice(0, 1000) } })
    .catch(ignorerErreur("partenaires/reference"));
}

export type IssueReference = { ok: true; leadId: string; mode: "sur_place" | "lien"; lienEnvoye: boolean } | { ok: false; erreurs: string[] };

/** Partenaire = entente signée exigée (le but = la signature). */
export async function partenairePourFormulaire(referrerId: string) {
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId } });
  if (!r) return null;
  const entente = await (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId, statut: { in: ["ENVOYEE", "SIGNEE"] } }, orderBy: { createdAt: "desc" }, select: { id: true, statut: true } });
  return { r, entente };
}

export async function soumettreReference(
  referrerId: string,
  m: { champs: Record<string, unknown>; mode: string; signaturePng: string; ip: string | null },
  maintenant = new Date(),
): Promise<IssueReference> {
  const p = await partenairePourFormulaire(referrerId);
  if (!p) return { ok: false, erreurs: ["Lien invalide."] };
  if (p.entente?.statut !== "SIGNEE") return { ok: false, erreurs: ["Votre entente de référencement doit être signée avant de nous référer un client."] };
  const { r } = p;
  const c = nettoyerChamps(m.champs);
  const erreurs = validerReference(c, m.mode, m.signaturePng);
  if (erreurs.length) return { ok: false, erreurs };
  const mode = m.mode as "sur_place" | "lien";

  const qui = `${r.nom}${r.agence ? ` (${r.agence})` : ""}`;
  const titre = `${c.prenom} ${c.nom}`.trim();
  const tel = chiffres(c.telephone).length >= 10 ? (await import("@/lib/sms")).toE164(c.telephone) : null;
  const projet = [...c.projets.filter((x) => x !== "Autre"), ...(c.projets.includes("Autre") ? [c.autre] : [])].join(", ");
  const identite = await expediteur();
  const declaration = declarationClient(r.nom, identite.entreprise);

  const info: InfoReference = { referrerId, recueAt: maintenant.toISOString(), mode, consentement: "EN_ATTENTE", declaration };
  if (mode === "sur_place") {
    info.consentement = "SIGNE";
    info.signeAt = maintenant.toISOString();
    info.signatureFichier = await enregistrerSignature(m.signaturePng);
    info.signeIp = m.ip;
    info.signataire = titre;
  }

  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: titre,
      stage: "NOUVEAU",
      source: "REFERENCE",
      phone: tel,
      city: null,
      description: [
        `Référé par ${qui} (${r.type}) — formulaire en ligne reçu le ${qc(maintenant)}.`,
        `Projet : ${projet}${c.echeance ? ` · échéance : ${c.echeance}` : ""}`,
        c.adresse ? `Adresse des travaux : ${c.adresse}` : null,
        c.notes ? `Notes du partenaire : ${c.notes}` : null,
        info.consentement === "SIGNE" ? `Consentement du client signé sur place le ${qc(maintenant)}.` : "⏳ Consentement du client EN ATTENTE (lien de signature envoyé) : ne pas appeler avant sa signature.",
      ]
        .filter(Boolean)
        .join("\n"),
      engagementStatus: "HANDOFF",
      consentSource: `reference_partenaire:${referrerId}`,
      consentAt: info.consentement === "SIGNE" ? maintenant : null,
      qualificationData: {
        prenom: c.prenom, nom: c.nom, courriel: c.courriel, adresse: c.adresse, type_projet: projet, echeance: c.echeance,
        reference_partenaire: referrerId, reference: info as never,
      } as never,
      contacts: { create: { organizationId: await getOrgId(), nom: titre, telephone: c.telephone || null, email: c.courriel || null, lien: "PRINCIPAL", isPrimary: true, ordre: 0 } },
    },
  });
  await (await prismaOrg()).db.referrer.update({ where: { id: referrerId }, data: { nbReferences: { increment: 1 }, statut: "ACTIF" } }).catch(ignorerErreur("partenaires/reference"));
  // Type de travaux (plan 18, T1.6) : jamais bloquant.
  await classerALArrivee(lead.id);

  let lienEnvoye = false;
  if (mode === "lien") lienEnvoye = await envoyerLienConsentement(lead.id, { prenom: c.prenom, nom: titre, tel, courriel: c.courriel }, r.nom, identite);

  const { texterAdminSeulement } = await import("@/lib/notify-admin");
  const etat = info.consentement === "SIGNE" ? "consentement signé ✍️ → à appeler d'ici 2 jours ouvrables" : lienEnvoye ? "⏳ consentement envoyé au client (attendre sa signature)" : "⚠️ lien de consentement PAS envoyé (vérifier les coordonnées)";
  await texterAdminSeulement(`🌟 CLIENT RÉFÉRÉ par ${qui} (formulaire) : ${titre} — ${[c.telephone, c.courriel].filter(Boolean).join(" · ")} — ${projet}. ${etat}. ${base()}/leads/${lead.id}`);
  await (await prismaOrg()).db.todo
    .create({ data: { organizationId: await getOrgId(), titre: `🌟 Client référé par ${qui} : ${titre}${info.consentement === "SIGNE" ? " — appeler d'ici 2 jours ouvrables" : " — attendre la signature du consentement"}`, description: `${projet}\n${[c.telephone, c.courriel, c.adresse].filter(Boolean).join(" · ")}\n\nEntente : confirmer la réception au partenaire dans les 2 jours ouvrables (courriel automatique envoyé).`, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(maintenant.getTime() + 48 * 3600_000) } })
    .catch(ignorerErreur("partenaires/reference"));

  // Accusé de réception au partenaire (l'entente prévoit une confirmation dans les 2 jours ouvrables).
  if (r.email) {
    const { sendEmail } = await import("@/lib/gmail");
    await sendEmail({
      to: r.email,
      subject: `Référence reçue : ${titre} — ${identite.entreprise.nom}`,
      fromName: nomExpediteur(identite),
      html: courrielPartenaire(
        prenomDe(r.nom),
        [
          `Merci! Nous avons bien reçu votre référence pour ${titre} (${projet}), le ${qc(maintenant)}.`,
          info.consentement === "SIGNE"
            ? "Le consentement du client est signé : nous le contactons dans les 2 jours ouvrables et nous vous tenons au courant."
            : "Nous venons d'envoyer au client un lien pour signer son consentement. Dès qu'il l'aura signé, nous le contactons et nous vous tenons au courant.",
          "Pour nous référer un autre client, utilisez le même lien en tout temps.",
        ],
        lienReferer(referrerId),
        "Référer un autre client",
        identite,
      ),
      envoi: { categorie: "PARTENAIRE", automatique: true, source: "accusé de référence au partenaire" },
    }).catch((e) => journalApp.error("[reference] accusé:", (e as Error).message));
  }
  await (await prismaOrg()).db.referrerMessage
    .create({ data: { organizationId: await getOrgId(), referrerId, canal: "EMAIL", sens: "ENTRANT", sujet: "Formulaire de référence", corps: `Client référé par le formulaire : ${titre} — ${projet}${c.echeance ? ` (${c.echeance})` : ""}. Consentement : ${info.consentement === "SIGNE" ? "signé sur place" : "lien envoyé au client"}.` } })
    .catch(ignorerErreur("partenaires/reference"));
  await journal(referrerId, `${titre} (${projet}) — lead ${lead.id} — consentement ${info.consentement === "SIGNE" ? "signé sur place" : lienEnvoye ? "lien envoyé" : "lien NON envoyé"}`);
  return { ok: true, leadId: lead.id, mode, lienEnvoye };
}

async function envoyerLienConsentement(leadId: string, cl: { prenom: string; nom: string; tel: string | null; courriel: string }, partenaire: string, identite: IdentiteExpediteur): Promise<boolean> {
  const nom = identite.entreprise.nom;
  const lien = lienConsentement(leadId);
  let ok = false;
  if (cl.tel) {
    try {
      const { sendText } = await import("@/lib/sms");
      await sendText(cl.tel, `Bonjour ${cl.prenom || cl.nom}, ${partenaire} vous a référé à ${nom} pour votre projet de rénovation. Pour qu'on vous contacte, confirmez votre accord ici (1 minute) : ${lien}`, { categorie: "CLIENT_RELATION", automatique: true, leadId, source: "consentement du client référé" });
      ok = true;
    } catch (e) {
      journalApp.error("[reference] texto client:", (e as Error).message);
    }
  }
  if (cl.courriel) {
    try {
      const { sendEmail } = await import("@/lib/gmail");
      await sendEmail({
        to: cl.courriel,
        subject: `${partenaire} vous a référé à ${nom}`,
        fromName: nom,
        html: courrielPartenaire(
          cl.prenom || "",
          [
            `${partenaire} nous a transmis votre nom pour votre projet de rénovation.`,
            "Avant de vous contacter, nous avons besoin de votre accord : il suffit de le confirmer en ligne, ça prend une minute.",
          ],
          lien,
          "Confirmer mon accord",
          identite,
        ),
        envoi: { categorie: "CLIENT_RELATION", automatique: true, leadId, source: "consentement du client référé" },
      });
      ok = true;
    } catch (e) {
      journalApp.error("[reference] courriel client:", (e as Error).message);
    }
  }
  return ok;
}

export async function infoConsentement(leadId: string) {
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, qualificationData: true } });
  const q = (lead?.qualificationData ?? {}) as { reference?: InfoReference; type_projet?: string; prenom?: string };
  if (!lead || !q.reference) return null;
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: q.reference.referrerId }, select: { nom: true, agence: true } });
  return { lead, info: q.reference, projet: q.type_projet ?? "", partenaire: r?.nom ?? "votre partenaire", agence: r?.agence ?? null };
}

export type IssueConsentement = { ok: true } | { ok: false; erreurs: string[] };

/** Signature du consentement par le client lui-même (lien texté). */
export async function signerConsentement(leadId: string, m: { nom: string; accepte: boolean; signaturePng: string; ip: string | null }, maintenant = new Date()): Promise<IssueConsentement> {
  const d = await infoConsentement(leadId);
  if (!d) return { ok: false, erreurs: ["Lien invalide."] };
  if (d.info.consentement === "SIGNE") return { ok: false, erreurs: ["Votre accord est déjà confirmé, merci!"] };
  const e: string[] = [];
  const nom = txt(m.nom, 120);
  if (nom.length < 3) e.push("Votre nom complet est requis.");
  if (!m.accepte) e.push("Cochez la case pour confirmer votre accord.");
  if (!pngValide(m.signaturePng)) e.push("Signez dans le cadre avant de confirmer.");
  if (e.length) return { ok: false, erreurs: e };

  const fichier = await enregistrerSignature(m.signaturePng);
  const info: InfoReference = { ...d.info, consentement: "SIGNE", signeAt: maintenant.toISOString(), signatureFichier: fichier, signeIp: m.ip, signataire: nom };
  const q = (d.lead.qualificationData ?? {}) as Record<string, unknown>;
  const lead = await (await prismaOrg()).db.lead.findUniqueOrThrow({ where: { id: leadId }, select: { description: true } });
  await (await prismaOrg()).db.lead.update({
    where: { id: leadId },
    data: {
      qualificationData: { ...q, reference: info } as never,
      consentAt: maintenant,
      description: (lead.description ?? "").replace(/⏳ Consentement du client EN ATTENTE[^\n]*/, `Consentement du client signé en ligne par ${nom} le ${qc(maintenant)}.`),
    },
  });
  const { texterAdminSeulement } = await import("@/lib/notify-admin");
  await texterAdminSeulement(`✍️ ${d.lead.title} (référé par ${d.partenaire}) a signé son consentement : à appeler d'ici 2 jours ouvrables. ${base()}/leads/${leadId}`);
  await journal(d.info.referrerId, `consentement signé par le client ${nom} (lead ${leadId})`);
  return { ok: true };
}
