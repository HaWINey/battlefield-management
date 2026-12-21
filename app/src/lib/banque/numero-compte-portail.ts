/**
 * Numéro du compte d'opérations dans le portail de la banque (folio relié à l'import automatique et aux virements du
 * plan 20). Sert d'indice dans le formulaire « Nouveau compte bancaire », dans le message d'erreur de createBankAccount
 * et dans l'en-tête de la page « Payer et virer » (« Depuis le compte … »).
 *
 * Audit 2e organisation (restes, vague 22) : c'était le vrai numéro de l'opératrice, écrit en dur dans l'interface et
 * les descriptions du connecteur. Il se lit maintenant dans les réglages de l'organisation (AppSetting
 * `banque:numeroComptePortail`) ; sans réglage, l'opératrice garde exactement la valeur d'avant (repli ci-dessous, SEUL
 * endroit du code) et une autre organisation n'en voit aucun (la mention n'est pas affichée).
 */

/** Clé du réglage par organisation (lib/reglages.ts, portée organisation). */
export const CLE_NUMERO_COMPTE_PORTAIL = "banque:numeroComptePortail";

/** Valeur affichée à l'opératrice tant qu'elle n'a pas de réglage (valeur d'avant, inchangée). */
export const NUMERO_COMPTE_PORTAIL_OPERATRICE = "012345-PCA";

/** Règle pure : réglage de l'organisation, sinon repli de l'opératrice, sinon rien (null). */
export function numeroComptePortailDepuis(reglage: string | null | undefined, operatrice: boolean): string | null {
  const v = reglage?.trim();
  if (v) return v;
  return operatrice ? NUMERO_COMPTE_PORTAIL_OPERATRICE : null;
}

/** Numéro pour l'organisation `orgId` (réglage lu « au mieux » : une erreur de lecture = pas de réglage). */
export async function numeroComptePortail(orgId: string): Promise<string | null> {
  const [{ reglagesDe }, { ORG_OPERATEUR_ID }] = await Promise.all([import("@/lib/reglages"), import("@/lib/organisation/parametres")]);
  const reglage = await reglagesDe(orgId).lire(CLE_NUMERO_COMPTE_PORTAIL).catch(() => null);
  return numeroComptePortailDepuis(reglage, orgId === ORG_OPERATEUR_ID);
}

/** « Ex. : <numéro> » (placeholder du formulaire), ou undefined sans numéro. */
export const indiceNumeroPortail = (numero: string | null): string | undefined => (numero ? `Ex. : ${numero}` : undefined);

/** Message d'erreur de createBankAccount quand le numéro manque (« (ex. …) » seulement s'il y a un numéro). */
export const erreurNumeroPortailRequis = (numero: string | null): string =>
  `Numéro du compte dans le portail requis${numero ? ` (ex. ${numero})` : ""}.`;

/** Description de la page « Payer et virer » : « Depuis le compte …, vers » seulement s'il y a un numéro. */
export const descriptionPayer = (numero: string | null): string =>
  `${numero ? `Depuis le compte ${numero}, vers` : "Vers"} un bénéficiaire déjà inscrit dans AccèsD. Chaque opération attend votre approbation ; elle ne s'exécute qu'une fois.`;
