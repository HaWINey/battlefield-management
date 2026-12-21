/**
 * IA des campagnes courriel (OpenRouter via getAnalystLlm, sorties validées Zod) :
 * - genererCourrielCampagne : rédige sujet/corps + relance à partir de l'objectif;
 * - analyserCampagneIa : croise les stats d'envoi avec les retombées CRM
 *   (soumissions, RDV, activités des destinataires après le lancement), rend un
 *   verdict vs l'objectif, des recommandations, et une relance réajustée si elle
 *   n'est pas encore partie. L'analyse est archivée sur la campagne.
 */

import { z } from "zod";
import { prismaOrg } from "@/lib/organisation/db";
import { getAnalystLlm, extractJson } from "@/lib/llm";
import { getIdentite } from "@/lib/organisation/parametres";
import { consigneTon } from "@/lib/marque/marque";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";

// Exemple : texte d'origine ; autre organisation : sans les métiers ni la région de Exemple.
const contexteCourriel = (identite: IdentiteConsigne) => identite.marque.operatrice
  ? `Tu écris des courriels pour ${identite.nom}, compagnie
d'aménagement paysager, d'excavation et de pavage de la région de Lévis/Québec.
Clientèle résidentielle. Saisonnalité québécoise (pavage et aménagement d'avril à
novembre, planification l'hiver).`
  : `Tu écris des courriels pour ${entrepriseEnMots(identite)}.`;

export const reglesCourriel = (identite: IdentiteConsigne) => `${contexteCourriel(identite)}

Règles STRICTES :
- Français québécois, ton chaleureux et direct, courriel COURT (120 à 180 mots).
- JAMAIS de prix, de montant ni de rabais chiffré dans un courriel.
- Utilise le placeholder {prenom} pour personnaliser (il sera remplacé).
- Signature : « L'équipe ${identite.nom} ». N'ajoute PAS de pied de page de
  désabonnement (il est ajouté automatiquement).
- La relance est encore plus courte (60 à 100 mots), douce, sans culpabiliser.
- UN SEUL appel à l'action par courriel. Si un « but du courriel » est fourni,
  TOUT le courriel converge vers cette action précise (sujet, corps, CTA) —
  sinon, par défaut : répondre au courriel ou demander une soumission gratuite.`;

const courrielSchema = z.object({
  sujet: z.string().min(1),
  corps: z.string().min(1),
  relanceSujet: z.string().min(1),
  relanceCorps: z.string().min(1),
});
export type CourrielCampagneIa = z.infer<typeof courrielSchema>;

export async function genererCourrielCampagne(input: {
  nom: string;
  objectif: string;
  audience: string;
  /** L'action que le lecteur doit poser (end goal) : répondre, prendre RDV, demander une soumission… */
  but?: string;
  consignes?: string;
}): Promise<CourrielCampagneIa> {
  const llm = getAnalystLlm();
  const reponse = await llm.complete({
    system: await (async () => { const id = await getIdentite(); return reglesCourriel(id) + consigneTon(id.marque); })(),
    json: true,
    temperature: 0.7,
    maxTokens: 900,
    messages: [
      {
        role: "user",
        content:
          `Campagne : ${input.nom || "(sans nom)"}\n` +
          `Objectif d'affaires : ${input.objectif || "reprendre contact et générer des soumissions"}\n` +
          `Audience : ${input.audience}\n` +
          (input.but
            ? `BUT DU COURRIEL (l'action que le lecteur doit poser — tout doit y mener) : ${input.but}\n`
            : "") +
          (input.consignes ? `Consignes particulières : ${input.consignes}\n` : "") +
          `\nRéponds UNIQUEMENT en JSON : {"sujet": "...", "corps": "...", "relanceSujet": "...", "relanceCorps": "..."}`,
      },
    ],
  });
  const json = extractJson<unknown>(reponse);
  const parsed = courrielSchema.safeParse(json);
  if (!parsed.success) throw new Error("Réponse IA invalide — réessayez.");
  return parsed.data;
}

const analyseSchema = z.object({
  verdict: z.string().min(1),
  constats: z.array(z.string()).min(1),
  recommandations: z.array(z.string()).min(1),
  relanceSuggestion: z
    .object({ sujet: z.string().min(1), corps: z.string().min(1) })
    .nullable()
    .optional(),
});
export type AnalyseCampagneIa = z.infer<typeof analyseSchema>;

export async function analyserCampagneIa(campagneId: string): Promise<AnalyseCampagneIa> {
  const campagne = await (await prismaOrg()).db.campagne.findUnique({
    where: { id: campagneId },
    include: { destinataires: true },
  });
  if (!campagne || !campagne.lanceeAt) throw new Error("Campagne introuvable ou pas encore lancée.");

  const d = campagne.destinataires;
  const clientIds = d.map((x) => x.clientId).filter((x): x is string => !!x);

  // Retombées CRM chez les destinataires depuis le lancement.
  const [soumissions, rdv, activites] = await Promise.all([
    (await prismaOrg()).db.quote.count({
      where: { clientId: { in: clientIds }, createdAt: { gte: campagne.lanceeAt } },
    }),
    (await prismaOrg()).db.client.count({
      where: { id: { in: clientIds }, rdvAt: { gte: campagne.lanceeAt } },
    }),
    (await prismaOrg()).db.activity.count({
      where: { clientId: { in: clientIds }, createdAt: { gte: campagne.lanceeAt } },
    }),
  ]);

  const relancePartie = d.some((x) => x.relanceEnvoyeAt);
  const donnees = {
    nom: campagne.nom,
    objectif: campagne.objectif ?? "(non précisé)",
    sujet: campagne.sujet,
    corps: campagne.corps,
    lanceeIlYaJours: Math.round((Date.now() - campagne.lanceeAt.getTime()) / 86_400_000),
    stats: {
      destinataires: d.length,
      envoyes: d.filter((x) => x.statut === "ENVOYE").length,
      echecs: d.filter((x) => x.statut === "ECHEC").length,
      exclusOuRepondu: d.filter((x) => x.statut === "EXCLU").length,
      relancesEnvoyees: d.filter((x) => x.relanceEnvoyeAt).length,
    },
    retombeesDepuisLancement: {
      soumissionsCreees: soumissions,
      rdvPris: rdv,
      activitesClients: activites,
    },
    relance: campagne.relanceJours
      ? {
          aJPlus: campagne.relanceJours,
          dejaPartie: relancePartie,
          sujet: campagne.relanceSujet ?? campagne.sujet,
          corps: campagne.relanceCorps ?? campagne.corps,
        }
      : null,
  };

  const llm = getAnalystLlm();
  const reponse = await llm.complete({
    system:
      reglesCourriel(await getIdentite()) +
      `\n\nIci tu es l'ANALYSTE de la campagne. Appuie-toi UNIQUEMENT sur les
chiffres fournis, n'invente rien. Les « exclus » sont surtout des gens qui ont
RÉPONDU (c'est bon signe) ou se sont désabonnés. Rends :
- "verdict" : une phrase — l'objectif est-il en voie d'être atteint?
- "constats" : 2 à 4 puces chiffrées.
- "recommandations" : 2 à 4 actions concrètes pour cette campagne ou la prochaine.
- "relanceSuggestion" : si une relance est prévue et PAS encore partie, propose un
  sujet/corps RÉAJUSTÉS selon la performance; sinon null.`,
    json: true,
    temperature: 0.4,
    maxTokens: 1100,
    messages: [
      {
        role: "user",
        content:
          `Données de la campagne :\n${JSON.stringify(donnees, null, 2)}\n\n` +
          `Réponds UNIQUEMENT en JSON : {"verdict": "...", "constats": ["..."], "recommandations": ["..."], "relanceSuggestion": {"sujet": "...", "corps": "..."} | null}`,
      },
    ],
  });
  const json = extractJson<unknown>(reponse);
  const parsed = analyseSchema.safeParse(json);
  if (!parsed.success) throw new Error("Réponse IA invalide — réessayez.");

  await (await prismaOrg()).db.campagne.update({
    where: { id: campagneId },
    data: { analyseIa: JSON.stringify(parsed.data), analyseIaAt: new Date() },
  });
  return parsed.data;
}
