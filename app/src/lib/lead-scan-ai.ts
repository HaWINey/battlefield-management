/**
 * Extraction IA d'un LEAD depuis une photo (carte, note manuscrite, capture
 * d'écran), un PDF ou un texte collé — pour création + premier texto Jean.
 */

import { extractJson, appelOpenRouterChat, type BlocContenu } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";

export const LEAD_SCAN_SOURCES = [
  "SOUMISSION_RENOVATION", "REFERENCE", "WEB", "EMAIL", "TELEPHONE", "RESEAU_SOCIAL", "PUBLICITE", "AUTRE",
] as const;
export type LeadScanSource = (typeof LEAD_SCAN_SOURCES)[number];

export interface LeadScanData {
  nom: string | null;
  telephone: string | null;
  telephone2: string | null;
  courriel: string | null;
  adresse: string | null;
  ville: string | null;
  codePostal: string | null;
  projet: string | null; // titre court du besoin (sert au 1er texto)
  description: string | null; // TOUT le détail des travaux, fidèle à la source
  budget: string | null; // budget du CLIENT, tel qu'écrit (« 3 000 $ - 5 000 $ »)
  echeancier: string | null; // date / délai voulu
  typePropriete: string | null;
  statutClient: string | null; // propriétaire occupant, locataire, gestionnaire…
  disponibilite: string | null; // meilleur moment pour joindre
  source: LeadScanSource | null;
  plateforme: string | null; // nom précis de la provenance (SoumissionRénovation, Marketplace, référé par X…)
  referenceExterne: string | null; // n° de projet / de demande chez la plateforme
  coutLead: number | null; // prix PAYÉ pour le lead (pas le budget du client)
  autres: { label: string; valeur: string }[]; // toute autre info utile non classée
  confiance: number | null;
}

// Exemple : texte d'origine ; autre organisation : sans les métiers ni la région de Exemple.
const systeme = (identite: Pick<Identite, "nom" | "telephone"> & IdentiteConsigne) => `Tu extrais un CLIENT POTENTIEL (lead) pour ${identite.marque.operatrice ? `${identite.nom} (rénovation
résidentielle : cuisine, salle de bain, sous-sol, etc. + terrassement, pavé,
aménagement paysager, drainage — région de Québec)` : entrepriseEnMots(identite)}. La source peut être : un courriel
d'une plateforme de référencement (ex. SoumissionRénovation, Soumissions Québec,
RenoQuotes, HomeStars), une note manuscrite, une carte d'affaires, une capture
d'écran (Messenger, courriel, Marketplace, Kijiji), un PDF ou du texte collé.

Réponds UNIQUEMENT en JSON valide :
{
  "nom": "<prénom + nom ou null>",
  "telephone": "<téléphone principal ou null>",
  "telephone2": "<2e téléphone ou null>",
  "courriel": "<courriel ou null>",
  "adresse": "<numéro + rue ou null>",
  "ville": "<ville ou quartier ou null>",
  "codePostal": "<code postal ou null>",
  "projet": "<titre court du besoin, max ~8 mots, ex. « rénovation de sous-sol »>",
  "description": "<TOUT le détail des travaux, fidèle à la source, plusieurs lignes permises>",
  "budget": "<budget du client tel qu'écrit ou null>",
  "echeancier": "<date ou délai voulu ou null>",
  "typePropriete": "<ex. bungalow, condo, jumelé… ou null>",
  "statutClient": "<ex. propriétaire occupant, locataire… ou null>",
  "disponibilite": "<meilleur moment pour appeler ou null>",
  "source": "<SOUMISSION_RENOVATION | REFERENCE | WEB | EMAIL | TELEPHONE | RESEAU_SOCIAL | PUBLICITE | AUTRE | null>",
  "plateforme": "<nom précis de la provenance ou null>",
  "referenceExterne": "<n° de projet/demande de la plateforme ou null>",
  "coutLead": <montant payé pour le lead en dollars, ou null>,
  "autres": [ { "label": "<champ>", "valeur": "<valeur>" } ],
  "confiance": <0-100>
}

Règles :
- N'invente RIEN : null (ou [] pour « autres ») quand l'info est absente.
- Téléphone : tel qu'écrit (le système normalisera). Ignore les coordonnées de ${identite.nom}
  elle-même (${identite.telephone ?? "son téléphone"}, etc.) et le nom du destinataire (ex. « Bonjour Tremblay »).
- « description » : garde toutes les précisions (pièces, travaux, matériaux, contraintes),
  sans résumer à l'excès. N'y répète pas budget/échéancier/coordonnées.
- source : SOUMISSION_RENOVATION pour toute plateforme de référencement de soumissions
  (courriel « Voici les informations du client », « ID projet », prix du lead…) ;
  RESEAU_SOCIAL pour Messenger/Instagram/Marketplace/Kijiji ; REFERENCE si quelqu'un l'a
  recommandé ; EMAIL pour un courriel direct du client ; null si inconnu.
- coutLead : seulement le prix facturé à l'entrepreneur pour ce lead (ex. « Prix : 32,05 $ »
  → 32.05). Ne JAMAIS y mettre le budget du client.
- « autres » : toute info utile restante (ex. « Information additionnelle »), sans doublon.`;

type ContentBlock = BlocContenu;

async function call(content: ContentBlock[]): Promise<string> {
  const r = await appelOpenRouterChat({
    outil: "scan-lead",
    model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
    maxTokens: 1500,
    temperature: 0.1,
    timeoutMs: 90000,
    messages: [
      { role: "system", content: systeme(await getIdentite()) },
      { role: "user", content },
    ],
  });
  return r.contenu;
}

export function normalize(parsed: Record<string, unknown>): LeadScanData {
  const s = (v: unknown, max = 150) =>
    typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim().slice(0, max) : null;
  const conf = Number(parsed.confiance);
  const cout = typeof parsed.coutLead === "number" ? parsed.coutLead : Number(String(parsed.coutLead ?? "").replace(/[^\d.,-]/g, "").replace(",", "."));
  const src = typeof parsed.source === "string" ? parsed.source.trim().toUpperCase() : "";
  const autres = Array.isArray(parsed.autres)
    ? parsed.autres
        .map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>) : null))
        .filter((a): a is Record<string, unknown> => !!a)
        .map((a) => ({ label: s(a.label, 60) ?? "", valeur: s(a.valeur, 500) ?? "" }))
        .filter((a) => a.label && a.valeur)
        .slice(0, 15)
    : [];
  return {
    nom: s(parsed.nom, 120),
    telephone: s(parsed.telephone, 30),
    telephone2: s(parsed.telephone2, 30),
    courriel: s(parsed.courriel, 120),
    adresse: s(parsed.adresse, 200),
    ville: s(parsed.ville, 80),
    codePostal: s(parsed.codePostal, 12),
    projet: s(parsed.projet, 120),
    description: s(parsed.description, 4000),
    budget: s(parsed.budget, 80),
    echeancier: s(parsed.echeancier, 120),
    typePropriete: s(parsed.typePropriete, 80),
    statutClient: s(parsed.statutClient, 80),
    disponibilite: s(parsed.disponibilite, 120),
    source: (LEAD_SCAN_SOURCES as readonly string[]).includes(src) ? (src as LeadScanSource) : null,
    plateforme: s(parsed.plateforme, 80),
    referenceExterne: s(parsed.referenceExterne, 60),
    coutLead: isFinite(cout) && cout > 0 && cout < 10000 ? Math.round(cout * 100) / 100 : null,
    autres,
    confiance: isFinite(conf) ? Math.round(conf) : null,
  };
}

export async function extractLeadFromImage(imageBase64: string, mimeType: string): Promise<LeadScanData> {
  const raw = await call([
    { type: "text", text: "Voici l'image contenant les infos du lead. Extrais les données." },
    { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
  ]);
  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed) throw new Error("L'IA n'a pas retourné de JSON valide.");
  return normalize(parsed);
}

export async function extractLeadFromText(text: string): Promise<LeadScanData> {
  const raw = await call([{ type: "text", text: `Voici le texte :\n---\n${text.slice(0, 6000)}\n---` }]);
  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed) throw new Error("L'IA n'a pas retourné de JSON valide.");
  return normalize(parsed);
}
