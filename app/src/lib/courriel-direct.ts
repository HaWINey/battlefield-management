import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { journal } from "@/lib/journal";
import { domainesInternes } from "@/lib/config/domaines-internes";
/**
 * Demandes DIRECTES par courriel (2026-11-06) : quelqu'un écrit à
 * la boîte de l'entreprise pour un projet, sans passer par une plateforme.
 *
 * Toutes les 5 min (cron hôte → /api/worker/courriel-direct) :
 *  1. Gmail : courriels reçus (boîte de réception, 3 derniers jours), onglet Principal.
 *  2. Filtre sans IA : envois automatiques (List-Unsubscribe, noreply…),
 *     domaines connus (plateformes, fournisseurs de services), nos propres
 *     adresses, expéditeurs déjà connus (contact lead/client, entreprise
 *     partenaire, utilisateur, sous-traitant).
 *  3. L'IA juge s'il s'agit d'un client potentiel qui demande des travaux.
 *  4. Oui → lead NOUVEAU source EMAIL (AUCUNE réponse automatique, choix de
 *     L'admin) + courriel journalisé + tâche + texto d'alerte à l'admin.
 * Rien n'est marqué lu. Messages déjà examinés : AppSetting « courriel-direct:vus ».
 * 1er passage : l'historique est seulement marqué comme vu (aucun lead créé).
 */

import { rattacherClientExistant } from "@/lib/clients/retrouver";
import { google, type gmail_v1 } from "googleapis";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { getAuthedClient } from "@/lib/gmail";
import { getAnalystLlm, extractJson } from "@/lib/llm";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";
import { toE164 } from "@/lib/sms";
import { texterAdmin } from "@/lib/notify-admin";
import { structurerLead } from "@/lib/leads/structurer";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";

const REQUETE = "in:inbox newer_than:3d -from:me -category:promotions -category:social -category:updates -category:forums";
const CLE_VUS = "courriel-direct:vus";

/**
 * Domaines jamais considérés comme des clients (plateformes déjà traitées, services) — filtre technique de la
 * boîte d'envoi (GMAIL_FROM) : nos propres domaines (DOMAINES_INTERNES, lib/config/domaines-internes.ts) en tête.
 */
const DOMAINES_EXCLUS = [
  ...domainesInternes(), "soumissionrenovation.ca", "google.com", "facebook.com",
  "facebookmail.com", "meta.com", "instagram.com", "linkedin.com", "tiktok.com", "twilio.com", "stripe.com",
  "paypal.com", "intuit.com", "quickbooks.com", "apple.com", "microsoft.com", "amazon.com", "amazon.ca",
  "cloudflare.com", "github.com", "anthropic.com", "openrouter.ai", "hostinger.com", "godaddy.com",
  "desjardins.com", "rbc.com", "bnc.ca", "revenuquebec.ca", "canada.ca", "rbq.gouv.qc.ca", "postiz.com",
  "homestars.com", "soumissionsquebec.com", "renoquotes.com", "elper.ca", "jobber.com",
];
const EXPEDITEURS_AUTO = /(no-?reply|ne-?pas-?repondre|donotreply|mailer-daemon|postmaster|notifications?|newsletter|info-?lettre|marketing|bounce|alerts?)@/i;

export interface DemandeDetectee {
  demande: boolean;
  confiance: number;
  nom: string | null;
  telephone: string | null;
  ville: string | null;
  projet: string | null;
  resume: string | null;
}

const decode = (d?: string | null) => (d ? Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "");

function texte(p?: gmail_v1.Schema$MessagePart): string {
  if (!p) return "";
  const parties: gmail_v1.Schema$MessagePart[] = [];
  const parcourir = (x: gmail_v1.Schema$MessagePart) => {
    parties.push(x);
    for (const e of x.parts ?? []) parcourir(e);
  };
  parcourir(p);
  const brut = parties.find((x) => x.mimeType === "text/plain" && x.body?.data);
  const t = brut
    ? decode(brut.body?.data)
    : decode(parties.find((x) => x.mimeType === "text/html" && x.body?.data)?.body?.data)
        .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<(br|\/p|\/div|\/tr|\/li)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&");
  // Retire l'historique cité (« Le … a écrit : », lignes « > »).
  return t
    .split(/\n(?:Le .{5,120} a écrit\s*:|On .{5,120} wrote:|-----Original Message-----|De\s*:.*\n.*Envoyé\s*:)/)[0]
    .split("\n")
    .filter((l) => !l.startsWith(">"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const systeme = (identite: Pick<Identite, "nom">) => `Tu tries les courriels reçus par ${identite.nom} (rénovation résidentielle :
cuisine, salle de bain, sous-sol… + terrassement, pavé uni, aménagement paysager, drainage —
région de Québec). Dis si le courriel est une DEMANDE D'UN CLIENT POTENTIEL : un particulier ou
une entreprise qui veut faire faire des travaux, demande une soumission, un prix, une visite ou
de l'information sur un projet. NE SONT PAS des demandes : sollicitations commerciales, fournisseurs,
vendeurs de services (SEO, pub, prêts), candidatures d'emploi, sous-traitants qui offrent leurs
services, factures, reçus, notifications, infolettres, pourriels, courriels personnels.
Réponds UNIQUEMENT en JSON :
{"demande": true|false, "confiance": 0-100, "nom": "<nom du client ou null>",
 "telephone": "<téléphone écrit dans le courriel ou null>", "ville": "<ville/quartier ou null>",
 "projet": "<titre court du besoin, ~6 mots, ou null>", "resume": "<1-2 phrases : ce que le client veut>"}`;

export async function juger(de: string, sujet: string, corps: string): Promise<DemandeDetectee> {
  const brut = await getAnalystLlm().complete({
    system: avecConsigneNonFiable(systeme(await getIdentite())),
    messages: [{ role: "user", content: enveloppeNonFiable("courriel_entrant", `De : ${de}\nSujet : ${sujet}\n---\n${corps.slice(0, 4000)}`, 5000) }],
    json: true,
    temperature: 0,
    maxTokens: 400,
  });
  const j = extractJson<Partial<DemandeDetectee>>(brut);
  if (!j) throw new Error("IA : JSON invalide");
  const s = (v: unknown) => (typeof v === "string" && v.trim() && v.trim() !== "null" ? v.trim() : null);
  return {
    demande: j.demande === true,
    confiance: Number(j.confiance) || 0,
    nom: s(j.nom),
    telephone: s(j.telephone),
    ville: s(j.ville),
    projet: s(j.projet),
    resume: s(j.resume),
  };
}

async function expediteurConnu(courriel: string): Promise<boolean> {
  const eq = { equals: courriel, mode: "insensitive" as const };
  const [contact, entreprise, user, st] = await Promise.all([
    (await prismaOrg()).db.contact.findFirst({ where: { email: eq }, select: { id: true } }),
    (await prismaOrg()).db.leadEntreprise.findFirst({ where: { email: eq }, select: { id: true } }),
    prisma.user.findFirst({ where: { email: eq }, select: { id: true } }),
    (await prismaOrg()).db.sousTraitant.findFirst({ where: { email: eq }, select: { id: true } }).catch(() => null),
  ]);
  return Boolean(contact || entreprise || user || st);
}

export async function verifierCourrielsDirects(): Promise<{ examines: number; leads: string[]; ignores: number; erreurs: number }> {
  const gmail = google.gmail({ version: "v1", auth: await getAuthedClient() });
  const reglages = await reglagesOrg();
  const reglage = await reglages.lire(CLE_VUS);
  const vus = new Set<string>(reglage !== null ? (JSON.parse(reglage) as string[]) : []);
  const liste = await gmail.users.messages.list({ userId: "me", q: REQUETE, maxResults: 40 });
  const ids = (liste.data.messages ?? []).map((m) => m.id).filter((x): x is string => Boolean(x));
  const res = { examines: 0, leads: [] as string[], ignores: 0, erreurs: 0 };

  const sauver = () => reglages.ecrire(CLE_VUS, JSON.stringify([...vus].slice(-500)));

  if (reglage === null) {
    ids.forEach((id) => vus.add(id));
    await sauver();
    return res;
  }

  for (const id of ids) {
    if (vus.has(id)) continue;
    res.examines++;
    try {
      const msg = await gmail.users.messages.get({ userId: "me", id, format: "full" });
      const h = (n: string) => msg.data.payload?.headers?.find((x) => x.name?.toLowerCase() === n.toLowerCase())?.value ?? "";
      const de = h("From");
      const courriel = (de.match(/<([^>]+)>/)?.[1] ?? de.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? "").toLowerCase();
      const domaine = courriel.split("@")[1] ?? "";
      const auto =
        !courriel ||
        EXPEDITEURS_AUTO.test(courriel) ||
        DOMAINES_EXCLUS.some((d) => domaine === d || domaine.endsWith(`.${d}`)) ||
        Boolean(h("List-Unsubscribe") || h("List-Id")) ||
        /bulk|list|junk/i.test(h("Precedence")) ||
        /auto-(generated|replied)/i.test(h("Auto-Submitted"));
      if (auto || (await expediteurConnu(courriel))) {
        res.ignores++;
        vus.add(id);
        continue;
      }
      const sujet = h("Subject");
      const corps = texte(msg.data.payload ?? undefined);
      const j = await juger(de, sujet, corps);
      if (!j.demande || j.confiance < 60) {
        res.ignores++;
        vus.add(id);
        continue;
      }
      const nomEntete = de.replace(/<[^>]+>/, "").replace(/"/g, "").trim();
      const nom = j.nom || (nomEntete && !nomEntete.includes("@") ? nomEntete : courriel);
      const phone = j.telephone && j.telephone.replace(/\D/g, "").length >= 10 ? toE164(j.telephone) : null;
      const lead = await (await prismaOrg()).db.lead.create({
        data: {
          organizationId: await getOrgId(),
          title: nom,
          stage: "NOUVEAU",
          source: "EMAIL",
          phone,
          city: j.ville,
          description: [j.projet, j.resume, "", `Courriel direct reçu le ${new Date(Number(msg.data.internalDate)).toLocaleDateString("fr-CA")} — sujet : ${sujet}`]
            .filter((x) => x !== null)
            .join("\n")
            .trim(),
          engagementStatus: "NOUVEAU",
          consentSource: "Courriel direct (client a écrit en premier)",
          consentAt: new Date(),
          qualificationData: {
            origine: "courriel_direct",
            type_projet: j.projet,
            details: j.resume,
            source_email: courriel,
            email_subject: sujet,
            gmail_id: id,
            confiance_ia: j.confiance,
          } as Prisma.InputJsonValue,
          contacts: {
            create: { organizationId: await getOrgId(), nom, email: courriel, telephone: j.telephone, lien: "PRINCIPAL", isPrimary: true, ordre: 0 },
          },
        },
      });
      await (await prismaOrg()).db.leadMessage.create({
        data: { organizationId: await getOrgId(), leadId: lead.id, channel: "EMAIL", direction: "INBOUND", body: `[${sujet}]\n${corps}`.slice(0, 8000), aiGenerated: false },
      });
      // Client déjà servi (fiche client au même téléphone ou courriel) : demande reliée à sa fiche, au mieux.
      await rattacherClientExistant(lead.id);
      await structurerLead(lead.id);
      await creerTacheSuiviLead({
          organizationId: await getOrgId(),
          titre: `✉️ Demande par courriel — ${nom}`,
          description: `${j.resume ?? sujet} — lead créé automatiquement, AUCUNE réponse envoyée : à toi de répondre.`,
          priorite: "HAUTE",
          statut: "A_FAIRE",
          echeance: new Date(Date.now() + 24 * 3600_000),
          leadId: lead.id,
      });
      await texterAdmin(`Nouvelle demande par courriel : ${nom}${j.projet ? ` — ${j.projet}` : ""}. Lead créé, pas de réponse auto envoyée.`);
      res.leads.push(nom);
      vus.add(id);
    } catch (e) {
      // Pas marqué « vu » : on réessaie au prochain passage.
      res.erreurs++;
      journal.error("[courriel-direct]", id, (e as Error).message);
    }
  }
  await sauver();
  return res;
}
