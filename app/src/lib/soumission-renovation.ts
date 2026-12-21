/**
 * Import automatique des leads ACHETÉS sur SoumissionRénovation (2026-11-06).
 *
 * Le courriel « Information du client que vous avez acheté <ID> » arrive dans
 * la boîte de l'entreprise (expéditeur @soumissionrenovation.ca). Son format est fixe
 * (« Libellé : valeur ») → lecture déterministe, sans IA. Le lead est créé comme
 * par le Scanner (même description / qualificationData), source
 * SOUMISSION_RENOVATION, SANS texto automatique (le lead est payé, on l'appelle).
 * Dédoublonnage : n° de projet (reference_externe ou « #ID » dans la description),
 * puis téléphone, puis courriel.
 */

import { deciderNouvelleDemande } from "@/lib/clients/correspondance";
import { rattacherClientExistant } from "@/lib/clients/retrouver";
import { google, type gmail_v1 } from "googleapis";
import type { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { idReglage, reglagesOrg } from "@/lib/reglages";
import { getAuthedClient } from "@/lib/gmail";
import { toE164 } from "@/lib/sms";
import { composerDescriptionLead, qualificationDepuisScan, type LeadScanDetails } from "@/lib/lead-scan-format";
import { structurerLead } from "@/lib/leads/structurer";
import { enregistrerTouche } from "@/lib/marketing/touches";

const REQUETE = 'from:soumissionrenovation.ca subject:"vous avez acheté" newer_than:14d';
const CLE_TRAITES = "soumission-renovation:traites";

export interface LeadSoumissionRenovation {
  idProjet: string;
  nom: string;
  adresse: string | null;
  ville: string | null;
  codePostal: string | null;
  telephone: string | null;
  telephone2: string | null;
  courriel: string | null;
  projet: string | null;
  details: LeadScanDetails;
}

const decode = (d?: string | null) => (d ? Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "");

function texteDuCourriel(p?: gmail_v1.Schema$MessagePart): string {
  if (!p) return "";
  const parties: gmail_v1.Schema$MessagePart[] = [];
  const parcourir = (x: gmail_v1.Schema$MessagePart) => {
    parties.push(x);
    for (const e of x.parts ?? []) parcourir(e);
  };
  parcourir(p);
  const texte = parties.find((x) => x.mimeType === "text/plain" && x.body?.data);
  if (texte) return decode(texte.body?.data);
  const html = parties.find((x) => x.mimeType === "text/html" && x.body?.data);
  return decode(html?.body?.data)
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"');
}

/** Libellés « simples » : valeur sur la même ligne ou sur la suivante. */
const SIMPLES = [
  "Nom", "Adresse", "Code postal", "Téléphone 1", "Téléphone 2", "Courriel", "Le client est", "Type de propriété",
  "Meilleur moment pour appeler", "Date voulue des travaux", "Budget du client", "Prix", "ID projet",
];
const SECTIONS = ["Travaux à faire", "Information additionnelle"];
const FIN = /^(Créez de meilleures|Essayez gratuitement|Bonne journée|note\s*:|--$)/i;

function libelleDe(ligne: string): { lib: string; reste: string } | null {
  const bas = ligne.toLowerCase();
  for (const lib of [...SIMPLES, ...SECTIONS]) {
    if (!bas.startsWith(lib.toLowerCase())) continue;
    const apres = ligne.slice(lib.length);
    // « Nom : x », « Nom: », « Nom » seul, ou « Téléphone 1 418-… » (sans deux-points).
    if (apres === "" || /^\s*:/.test(apres) || (lib.startsWith("Téléphone") && /^\s/.test(apres))) {
      return { lib, reste: apres.replace(/^\s*:?\s*/, "").trim() };
    }
  }
  return null;
}

/** Lit le corps du courriel « client acheté ». Pur (testable). null si ce n'en est pas un. */
export function lireCourrielAchat(corps: string): LeadSoumissionRenovation | null {
  const lignes = corps
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0\u202f]+/g, " ").trim())
    .filter(Boolean);
  const champs = new Map<string, string>();
  const travaux: string[] = [];
  const infos: string[] = [];
  let attente: string | null = null; // libellé simple dont la valeur est sur la ligne suivante
  let section: string | null = null;
  for (const ligne of lignes) {
    if (FIN.test(ligne)) break;
    const l = libelleDe(ligne);
    if (l) {
      if (SECTIONS.includes(l.lib)) {
        section = l.lib;
        attente = null;
        if (l.reste) (section === "Travaux à faire" ? travaux : infos).push(l.reste);
      } else {
        section = null;
        champs.set(l.lib, l.reste);
        attente = l.reste ? null : l.lib;
      }
      continue;
    }
    if (attente) {
      champs.set(attente, ligne);
      attente = null;
      continue;
    }
    if (section === "Travaux à faire") travaux.push(ligne);
    else if (section === "Information additionnelle") infos.push(ligne);
  }
  const idProjet = (champs.get("ID projet") ?? "").match(/\d{5,}/)?.[0];
  const nom = champs.get("Nom")?.replace(/^(M\.|Mme|Mlle)\s+/i, "").trim();
  if (!idProjet || !nom) return null;

  const v = (k: string) => champs.get(k)?.replace(/\.$/, "").trim() || null;
  let adresse = champs.get("Adresse")?.trim() || null;
  let ville: string | null = null;
  if (adresse?.includes(",")) {
    const i = adresse.lastIndexOf(",");
    ville = adresse.slice(i + 1).trim() || null;
    adresse = adresse.slice(0, i).trim() || null;
  }
  const iPhrase = travaux.findIndex((l) => /le client a un projet/i.test(l));
  const projet =
    iPhrase >= 0
      ? travaux[iPhrase]
          .replace(/^le client a un projet (en|de|d')\s*/i, "")
          .replace(/\s*\.$/, "")
          .trim()
          .replace(/^./, (c) => c.toUpperCase()) || null
      : null;
  const description = travaux.filter((_, i) => i !== iPhrase).join("\n") || null;
  const joints = infos.filter((l) => /^fichier joint/i.test(l)).length;
  const autresInfos = infos.filter((l) => !/^fichier joint/i.test(l)).join(" ");
  const autres = [
    ...(autresInfos ? [{ label: "Information additionnelle", valeur: autresInfos }] : []),
    ...(joints ? [{ label: "Pièces jointes", valeur: `${joints} fichier(s) sur SoumissionRénovation` }] : []),
  ];
  const prix = Number((v("Prix") ?? "").replace(/[^\d,.]/g, "").replace(",", "."));

  return {
    idProjet,
    nom,
    adresse,
    ville,
    codePostal: v("Code postal"),
    telephone: v("Téléphone 1"),
    telephone2: v("Téléphone 2"),
    courriel: v("Courriel")?.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? null,
    projet,
    details: {
      projet,
      description,
      budget: v("Budget du client"),
      echeancier: v("Date voulue des travaux"),
      typePropriete: v("Type de propriété"),
      statutClient: v("Le client est")?.replace(/\.$/, "") ?? null,
      disponibilite: v("Meilleur moment pour appeler"),
      telephone2: v("Téléphone 2"),
      plateforme: "SoumissionRénovation",
      referenceExterne: idProjet,
      coutLead: isFinite(prix) && prix > 0 ? prix : null,
      autres,
    },
  };
}

async function existeDeja(l: LeadSoumissionRenovation, phone: string | null): Promise<string | null> {
  const parRef = await (await prismaOrg()).db.lead.findFirst({
    where: {
      OR: [
        { qualificationData: { path: ["reference_externe"], equals: l.idProjet } },
        { description: { contains: `#${l.idProjet}` } },
        { description: { contains: `réf. ${l.idProjet}` } },
      ],
    },
    select: { title: true },
  });
  if (parRef) return parRef.title;
  // Lead saisi à la main sans coordonnées : même nom, même source.
  const parNom = await (await prismaOrg()).db.lead.findFirst({
    where: { source: "SOUMISSION_RENOVATION", title: { contains: l.nom, mode: "insensitive" } },
    select: { title: true },
  });
  if (parNom) return parNom.title;
  // Même téléphone ou courriel : doublon seulement si un de ces leads est encore OUVERT. Tous fermés (gagné, en chantier,
  // fini, perdu, archivé) = client déjà servi qui revient pour un autre projet → nouveau lead (lot 5a).
  const champs = { id: true, title: true, stage: true, archivedAt: true, createdAt: true } as const;
  if (phone) {
    const memes = await (await prismaOrg()).db.lead.findMany({ where: { phone }, orderBy: { createdAt: "desc" }, take: 20, select: champs });
    const d = deciderNouvelleDemande(memes);
    if (d.action === "existant") return memes.find((x) => x.id === d.leadId)?.title ?? l.nom;
  }
  if (l.courriel) {
    const memes = await (await prismaOrg()).db.lead.findMany({
      where: { contacts: { some: { email: { equals: l.courriel, mode: "insensitive" } } } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: champs,
    });
    const d = deciderNouvelleDemande(memes);
    if (d.action === "existant") return memes.find((x) => x.id === d.leadId)?.title ?? l.nom;
  }
  return null;
}

export async function creerLeadSoumissionRenovation(l: LeadSoumissionRenovation): Promise<{ cree: boolean; titre: string; leadId?: string }> {
  const phone = l.telephone && l.telephone.replace(/\D/g, "").length >= 10 ? toE164(l.telephone) : null;
  const doublon = await existeDeja(l, phone);
  if (doublon) return { cree: false, titre: doublon };
  const lead = await (await prismaOrg()).db.lead.create({
    data: {
      organizationId: await getOrgId(),
      title: l.nom,
      stage: "NOUVEAU",
      source: "SOUMISSION_RENOVATION",
      phone,
      address: l.adresse,
      city: l.ville,
      postalCode: l.codePostal,
      description: composerDescriptionLead(l.details),
      qualificationData: { ...qualificationDepuisScan(l.details), origine: "import_soumission_renovation" } as Prisma.InputJsonValue,
      engagementStatus: "NOUVEAU",
      consentSource: `Lead acheté SoumissionRénovation #${l.idProjet}`,
      consentAt: new Date(),
      contacts: {
        create: { organizationId: await getOrgId(), nom: l.nom, telephone: l.telephone, email: l.courriel, lien: "PRINCIPAL", isPrimary: true, ordre: 0 },
      },
    },
  });
  // Touche d'arrivée (L2A-37) : lead acheté, au mieux.
  await enregistrerTouche({ leadId: lead.id, source: "SOUMISSION_RENOVATION", canal: `achat #${l.idProjet}` });
  // Client déjà servi qui revient : relié à sa fiche client (même téléphone ou courriel), au mieux.
  await rattacherClientExistant(lead.id);
  await structurerLead(lead.id);
  return { cree: true, titre: l.nom, leadId: lead.id };
}

/** Parcourt les courriels d'achat des 14 derniers jours et crée les leads manquants. */
export async function importerAchatsSoumissionRenovation(): Promise<{ vus: number; crees: string[]; doublons: string[]; illisibles: string[] }> {
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });
  const { db, orgId } = await prismaOrg();
  const reglage = await db.appSetting.findUnique({ where: idReglage(orgId, CLE_TRAITES) });
  const traites = new Set<string>(reglage ? (JSON.parse(reglage.value) as string[]) : []);
  const liste = await gmail.users.messages.list({ userId: "me", q: REQUETE, maxResults: 25 });
  const res = { vus: 0, crees: [] as string[], doublons: [] as string[], illisibles: [] as string[] };
  // 1er passage (2026-11-06, demande de l'admin) : on n'importe PAS l'historique,
  // seulement les achats reçus à partir de maintenant.
  if (!reglage) {
    const ids = (liste.data.messages ?? []).map((m) => m.id).filter((x): x is string => Boolean(x));
    await db.appSetting.create({ data: { organizationId: orgId, key: CLE_TRAITES, value: JSON.stringify(ids) } });
    return res;
  }

  for (const { id } of liste.data.messages ?? []) {
    if (!id || traites.has(id)) continue;
    res.vus++;
    const msg = await gmail.users.messages.get({ userId: "me", id, format: "full" });
    const lead = lireCourrielAchat(texteDuCourriel(msg.data.payload ?? undefined));
    if (!lead) {
      res.illisibles.push(id);
    } else {
      const r = await creerLeadSoumissionRenovation(lead);
      (r.cree ? res.crees : res.doublons).push(`${r.titre} (#${lead.idProjet})`);
    }
    traites.add(id);
  }
  if (res.vus) {
    await (await reglagesOrg()).ecrire(CLE_TRAITES, JSON.stringify([...traites].slice(-300)));
  }
  return res;
}
