/**
 * Plan 20 étape 2 : import automatique des transactions bancaires (cœur, sans session ni rôle).
 * - L'ACTION interactive (treso-actions.ts) ajoute le contrôle « l'administrateur désigné seulement » avant d'appeler ceci.
 * - La tâche QUOTIDIENNE (worker, organisation opératrice) l'appelle directement : l'acteur est le système.
 */
import type { Prisma } from "@prisma/client";
import { ignorerErreur, journal } from "@/lib/journal";
import { importerTransactionsBanque } from "@/lib/accounting/bank";
import { rapprocherCompte } from "@/lib/banque/rapprochement";
import { telechargerTransactions, type Site } from "./client";
import { config } from "@/lib/finances-privees/verrou";

type Db = Prisma.TransactionClient;

export interface BilanImport {
  ok: boolean;
  ajoutees: number;
  ignorees: number;
  sessionsExpirees: string[];
  /** Un site n'a pas pu être lu (maintenance de la banque, poste local éteint) : à reprendre plus tard. */
  incomplet?: boolean;
  error?: string;
}

export async function importerTransactionsAutoCore(db: Db, organizationId: string): Promise<BilanImport> {
  // Le poste local ne sert QUE les comptes de Exemple : aucune autre entreprise ne peut tirer ces transactions.
  if (organizationId !== config().orgId) return { ok: false, ajoutees: 0, ignorees: 0, sessionsExpirees: [], error: "Service réservé à l'entreprise opératrice." };
  const comptes = await db.bankAccount.findMany({ where: { sourceChrome: { not: null } } });
  if (comptes.length === 0) return { ok: false, ajoutees: 0, ignorees: 0, sessionsExpirees: [], error: "Aucun compte relié au portail bancaire." };

  const parSite = new Map<string, typeof comptes>();
  for (const c of comptes) {
    const s = c.sourceChrome as string;
    const l = parSite.get(s) ?? [];
    l.push(c);
    parSite.set(s, l);
  }

  let ajoutees = 0, ignorees = 0, incomplet = false;
  const sessionsExpirees: string[] = [];
  for (const [site, liste] of parSite) {
    // Un compte jamais importé (ex. nouvelle carte reliée) = tout l'historique du site (dédoublonné à l'import).
    const dates = liste.map((c) => c.dernierImport);
    const depuis = dates.length && dates.every(Boolean) ? new Date(Math.min(...(dates as Date[]).map((d) => d.getTime()))) : undefined;
    const depuisStr = depuis ? depuis.toISOString().slice(0, 10) : undefined;
    const r = await telechargerTransactions(site as Site, depuisStr);
    if (!r.ok || r.error) {
      if (r.session === "expiree") sessionsExpirees.push(site);
      else incomplet = true; // maintenance, service injoignable… : repris plus tard
      journal.warn(`[import-auto] ${site} : ${r.error ?? r.session ?? "échec"}`);
      continue;
    }
    for (const compteBanque of r.comptes ?? []) {
      const cible = liste.find((c) => c.refExterne === compteBanque.refExterne);
      if (!cible) {
        journal.warn(`[import-auto] ${site} : folio ${compteBanque.refExterne} sans compte CRM relié`);
        continue;
      }
      // Phase 2b : le solde affiché par le portail (trésorerie en direct, contrôle banque = grand livre).
      if (typeof compteBanque.solde === "number" && Number.isFinite(compteBanque.solde)) {
        await db.bankAccount.update({ where: { id: cible.id }, data: { soldeBanque: compteBanque.solde, soldeLe: new Date() } });
      }
      const res = await importerTransactionsBanque(
        db, organizationId, cible.id, site,
        compteBanque.transactions.map((t) => ({ refBanque: t.refBanque, date: new Date(t.date), description: t.description, montant: t.montant })),
      );
      ajoutees += res.ajoutees;
      ignorees += res.ignorees;
      // Étape 3 : catalogue et relie tout de suite ce qui correspond à une pièce déjà saisie (jamais de doublon).
      if (res.ajoutees) {
        const b = await rapprocherCompte(db, cible.id);
        journal.info(`[import-auto] ${site} ${compteBanque.refExterne} : ${b.liees} liée(s) d'office, ${b.proposees} à confirmer, ${b.aClasser} à classer.`);
      }
    }
  }
  // Virements clients : nouvelles entrées → un passage tout de suite (job VIREMENTS_CLIENTS, au mieux).
  if (ajoutees) {
    const { planifierApresImport } = await import("@/lib/banque/virements-clients");
    await planifierApresImport(organizationId).catch(ignorerErreur("import-auto"));
  }
  return { ok: true, ajoutees, ignorees, sessionsExpirees, ...(incomplet ? { incomplet } : {}) };
}

export interface EtatImportQuotidien {
  /** Jour (heure de Québec, AAAA-MM-JJ) du dernier import RÉUSSI. */
  lastRun?: string;
  /** Dernier essai (ms) : un essai raté (maintenance, session expirée, poste local éteint) est repris 1 h plus tard. */
  lastTry?: number;
  /** Jour de la dernière alerte « session expirée » (une seule par jour). */
  alerteLe?: string;
}

export const HEURE_IMPORT = 6; // heure de Québec : après la maintenance de nuit des banques
export const HEURE_ALERTE = 8; // pas de texto « reconnecte-toi » avant 8 h
export const REPRISE_MS = 60 * 60 * 1000;

/** Décision pure (testée) : faut-il texter l'admin pour une session expirée ? Une fois par jour, jamais avant 8 h. */
export function alerteDue(etat: EtatImportQuotidien, jourQuebec: string, heureQuebec: number): boolean {
  return heureQuebec >= HEURE_ALERTE && etat.alerteLe !== jourQuebec;
}

/**
 * Décision pure (testée) : l'import échoue sans session expirée (service du poste local en erreur, injoignable) et rien n'est
 * entré depuis au moins 2 jours → l'admin est avisé, une fois par jour. Sans ça la panne restait muette (du 2026-11-28 au
 * 2026-11-30, le dépôt d'un client n'a jamais été vu).
 */
export function panneDue(etat: EtatImportQuotidien, jourQuebec: string, heureQuebec: number): boolean {
  if (!etat.lastRun || !alerteDue(etat, jourQuebec, heureQuebec)) return false;
  const jours = Math.round((Date.parse(`${jourQuebec}T00:00:00Z`) - Date.parse(`${etat.lastRun}T00:00:00Z`)) / 86_400_000);
  return jours >= 2;
}

/** Décision pure (testée) : faut-il tenter l'import maintenant ? */
export function importDu(etat: EtatImportQuotidien, jourQuebec: string, heureQuebec: number, maintenantMs: number): boolean {
  if (heureQuebec < HEURE_IMPORT) return false;
  if (etat.lastRun === jourQuebec) return false;
  if (etat.lastTry && maintenantMs - etat.lastTry < REPRISE_MS) return false;
  return true;
}

/**
 * Tâche quotidienne (worker, organisation opératrice) : importe les transactions une fois par jour, à partir de 6 h
 * (heure de Québec). Essai raté = repris 1 h plus tard ; session expirée = l'admin alerté une fois par jour.
 * Acteur = système (pas de session) ; le verrou « L'admin seulement » protège l'action interactive, pas cette tâche.
 */
export async function importBancaireQuotidien(now = new Date()): Promise<BilanImport | null> {
  const { reglagesOrg } = await import("@/lib/reglages");
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { texterAdminSeulement } = await import("@/lib/notify-admin");
  const { partiesQuebec } = await import("@/lib/fuseau-quebec");
  const KEY = "importBancaire:etat";
  const q = partiesQuebec(now);
  const jour = `${q.annee}-${String(q.mois).padStart(2, "0")}-${String(q.jour).padStart(2, "0")}`;
  const reglages = await reglagesOrg();
  const setting = await reglages.lire(KEY);
  const etat: EtatImportQuotidien = setting !== null ? JSON.parse(setting) : {};
  if (!importDu(etat, jour, q.heure, now.getTime())) return null;

  const { db, orgId } = await prismaOrg();
  const bilan = await importerTransactionsAutoCore(db, orgId);
  // Réussi = au moins un site joint sans session expirée. « Aucun compte relié » n'est pas un échec à reprendre.
  const aucunCompte = !bilan.ok && bilan.sessionsExpirees.length === 0;
  const reussi = bilan.ok && bilan.sessionsExpirees.length === 0 && !bilan.incomplet;
  const suivant: EtatImportQuotidien = { ...etat, lastTry: now.getTime() };
  if (reussi || aucunCompte) suivant.lastRun = jour;
  if (bilan.sessionsExpirees.length && alerteDue(etat, jour, q.heure)) {
    suivant.alerteLe = jour;
    await texterAdminSeulement(`Exemple — reconnecte ${bilan.sessionsExpirees.join(", ")} sur le poste local (Exemple-Compta) : import des transactions en attente.`).catch(ignorerErreur("import-bancaire"));
  }
  else if (!reussi && !aucunCompte && panneDue(etat, jour, q.heure)) {
    suivant.alerteLe = jour;
    await texterAdminSeulement(`Exemple — l'import des transactions bancaires ne passe plus depuis le ${etat.lastRun} (service du poste local en erreur) : les virements des clients ne sont pas vus. Ouvre Exemple-Compta sur le poste local.`).catch(ignorerErreur("import-bancaire"));
  }
  await reglages.ecrire(KEY, JSON.stringify(suivant));
  if (bilan.ajoutees) journal.info(`[import-auto] ${bilan.ajoutees} transaction(s) importée(s), ${bilan.ignorees} déjà présentes.`);
  return bilan;
}
