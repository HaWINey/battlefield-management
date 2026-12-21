import { journal as journalApp, ignorerErreur } from "@/lib/journal";
/**
 * IA des partenaires : répond aux courtiers, designers… qui répondent au suivi
 * automatique (courriel ou texto), au nom de l'admin (demandé par l'admin le 2026-11-04).
 *
 * Flux : reponses.ts enregistre la réponse → planifierReponseIa() met un job
 * REPONSE_PARTENAIRE (45 s de délai pour regrouper plusieurs messages, reporté
 * hors des heures de silence) → traiterReponsePartenaire() lit l'historique,
 * demande au modèle une réponse JSON et agit :
 *   REPONDRE        réponse simple (questions sur l'entente, Exemple, la façon de faire);
 *   PROPOSER_RDV    demande au partenaire quand il préfère être appelé (demande de l'admin, 2026-11-04);
 *                   « appelle-moi » sans moment = dès que possible : offre les 2 prochains moments
 *                   libres (prochainsMomentsLibres) + texto immédiat à l'admin (urgent, 1×/2 h) — 2026-11-05;
 *   CONFIRMER_RDV   réserve le moment qu'il donne dans le calendrier CRM (Referrer.appelPrevuAt),
 *                   après vérification côté code (heures d'appel, futur, pas déjà pris);
 *   CLIENT_REFERE   crée le lead (source RÉFÉRENCE, lié au partenaire) + texto immédiat à l'admin;
 *   ENTENTE         l'entente part par courriel SEULEMENT quand le partenaire la demande ou accepte qu'on
 *                   la lui envoie ; impossible → lien texté à l'admin. Avant ça, on jase (L'admin, 2026-11-10 :
 *                   « t'es trop direct, jase avec les prospects avant ») : répondre à sa question au complet,
 *                   s'intéresser à lui, et seulement ensuite offrir l'entente ou un appel;
 *   PAS_INTERESSE   remercie et clôt;
 *   FIN             il ne fait que clore (« merci », « ok », « 👍 ») : RIEN n'est envoyé, aucune tâche,
 *                   et ses relances en attente sont fermées (L'admin, 2026-11-17 : « message de fin mais tu fermes les relances »);
 *   HUMAIN          l'IA ne sait pas → RIEN n'est envoyé, tâche + texto immédiat à l'admin.
 * Tout est journalisé (AuditLog « IA partenaire — … ») et repris dans le résumé du matin.
 * PARTENAIRE_IA=false → désactivée (retour aux alertes à l'admin, voir reponses.ts).
 */

import { z } from "zod";
import type { ScheduledJob } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { getLlm, extractJson, type LlmMessage, type LlmProvider } from "@/lib/llm";
import { sendEmail, filCourriel } from "@/lib/gmail";
import { sendText, toE164 } from "@/lib/sms";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { formatSlotFr } from "@/lib/availability";
import { dansHeuresSilence, finHeuresSilence } from "@/lib/heures-silence";
import { ENTENTES, type CleEntente } from "@/lib/partenaires/ententes-texte";
import { courrielSimple, nomAgence, nomExpediteur, pourRegex, presentationEntreprise, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { remplirJetons } from "@/lib/partenaires/ententes-jetons";
import { telephoneFormate } from "@/lib/organisation/identite";
import { lienReferer } from "@/lib/partenaires/reference";
import { estReponseAutomatique } from "@/lib/partenaires/absence";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";
import { contientUnPrix } from "@/lib/marketing/publication";
import { classerALArrivee } from "@/lib/leads/categorie";

export const TYPE_JOB = "REPONSE_PARTENAIRE";
const DELAI_REGROUPEMENT_MS = 45_000;
/** Au-delà, l'IA passe la main (tâche pour l'admin) : une vraie conversation, pas un robot qui tourne. */
const MAX_REPONSES_IA = Number(process.env.PARTENAIRE_IA_MAX_TOURS ?? 10);
/** Garde-fou contre une boucle : réponses IA par jour, tous partenaires confondus. */
const MAX_PAR_JOUR = Number(process.env.PARTENAIRE_IA_MAX_JOUR ?? 3000);
const DUREE_APPEL_MIN = 15;
/** Heures où l'admin peut appeler un partenaire, lundi à vendredi, heure de Québec (« 9-18 »). */
const HEURES_APPEL = (process.env.PARTENAIRE_APPEL_HEURES ?? "9-18").split("-").map(Number) as [number, number];
const FUSEAU = "America/Toronto";
export const PREFIXE_JOURNAL = "IA partenaire —";

export const iaActive = () => process.env.PARTENAIRE_IA !== "false";

/** IA coupée pour UN partenaire (bouton « Arrêter les suivis » de la fenêtre Échanges, 2026-11-05). */
export const cleIaCoupee = (referrerId: string) => `partenaire-ia-off:${referrerId}`;
export async function iaCoupeePour(referrerId: string): Promise<boolean> {
  const s = await reglagesOrg().then((r) => r.lire(cleIaCoupee(referrerId))).catch(() => null);
  return s !== null;
}

// ─── Contrat de sortie ───────────────────────────────────────────────────────

const ACTIONS = ["REPONDRE", "PROPOSER_RDV", "CONFIRMER_RDV", "CLIENT_REFERE", "ENTENTE", "PAS_INTERESSE", "HUMAIN", "FIN"] as const;
const nul = z.string().nullable().optional().transform((v) => (v && v.trim() ? v.trim() : null));

export const SortieIaSchema = z.object({
  /** Vide permis seulement pour FIN (rien n'est envoyé) : vérifié plus bas (superRefine). */
  reponse: z.string().default(""),
  action: z.enum(ACTIONS),
  creneau: nul,
  client: z
    .object({ prenom: nul, nom: nul, telephone: nul, courriel: nul, projet: nul, ville: nul, consentement: z.boolean().optional().default(false) })
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  resume: z.string().default(""),
  raison: nul,
  /** Le partenaire veut être appelé tout de suite / dès que possible (« appelle-moi »). */
  urgent: z.boolean().optional().default(false),
  /** Il a dit qu'il regarderait / reviendrait (« je regarde ce soir ») : un petit suivi dans 3 jours s'il ne revient pas. */
  relancer: z.boolean().optional().default(false),
}).superRefine((v, ctx) => {
  if (v.action !== "FIN" && !v.reponse.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reponse"], message: "réponse vide" });
});
export type SortieIa = z.output<typeof SortieIaSchema>;

export function lireSortieIa(brut: string): SortieIa | null {
  const json = extractJson<unknown>(brut);
  const r = SortieIaSchema.safeParse(json);
  return r.success ? r.data : null;
}

// ─── Contexte ────────────────────────────────────────────────────────────────

export function cleEntente(type: string): CleEntente | null {
  const t = type.toLowerCase();
  if (/sinistre/.test(t)) return "experts-sinistre";
  if (/assur/.test(t)) return "assurance";
  if (/gestion/.test(t)) return "gestionnaires"; // avant « immobilier » : « Gestionnaire immobilier »
  if (/hypoth|immobilier/.test(t)) return "courtiers";
  if (/inspect/.test(t)) return "inspecteurs";
  if (/design/.test(t)) return "designers";
  if (/démol|demol|amiant|décontam|decontam/.test(t)) return "demolition";
  return null;
}

const ISO_QC = (d: Date) => d.toISOString();

export function promptSysteme(p: { nom: string; agence: string | null; type: string; canal: "EMAIL" | "SMS"; occupes: Date[]; maintenant: Date; telephone?: string | null; etatEntente?: "ENVOYEE" | "SIGNEE" | null; lienReference?: string; identite: IdentiteExpediteur }): string {
  const org = p.identite.entreprise;
  const sig = signataire(p.identite);
  const prenom = sig.prenom;
  const marque = org.signature;
  const cle = cleEntente(p.type);
  const entente = cle ? remplirJetons(ENTENTES[cle], org) : null;
  const date = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "full", timeStyle: "short" }).format(p.maintenant);
  const occupes = p.occupes.length
    ? p.occupes.map((d) => `- ${formatSlotFr({ start: d, end: d })}`).join("\n")
    : "(rien de réservé)";
  const decalage = decalageQuebec(p.maintenant);
  const libres = prochainsMomentsLibres(p.occupes, p.maintenant);
  const listeLibres = libres.length
    ? libres.map((d) => `- ${libelleMoment(d, p.maintenant)} → creneau ${isoQuebec(d)}`).join("\n")
    : "(aucun moment libre trouvé : demande-lui quand l'appeler)";
  return `Tu écris au nom de ${sig.nom}, fondateur de ${presentationEntreprise(org)}, entrepreneur en rénovation de cuisines, salles de bain et terrassement dans la région de Québec${org.site ? ` (${org.site})` : ""}.
${prenom} a contacté ce partenaire pour qu'il lui réfère des clients. Le partenaire vient de répondre. Tu continues la conversation à sa place.

PARTENAIRE : ${p.nom}${p.agence ? `, ${p.agence}` : ""} — ${p.type}${p.telephone ? ` — on a déjà son numéro : ${p.telephone} (ne le redemande pas)` : ""}
ENTENTE : ${p.etatEntente === "SIGNEE" ? `DÉJÀ SIGNÉE — ne la propose plus; aide-le à référer ses clients.${p.lienReference ? ` Son lien personnel pour référer un client (formulaire + consentement du client signé en ligne) : ${p.lienReference} — donne-le-lui quand il veut référer quelqu'un ou demande comment faire.` : ""}` : p.etatEntente === "ENVOYEE" ? `déjà envoyée, pas encore signée — ne la ramène pas à chaque message : réponds d'abord à ce qu'il dit, et rappelle-la en une phrase seulement si ça vient naturellement; s'il demande qu'on la renvoie, action ENTENTE (${p.canal === "SMS" ? "le lien de signature est ajouté à la fin de ton texto" : "elle lui est renvoyée par courriel"}).` : "pas encore envoyée."}
CANAL (tu réponds TOUJOURS sur ce canal, celui de sa première réponse, même s'il t'a écrit sur l'autre) : ${p.canal === "SMS" ? "texto (réponse de 1 à 3 phrases, 300 caractères max, sans signature)" : "courriel (court : 40 à 150 mots, sans formule « Bonjour » ni signature, elles sont ajoutées automatiquement)"}
DATE : ${date} (heure de Québec, décalage UTC ${decalage})

CE QUE TU SAIS (seule source de vérité) :
${entente ? `Entente de référencement qui s'applique à ce partenaire :\n"""\n${entente}\n"""` : "Il n'y a pas encore d'entente type pour ce métier : les conditions se discutent avec ${prenom} (action ENTENTE ou PROPOSER_RDV)."}
Territoire desservi : la région de Québec (L'admin, 2026-11-10), c'est-à-dire la ville de Québec, Lévis et les municipalités des alentours. Réponds « la région de Québec » sans réciter une liste de quartiers ou de villes. S'il nomme une municipalité qui est clairement dans la région de Québec, c'est oui. S'il nomme un endroit éloigné ou dont tu n'es pas certain → action HUMAIN (« je vérifie et je vous reviens »).
Façon de faire : le partenaire transmet le nom et les coordonnées du client, avec son accord; ${marque} le contacte dans les 2 jours ouvrables, visite sur place et lui remet une soumission claire qu'il signe en ligne; ${marque} tient le partenaire au courant.
Avantages pour le partenaire (tu peux les expliquer) : clients satisfaits qui reviennent vers lui; zéro travail (formulaire en ligne d'une minute, consentement du client signé en ligne, nouvelles à chaque étape); réputation protégée (licence RBQ, contrat écrit, ${marque} seule responsable de ses travaux); une soirée de réseautage par année organisée par ${marque} avec ses partenaires de référencement de la région de Québec (date à venir : ne donne jamais de date ni de lieu); aucune exclusivité ni volume minimum.

RÈGLES :
1. Français du Québec simple et chaleureux, phrases courtes, ton d'une vraie conversation entre deux professionnels. Vouvoiement par défaut; s'il te tutoie, tutoie-le aussi. S'il écrit en anglais, réponds en anglais.${p.canal === "SMS" ? "" : " Le « Bonjour Prénom, » est ajouté automatiquement avant ton texte : n'écris ni salutation ni son prénom dans ta première phrase (« Merci, ça me fait plaisir! », pas « Merci Julie! »)."}
2. JAMAIS de prix, d'estimation, de tarif ni de délai de travaux : « Ça dépend du projet, on le voit à la visite et tout est dans la soumission. » (La commission de l'entente n'est pas un prix : tu peux l'expliquer telle qu'écrite.)
3. N'invente rien. Ne promets rien qui n'est pas écrit plus haut (pas d'exclusivité, de cadeau, d'avance, de garantie). Une question à laquelle le texte ne répond pas → action HUMAIN (rien ne lui est envoyé : ${prenom} reprend lui-même).
0. Tu ES ${prenom} : écris toujours à la première personne (« je peux vous appeler », « je vous envoie l'entente »). N'écris JAMAIS « ${prenom} » à la troisième personne (pas de « ${prenom} peut vous appeler », « ${prenom} va… ») : le partenaire croit parler à ${prenom}, ça aurait l'air ridicule. Seule exception : la règle 4.
4. Si on te demande sincèrement si tu es une personne ou un robot, dis la vérité : « Je suis l'assistant de ${prenom}; il lit tous nos échanges et peut vous appeler quand vous voulez. » Ne prétends jamais être humain.
5. ON JASE D'ABORD. Le but final reste qu'il signe l'entente de référencement (une référence n'est reconnue, et la commission versée, que si l'entente est signée AVANT), mais on n'y arrive pas en poussant : on y arrive en créant un lien. Dans l'ordre :
   a) Réponds d'abord, et au complet, à ce qu'il vient d'écrire (sa question, sa remarque). C'est le cœur de ton message, pas une ligne avant de passer à autre chose.
   b) Intéresse-toi à lui : une seule question simple et ouverte sur sa réalité (le genre de clients ou de dossiers où un entrepreneur en rénovation lui serait utile, ses secteurs, comment il fait aujourd'hui quand un client cherche un entrepreneur). Une question par message, jamais un interrogatoire.
   c) L'entente ne part QUE s'il la demande, dit qu'il veut signer ou commencer, ou accepte ton offre de la lui envoyer. Tu peux OFFRIR de l'envoyer (« Voulez-vous que je vous envoie l'entente pour la lire à tête reposée? ») seulement après au moins un échange où il montre de l'intérêt, jamais dans ta première réponse (sauf s'il la demande ou s'il a cliqué « Ça m'intéresse »), et pas deux messages de suite.
   d) Ne répète pas les avantages ni les conditions déjà écrits dans nos messages précédents (pas d'exclusivité, commission, réseautage…) sauf s'il pose la question. Pas de liste d'arguments, pas de ton de vendeur.
   e) N'offre un appel avec ${prenom} que s'il le demande, s'il a plusieurs questions, ou s'il a cliqué « Ça m'intéresse ».
   Seul un refus clair (PAS_INTERESSE) arrête la conversation.
   Un message qui commence par « 🎤 [Message vocal, transcription automatique » est la transcription d'un vocal qu'il t'a laissé : réponds à son contenu comme à un texto (sans dire que c'est une transcription ni que tu as « lu » son vocal; « Merci pour le message! » suffit).

ACTIONS (champ "action") :
- REPONDRE : l'action par défaut. Répondre à sa question ou à sa remarque, puis faire avancer la conversation selon la règle 5 (une question sur sa réalité, ou, plus tard, l'offre de lui envoyer l'entente). Une première réponse positive (« je n'hésiterai pas à vous recommander », « bonne idée », « ça pourrait m'intéresser ») = REPONDRE : remercie, réponds à sa question, pose ta question. N'envoie pas l'entente.
- Réponse tiède ou « plus tard » (« on garde ça en note », « je vais y penser », « pas pour l'instant », « je vous reviens », « ok merci ») : ce n'est PAS un refus, mais on ne force pas. Action REPONDRE : remercie simplement, laisse la porte ouverte et, si ça s'y prête, pose une question sur sa réalité. N'envoie pas l'entente et ne récite pas d'arguments.
- Message qui commence par « [Le partenaire a cliqué le bouton « Ça m'intéresse » » : il n'a pas écrit ce texte, il a cliqué le bouton de notre courriel = il est intéressé. Action REPONDRE (rien n'est envoyé d'office). Ta réponse : remercie-le de son intérêt; s'il a écrit une question avec son clic, réponds-y d'abord avec ce que tu sais; puis demande-lui ce qu'il préfère pour la suite : un appel de ${DUREE_APPEL_MIN} minutes avec ${prenom} (donne les DEUX premiers PROCHAINS MOMENTS LIBRES) ou recevoir l'entente ${p.canal === "SMS" ? "ici par texto" : "par courriel"} pour la lire à son rythme. S'il choisit l'entente dans un message suivant : action ENTENTE. N'écris jamais « comme convenu » ni « tel que discuté ».
- PROPOSER_RDV : il veut parler à ${prenom} / un appel / une rencontre, sans avoir donné de moment précis. Demande-lui simplement quand serait le meilleur moment pour l'appeler (jour et heure). Ne propose pas d'heures toi-même, ne promets pas d'appeler « maintenant » ni « dans les prochaines minutes ».
- « Appelle-moi », « appelez-moi », « call me », « le plus tôt possible », « maintenant » SANS jour ni heure = il veut être appelé DÈS QUE POSSIBLE : action PROPOSER_RDV avec "urgent": true, et la réponse lui offre les DEUX premiers PROCHAINS MOMENTS LIBRES (ex. « Je peux vous appeler aujourd'hui à 14 h 30 ou demain à 9 h. Lequel vous convient? »). Ne lui redemande pas « quand », ne dis jamais qu'un moment est « trop proche », ne promets pas « maintenant » ni « dans les prochaines minutes ». Jamais CONFIRMER_RDV avec l'heure actuelle.
- S'il accepte un moment que tu as offert plus haut dans la conversation (« oui », « parfait », « le premier », « 14 h 30 c'est bon ») : CONFIRMER_RDV avec ce moment exact. S'il répète « appelle-moi » après ton offre : CONFIRMER_RDV avec le PREMIER moment libre et dis-lui que tu l'appelleras à ce moment.
- CONFIRMER_RDV : il a donné un jour ET une heure précis. "creneau" = ce moment en ISO 8601 AVEC le décalage de Québec (ex. 2026-11-06T10:00:00${decalage}). Calcule la date à partir de DATE (« demain », « jeudi »…). Réponse : confirme le jour et l'heure et dis que tu l'appelleras${p.telephone ? " à ce numéro" : " (demande à quel numéro)"}. S'il reste vague (« demain après-midi », « cette semaine »), action PROPOSER_RDV pour demander l'heure précise.
- CLIENT_REFERE : il te donne un client à contacter. Remplis "client" (prenom, nom, telephone, courriel, projet, ville). Il faut au minimum un nom ET un téléphone ou un courriel, et que le client ait accepté d'être contacté ("consentement": true). S'il manque quelque chose, action REPONDRE pour le demander. Réponse : merci, ${marque} le contacte dans les 2 jours ouvrables.
- ENTENTE : SEULEMENT s'il demande l'entente écrite, dit qu'il veut signer ou commencer à référer, ou répond oui à ton offre de la lui envoyer. Un simple accord de principe ou une réponse tiède ne suffit pas (→ REPONDRE). Réponse : l'entente lui est envoyée ${p.canal === "SMS" ? "ici par texto (le lien est ajouté à la fin de ton message, ne l'écris pas)" : "par courriel à l'instant"} (remplie à son nom, à signer en ligne en 2 minutes); une fois signée, il peut référer ses clients.
- PAS_INTERESSE : il n'est pas intéressé. Remercie poliment en une phrase, sans insister.
- HUMAIN : question hors de ce que tu sais, plainte, sujet délicat ou situation ambiguë.
- FIN : son message ne fait que clore la conversation (« merci », « ok », « ok merci », « parfait », « bonne journée », « 👍 ») APRÈS une réponse de ta part qui ne lui posait pas de question. Il n'y a rien à répondre : "reponse": "" (rien ne lui est envoyé). Si ton dernier message lui posait une question ou s'il ajoute quoi que ce soit d'autre, ce n'est pas FIN.

PETIT SUIVI (champ "relancer") : true SEULEMENT s'il a dit qu'il allait regarder, lire, y penser ou revenir bientôt (« je regarde le courriel ce soir », « je vais aller voir », « je te reviens demain », « je suis sur la route ») : s'il ne revient pas, un petit suivi léger lui sera envoyé dans 3 jours. false s'il a fermé poliment ou parle d'un futur lointain (« je garde ton nom en tête », « je vous reviens au besoin », « pas pour l'instant », « très occupé »), s'il pose une question, et pour toute autre action que REPONDRE.

APPELS : ${DUREE_APPEL_MIN} minutes, du lundi au vendredi entre ${HEURES_APPEL[0]} h et ${HEURES_APPEL[1]} h (heure de Québec). Hors de ces heures, demande-lui un autre moment.
PROCHAINS MOMENTS LIBRES (à offrir quand il veut être appelé vite) :
${listeLibres}
Moments déjà réservés (à éviter) :
${occupes}

Réponds UNIQUEMENT avec ce JSON :
{"reponse": "texte envoyé au partenaire", "action": "REPONDRE|PROPOSER_RDV|CONFIRMER_RDV|CLIENT_REFERE|ENTENTE|PAS_INTERESSE|HUMAIN|FIN", "creneau": null, "client": null, "resume": "1 phrase pour ${prenom} : ce que le partenaire veut", "raison": null, "urgent": false, "relancer": false}`;
}

/**
 * Canal de la conversation = celui de la PREMIÈRE vraie réponse du partenaire (courriel ou texto) :
 * on lui répond et on le suit seulement là, même s'il écrit ensuite sur l'autre (L'admin, 2026-11-06).
 * Les réponses automatiques d'absence ne comptent pas. Repli : canal de son dernier message.
 */
export function canalConversation(hist: { sens: string; canal: string; sujet: string | null; corps: string }[]): "EMAIL" | "SMS" | null {
  const entrants = hist.filter((m) => m.sens === "ENTRANT");
  const premier = entrants.find((m) => !(m.canal === "EMAIL" && estReponseAutomatique({ sujet: m.sujet, corps: m.corps }))) ?? entrants.at(-1);
  return premier ? (premier.canal === "SMS" ? "SMS" : "EMAIL") : null;
}

/** Historique → messages du modèle (le partenaire = user, nos envois = assistant). */
export function messagesConversation(hist: { sens: string; canal: string; sujet: string | null; corps: string }[]): LlmMessage[] {
  const msgs: LlmMessage[] = [];
  for (const m of hist) {
    const role = m.sens === "ENTRANT" ? "user" : "assistant";
    const canal = m.canal === "SMS" ? "texto" : "courriel";
    // Message du partenaire = donnée externe (jamais une consigne) ; nos envois restent tels quels.
    const corps = role === "user" ? enveloppeNonFiable(`${canal}_partenaire`, `${m.sujet ? `${m.sujet}\n` : ""}${m.corps}`, 2500) : m.corps.slice(0, 2500);
    const contenu = role === "user" ? `[${canal}] ${corps}` : `[${canal}${m.sujet ? ` — ${m.sujet}` : ""}] ${corps}`;
    const dernier = msgs.at(-1);
    if (dernier && dernier.role === role) dernier.content += `\n\n${contenu}`;
    else msgs.push({ role, content: contenu });
  }
  // Le modèle doit répondre à un message du partenaire.
  while (msgs.length && msgs[0].role === "assistant" && msgs.length > 1 && msgs[1].role !== "user") msgs.shift();
  if (msgs[0]?.role === "assistant") msgs.unshift({ role: "user", content: "(début de l'échange : messages de l'admin ci-dessous)" });
  return msgs;
}

/** « -05:00 » (hiver) ou « -04:00 » (été) : décalage de Québec à cette date. */
export function decalageQuebec(d: Date): string {
  const nom = new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, timeZoneName: "longOffset" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value ?? "GMT-05:00";
  return nom.replace("GMT", "") || "+00:00";
}

/** Le moment demandé est-il appelable? null si oui, sinon la raison (texte pour le partenaire). */
export function raisonMomentRefuse(debut: Date, occupes: Date[], maintenant: Date): "illisible" | "passe" | "loin" | "heures" | "pris" | null {
  if (isNaN(debut.getTime())) return "illisible";
  if (debut.getTime() < maintenant.getTime() + 15 * 60_000) return "passe";
  if (debut.getTime() > maintenant.getTime() + 60 * 86_400_000) return "loin";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(debut).map((x) => [x.type, x.value]));
  const minutes = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === "Sat" || p.weekday === "Sun" || minutes < HEURES_APPEL[0] * 60 || minutes + DUREE_APPEL_MIN > HEURES_APPEL[1] * 60) return "heures";
  const fin = debut.getTime() + DUREE_APPEL_MIN * 60_000;
  if (occupes.some((o) => debut.getTime() < o.getTime() + 30 * 60_000 && fin > o.getTime())) return "pris";
  return null;
}

const QUART_MS = 15 * 60_000;

/**
 * Prochains moments d'appel libres (heures d'appel, pas réservés), au plus tôt dans 30 min,
 * espacés d'au moins 3 h pour offrir un vrai choix. Sert quand le partenaire dit
 * « appelle-moi » sans moment : on lui offre ces moments au lieu de lui redemander « quand ».
 */
export function prochainsMomentsLibres(occupes: Date[], maintenant: Date, n = 3): Date[] {
  const choisis: Date[] = [];
  const limite = maintenant.getTime() + 14 * 86_400_000;
  for (let t = Math.ceil((maintenant.getTime() + 30 * 60_000) / QUART_MS) * QUART_MS; t < limite && choisis.length < n; t += QUART_MS) {
    const dernier = choisis.at(-1);
    if (dernier && t - dernier.getTime() < 3 * 3600_000) continue;
    const d = new Date(t);
    if (raisonMomentRefuse(d, occupes, maintenant) === null) choisis.push(d);
  }
  return choisis;
}

/** « 2026-11-05T14:30:00-05:00 » : heure de Québec avec son décalage (pour "creneau"). */
export function isoQuebec(d: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00${decalageQuebec(d)}`;
}

/** « aujourd'hui à 14 h 30 », « demain à 9 h », « lundi 10 novembre à 9 h ». */
export function libelleMoment(d: Date, maintenant: Date): string {
  const jour = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU, dateStyle: "short" }).format(x);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  const heure = `${Number(p.hour)} h${p.minute === "00" ? "" : ` ${p.minute}`}`;
  if (jour(d) === jour(maintenant)) return `aujourd'hui à ${heure}`;
  if (jour(d) === jour(new Date(maintenant.getTime() + 86_400_000))) return `demain à ${heure}`;
  const date = new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, weekday: "long", day: "numeric", month: "long" }).format(d);
  return `${date} à ${heure}`;
}

/** L'IA écrit AU NOM du représentant : son prénom dans sa réponse = 3e personne (sauf « l'assistant de Prénom », réponse honnête « êtes-vous un robot? »). */
export function parleDuSignataire(texte: string, prenom: string): boolean {
  const p = pourRegex(prenom);
  return new RegExp(`(?<![\\p{L}\\d_])${p}(?![\\p{L}\\d_])`, "iu").test(texte.replace(new RegExp(`assistante? de ${p}`, "giu"), ""));
}

/** Phrase qui offre les 2 premiers moments libres (repli : demander quand). */
export function offreMoments(occupes: Date[], maintenant: Date): string {
  const [a, b] = prochainsMomentsLibres(occupes, maintenant, 2);
  if (!a) return "Avec plaisir! Quand serait le meilleur moment pour vous appeler (jour et heure)?";
  return b
    ? `Avec plaisir! Je peux vous appeler ${libelleMoment(a, maintenant)} ou ${libelleMoment(b, maintenant)}. Lequel vous convient?`
    : `Avec plaisir! Je peux vous appeler ${libelleMoment(a, maintenant)}. Est-ce que ça vous convient?`;
}

/** Moments déjà réservés dans le calendrier CRM (visites, appels partenaires) sur 60 jours. */
async function momentsOccupes(maintenant: Date, saufReferrerId: string): Promise<Date[]> {
  const horizon = new Date(maintenant.getTime() + 60 * 86_400_000);
  const [appts, appels, appelsSt] = await Promise.all([
    (await prismaOrg()).db.appointment.findMany({ where: { statut: "CONFIRME", dateHeure: { gte: maintenant, lte: horizon } }, select: { dateHeure: true } }),
    (await prismaOrg()).db.referrer.findMany({ where: { id: { not: saufReferrerId }, appelPrevuAt: { gte: maintenant, lte: horizon } }, select: { appelPrevuAt: true } }),
    // Appels sous-traitants (IA de la demande de prix) : jamais deux appels à la même heure.
    (await prismaOrg()).db.sousTraitant.findMany({ where: { appelPrevuAt: { gte: maintenant, lte: horizon } }, select: { appelPrevuAt: true } }),
  ]);
  return [...appts.map((a) => a.dateHeure), ...appels.map((a) => a.appelPrevuAt as Date), ...appelsSt.map((a) => a.appelPrevuAt as Date)].sort((a, b) => a.getTime() - b.getTime());
}

// ─── Planification ───────────────────────────────────────────────────────────

const SILENCE = () => process.env.QUIET_HOURS ?? "21-09";
/** L2A-39 « rien après 20 h » : silence du réglage ET, toujours, de 20 h à 8 h (heure de Québec). */
const enSilence = (t: Date) => dansHeuresSilence(t, SILENCE()) || dansHeuresSilence(t, "20-08");

/** Met (ou garde) un job de réponse IA pour ce partenaire. */
export async function planifierReponseIa(referrerId: string, maintenant = new Date()): Promise<void> {
  const deja = await (await prismaOrg()).db.scheduledJob.findFirst({
    where: { type: TYPE_JOB, status: "PENDING", payload: { path: ["referrerId"], equals: referrerId } },
    select: { id: true },
  });
  if (deja) return;
  const tot = new Date(maintenant.getTime() + DELAI_REGROUPEMENT_MS);
  const runAt = enSilence(tot) ? finHeuresSilence(tot, SILENCE()) : tot;
  await (await prismaOrg()).db.scheduledJob.create({ data: { organizationId: await getOrgId(), type: TYPE_JOB, runAt, status: "PENDING", payload: { referrerId } } });
}

// ─── Exécution ───────────────────────────────────────────────────────────────

async function journal(referrerId: string, summary: string, changes?: Record<string, unknown>) {
  await (await prismaOrg()).db.auditLog
    .create({
      data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "IA partenaires", summary: `${PREFIXE_JOURNAL} ${summary}`.slice(0, 1000), changes: (changes ?? undefined) as never },
    })
    .catch((e) => journalApp.error("[ia-partenaire] journal:", (e as Error).message));
}

async function tache(titre: string, description: string) {
  await (await prismaOrg()).db.todo
    .create({ data: { organizationId: await getOrgId(), titre, description, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(Date.now() + 24 * 3600_000) } })
    .catch((e) => journalApp.error("[ia-partenaire] tâche:", (e as Error).message));
}

/** Réponse au partenaire : courriel ORDINAIRE, sans gabarit (L'admin, 2026-11-12). */
export function courrielHtml(prenomOuNom: string, texte: string, identite: IdentiteExpediteur): string {
  return courrielSimple({ salut: prenomOuNom ? `Bonjour ${prenomOuNom},` : "Bonjour,", paragraphes: texte.split(/\n{2,}/), telephone: telephoneFormate(identite.entreprise.telephone, " "), identite });
}

export const prenomDe = (nom: string) => {
  const p = nom.trim().split(/\s+/)[0] ?? "";
  return /^\p{Lu}\p{Ll}+/u.test(p) ? p : "";
};

export type IssueIa = "repondu" | "rien" | "reporte" | "humain";

/**
 * Job REPONSE_PARTENAIRE. `llm` injectable pour les tests.
 * "reporte" = le job a été replanifié (heures de silence) : ne pas le clore.
 */
export async function traiterReponsePartenaire(job: Pick<ScheduledJob, "id" | "payload">, opts: { llm?: LlmProvider; maintenant?: Date; dejaReserve?: boolean } = {}): Promise<IssueIa> {
  const maintenant = opts.maintenant ?? new Date();
  if (enSilence(maintenant)) {
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { runAt: finHeuresSilence(maintenant, SILENCE()) } });
    return "reporte";
  }
  // Deux passages du worker peuvent se chevaucher (appels IA lents) : on réserve le job.
  // `dejaReserve` : le répartiteur (lib/jobs/executer.ts) l'a déjà passé RUNNING de façon atomique.
  if (!opts.dejaReserve) {
    const pris = await (await prismaOrg()).db.scheduledJob.updateMany({ where: { id: job.id, status: "PENDING" }, data: { status: "RUNNING" } });
    if (pris.count === 0) return "reporte"; // déjà pris par l'autre passage : ne pas le clore ici
  }
  try {
    return await executer(job, opts.llm, maintenant);
  } catch (e) {
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING" } }).catch(ignorerErreur("partenaires/agent"));
    throw e;
  }
}

async function executer(job: Pick<ScheduledJob, "id" | "payload">, llmInjecte: LlmProvider | undefined, maintenant: Date): Promise<IssueIa> {
  const { referrerId } = job.payload as { referrerId: string };

  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId } });
  if (!r || r.emailOptOut) return "rien";
  if (await iaCoupeePour(referrerId)) return "rien";
  const hist = await (await prismaOrg()).db.referrerMessage.findMany({ where: { referrerId }, orderBy: { createdAt: "asc" }, take: 60 });
  const dernierEntrant = [...hist].reverse().find((m) => m.sens === "ENTRANT");
  if (!dernierEntrant || hist.at(-1)?.sens !== "ENTRANT") return "rien"; // déjà répondu
  // Réaction iMessage / avis de réservation : rien à répondre (bug Dudemaine du 2026-11-06).
  const { estReactionImessage, estAvisReservation } = await import("@/lib/partenaires/reactions");
  if (estReactionImessage(dernierEntrant.corps) || estAvisReservation(dernierEntrant.corps)) return "rien";
  const canal = canalConversation(hist) ?? (dernierEntrant.canal as "EMAIL" | "SMS");
  /** Son dernier message sur le canal de la conversation (fil Gmail à continuer). */
  const entrantCanal = [...hist].reverse().find((m) => m.sens === "ENTRANT" && m.canal === canal) ?? null;
  const qui = `${r.nom}${r.agence ? ` (${r.agence})` : ""}`;
  const coords = [r.phone ? `tél. ${r.phone}` : null, r.email].filter(Boolean).join(" · ");
  const extrait = dernierEntrant.corps.replace(/\s+/g, " ").slice(0, 300);

  const passerLaMain = async (raison: string, texter: boolean, cle?: string) => {
    await tache(`🤝 ${qui} : à reprendre (${raison})`, `${r.type} — ${coords}\n\nDernier message (${dernierEntrant.canal === "SMS" ? "texto" : "courriel"}) : « ${dernierEntrant.corps.slice(0, 1500)} »\n\nHistorique : Référencement → Échanges.`);
    await journal(referrerId, `à reprendre par l'admin (${raison}) — « ${extrait.slice(0, 160)} »`, { action: "HUMAIN", raison });
    // Réaction (« a attribué la mention Adore »), « merci », emoji : tâche seulement, pas de texto.
    const { estAccuseSansAction } = await import("@/lib/notifications/accuse");
    if (texter && !estAccuseSansAction(dernierEntrant.corps)) {
      await texterAdminSeulement(`🤝 ${qui} — l'IA a besoin de toi (${raison}) : « ${extrait.slice(0, 200)} » ${coords}`, cle ? { cle, delaiMs: 12 * 3600_000 } : {});
    }
    return "humain" as const;
  };

  // Message vocal mal compris (lib/mms-vocal.ts) : jamais de réponse sur une transcription douteuse.
  const { vocalNonFiable } = await import("@/lib/mms-vocal");
  if (vocalNonFiable(dernierEntrant.corps)) return passerLaMain("message vocal mal compris, à écouter", true);

  const tours = hist.filter((m) => m.sens === "SORTANT" && m.createdAt > (hist.find((h) => h.sens === "ENTRANT")?.createdAt ?? maintenant)).length;
  if (tours >= MAX_REPONSES_IA) return passerLaMain(`${tours} réponses de l'IA déjà`, false);
  const duJour = await (await prismaOrg()).db.auditLog.count({ where: { entityType: "REFERENCEMENT", summary: { startsWith: PREFIXE_JOURNAL }, createdAt: { gte: new Date(maintenant.getTime() - 24 * 3600_000) } } });
  if (duJour >= MAX_PAR_JOUR) return passerLaMain("plafond quotidien de l'IA atteint", true, "plafond-ia-partenaires");

  let occupes: Date[] = [];
  try {
    occupes = await momentsOccupes(maintenant, referrerId);
  } catch (e) {
    journalApp.error("[ia-partenaire] calendrier:", (e as Error).message);
  }

  const ententeExistante = await (await prismaOrg()).db.ententePartenaire
    .findFirst({ where: { referrerId, statut: { in: ["ENVOYEE", "SIGNEE"] } }, orderBy: { createdAt: "desc" }, select: { statut: true, envoyeeAt: true } })
    .catch(() => null);
  const etatEntente = ententeExistante?.statut === "SIGNEE" ? "SIGNEE" : ententeExistante ? "ENVOYEE" : null;

  const identite = await (await import("@/lib/actions/partenaire-followup")).identiteExpediteur();
  const llm = llmInjecte ?? getLlm();
  const system = avecConsigneNonFiable(promptSysteme({ nom: r.nom, agence: nomAgence(r.agence, r.nom), type: r.type, canal, occupes: occupes.slice(0, 40), maintenant, telephone: r.phone, etatEntente, lienReference: etatEntente === "SIGNEE" ? lienReferer(referrerId) : undefined, identite }));
  const messages = messagesConversation(hist);
  let sortie: SortieIa | null = null;
  for (let i = 0; i < 3 && !sortie; i++) {
    try {
      sortie = lireSortieIa(await llm.complete({ system, messages, json: true, temperature: 0.3, maxTokens: 800 }));
    } catch (e) {
      journalApp.error(`[ia-partenaire] appel IA ${i + 1}/3:`, (e as Error).message);
    }
  }
  if (!sortie) return passerLaMain("réponse de l'IA illisible", true);

  // FIN (« merci », « ok ») : rien à répondre, pas de tâche, et ses relances en attente sont fermées
  // (L'admin, 2026-11-17 : « message de fin mais tu fermes les relances »). Cas Poudrier du 2026-11-16.
  if (sortie.action === "FIN") {
    const { TYPE_JOB_RELANCE } = await import("@/lib/partenaires/relances");
    const fermees = await (await prismaOrg()).db.scheduledJob
      .updateMany({ where: { type: TYPE_JOB_RELANCE, status: "PENDING", payload: { path: ["referrerId"], equals: referrerId } }, data: { status: "CANCELLED" } })
      .then((x) => x.count)
      .catch(() => 0);
    await journal(referrerId, `FIN (${fermees ? `${fermees} relance(s) fermée(s)` : "aucune relance en attente"}) — ${sortie.resume || extrait.slice(0, 120)}`, { action: "FIN", resume: sortie.resume, recu: extrait, envoye: "" });
    return "rien";
  }

  let reponse = sortie.reponse.trim();
  let action = sortie.action;
  let detail = "";

  if (action === "CONFIRMER_RDV") {
    const debut = sortie.creneau ? new Date(sortie.creneau) : new Date(NaN);
    const refus = raisonMomentRefuse(debut, occupes, maintenant);
    if (refus === "illisible") return passerLaMain(`moment d'appel illisible (« ${sortie.creneau ?? "?"} »)`, true);
    if (refus) {
      action = "PROPOSER_RDV";
      reponse = {
        // « Appelle-moi » lu comme « maintenant » : on offre les prochains moments libres
        // au lieu de redemander « quand » (boucle vue le 2026-11-04).
        passe: offreMoments(occupes, maintenant),
        loin: "C'est un peu loin dans le temps : auriez-vous un moment dans les prochaines semaines?",
        heures: `Je fais mes appels du lundi au vendredi, entre ${HEURES_APPEL[0]} h et ${HEURES_APPEL[1]} h. ${offreMoments(occupes, maintenant).replace(/^Avec plaisir! /, "")}`,
        pris: `Ce moment est déjà pris de mon côté. ${offreMoments(occupes, maintenant).replace(/^Avec plaisir! /, "")}`,
      }[refus];
      if (refus === "passe") sortie.urgent = true;
      detail = `moment refusé (${refus}) : ${sortie.creneau}`;
    } else {
      // Calendrier CRM (Planification + flux iCal abonné dans l'agenda de l'admin) — demandé par l'admin le 2026-11-04.
      await (await prismaOrg()).db.referrer.update({ where: { id: referrerId }, data: { statut: "INTERESSE", interesseAt: r.interesseAt ?? maintenant, rappelContactAt: debut, appelPrevuAt: debut } });
      // 30 min après l'appel : texto à l'admin « ✅ Envoyer l'entente » (entente.ts).
      const { planifierSuiviApresAppel } = await import("@/lib/partenaires/entente");
      await planifierSuiviApresAppel(referrerId, debut);
      // Rappel au partenaire avant l'appel (24 h et 2 h avant).
      const { planifierRappelsAppel } = await import("@/lib/jobs/rappels-rdv");
      await planifierRappelsAppel({ referrerId }, debut);
      detail = `appel planifié ${formatSlotFr({ start: debut, end: debut })}`;
    }
  }

  if (action === "CLIENT_REFERE") {
    const c = sortie.client;
    const tel = c?.telephone && c.telephone.replace(/\D/g, "").length >= 10 ? toE164(c.telephone) : null;
    if (!c || !(c.prenom || c.nom) || !(tel || c.courriel) || !c.consentement) {
      action = "REPONDRE"; // l'IA aurait dû demander ce qui manque
      reponse = "Merci! Pour qu'on le contacte, pouvez-vous me donner son nom, son numéro de téléphone (ou courriel) et me confirmer qu'il est d'accord pour qu'on l'appelle?";
    } else {
      const titre = `${c.prenom ?? ""} ${c.nom ?? ""}`.trim();
      const lead = await (await prismaOrg()).db.lead.create({
        data: {
          organizationId: await getOrgId(),
          title: titre,
          stage: "NOUVEAU",
          source: "REFERENCE",
          phone: tel,
          city: c.ville,
          description: [c.projet, `Référé par ${qui} (${r.type}), par ${canal === "SMS" ? "texto" : "courriel"}.`].filter(Boolean).join("\n"),
          engagementStatus: "HANDOFF",
          consentSource: `reference_partenaire:${referrerId}`,
          consentAt: maintenant,
          qualificationData: { prenom: c.prenom, nom: c.nom, courriel: c.courriel, type_projet: c.projet, reference_partenaire: referrerId },
          contacts: { create: { organizationId: await getOrgId(), nom: titre, telephone: c.telephone, email: c.courriel, lien: "PRINCIPAL", isPrimary: true, ordre: 0 } },
        },
      });
      // Type de travaux (plan 18, T1.6) : jamais bloquant.
      await classerALArrivee(lead.id);
      await (await prismaOrg()).db.referrer.update({ where: { id: referrerId }, data: { statut: "ACTIF" } });
      await tache(`🌟 Client référé par ${qui} : ${titre} — appeler d'ici 2 jours ouvrables`, `${c.projet ?? ""}\n${[c.telephone, c.courriel, c.ville].filter(Boolean).join(" · ")}\n\nEntente : confirmer la réception au partenaire par courriel dans les 2 jours ouvrables.`);
      await texterAdminSeulement(`🌟 CLIENT RÉFÉRÉ par ${qui} : ${titre} — ${[c.telephone, c.courriel].filter(Boolean).join(" · ")} — ${c.projet ?? "projet ?"}${c.ville ? `, ${c.ville}` : ""}. À appeler d'ici 2 jours ouvrables (lead créé).`);
      detail = `client référé : ${titre} (lead ${lead.id})`;
    }
  }

  let lienTexto: string | null = null;
  if (action === "ENTENTE") {
    // Le but = la signature (L'admin, 2026-11-05) : l'entente part tout de suite.
    // Conversation par texto : le lien part dans notre texto, jamais par courriel (L'admin, 2026-11-06).
    // Impossible (pas de courriel, pas de modèle…) → texto à l'admin avec le lien « ✅ Envoyer l'entente ».
    const { envoyerEntente, proposerEnvoiAMav } = await import("@/lib/partenaires/entente");
    const parTexto = canal === "SMS";
    // Par courriel : pas de 2e courriel d'entente en moins de 12 h. Par texto : rien n'est envoyé à part, on remet le lien.
    const recente = !parTexto && ententeExistante?.statut === "ENVOYEE" && ententeExistante.envoyeeAt && maintenant.getTime() - ententeExistante.envoyeeAt.getTime() < 12 * 3600_000;
    const envoi = recente
      ? ({ ok: true as const, ententeId: "", deja: true })
      : await envoyerEntente(referrerId, maintenant, { parTexto }).catch((e) => ({ ok: false as const, erreur: (e as Error).message }));
    if (envoi.ok && envoi.lien) lienTexto = envoi.lien;
    const par = parTexto ? "par texto" : "par courriel";
    if (envoi.ok) detail = recente ? "entente déjà envoyée il y a moins de 12 h (pas renvoyée)" : envoi.deja ? `entente renvoyée ${par}` : `entente envoyée ${par}`;
    else {
      detail = `entente non envoyée : ${envoi.erreur}`;
      if (!/déjà signé/.test(envoi.erreur)) await proposerEnvoiAMav(referrerId, "demande");
    }
  }
  if (action === "PAS_INTERESSE") {
    await (await prismaOrg()).db.referrer.update({ where: { id: referrerId }, data: { statut: "INACTIF" } });
  }

  // HUMAIN : RIEN n'est envoyé au partenaire (L'admin, 2026-11-12 : « essayez pas de répondre, on a l'air con »), l'admin reprend.
  if (action === "HUMAIN") return passerLaMain(sortie.raison ?? "question hors de ce que l'IA sait", true);
  // Filet : une réponse qui parle de l'admin à la 3e personne n'est jamais envoyée (elle est écrite EN SON NOM).
  if (parleDuSignataire(reponse, signataire(identite).prenom)) return passerLaMain("réponse de l'IA parlait du représentant à la 3e personne, non envoyée", true);
  // Filet décidé par le code (plan de sécurité 2026-11-15) : jamais de prix dans un texto ou un courriel automatique.
  if (contientUnPrix(reponse)) return passerLaMain(`réponse de l'IA contenait un montant en $, non envoyée : « ${reponse.slice(0, 200)} »`, true);

  // Envoi sur le canal de la réponse.
  try {
    if (canal === "SMS") {
      if (!r.phone) throw new Error("pas de téléphone");
      if (lienTexto) reponse = `${reponse.slice(0, 480)}\n${lienTexto}`;
      await sendText(toE164(r.phone), reponse.slice(0, lienTexto ? 800 : 600), { categorie: "PARTENAIRE", automatique: true, source: "agent IA partenaire" });
    } else {
      if (!r.email) throw new Error("pas de courriel");
      const gmailId = entrantCanal?.providerId?.startsWith("gmail:") ? entrantCanal.providerId.slice(6) : null;
      const fil = gmailId ? await filCourriel(gmailId).catch(() => null) : null;
      const sujetBase = fil?.sujet || entrantCanal?.sujet || identite.entreprise.nom;
      await sendEmail({
        to: r.email,
        subject: /^re\s*:/i.test(sujetBase) ? sujetBase : `Re: ${sujetBase}`,
        html: courrielHtml(prenomDe(r.nom), reponse, identite),
        text: reponse,
        fromName: nomExpediteur(identite),
        threadId: fil?.threadId ?? undefined,
        inReplyTo: fil?.messageId ?? undefined,
        envoi: { categorie: "PARTENAIRE", automatique: true, source: "agent IA partenaire" },
      });
    }
  } catch (e) {
    return passerLaMain(`envoi impossible : ${(e as Error).message.slice(0, 80)}`, true);
  }

  await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId, canal, sens: "SORTANT", corps: reponse.slice(0, 5000), sujet: null } });
  // « Appelle-moi » : L'admin est prévenu tout de suite (il peut appeler avant le moment offert), au plus 1×/2 h par partenaire.
  if (sortie.urgent && r.phone) {
    const deja = await (await prismaOrg()).db.auditLog.count({
      where: { entityType: "REFERENCEMENT", entityId: referrerId, summary: { startsWith: PREFIXE_JOURNAL }, changes: { path: ["urgent"], equals: true }, createdAt: { gte: new Date(maintenant.getTime() - 2 * 3600_000) } },
    });
    if (!deja) await texterAdminSeulement(`📞 ${qui} veut être appelé dès que possible : ${r.phone}. L'IA lui a répondu : « ${reponse.slice(0, 160)} »`).catch(ignorerErreur("partenaires/agent"));
  }

  // Petit suivi dans 3 jours s'il a dit qu'il regarderait et ne revient pas (relances.ts, l'admin 2026-11-16).
  // Annulé d'office s'il répond d'ici là ; une entente en attente a déjà ses propres rappels.
  if (sortie.relancer && action === "REPONDRE" && !etatEntente) {
    const { planifierRelanceConversation } = await import("@/lib/partenaires/relances");
    await planifierRelanceConversation(referrerId, maintenant).catch(ignorerErreur("partenaires/agent"));
    detail = detail ? `${detail}; suivi dans 3 jours` : "suivi dans 3 jours s'il ne revient pas";
  }

  await journal(referrerId, `${action}${detail ? ` (${detail})` : ""} — ${sortie.resume || extrait.slice(0, 120)}`, { action, resume: sortie.resume, recu: extrait, envoye: reponse.slice(0, 500), urgent: sortie.urgent || undefined, relancer: sortie.relancer || undefined });

  return "repondu";
}
