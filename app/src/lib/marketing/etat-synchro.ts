/**
 * État de la synchro des pubs (L2A-40) : compteur d'échecs consécutifs et dernière réussite, par organisation et par
 * plateforme (AppSetting `pub:synchro:echecs:<plateforme>`, JSON). Écrit par /api/worker/ads-sync après chaque passage ;
 * lu par le bandeau « données en retard » de /pubs et /marketing et par la lecture MCP marketing.etatSynchroPubs.
 * À 2 échecs de suite, ou plus de 12 h sans réussite, l'admin est prévenu (texto + cloche, au plus une fois par jour).
 */
import { reglagesDe } from "@/lib/reglages";
import { journal } from "@/lib/journal";

export type PlateformePub = "meta" | "google";
export const PLATEFORMES_PUB: PlateformePub[] = ["meta", "google"];
const NOMS: Record<PlateformePub, string> = { meta: "Meta", google: "Google Ads" };

export const SEUIL_ECHECS = 2;
export const RETARD_MAX_MS = 12 * 3600_000;
const DELAI_ALERTE_MS = 24 * 3600_000;

export interface EtatSynchro {
  echecs: number;
  derniereReussite: string | null;
  premierEchec: string | null;
  dernierMessage: string | null;
}

export const cleEtatSynchro = (p: PlateformePub) => `pub:synchro:echecs:${p}`;

const VIDE: EtatSynchro = { echecs: 0, derniereReussite: null, premierEchec: null, dernierMessage: null };

export function lireEtatSynchro(brut: string | null | undefined): EtatSynchro {
  if (!brut) return { ...VIDE };
  try {
    const o = JSON.parse(brut) as Partial<EtatSynchro>;
    return {
      echecs: Number.isFinite(o.echecs) ? Math.max(0, Math.round(o.echecs as number)) : 0,
      derniereReussite: typeof o.derniereReussite === "string" ? o.derniereReussite : null,
      premierEchec: typeof o.premierEchec === "string" ? o.premierEchec : null,
      dernierMessage: typeof o.dernierMessage === "string" ? o.dernierMessage : null,
    };
  } catch {
    return { ...VIDE };
  }
}

export function apresReussite(_etat: EtatSynchro, maintenant: Date): EtatSynchro {
  return { echecs: 0, derniereReussite: maintenant.toISOString(), premierEchec: null, dernierMessage: null };
}

export function apresEchec(etat: EtatSynchro, message: string, maintenant: Date): EtatSynchro {
  return {
    echecs: etat.echecs + 1,
    derniereReussite: etat.derniereReussite,
    premierEchec: etat.premierEchec ?? maintenant.toISOString(),
    dernierMessage: message.slice(0, 200),
  };
}

/**
 * Données en retard : au moins un échec en cours ET (2 échecs de suite, ou dernière réussite il y a plus de 12 h).
 * `depuis` = dernière réussite connue (sinon premier échec).
 */
export function retardSynchro(etat: EtatSynchro, maintenant: Date): { depuis: string | null } | null {
  if (etat.echecs < 1) return null;
  const vieille = etat.derniereReussite ? maintenant.getTime() - new Date(etat.derniereReussite).getTime() > RETARD_MAX_MS : false;
  if (etat.echecs < SEUIL_ECHECS && !vieille) return null;
  return { depuis: etat.derniereReussite ?? etat.premierEchec };
}

/** Une coupure VOULUE (interrupteur .env) n'est pas un échec : pas de compteur ni d'alerte. */
export function estCoupureVoulue(message: string): boolean {
  return /coupée \(META_INSIGHTS_ENABLED=false\)/.test(message);
}

/**
 * Enregistre le résultat d'un passage pour l'organisation `orgId` (appeler DANS son contexte : l'alerte part par
 * texterAdmin, qui suit l'organisation active). Au mieux : une erreur ici ne casse jamais la synchro.
 */
export async function noterResultatSynchro(orgId: string, plateforme: PlateformePub, erreur: string | null, maintenant: Date = new Date()): Promise<EtatSynchro | null> {
  try {
    if (erreur && estCoupureVoulue(erreur)) return null;
    const r = reglagesDe(orgId);
    const cle = cleEtatSynchro(plateforme);
    const avant = lireEtatSynchro(await r.lire(cle));
    const apres = erreur ? apresEchec(avant, erreur, maintenant) : apresReussite(avant, maintenant);
    await r.ecrire(cle, JSON.stringify(apres));
    const retard = erreur ? retardSynchro(apres, maintenant) : null;
    if (retard) {
      const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
      const depuis = retard.depuis ? ` (dernière réussite : ${new Date(retard.depuis).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "short", timeStyle: "short" })})` : "";
      await texterAdmin(
        `⚠️ Synchro des pubs ${NOMS[plateforme]} en échec ${apres.echecs} fois de suite${depuis} : ${apres.dernierMessage ?? "erreur"}. Les chiffres de /pubs et /marketing sont en retard. ${lienCrm("/pubs")}`,
        { cle: `pub:synchro:${plateforme}`, delaiMs: DELAI_ALERTE_MS, equipe: false },
      );
    }
    return apres;
  } catch (e) {
    journal.warn(`[ads-sync] état de la synchro ${plateforme} non enregistré`, (e as Error).message);
    return null;
  }
}

export interface EtatSynchroPub extends EtatSynchro {
  plateforme: PlateformePub;
  nom: string;
  enRetard: boolean;
  retardDepuis: string | null;
}

/** État des deux plateformes pour une organisation (bandeau, MCP). Plateforme jamais synchronisée = état vide. */
export async function etatSynchroPubs(orgId: string, maintenant: Date = new Date()): Promise<EtatSynchroPub[]> {
  const lignes = await reglagesDe(orgId).parCles(PLATEFORMES_PUB.map(cleEtatSynchro));
  const parCle = new Map(lignes.map((l) => [l.key, l.value]));
  return PLATEFORMES_PUB.map((p) => {
    const e = lireEtatSynchro(parCle.get(cleEtatSynchro(p)));
    const retard = retardSynchro(e, maintenant);
    return { ...e, plateforme: p, nom: NOMS[p], enRetard: !!retard, retardDepuis: retard?.depuis ?? null };
  });
}
