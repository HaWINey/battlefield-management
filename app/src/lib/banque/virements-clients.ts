/**
 * Virements clients — « un AI qui fait juste regarder les virements qui rentrent et les associe avec le client selon les
 * montants et noms » (demande de l'admin, 2026-11-30).
 *
 * Cœur SANS session (comme lib/banque/rapprochement.ts) : appelé par les actions gardées de
 * app/(app)/comptabilite/banque/virements-clients/actions.ts (chez Exemple : l'administrateur désigné seulement, peutVoirBanqueDe)
 * et par la tâche système VIREMENTS_CLIENTS (worker, organisation du job).
 *
 *  attendus()   : ce que les clients doivent en ce moment (dépôts non reçus, prochains versements des soumissions
 *                 acceptées, soldes des factures envoyées / en retard) ;
 *  candidats()  : entrées d'argent des 45 derniers jours, ni reliées ni ignorées ni déjà confirmées ;
 *  règles       : lib/banque/virements-score.ts (pures, testées) ; l'IA ne fait que DÉPARTAGER (jamais SÛR) ;
 *  passage      : SÛR sur un DÉPÔT → dépôt marqué reçu (indicateur interne) ; tout le reste = proposition à confirmer.
 *                 JAMAIS d'écriture comptable, de paiement ni de facture payée ici.
 */
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, ScheduledJob } from "@prisma/client";
import { Prisma as P } from "@prisma/client";
import { journal, ignorerErreur } from "@/lib/journal";
import { cataloguer, type CategorieBanque } from "./cataloguer";
import { calculerPaye, entreesPaye } from "./paye-projet";
import {
  proposerRapprochements, validerAvisIa, SEUIL_IA,
  type Attendu, type AvisIa, type Niveau, type Proposition, type TxCandidat,
} from "./virements-score";
import {
  lireRapprochementClient, memeProposition,
  type ConfirmationStockee, type PropositionStockee, type RapprochementClient, type RefAttendu,
} from "./virements-etat";

export { proposerRapprochements } from "./virements-score";
export type { Attendu, Niveau, Proposition } from "./virements-score";

type Db = PrismaClient;
const r2 = (n: number) => Math.round(n * 100) / 100;
const JOUR_MS = 86_400_000;
export const JOURS_CANDIDATS = 45;
export const TYPE_JOB = "VIREMENTS_CLIENTS";
export const OUTIL_IA = "virements_clients";
export const CHEMIN_PAGE = "/comptabilite/banque/virements-clients";
const MODELE_IA = "anthropic/claude-haiku-4.5";
/** Catégories du relevé qui ne sont jamais le paiement d'un client. */
const JAMAIS_CLIENT: ReadonlySet<CategorieBanque> = new Set(["TRANSFERT_INTERNE", "PAIEMENT_CARTE", "INTERETS", "PERSONNEL", "FRAIS_BANCAIRES", "PAIE", "GOUVERNEMENT"]);
const STATUTS_PROJET_ACTIFS = ["PLANIFIE", "EN_COURS", "EN_PAUSE", "TERMINE"] as const;

export interface ContactAttendu { nom: string; courriel: string | null; telephone: string | null }
export interface AttenduDetaille extends Attendu {
  contacts: ContactAttendu[];
  raisonSociale: string | null;
  numeroSoumission: string | null;
  numeroFacture: string | null;
}

// ── Attendus ─────────────────────────────────────────────────────────────────

const contactsDe = (l: { nom: string; email: string | null; telephone: string | null }[]): ContactAttendu[] =>
  l.filter((c) => c.nom?.trim()).map((c) => ({ nom: c.nom.trim(), courriel: c.email, telephone: c.telephone }));

/** Tout ce que les clients doivent en ce moment (organisation du client `db`). */
export async function attendus(db: Db): Promise<AttenduDetaille[]> {
  const selClient = { id: true, name: true, type: true, email: true, phone: true, contacts: { select: { nom: true, email: true, telephone: true } } } as const;
  const [projets, factures] = await Promise.all([
    db.project.findMany({
      where: { status: { in: [...STATUTS_PROJET_ACTIFS] }, paye: false, archivedAt: null },
      select: {
        id: true, name: true, client: { select: selClient }, lead: { select: { contacts: { select: { nom: true, email: true, telephone: true } } } },
        demarrage: { select: { acompteMontant: true, acompteRecuLe: true, dateSignature: true } },
        quotes: { where: { status: "ACCEPTE" }, select: { numero: true, signedName: true, signedAt: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      },
    }),
    db.invoice.findMany({
      where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
      select: {
        id: true, numero: true, date: true, total: true, projectId: true, project: { select: { name: true } }, quote: { select: { numero: true, signedName: true } },
        client: { select: selClient }, payments: { where: { sens: "RECU" }, select: { montant: true } },
      },
    }),
  ]);

  const out: AttenduDetaille[] = [];
  const nomsClient = (c: { name: string; contacts: { nom: string }[] }, extra: (string | null | undefined)[] = []) =>
    [...new Set([c.name, ...c.contacts.map((x) => x.nom), ...extra].filter((x): x is string => !!x?.trim()))];
  const raisonSociale = (c: { type: string; name: string }) => (c.type === "COMMERCIAL" || c.type === "INSTITUTIONNEL" ? c.name : null);

  // Factures ouvertes : solde = total − paiements reçus.
  const soldesParProjet = new Map<string, number[]>();
  for (const f of factures) {
    const solde = r2(Number(f.total) - f.payments.reduce((s, p) => s + Number(p.montant), 0));
    if (solde <= 0.005) continue;
    if (f.projectId) soldesParProjet.set(f.projectId, [...(soldesParProjet.get(f.projectId) ?? []), solde]);
    out.push({
      id: `FACTURE:${f.id}`, type: "FACTURE", clientId: f.client.id, clientNom: f.client.name,
      noms: nomsClient(f.client, [f.quote?.signedName]), projectId: f.projectId, projectNom: f.project?.name ?? null, invoiceId: f.id,
      montant: solde, libelle: `facture ${f.numero}`, numeros: [f.numero, ...(f.quote ? [f.quote.numero] : [])], depuis: f.date,
      contacts: contactsDe(f.client.contacts), raisonSociale: raisonSociale(f.client), numeroSoumission: f.quote?.numero ?? null, numeroFacture: f.numero,
    });
  }

  // Dépôts et versements des soumissions acceptées.
  const entrees = await entreesPaye(db, projets.map((p) => p.id));
  for (const p of projets) {
    const e = entrees.get(p.id);
    if (!e?.soumission) continue;
    // Toutes les soumissions signées du projet (lib/projects/soumissions-signees.ts) : noms des signataires et numéros.
    const q = p.quotes[0];
    const calc = calculerPaye(e);
    const base = {
      clientId: p.client.id, clientNom: p.client.name,
      noms: nomsClient(p.client, [...p.quotes.map((x) => x.signedName), ...(p.lead?.contacts.map((c) => c.nom) ?? [])]),
      projectId: p.id, projectNom: p.name, invoiceId: null,
      numeros: [e.soumission.numero, ...(e.autresSoumissions ?? []).map((x) => x.numero)], depuis: p.demarrage?.dateSignature ?? q?.signedAt ?? null,
      contacts: contactsDe([...p.client.contacts, ...(p.lead?.contacts ?? [])]), raisonSociale: raisonSociale(p.client),
      numeroSoumission: e.soumission.numero, numeroFacture: null,
    };
    const soldes = soldesParProjet.get(p.id) ?? [];
    // Une facture ouverte du même montant représente déjà cette demande : elle seule est attendue.
    const facturee = (m: number) => soldes.some((s) => Math.abs(s - m) < 0.005);
    const ps = p.demarrage;
    const depotAttendu = ps && ps.acompteMontant != null && !ps.acompteRecuLe ? r2(Number(ps.acompteMontant)) : null;
    const restants = calc.versements.filter((l) => l.reste > 0.005 && !(depotAttendu != null && l.rang === 1));
    if (depotAttendu != null && depotAttendu > 0 && !facturee(depotAttendu)) {
      out.push({ ...base, id: `DEPOT:${p.id}`, type: "DEPOT", montant: depotAttendu, libelle: "dépôt" });
    }
    restants.slice(0, depotAttendu != null ? 1 : 2).forEach((l, i) => {
      if (facturee(l.reste)) return;
      // Le dépôt (ou le premier versement restant) est le prochain ; celui d'après ne vient qu'en paire avec lui.
      const suivant = depotAttendu != null ? true : i > 0;
      out.push({
        ...base, id: `VERSEMENT:${p.id}:${l.rang}`, type: "VERSEMENT", montant: l.reste,
        libelle: l.libelle === "avenants" ? "avenants" : l.paye > 0 ? `reste du ${l.libelle}` : l.libelle,
        ...(suivant ? { seulementEnPaire: true } : {}),
      });
    });
  }
  return out;
}

// ── Candidats ────────────────────────────────────────────────────────────────

export interface TxDb {
  id: string;
  date: Date;
  montant: number;
  description: string;
  categorie: CategorieBanque;
  contrepartie: string | null;
  statut: string;
  lienType: string | null;
  bankAccountId: string;
  compteBancaire: string;
  compteGlId: string;
  etat: RapprochementClient;
}

async function entreesRecentes(db: Db, maintenant: Date, tout: boolean, txId?: string): Promise<TxDb[]> {
  const rows = await db.bankTransaction.findMany({
    where: {
      montant: { gt: 0 },
      bankAccount: { account: { type: { not: "PASSIF" } } }, // carte de crédit : jamais un client
      ...(txId
        ? { id: txId }
        : {
          date: { gte: new Date(maintenant.getTime() - JOURS_CANDIDATS * JOUR_MS) },
          ...(tout ? { OR: [{ statut: { in: ["A_CLASSER", "PROPOSE"] } }, { NOT: { rapprochementClient: { equals: P.AnyNull } } }] } : { statut: { in: ["A_CLASSER", "PROPOSE"] } }),
        }),
    },
    select: {
      id: true, date: true, montant: true, description: true, categorie: true, contrepartie: true, statut: true, lienType: true, rapprochementClient: true,
      bankAccountId: true, bankAccount: { select: { nom: true, accountId: true } },
    },
    orderBy: { date: "desc" },
  });
  return rows.map((t) => {
    const cat = t.categorie ? { categorie: t.categorie as CategorieBanque, contrepartie: t.contrepartie } : cataloguer(t.description, Number(t.montant));
    return {
      id: t.id, date: t.date, montant: Number(t.montant), description: t.description, categorie: cat.categorie, contrepartie: cat.contrepartie,
      statut: t.statut, lienType: t.lienType, bankAccountId: t.bankAccountId, compteBancaire: t.bankAccount.nom, compteGlId: t.bankAccount.accountId,
      etat: lireRapprochementClient(t.rapprochementClient),
    };
  });
}

/** Entrées d'argent des 45 derniers jours, pas encore reliées, ignorées ni confirmées pour un client. */
export async function candidats(db: Db, maintenant = new Date()): Promise<TxDb[]> {
  return (await entreesRecentes(db, maintenant, false)).filter((t) => !t.etat.confirmation && !JAMAIS_CLIENT.has(t.categorie));
}

const versCandidat = (t: TxDb): TxCandidat => ({ id: t.id, date: t.date, montant: t.montant, description: t.description, contrepartie: t.contrepartie, ecartes: t.etat.ecartes });
const refDe = (a: Attendu): RefAttendu => ({ id: a.id, type: a.type, projectId: a.projectId, invoiceId: a.invoiceId, clientId: a.clientId, clientNom: a.clientNom, libelle: a.libelle, montant: a.montant });

async function ecrireEtat(db: Db, txId: string, etat: RapprochementClient): Promise<void> {
  await db.bankTransaction.update({ where: { id: txId }, data: { rapprochementClient: etat as unknown as Prisma.InputJsonValue } });
}

// ── IA (renfort seulement) ───────────────────────────────────────────────────

/** Appel de l'IA, remplaçable dans les tests. Reçoit le texte du prompt, renvoie le texte de la réponse. */
export type AppelIa = (systeme: string, utilisateur: string) => Promise<string>;

const appelIaParDefaut: AppelIa = async (systeme, utilisateur) => {
  const { appelOpenRouterChat } = await import("@/lib/llm");
  const r = await appelOpenRouterChat({
    outil: OUTIL_IA, model: MODELE_IA, maxTokens: 150, temperature: 0, json: true, timeoutMs: 30_000,
    messages: [{ role: "system", content: systeme }, { role: "user", content: utilisateur }],
  });
  return r.contenu;
};

/**
 * Départage par l'IA : elle reçoit UNIQUEMENT la description, le montant et la date de la transaction, et la liste courte
 * des attendus plausibles (noms, libellé, montant). Réponse JSON validée ; échec ou doute → null (reste INCERTAIN).
 */
export async function departagerParIa(
  tx: { description: string; montant: number; date: Date },
  plausibles: { cle: string; noms: string[]; libelle: string; montant: number }[],
  appel: AppelIa = appelIaParDefaut,
): Promise<AvisIa | null> {
  if (!plausibles.length) return null;
  const { avecConsigneNonFiable, enveloppeNonFiable } = await import("@/lib/securite/non-fiable");
  const codes = plausibles.map((_, i) => `A${i + 1}`);
  const systeme = avecConsigneNonFiable(
    "Tu aides une entreprise de rénovation du Québec à reconnaître QUI a envoyé un virement reçu. On te donne la description " +
    "bancaire du virement et une courte liste de sommes attendues de clients (noms du client et de ses contacts). Le virement " +
    "peut venir d'un conjoint, d'un parent ou de l'entreprise du client. Choisis l'attendu qui correspond, ou null si rien ne " +
    "permet de trancher. Réponds UNIQUEMENT en JSON : {\"attenduId\": \"A1\" | null, \"confiance\": 0 à 1, \"raison\": \"courte\"}.",
  );
  const utilisateur = [
    enveloppeNonFiable("virement", tx.description, 300),
    `Montant : ${tx.montant.toFixed(2)} $ ; date : ${tx.date.toISOString().slice(0, 10)}`,
    "Attendus plausibles :",
    ...plausibles.map((p, i) => `${codes[i]} — ${p.noms.slice(0, 4).join(" / ")} — ${p.libelle} — ${p.montant.toFixed(2)} $`),
  ].join("\n");
  try {
    const { extractJson } = await import("@/lib/llm");
    const brut = extractJson<Record<string, unknown>>(await appel(systeme, utilisateur));
    const avis = validerAvisIa(brut, codes);
    if (!avis) return null;
    return { ...avis, attenduId: avis.attenduId ? plausibles[codes.indexOf(avis.attenduId)].cle : null };
  } catch (e) {
    journal.warn("[virements-clients] IA indisponible :", (e as Error).message);
    return null;
  }
}

// ── Passage ──────────────────────────────────────────────────────────────────

export interface BilanVirements {
  examinees: number;
  /** Dépôts marqués reçus automatiquement (SÛR) à ce passage. */
  auto: number;
  /** Nouvelles propositions à confirmer à ce passage. */
  nouvelles: number;
  /** Propositions en attente au total. */
  enAttente: number;
  ia: number;
  avis: boolean;
}

export interface OptionsPassage {
  maintenant?: Date;
  /** false = sans IA ; fonction = appel remplacé (tests). */
  ia?: AppelIa | false;
  /** Ne pas envoyer l'avis à l'admin (appel depuis l'écran : il regarde déjà). */
  sansAvis?: boolean;
}

/**
 * Un passage, dans l'organisation courante. Idempotent : une proposition inchangée n'est ni réécrite ni réannoncée ;
 * un dépôt n'est marqué reçu qu'une fois (marquerDepotRecu ne touche qu'un dépôt non reçu).
 */
export async function passerVirementsClients(o: OptionsPassage = {}): Promise<BilanVirements> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { db } = await prismaOrg();
  const maintenant = o.maintenant ?? new Date();
  const maintenantIso = maintenant.toISOString();
  const [tous, txs] = await Promise.all([attendus(db), candidats(db, maintenant)]);
  // Un choix fait à la main garde ses attendus : ni la transaction ni ces attendus ne sont réattribués.
  const manuels = txs.filter((t) => t.etat.proposition?.manuel);
  const prisManuels = new Set(manuels.flatMap((t) => t.etat.proposition!.attendus.map((a) => a.id)));
  const libres = tous.filter((a) => !prisManuels.has(a.id));
  const auto = txs.filter((t) => !t.etat.proposition?.manuel);
  const propositions = proposerRapprochements(auto.map(versCandidat), libres);
  const parId = new Map(libres.map((a) => [a.id, a]));
  const bilan: BilanVirements = { examinees: txs.length, auto: 0, nouvelles: 0, enAttente: manuels.length, ia: 0, avis: false };
  const annonces: string[] = [];

  for (const t of auto) {
    const p = propositions.find((x) => x.txId === t.id);
    let ids = p?.attenduIds ?? [];
    let niveau: Niveau | null = p?.niveau ?? null;
    let raison = p?.raison ?? "";
    let etat = t.etat;

    if (p?.aiderIa && o.ia !== false) {
      const plausibles = p.plausibles.map((cle) => {
        const as = cle.split("+").map((id) => parId.get(id)).filter((a): a is AttenduDetaille => !!a);
        return { cle, noms: [...new Set(as.flatMap((a) => [a.clientNom, ...a.noms]))], libelle: as.map((a) => a.libelle).join(" + "), montant: r2(as.reduce((s, a) => s + a.montant, 0)) };
      }).filter((x) => x.noms.length);
      const cle = `${t.id}|${plausibles.map((x) => x.cle).sort().join(",")}`;
      let avis: AvisIa | null = etat.ia?.cle === cle ? { attenduId: etat.ia.attenduId, confiance: etat.ia.confiance, raison: etat.ia.raison } : null;
      if (!avis) {
        avis = await departagerParIa(t, plausibles, typeof o.ia === "function" ? o.ia : undefined);
        bilan.ia++;
        if (avis) etat = { ...etat, ia: { cle, ...avis, le: maintenantIso } };
      }
      if (avis?.attenduId && avis.confiance >= SEUIL_IA) {
        ids = avis.attenduId.split("+");
        niveau = "PROBABLE"; // l'IA ne rend jamais une proposition SÛRE
        raison = `${raison} ; IA (${Math.round(avis.confiance * 100)} %) : ${avis.raison || "choix de l'IA"}`;
      }
    }

    const refs = ids.map((id) => parId.get(id)).filter((a): a is AttenduDetaille => !!a).map(refDe);
    const avant = etat.proposition;
    const nouvelle: PropositionStockee | null = niveau && refs.length
      ? { attendus: refs, niveau, raison, proposeLe: avant && memeProposition(avant, { attendus: refs, niveau, raison, proposeLe: "" }) ? avant.proposeLe : maintenantIso }
      : null;

    // SÛR sur un DÉPÔT seul : indicateur interne permis automatiquement (aucune écriture comptable).
    const depot = nouvelle?.niveau === "SUR" && refs.length === 1 && refs[0].type === "DEPOT" && refs[0].projectId ? refs[0] : null;
    if (depot) {
      const { marquerDepotRecu } = await import("@/lib/projects/depot");
      const r = await marquerDepotRecu(depot.projectId!, t.date);
      if (r.ok) {
        const confirmation: ConfirmationStockee = { attendus: refs, le: maintenantIso, auto: true, par: null };
        await ecrireEtat(db, t.id, { ...etat, proposition: nouvelle, confirmation });
        bilan.auto++;
        annonces.push(t.id);
        continue;
      }
      journal.warn(`[virements-clients] dépôt non marqué (${r.error ?? "?"}) : proposition à confirmer`);
    }

    if (nouvelle) bilan.enAttente++;
    if (!memeProposition(avant, nouvelle) || etat !== t.etat) {
      await ecrireEtat(db, t.id, { ...etat, proposition: nouvelle });
      if (nouvelle && !memeProposition(avant, nouvelle)) {
        bilan.nouvelles++;
        annonces.push(t.id);
      }
    }
  }

  if (annonces.length && !o.sansAvis) {
    bilan.avis = true;
    await aviserAdmin(bilan.auto + bilan.nouvelles, bilan.nouvelles, annonces).catch(ignorerErreur("virements-clients"));
  }
  if (bilan.auto || bilan.nouvelles) journal.info(`[virements-clients] ${bilan.auto} dépôt(s) marqué(s) reçu(s), ${bilan.nouvelles} proposition(s) nouvelle(s), ${bilan.enAttente} en attente.`);
  return bilan;
}

/** Texte de l'avis : AUCUN montant ni nom de client (texto). Exportée pour les tests. */
export function texteAvis(associes: number, aConfirmer: number, lien: string): string {
  const v = associes > 1 ? `${associes} virements associés à des clients` : `1 virement associé à un client`;
  return `💸 ${v}${aConfirmer ? `, ${aConfirmer} à confirmer` : ""} : ${lien}`;
}

async function aviserAdmin(associes: number, aConfirmer: number, txIds: string[]): Promise<void> {
  const { texterAdminSeulement, lienCrm } = await import("@/lib/notify-admin");
  const cle = createHash("sha1").update([...txIds].sort().join(",")).digest("hex").slice(0, 16);
  await texterAdminSeulement(texteAvis(associes, aConfirmer, lienCrm(CHEMIN_PAGE)), { cle: `virements-clients:${cle}`, proprietaireSeul: true });
}

// ── Décisions de l'humain (appelées par les actions gardées) ────────────────

export type ResultatDecision = { ok: true; message: string } | { ok: false; error: string };

/** Attendus à confirmer : ceux demandés (doivent être dus en ce moment) ou ceux de la proposition. */
async function attendusDemandes(db: Db, t: TxDb, ids: string[] | undefined): Promise<RefAttendu[] | string> {
  if (!ids?.length) {
    const p = t.etat.proposition;
    return p?.attendus.length ? p.attendus : "Aucune proposition pour ce virement : choisissez le client et la somme attendue.";
  }
  const dus = new Map((await attendus(db)).map((a) => [a.id, a]));
  const refs: RefAttendu[] = [];
  for (const id of [...new Set(ids)]) {
    const a = dus.get(id);
    if (!a) return "Cette somme n'est plus attendue (déjà reçue ou facture réglée) : actualisez la page.";
    refs.push(refDe(a));
  }
  return refs;
}

async function txPourDecision(db: Db, txId: string): Promise<TxDb | string> {
  const [t] = txId ? await entreesRecentes(db, new Date(), true, txId) : [];
  if (!t) return "Virement introuvable (entrée d'argent du compte bancaire).";
  if (t.etat.confirmation) return "Ce virement est déjà confirmé.";
  return t;
}

/**
 * Confirme un DÉPÔT ou un VERSEMENT (indicateurs internes, aucune écriture comptable) : dépôt marqué reçu à la date du
 * virement ; versement noté (compté dans « payé » du projet). Une FACTURE se règle par encaisserFacturesVirement.
 */
export async function confirmerVirement(db: Db, txId: string, ids: string[] | undefined, par: string | null): Promise<ResultatDecision> {
  const t = await txPourDecision(db, txId);
  if (typeof t === "string") return { ok: false, error: t };
  const refs = await attendusDemandes(db, t, ids);
  if (typeof refs === "string") return { ok: false, error: refs };
  if (refs.some((r) => r.type === "FACTURE")) return { ok: false, error: "Une facture se règle par « Encaisser » (paiement enregistré dans la comptabilité, sur votre clic)." };
  const { marquerDepotRecu } = await import("@/lib/projects/depot");
  for (const r of refs) {
    if (r.type === "DEPOT" && r.projectId) {
      const m = await marquerDepotRecu(r.projectId, t.date);
      if (!m.ok) return { ok: false, error: m.error ?? "Dépôt non marqué." };
    }
  }
  await noterConfirmation(db, t, refs, par, []);
  return { ok: true, message: refs.map((r) => `${r.libelle} — ${r.clientNom}`).join(" ; ") + " : confirmé." };
}

/** Écrit la confirmation et une activité SANS montant sur chaque projet (visible par l'équipe du projet). */
export async function noterConfirmation(db: Db, t: TxDb, refs: RefAttendu[], par: string | null, paiements: string[]): Promise<void> {
  const { getOrgId } = await import("@/lib/organisation/contexte");
  const organizationId = await getOrgId();
  const confirmation: ConfirmationStockee = { attendus: refs, le: new Date().toISOString(), auto: false, par, ...(paiements.length ? { paiements } : {}) };
  await ecrireEtat(db, t.id, { ...t.etat, confirmation, proposition: t.etat.proposition ?? { attendus: refs, niveau: "PROBABLE", raison: "choisi à la main", proposeLe: confirmation.le, manuel: true } });
  for (const r of refs.filter((x) => x.type === "VERSEMENT" && x.projectId)) {
    await db.activity.create({ data: { organizationId, type: "AUTRE", contenu: `${r.libelle.charAt(0).toUpperCase()}${r.libelle.slice(1)} reçu (virement confirmé).`, projectId: r.projectId } }).catch(ignorerErreur("virements-clients"));
  }
}

/** « Ce n'est pas ça » : les attendus proposés ne seront plus reproposés pour ce virement. */
export async function ecarterVirement(db: Db, txId: string): Promise<ResultatDecision> {
  const t = await txPourDecision(db, txId);
  if (typeof t === "string") return { ok: false, error: t };
  const ids = t.etat.proposition?.attendus.map((a) => a.id) ?? [];
  if (!ids.length) return { ok: false, error: "Aucune proposition à écarter." };
  await ecrireEtat(db, t.id, { ...t.etat, proposition: null, ecartes: [...new Set([...t.etat.ecartes, ...ids])], ecarteLe: new Date().toISOString() });
  return { ok: true, message: "Proposition écartée : elle ne reviendra plus pour ce virement." };
}

/** Données d'un encaissement de facture (l'action appelle ensuite recordPaymentRecu sur clic explicite). */
export async function preparerEncaissement(db: Db, txId: string, ids: string[] | undefined): Promise<
  { ok: false; error: string } | { ok: true; tx: TxDb; refs: RefAttendu[]; paiements: { invoiceId: string; montant: number }[] }
> {
  const t = await txPourDecision(db, txId);
  if (typeof t === "string") return { ok: false, error: t };
  const refs = await attendusDemandes(db, t, ids);
  if (typeof refs === "string") return { ok: false, error: refs };
  const factures = refs.filter((r) => r.type === "FACTURE" && r.invoiceId);
  if (!factures.length) return { ok: false, error: "Aucune facture dans ce choix : utilisez « Confirmer »." };
  // Un seul attendu : jamais plus que le virement (paiement partiel) ; une paire : chaque solde.
  const paiements = factures.map((r) => ({ invoiceId: r.invoiceId!, montant: refs.length === 1 ? r2(Math.min(t.montant, r.montant)) : r.montant }));
  const total = r2(paiements.reduce((s, p) => s + p.montant, 0) + refs.filter((r) => r.type !== "FACTURE").reduce((s, r) => s + r.montant, 0));
  if (total - t.montant > 0.005) return { ok: false, error: "Les sommes choisies dépassent le montant du virement." };
  return { ok: true, tx: t, refs, paiements };
}

/** Relie le virement au premier paiement enregistré (rapprochement bancaire : ce paiement EST ce virement). */
export async function lierAuPaiement(db: Db, txId: string, paymentId: string): Promise<void> {
  const { lier } = await import("./rapprochement");
  await db.$transaction((tx) => lier(tx, txId, "PAYMENT", paymentId, false));
}

// ── Lecture pour l'écran et le connecteur ────────────────────────────────────

export interface LigneVirement {
  txId: string;
  date: string;
  montant: number;
  description: string;
  compteBancaire: string;
  etat: "PROPOSE" | "CONFIRME" | "AUCUNE";
  proposition: (Omit<PropositionStockee, "attendus"> & { attendus: (RefAttendu & { projectNom: string | null; contacts: ContactAttendu[]; numero: string | null })[] }) | null;
  confirmation: ConfirmationStockee | null;
  ecartes: number;
}

export async function listeVirements(db: Db, maintenant = new Date()): Promise<{ virements: LigneVirement[]; attendus: (AttenduDetaille & { propose: boolean })[] }> {
  const [txs, tous] = await Promise.all([entreesRecentes(db, maintenant, true), attendus(db)]);
  const parId = new Map(tous.map((a) => [a.id, a]));
  const visibles = txs.filter((t) => t.etat.confirmation || t.etat.proposition || !JAMAIS_CLIENT.has(t.categorie));
  const proposes = new Set(visibles.filter((t) => !t.etat.confirmation).flatMap((t) => t.etat.proposition?.attendus.map((a) => a.id) ?? []));
  const virements = visibles.map<LigneVirement>((t) => {
    const p = t.etat.proposition;
    return {
      txId: t.id, date: t.date.toISOString().slice(0, 10), montant: t.montant, description: t.description, compteBancaire: t.compteBancaire,
      etat: t.etat.confirmation ? "CONFIRME" : p ? "PROPOSE" : "AUCUNE",
      proposition: p ? { ...p, attendus: p.attendus.map((a) => { const d = parId.get(a.id); return { ...a, projectNom: d?.projectNom ?? null, contacts: d?.contacts ?? [], numero: d?.numeroFacture ?? d?.numeroSoumission ?? null }; }) } : null,
      confirmation: t.etat.confirmation, ecartes: t.etat.ecartes.length,
    };
  });
  return { virements, attendus: tous.map((a) => ({ ...a, propose: proposes.has(a.id) })) };
}

// ── Planification (worker) et job ────────────────────────────────────────────

/** Créneau de 2 h en journée (8 h – 20 h, heure de Québec), ou null la nuit. Pur. */
export function creneauVirements(maintenant: Date, partiesQuebec: (d: Date) => { annee: number; mois: number; jour: number; heure: number }): string | null {
  const q = partiesQuebec(maintenant);
  if (q.heure < 8 || q.heure >= 20) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${q.annee}-${p(q.mois)}-${p(q.jour)}T${p(q.heure - (q.heure % 2))}`;
}

async function creerJob(orgId: string, creneau: string, runAt: Date): Promise<number> {
  const { hasFeature } = await import("@/lib/acces/droits");
  if (!(await hasFeature(orgId, "banque"))) return 0;
  const { prisma } = await import("@/lib/prisma");
  const { prismaPourOrg } = await import("@/lib/organisation/contexte");
  const db = prismaPourOrg(prisma, orgId);
  if (!(await db.bankAccount.count())) return 0;
  const deja = await db.scheduledJob.findFirst({ where: { type: TYPE_JOB, payload: { path: ["creneau"], equals: creneau } }, select: { id: true } });
  if (deja) return 0;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB, runAt, status: "PENDING", payload: { creneau } } });
  return 1;
}

/** Worker (/api/worker/poll) : un job VIREMENTS_CLIENTS par créneau de 2 h en journée, par organisation (idempotent). */
export async function planifierVirementsClients(orgId: string, maintenant = new Date()): Promise<number> {
  const { partiesQuebec } = await import("@/lib/fuseau-quebec");
  const c = creneauVirements(maintenant, partiesQuebec);
  return c ? creerJob(orgId, c, maintenant) : 0;
}

/** Juste après un import de transactions (lib/compta-chrome/import.ts) : un passage tout de suite. */
export async function planifierApresImport(orgId: string, maintenant = new Date()): Promise<number> {
  return creerJob(orgId, `import:${maintenant.toISOString().slice(0, 16)}`, maintenant);
}

/** Handler VIREMENTS_CLIENTS (organisation du job). */
export async function traiterVirementsClients(_job: ScheduledJob): Promise<string> {
  const b = await passerVirementsClients();
  return `${b.examinees} virement(s) examiné(s), ${b.auto} dépôt(s) marqué(s) reçu(s), ${b.nouvelles} nouvelle(s) proposition(s)`;
}
