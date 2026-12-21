/**
 * Finances privées (plan 20) — application côté serveur de lib/finances-privees/regle.ts.
 * Voir la règle pour le pourquoi. Toute nouvelle entrée vers la banque ou les services du poste local passe par ici.
 */
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import {
  MESSAGE_FINANCES_PRIVEES, configFinances, estResponsable, orgFinancesPrivees, peutVoirBanque, type IdentiteFinances,
} from "./regle";

export { MESSAGE_FINANCES_PRIVEES };

export class FinancesPrivees extends Error {
  constructor() {
    super(MESSAGE_FINANCES_PRIVEES);
    this.name = "FinancesPrivees";
  }
}

export const config = () => configFinances(process.env, ORG_OPERATEUR_ID);

export const estResponsableFinances = (u: IdentiteFinances | null | undefined) => estResponsable(u, config(), ORG_OPERATEUR_ID);
export const peutVoirBanqueDe = (u: IdentiteFinances | null | undefined) => peutVoirBanque(u, config(), ORG_OPERATEUR_ID);
export const estOrgFinancesPrivees = (orgId: string | null | undefined) => orgFinancesPrivees(orgId, config(), ORG_OPERATEUR_ID);

async function utilisateur() {
  const { currentUser } = await import("@/lib/session");
  return currentUser();
}

/** Banque (comptes, transactions, rapprochement, import) : lève FinancesPrivees si l'utilisateur courant n'y a pas droit. */
export async function exigerAccesBanque(): Promise<void> {
  if (!peutVoirBanqueDe(await utilisateur())) throw new FinancesPrivees();
}

/** Services du poste local (portail bancaire, portail de paie, Revenu Québec) : responsable de l'organisation privée SEULEMENT. */
export async function exigerResponsableFinances(): Promise<void> {
  if (!estResponsableFinances(await utilisateur())) throw new FinancesPrivees();
}

export async function accesBanqueCourant(): Promise<boolean> {
  return peutVoirBanqueDe(await utilisateur());
}

export async function responsableCourant(): Promise<boolean> {
  return estResponsableFinances(await utilisateur());
}

/** Préfixes des outils des services du poste local (plan 20, phases 2+) : toujours privés. */
const PREFIXES_SERVICES = ["action:compta_chrome.", "action:banque_chrome.", "action:employeur_d.", "action:revenu_quebec."];

/** Demande d'approbation qui touche la banque ou les services du poste local (lue par /securite/approbations). */
export async function outilBanquePrive(outil: string): Promise<boolean> {
  if (PREFIXES_SERVICES.some((p) => outil.startsWith(p))) return true;
  if (!outil.startsWith("action:")) return false;
  const { CATALOGUE_PAR_NOM } = await import("@/lib/mcp/pont/catalogue");
  return CATALOGUE_PAR_NOM.get(outil.slice("action:".length))?.banquePrivee === true;
}
