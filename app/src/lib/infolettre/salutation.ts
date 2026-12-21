/**
 * « Bonjour Julie, » quand le nom ressemble à celui d'une personne, sinon « Bonjour, »
 * (« Estimation Sinistre Québec », « Inspections Pro-Spections » : pas de prénom).
 */
const MOTS_ENTREPRISE =
  /\b(inc|ltée|ltee|enr|senc|groupe|services?|construction|r[ée]novation|inspections?|estimation|sinistres?|immobili[eè]re?|design|courtage|hypoth[eè]ques?|assurances?|gestion|solutions?|entreprises?|plomberie|[ée]lectri\w*|c[ée]ramique|excavation|toitures?|portes?|fen[eê]tres?|qu[ée]bec|centre|atelier|studio|cabinet|agence|[ée]quipe|multi-?pr[eê]ts|planipr[eê]t)\b/i;

export function salutation(nom: string): string {
  const n = nom.trim().replace(/\s+/g, " ");
  const mots = n.split(" ");
  const personne = mots.length >= 2 && mots.length <= 4 && !MOTS_ENTREPRISE.test(n) && !/\d|&|@/.test(n) && /^\p{Lu}\p{Ll}+(-\p{Lu}\p{Ll}+)?$/u.test(mots[0]);
  return personne ? `Bonjour ${mots[0]},` : "Bonjour,";
}
