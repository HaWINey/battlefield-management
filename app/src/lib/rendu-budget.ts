import { journal } from "@/lib/journal";
/**
 * Garde-fous des rendus IA payés via OpenRouter — le crédit appartient à un
 * tiers et sert aussi à l'estimation de coûts, au scan de factures et à la
 * qualification des leads. Compteurs tirés de l'AuditLog (survivent aux
 * redémarrages, aucune table de plus) :
 *
 *   RENDU_MAX_PAR_HEURE         rendus / heure / utilisateur   (défaut 30)
 *   RENDU_MAX_PAR_HEURE_GLOBAL  rendus / heure, tous comptes   (défaut 60)
 *   RENDU_BUDGET_MENSUEL_USD    somme des usage.cost du mois   (défaut 25 $ US)
 *   RENDU_RESERVE_CREDIT_USD    crédit OpenRouter jamais entamé par les rendus,
 *                               réservé aux autres outils IA   (défaut 20 $ US)
 *
 * Chaque rendu OpenRouter réussi = une entrée AuditLog :
 *   entityType USER, entityId = l'utilisateur, action CREATE,
 *   summary « Rendu IA — <modèle> — <coût> $ US », changes = détail (coût réel,
 *   jetons, x-generation-id…). Les échecs ne sont pas facturés, donc pas comptés.
 * Une RETOUCHE est un rendu complet : même entrée, même compteurs, même
 * plafond. Sa lignée (photo d'origine, parent, profondeur) est dans `changes`.
 */

import { prismaOrg } from "@/lib/organisation/db";
import { creditRestantOpenRouter } from "@/lib/openrouter-images";

export const PREFIXE_AUDIT_RENDU = "Rendu IA —";

const envNombre = (nom: string, defaut: number): number => {
  const n = Number(process.env[nom]);
  return isFinite(n) && n > 0 ? n : defaut;
};

export const LIMITES_RENDU = {
  parHeureUtilisateur: envNombre("RENDU_MAX_PAR_HEURE", 30),
  parHeureGlobal: envNombre("RENDU_MAX_PAR_HEURE_GLOBAL", 60),
  budgetMensuelUsd: envNombre("RENDU_BUDGET_MENSUEL_USD", 25),
  reserveCreditUsd: envNombre("RENDU_RESERVE_CREDIT_USD", 20),
};

const usd = (v: number) =>
  new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + " $ US";

/** 1er du mois courant, 00 h heure de Québec (America/Toronto), en UTC. */
export function debutMoisQuebec(maintenant = new Date()): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit" })
      .formatToParts(maintenant)
      .map((x) => [x.type, x.value]),
  );
  const minuitUtc = Date.UTC(Number(p.year), Number(p.month) - 1, 1);
  // Décalage du fuseau à cette date (4 h l'été, 5 h l'hiver).
  const vu = (tz: string) => new Date(new Date(minuitUtc).toLocaleString("en-US", { timeZone: tz })).getTime();
  return new Date(minuitUtc + (vu("UTC") - vu("America/Toronto")));
}

export function moisSuivantLibelle(maintenant = new Date()): string {
  const d = new Date(debutMoisQuebec(maintenant).getTime() + 32 * 86_400_000);
  return `le 1er ${new Intl.DateTimeFormat("fr-CA", { month: "long", timeZone: "America/Toronto" }).format(d)}`;
}

const filtreRendus = { entityType: "USER" as const, action: "CREATE" as const, summary: { startsWith: PREFIXE_AUDIT_RENDU } };

/** Dépense réelle (somme des usage.cost) des rendus OpenRouter du mois courant. */
export async function depenseRendusMois(): Promise<number> {
  const lignes = await (await prismaOrg()).db.auditLog.findMany({
    where: { ...filtreRendus, createdAt: { gte: debutMoisQuebec() } },
    select: { changes: true },
  });
  return lignes.reduce((s, l) => {
    const c = Number((l.changes as { coutUsd?: unknown } | null)?.coutUsd);
    return s + (isFinite(c) ? c : 0);
  }, 0);
}

export type VerdictBudget = { ok: true; depenseMois: number } | { ok: false; status: number; error: string };

/**
 * Vérifie TOUTES les limites avant de lancer un rendu payant.
 * `estimationUsd` = coût estimé du rendu demandé (catalogue).
 *
 * COURSE ACCEPTÉE (choix délibéré, pas un oubli) : la vérification et la
 * journalisation ne sont pas atomiques. Deux rendus lancés au même instant
 * peuvent tous deux passer avant d'être comptés — dépassement théorique de
 * quelques cents (≈ 0,04-0,14 $ par rendu simultané). Acceptable avec deux
 * utilisateurs ; un verrou (advisory lock Postgres ou file d'attente)
 * deviendrait utile seulement avec beaucoup d'utilisateurs simultanés.
 */
export async function verifierBudgetRendu(
  userId: string,
  estimationUsd: number,
  /** Appelé avant chaque requête de lecture du crédit OpenRouter (comptage des appels IA du jour du rendu). */
  avantRequeteCredit?: (tentative: number) => Promise<void>,
): Promise<VerdictBudget> {
  const depuisUneHeure = new Date(Date.now() - 60 * 60 * 1000);
  const recents = await (await prismaOrg()).db.auditLog.findMany({
    where: { ...filtreRendus, createdAt: { gte: depuisUneHeure } },
    select: { userId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  const minutesAvantCreneau = (dates: Date[]) =>
    Math.max(1, Math.ceil((dates[0].getTime() + 60 * 60 * 1000 - Date.now()) / 60_000));

  const miens = recents.filter((r) => r.userId === userId).map((r) => r.createdAt);
  if (miens.length >= LIMITES_RENDU.parHeureUtilisateur) {
    const m = minutesAvantCreneau(miens);
    return { ok: false, status: 429, error: `Limite atteinte : ${LIMITES_RENDU.parHeureUtilisateur} rendus par heure par utilisateur. Réessayez dans environ ${m} minute${m > 1 ? "s" : ""}.` };
  }
  if (recents.length >= LIMITES_RENDU.parHeureGlobal) {
    const m = minutesAvantCreneau(recents.map((r) => r.createdAt));
    return { ok: false, status: 429, error: `Limite atteinte : ${LIMITES_RENDU.parHeureGlobal} rendus par heure pour toute l'équipe. Réessayez dans environ ${m} minute${m > 1 ? "s" : ""}.` };
  }

  const depenseMois = await depenseRendusMois();
  if (depenseMois + estimationUsd > LIMITES_RENDU.budgetMensuelUsd) {
    return {
      ok: false,
      status: 429,
      error: `Budget mensuel des rendus IA atteint (${usd(depenseMois)} sur ${usd(LIMITES_RENDU.budgetMensuelUsd)}). Les autres outils IA ne sont pas touchés. Renouvellement ${moisSuivantLibelle()}.`,
    };
  }

  // Réserve : les rendus ne doivent jamais entamer le crédit des autres outils IA.
  const credit = await creditRestantOpenRouter(undefined, avantRequeteCredit);
  if (credit === null) {
    return { ok: false, status: 503, error: "Impossible de vérifier le crédit OpenRouter pour l'instant — rendu non lancé. Réessayez dans une minute." };
  }
  if (credit - estimationUsd < LIMITES_RENDU.reserveCreditUsd) {
    return {
      ok: false,
      status: 402,
      error: `Crédit OpenRouter presque épuisé (${usd(credit)} restants) : les rendus sont suspendus pour préserver l'estimation de coûts, le scan de factures et la qualification des leads. Prévenez le propriétaire du compte OpenRouter.`,
    };
  }

  return { ok: true, depenseMois };
}

/** Lignée d'une version dans la chaîne de retouches. */
export interface LigneeRendu {
  /** Fichier de la photo d'origine compressée (référence de toutes les retouches). */
  source: string | null;
  /** Fichier de la version retouchée (null pour le rendu initial). */
  parent: string | null;
  /** 0 = rendu initial, 1 = 1re retouche, 2 = retouche d'une retouche… */
  profondeur: number;
  /** Ce que l'utilisateur a demandé de changer (retouches seulement). */
  consigne: string | null;
}

export interface RenduJournalise extends LigneeRendu {
  cle: string;
  modele: string;
  fichier: string;
}

/**
 * Retrouve dans l'AuditLog le rendu qui a produit `fichier` : modèle, photo
 * d'origine et profondeur viennent de là (jamais du navigateur), ce qui
 * garantit qu'une retouche repart de la VRAIE photo d'origine de la chaîne.
 */
export async function trouverRenduJournalise(fichier: string): Promise<RenduJournalise | null> {
  const l = await (await prismaOrg()).db.auditLog.findFirst({
    where: { ...filtreRendus, changes: { path: ["fichier"], equals: fichier } },
    select: { changes: true },
  });
  const c = (l?.changes ?? null) as Record<string, unknown> | null;
  if (!c || typeof c.cle !== "string" || typeof c.modele !== "string") return null;
  return {
    cle: c.cle,
    modele: c.modele,
    fichier,
    source: typeof c.source === "string" ? c.source : null,
    parent: typeof c.parent === "string" ? c.parent : null,
    profondeur: typeof c.profondeur === "number" ? c.profondeur : 0,
    consigne: typeof c.consigne === "string" ? c.consigne : null,
  };
}

/** Enregistre un rendu OpenRouter réussi (compteur + coût réel). Ne jette jamais. */
export async function journaliserRendu(args: {
  user: { id: string; name?: string | null; email?: string | null };
  cle: string;
  modele: string;
  coutUsd: number | null;
  estimationUsd: number;
  jetons: { entree: number | null; sortie: number | null; image: number | null };
  generationId: string | null;
  fournisseurAmont: string | null;
  dureeMs: number;
  fichier: string | null;
  tailleOctets: number | null;
  lignee: LigneeRendu;
}): Promise<void> {
  // Coût réel manquant (rare) → on compte l'estimation pour ne pas sous-estimer le budget.
  const cout = args.coutUsd ?? args.estimationUsd;
  try {
    const { db, orgId } = await prismaOrg();
    await db.auditLog.create({
      data: {
        organizationId: orgId,
        entityType: "USER",
        entityId: args.user.id,
        action: "CREATE",
        userId: args.user.id,
        userName: args.user.name ?? args.user.email ?? "—",
        summary: `${PREFIXE_AUDIT_RENDU} ${args.modele} — ${new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(cout)} $ US`,
        changes: {
          type: "rendu-ia",
          fournisseur: "openrouter",
          cle: args.cle,
          modele: args.modele,
          coutUsd: cout,
          coutReel: args.coutUsd !== null,
          estimationUsd: args.estimationUsd,
          jetonsEntree: args.jetons.entree,
          jetonsSortie: args.jetons.sortie,
          jetonsImage: args.jetons.image,
          generationId: args.generationId,
          fournisseurAmont: args.fournisseurAmont,
          dureeMs: args.dureeMs,
          fichier: args.fichier,
          tailleOctets: args.tailleOctets,
          retouche: args.lignee.profondeur > 0,
          source: args.lignee.source,
          parent: args.lignee.parent,
          profondeur: args.lignee.profondeur,
          consigne: args.lignee.consigne,
        },
      },
    });
  } catch (e) {
    journal.error("[rendu] journalisation AuditLog échouée", e);
  }
}

/** Seuils d'avertissement affichés sur la page Rendus IA. */
export const SEUIL_ALERTE_DEPENSE = 0.8; // 80 % du plafond mensuel
export const SEUIL_ALERTE_SOLDE_USD = 30; // proche de la réserve (20 $ par défaut)

export interface EtatBudgetRendus {
  depenseMois: number;
  plafondUsd: number;
  /** Fraction du plafond qui déclenche l'avertissement (0,8). */
  seuilAlerteDepense: number;
  reserveUsd: number;
  /** Date de remise à zéro du plafond : « 1er novembre ». */
  renouvellement: string;
  /**
   * Solde du compte OpenRouter — information financière d'un tiers :
   * présent SEULEMENT pour SUPERADMIN/ADMIN (undefined sinon), null si illisible.
   */
  solde?: number | null;
  /** Solde sous SEUIL_ALERTE_SOLDE_USD (calculé pour tous, sans révéler le montant). */
  soldeBas: boolean;
}

/**
 * État du budget pour la page Rendus IA. La dépense du mois vient de l'AuditLog
 * (temps réel) ; le solde OpenRouter est mis en cache 5 minutes.
 */
export async function etatBudgetRendus(voirSolde: boolean): Promise<EtatBudgetRendus> {
  const [depenseMois, solde] = await Promise.all([depenseRendusMois(), creditRestantOpenRouter(5 * 60_000)]);
  return {
    depenseMois,
    plafondUsd: LIMITES_RENDU.budgetMensuelUsd,
    seuilAlerteDepense: SEUIL_ALERTE_DEPENSE,
    reserveUsd: LIMITES_RENDU.reserveCreditUsd,
    renouvellement: moisSuivantLibelle().replace(/^le /, ""),
    ...(voirSolde ? { solde } : {}),
    soldeBas: solde !== null && solde < SEUIL_ALERTE_SOLDE_USD,
  };
}
