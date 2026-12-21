/**
 * Reconnaissance d'une demande de désabonnement dans un message reçu (texto surtout) — module PUR.
 *
 * Avant (L1-02) : `isOptOut` cherchait « stop » / « arrête » N'IMPORTE OÙ dans le message, sans limite :
 * « Pouvez-vous passer quand la pluie arrête? » désabonnait le client en silence.
 * Maintenant :
 *   - message ENTIER égal à un mot-clé (« STOP », « Arrêt. », « arrêtez svp ») → DESABONNEMENT ;
 *   - phrase explicite n'importe où (« arrêtez de m'écrire », « ne m'écrivez plus »,
 *     « retirez-moi de votre liste », « je ne veux plus de messages ») → DESABONNEMENT ;
 *   - un mot-clé perdu dans un message plus long (« il y a un stop au coin ») → DOUTEUX :
 *     l'appelant crée une tâche à un humain, l'IA ne répond pas, rien n'est désabonné ;
 *   - message entier « START », « UNSTOP », « réabonner » → REABONNEMENT ;
 *   - sinon null.
 * Mots-clés alignés sur ceux que Twilio bloque lui-même (STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT), plus le français.
 */

export type AnalyseDesabonnement = "DESABONNEMENT" | "DOUTEUX" | "REABONNEMENT" | null;

/** Minuscules, sans accents, sans ponctuation ni emoji, espaces simples. */
export function normaliserMessage(texte: string): string {
  return (texte || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Message ENTIER égal à l'un de ces mots (ou suite de mots) = désabonnement. */
export const MOTS_DESABONNEMENT = [
  "stop",
  "stopall",
  "arret",
  "arrete",
  "arretez",
  "arreter",
  "unsubscribe",
  "cancel",
  "end",
  "quit",
  "desabonner",
  "desabonnement",
  "desinscrire",
] as const;

/** Formes de plus d'un mot acceptées comme message entier. */
const FORMES_ENTIERES_DESABONNEMENT = [
  "stop all",
  "retirez moi",
  "retire moi",
  "desabonnez moi",
  "desabonne moi",
  "desinscrivez moi",
  "desinscris moi",
];

/** Message ENTIER = réabonnement (rien d'autre : un « oui » n'en est pas un). */
export const MOTS_REABONNEMENT = ["start", "unstop", "reabonner"] as const;

/** Mots de politesse tolérés autour du mot-clé (« arrêtez svp », « STOP merci »). */
const POLITESSE = new Set(["svp", "stp", "merci", "please", "pls", "plz", "thanks", "thx"]);

/**
 * Mots qui, seuls dans une phrase plus longue, rendent le message DOUTEUX. « cancel », « end », « quit » n'y sont pas :
 * « I need to cancel the appointment » n'est pas une demande de désabonnement.
 */
const MOTS_DOUTEUX = new Set([
  "stop",
  "stopall",
  "arret",
  "arrete",
  "arretez",
  "arreter",
  "arretes",
  "unsubscribe",
  "desabonner",
  "desabonnement",
  "desabonne",
  "desabonnez",
  "desinscrire",
]);

/** Phrases explicites, cherchées n'importe où dans le message normalisé. */
const PHRASES_DESABONNEMENT: RegExp[] = [
  // « arrêtez de m'écrire », « stop de m'écrire », « arrête de me texter », « cessez de nous contacter »
  /\b(stop|arret|arrete|arretez|arreter|cesse|cessez|cesser) (de |d )?(m|me|nous) (ecrire|texter|envoyer|contacter|appeler|relancer|solliciter|achaler|harceler)\b/,
  // « arrêtez les textos », « stop aux messages »
  /\b(stop|arretez|arrete|cessez) (les|vos|aux|tes) (textos|texto|messages|sms|courriels|envois|relances)\b/,
  // « ne m'écrivez plus », « ne me textez plus », « ne nous contactez plus »
  /\bne (m|me|nous) (ecrivez|ecris|textez|texte|contactez|contacte|envoyez|envoie|relancez|relance|appelez|appelle) (plus|pu)\b/,
  // « retirez-moi de votre liste », « enlevez mon numéro de vos listes »
  /\b(retire|retirez|retirer|enleve|enlevez|enlever) (moi|nous|mon numero|mon nom|mon courriel) (de|des|du) (votre |vos |la |ta |tes |cette |ces )?(liste|listes|envois|contacts|base|repertoire)\b/,
  // « je ne veux plus de messages », « je ne veux plus recevoir vos textos »
  /\b(veux|veut|voulons|desire|souhaite) (pu|plus) (recevoir )?(de |d |vos |tes |aucun |aucuns )?(messages|message|textos|texto|sms|courriels|courriel|appels|envois)\b/,
  // message qui commence par « plus de messages » / « pu de textos »
  /^(plus|pu) (de |d )?(messages|textos|texto|sms|courriels|appels)\b/,
  // « je veux me désabonner », « j'aimerais me désinscrire »
  /\b(veux|voudrais|aimerais|souhaite|desire) (me |etre )?(desabonner|desinscrire|desabonne|desinscrit)\b/,
  // anglais
  /\bstop (texting|messaging|contacting|calling|emailing|sending)\b/,
  /\b(do not|dont|don t) (text|contact|message|email|call) (me|us)\b/,
  /\bremove me from\b/,
];

function messageEntierParmi(norm: string, mots: readonly string[], formes: readonly string[] = []): boolean {
  if (!norm) return false;
  if (formes.some((f) => norm === f || (norm.startsWith(`${f} `) && resteEstPolitesse(norm.slice(f.length))))) return true;
  const jetons = norm.split(" ");
  const utiles = jetons.filter((j) => !POLITESSE.has(j));
  return utiles.length > 0 && utiles.every((j) => mots.includes(j));
}

function resteEstPolitesse(reste: string): boolean {
  return reste
    .trim()
    .split(" ")
    .filter(Boolean)
    .every((j) => POLITESSE.has(j));
}

export function analyserDesabonnement(texte: string): AnalyseDesabonnement {
  // « s'il vous plaît » / « s'il te plaît » comptent comme « svp ».
  const norm = normaliserMessage(texte).replace(/\bs il (vous|te) plait\b/g, "svp");
  if (!norm) return null;
  if (messageEntierParmi(norm, MOTS_DESABONNEMENT, FORMES_ENTIERES_DESABONNEMENT)) return "DESABONNEMENT";
  if (messageEntierParmi(norm, MOTS_REABONNEMENT)) return "REABONNEMENT";
  if (PHRASES_DESABONNEMENT.some((re) => re.test(norm))) return "DESABONNEMENT";
  if (norm.split(" ").some((j) => MOTS_DOUTEUX.has(j))) return "DOUTEUX";
  return null;
}
