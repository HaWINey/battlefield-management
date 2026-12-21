/**
 * Module 16 — démarrage de projet. Service UNIQUE `startProject`, appelé (1) par la signature d'une soumission,
 * (2) par le bouton « Démarrer le projet », (3) par l'outil MCP `projet_demarrer`.
 *
 * R1 idempotence (ProjectStart unique par projet), R2 options retenues (jamais de devinette), R3 date de début,
 * R4–R8 plan (lib/projects/plan.ts, code pur), R9 dépôt (montant de la soumission signée), R10 aperçu sans écriture,
 * R11 résumé + activité. Le courriel de confirmation (R15–R21) part ensuite (lib/projects/envoi-confirmation.ts).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import type { ResultatEstimation, ResultatOption } from "@/lib/estimate/types";
import { optionsSignees } from "@/lib/estimate/acceptation";
import { etapesPersoValides } from "@/lib/estimate/etapes-client";
import { montantsVersements, versementsDe, versementsValides } from "@/lib/soumission-versements";
import { Calendrier, jourQuebec, lireFermetures, versDate, versJour, type Jour } from "./calendrier";
import { construirePlan, type ContextePlan, type PlanDemarrage } from "./plan";
import { gabaritPour } from "./gabarits";
import { argent } from "./courriel-confirmation";
import { rattacherDossierDeLaSoumission } from "@/lib/dossiers/rattacher";

type Db = PrismaClient | Prisma.TransactionClient;

export interface OptionsDemarrage {
  /** auto : déclenché par la signature ; manuel : bouton ou outil MCP. */
  mode: "auto" | "manuel";
  /** AAAA-MM-JJ fixée par l'équipe → date CONFIRMEE. */
  dateDebut?: string | null;
  /** Options à retenir (numéros), quand la signature ne permet pas de les déduire (R2). */
  options?: number[] | null;
  dryRun?: boolean;
  /** Utilisateur qui lance (responsable par défaut d'un projet créé ici). */
  userId?: string | null;
  /**
   * Passe 22 — « Ajout au projet » choisi à la génération, projet existant sans plan : le plan est généré dans ce projet
   * SANS rappel de dépôt (pas de nouveau dépôt pour un ajout ; décision 2 de l'admin).
   */
  sansDepot?: boolean;
}

export interface ResumeDemarrage {
  taches: number;
  jalons: number;
  achats: number;
  equipements: number;
  locations: number;
  todos: number;
  avertissements: string[];
}

export interface DonneesDemarrage {
  quoteId: string;
  numero: string;
  estimateId: string | null;
  projectId: string | null;
  nomProjet: string;
  typeSoumission: string | null;
  optionsRetenues: number[];
  titresOptions: string[];
  dateSignature: Jour;
  dateDebutStatut: "A_CONFIRMER" | "CONFIRMEE";
  acompteMontant: number | null;
  plan: PlanDemarrage;
  resume: ResumeDemarrage;
}

export type ResultatDemarrage =
  | { ok: false; error: string }
  | { ok: true; etat: "DEJA_GENERE"; projectId: string }
  | { ok: true; etat: "OPTIONS_A_PRECISER"; projectId: string | null; message: string; optionsOffertes: { numero: number; titre: string }[] }
  | ({ ok: true; etat: "APERCU" | "GENERE" } & DonneesDemarrage);

const COULEURS = ["#e91e63", "#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444"];
const midi = (j: Jour) => new Date(`${j}T12:00:00.000Z`);
const D = (n: number) => new Prisma.Decimal(n);
const estJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Calendrier ouvrable de l'entreprise (fériés, vacances de la construction, fermetures des réglages). */
export async function calendrierOrg(db: Db): Promise<{ cal: Calendrier; reglages: { delai: number; marge: number; modeCourriel: string; gabaritCourriel: unknown } }> {
  const s = await db.organizationSettings.findFirst({ select: { delaiDebutDefautJoursOuvrables: true, margeAchatJoursOuvrables: true, courrielConfirmationMode: true, courrielConfirmationGabarit: true, calendrierVacancesConstruction: true, calendrierFermetures: true } });
  return {
    cal: new Calendrier({ vacancesConstruction: s?.calendrierVacancesConstruction ?? true, fermetures: lireFermetures(s?.calendrierFermetures) }),
    reglages: { delai: s?.delaiDebutDefautJoursOuvrables ?? 10, marge: s?.margeAchatJoursOuvrables ?? 2, modeCourriel: s?.courrielConfirmationMode ?? "AUTO", gabaritCourriel: s?.courrielConfirmationGabarit ?? null },
  };
}

/**
 * R9 — dépôt = 1er versement des modalités choisies à la génération de la soumission, sur le total SIGNÉ (taxes
 * comprises). null si la soumission ne porte pas de modalités (jamais inventé).
 */
export function acompteDeLaSoumission(q: { total: Prisma.Decimal | number; aiDraft: unknown }): number | null {
  const brouillon = (q.aiDraft as { draft?: { acomptePct?: unknown; versements?: unknown } } | null)?.draft;
  if (!brouillon) return null;
  const pct = Number(brouillon.acomptePct);
  if (!versementsValides(brouillon.versements) && !(Number.isFinite(pct) && pct > 0 && pct < 100)) return null;
  const v = versementsDe({ acomptePct: pct, versements: versementsValides(brouillon.versements) ? brouillon.versements : null });
  const total = Number(q.total);
  return total > 0 ? montantsVersements(total, v)[0] : null;
}

/** R2 — options retenues. `null` = impossible à déduire (aucune génération automatique). */
export function optionsRetenues(q: { signedOptions: unknown; nbLignes: number }, r: ResultatEstimation): number[] | null {
  const existantes = new Set(r.options.map((o) => o.numero));
  const signees = Array.isArray(q.signedOptions) ? (q.signedOptions as { description?: unknown }[]) : null;
  if (signees?.length) {
    const n = optionsSignees(signees.map((s) => String(s.description ?? ""))).filter((x) => existantes.has(x));
    if (n.length) return n;
  }
  if (r.forfait?.options?.length && !signees) return r.forfait.options.filter((x) => existantes.has(x));
  if (r.options.length === 1) return [r.options[0].numero];
  // Toutes les lignes de la soumission ont été retenues, et il y a autant d'options que de lignes.
  if (signees && signees.length === q.nbLignes && q.nbLignes === r.options.length && !r.options.some((o) => o.groupeGamme)) return r.options.map((o) => o.numero);
  return null;
}

/**
 * R3 — premier jour ouvrable ≥ `apres` où le responsable n'a aucune tâche planifiée (projets actifs) pendant
 * `jours` jours ouvrables consécutifs.
 */
export function premierCreneauLibre(cal: Calendrier, apres: Jour, jours: number, occupes: ReadonlySet<Jour>): Jour {
  let j = cal.prochain(apres);
  for (let essais = 0; essais < 400; essais++) {
    let x = j;
    let conflit: Jour | null = null;
    for (let k = 0; k < Math.max(1, jours); k++) {
      if (occupes.has(x)) { conflit = x; break; }
      x = cal.decaler(x, 1);
    }
    if (!conflit) return j;
    j = cal.decaler(conflit, 1);
  }
  return j;
}

async function joursOccupes(db: Db, responsableId: string | null, saufProjectId: string | null, depuis: Jour, cal: Calendrier): Promise<Set<Jour>> {
  const occupes = new Set<Jour>();
  if (!responsableId) return occupes;
  const taches = await db.scheduleTask.findMany({
    where: { isMilestone: false, termineeLe: null, dateFin: { gte: versDate(depuis) }, project: { responsableId, status: { in: ["PLANIFIE", "EN_COURS"] }, ...(saufProjectId ? { id: { not: saufProjectId } } : {}) } },
    select: { dateDebut: true, dateFin: true },
    take: 2000,
  });
  for (const t of taches) {
    let x = versJour(t.dateDebut);
    const fin = versJour(t.dateFin);
    for (let n = 0; x <= fin && n < 400; n++, x = versJour(new Date(versDate(x).getTime() + 86_400_000))) if (cal.ouvrable(x)) occupes.add(x);
  }
  return occupes;
}

async function chargerSoumission(db: Db, quoteId: string) {
  return db.quote.findUnique({
    where: { id: quoteId },
    include: {
      lignes: { orderBy: { ordre: "asc" } },
      client: { select: { id: true, name: true, email: true, phone: true } },
      lead: { include: { contacts: { orderBy: { ordre: "asc" } } } },
      project: { select: { id: true, name: true, dateDebut: true, dateFin: true, responsableId: true, city: true, status: true } },
    },
  });
}
export type SoumissionChargee = NonNullable<Awaited<ReturnType<typeof chargerSoumission>>>;

/** Calcule le plan d'une soumission acceptée, sans rien écrire. */
export async function calculerDemarrage(
  db: Db,
  orgId: string,
  quote: SoumissionChargee,
  o: { dateDebut?: string | null; options?: number[] | null; statut?: "A_CONFIRMER" | "CONFIRMEE"; lecture?: boolean; userId?: string | null },
): Promise<{ ok: false; error: string } | { ok: true; aPreciser: { numero: number; titre: string }[] } | { ok: true; aPreciser: null; donnees: DonneesDemarrage }> {
  const { cal, reglages } = await calendrierOrg(db);
  const estimation = await db.estimate.findUnique({ where: { quoteId: quote.id }, select: { id: true, resultat: true, typeSoumission: true, options: { select: { numero: true, etapesClientPerso: true } } } });
  const resultat = (estimation?.resultat ?? null) as unknown as ResultatEstimation | null;

  // R2 — options retenues.
  let numeros: number[] = [];
  let options: ResultatOption[] = [];
  if (resultat?.options?.length) {
    const choisies = o.options?.length ? o.options.filter((n) => resultat.options.some((x) => x.numero === n)) : optionsRetenues({ signedOptions: quote.signedOptions, nbLignes: quote.lignes.length }, resultat);
    if (!choisies?.length) return { ok: true, aPreciser: resultat.options.map((x) => ({ numero: x.numero, titre: x.titre })) };
    numeros = [...new Set(choisies)].sort((a, b) => a - b);
    options = numeros.map((n) => resultat.options.find((x) => x.numero === n)!);
  }

  const dateSignature = jourQuebec(quote.signedAt ?? new Date());
  const typeSoumission = estimation?.typeSoumission ?? quote.typeSoumission ?? null;
  const responsableId = quote.project?.responsableId ?? quote.lead?.assignedToId ?? o.userId ?? null;

  // Soumission sans estimation V2 : durées enregistrées sur le devis, sinon une seule étape.
  let repli: ContextePlan["repli"];
  if (!options.length) {
    const details = Array.isArray(quote.estimationDetails) ? (quote.estimationDetails as { titre?: unknown; jours?: unknown }[]).filter((d) => typeof d.titre === "string" && Number(d.jours) > 0).map((d) => ({ titre: String(d.titre), jours: Number(d.jours) })) : [];
    const signees = new Set((Array.isArray(quote.signedOptions) ? (quote.signedOptions as { description?: unknown }[]) : []).map((s) => String(s.description ?? "")));
    const retenus = signees.size ? details.filter((d) => signees.has(d.titre)) : [];
    const p = quote.project;
    const jours = p?.dateDebut && p.dateFin && p.dateFin >= p.dateDebut ? Math.max(1, cal.compter(versJour(p.dateDebut), versJour(p.dateFin))) : 1;
    repli = (retenus.length ? retenus : details).length ? (retenus.length ? retenus : details) : [{ titre: `Travaux — ${quote.project?.name ?? quote.lead?.title ?? quote.numero}`, jours }];
  }

  // Catalogue : tâches types, délais de livraison, loueurs.
  const codes = [...new Set(options.flatMap((x) => x.taches.map((t) => t.code)))];
  const tachesType = codes.length ? await db.workTask.findMany({ where: { code: { in: codes } }, select: { code: true, nom: true, prerequisCodes: true, equipements: { select: { equipmentTypeId: true } } } }) : [];
  const vendorIds = [...new Set(options.flatMap((x) => x.materiaux.map((m) => m.vendorId)).filter((v): v is string => !!v))];
  const regles = vendorIds.length ? await db.vendorDeliveryRule.findMany({ where: { vendorId: { in: vendorIds } }, select: { vendorId: true, delaiJours: true } }) : [];
  const eqIds = [...new Set(options.flatMap((x) => x.equipement.map((e) => e.equipmentTypeId)))];
  const types = eqIds.length ? await db.equipmentType.findMany({ where: { id: { in: eqIds } }, select: { id: true, loueurVendorId: true } }) : [];
  const loueurIds = types.map((t) => t.loueurVendorId).filter((v): v is string => !!v);
  const loueurs = loueurIds.length ? await db.vendor.findMany({ where: { id: { in: loueurIds } }, select: { id: true, nom: true } }) : [];
  const gabarit = await gabaritPour(db, orgId, typeSoumission, quote.lead?.categorieTravauxId ?? null, o.lecture === true);

  const acompteMontant = acompteDeLaSoumission(quote);
  const base: Omit<ContextePlan, "dateDebut" | "dateDebutStatut"> = {
    options,
    etapesPerso: Object.fromEntries((estimation?.options ?? []).map((x) => [x.numero, etapesPersoValides(x.etapesClientPerso)])),
    typeSoumission,
    catalogueTaches: Object.fromEntries(tachesType.map((t) => [t.code, { nom: t.nom, prerequisCodes: t.prerequisCodes, equipements: t.equipements.map((e) => e.equipmentTypeId) }])),
    delaiLivraison: Object.fromEntries(regles.map((r) => [r.vendorId, r.delaiJours])),
    loueurs: Object.fromEntries(types.map((t) => [t.id, { vendorId: t.loueurVendorId, nom: loueurs.find((l) => l.id === t.loueurVendorId)?.nom ?? null }])),
    dateSignature,
    margeAchatJoursOuvrables: reglages.marge,
    gabarit: gabarit?.items ?? [],
    acompteTexte: acompteMontant != null ? argent(acompteMontant) : null,
    repli,
  };

  // R3 — date de début : paramètre, date convenue sur la soumission, date déjà posée sur le projet, sinon calculée.
  let dateDebut: Jour;
  let statut: "A_CONFIRMER" | "CONFIRMEE" = "CONFIRMEE";
  const aujourdhui = jourQuebec(new Date());
  if (estJour(o.dateDebut)) dateDebut = o.dateDebut;
  else if (o.dateDebut) return { ok: false, error: "Date de début invalide (AAAA-MM-JJ attendu)." };
  else if (quote.dateDebutProposee) dateDebut = versJour(quote.dateDebutProposee);
  else if (quote.project?.dateDebut && versJour(quote.project.dateDebut) >= aujourdhui) dateDebut = versJour(quote.project.dateDebut);
  else {
    statut = "A_CONFIRMER";
    const duree = construirePlan({ ...base, dateDebut: dateSignature, dateDebutStatut: "A_CONFIRMER" }, cal).joursOuvrables;
    const auPlusTot = cal.decaler(cal.prochain(dateSignature > aujourdhui ? dateSignature : aujourdhui), reglages.delai);
    dateDebut = premierCreneauLibre(cal, auPlusTot, duree, await joursOccupes(db, responsableId, quote.projectId, auPlusTot, cal));
  }
  if (o.statut) statut = o.statut;

  const plan = construirePlan({ ...base, dateDebut, dateDebutStatut: statut }, cal);
  const avertissements = [...plan.avertissements];
  if (acompteMontant == null) avertissements.push("Aucune modalité de paiement sur cette soumission : montant du dépôt inconnu, rien n'est indiqué au client.");
  if (!gabarit) avertissements.push("Aucun gabarit de tâches administratives actif pour ce type de soumission.");
  const resume: ResumeDemarrage = {
    taches: plan.taches.filter((t) => !t.isMilestone).length,
    jalons: plan.taches.filter((t) => t.isMilestone).length,
    achats: plan.achats.length,
    equipements: plan.equipements.length,
    locations: plan.equipements.filter((e) => e.mode === "LOCATION").length,
    todos: plan.todos.length,
    avertissements,
  };
  return {
    ok: true,
    aPreciser: null,
    donnees: {
      quoteId: quote.id, numero: quote.numero, estimateId: estimation?.id ?? null, projectId: quote.projectId, nomProjet: quote.project?.name ?? quote.lead?.title ?? quote.client?.name ?? `Projet ${quote.numero}`,
      typeSoumission, optionsRetenues: numeros, titresOptions: options.map((x) => x.titre), dateSignature, dateDebutStatut: statut, acompteMontant, plan, resume,
    },
  };
}

export const phraseResume = (r: ResumeDemarrage): string =>
  `Plan généré : ${r.taches} tâche${r.taches > 1 ? "s" : ""}, ${r.achats} article${r.achats > 1 ? "s" : ""}, ${r.locations} location${r.locations > 1 ? "s" : ""}, ${r.todos} tâche${r.todos > 1 ? "s" : ""} administrative${r.todos > 1 ? "s" : ""}`;

/** Écrit les éléments d'un plan (tâches + dépendances + plan initial, achats, équipement, todos). */
export async function ecrirePlan(tx: Db, orgId: string, projectId: string, plan: PlanDemarrage, o: { responsableId: string | null; ordreDepart?: number }): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  let ordre = o.ordreDepart ?? 0;
  for (const t of plan.taches) {
    const st = await tx.scheduleTask.create({
      data: {
        organizationId: orgId, projectId, nom: t.nom, dateDebut: versDate(t.debut), dateFin: versDate(t.fin), dureeJours: t.dureeJours, isMilestone: t.isMilestone, ordre: ordre++,
        couleur: t.isMilestone ? null : COULEURS[Math.max(0, t.option - 1) % COULEURS.length], assignedToUserId: t.sousTraitantId ? null : o.responsableId,
        workTaskCode: t.workTaskCode, unite: t.unite, quantitePrevue: t.quantite != null ? D(t.quantite) : null, heuresPrevues: t.heures != null ? D(t.heures) : null,
        sousTraitantId: t.sousTraitantId, origine: t.origine, sourceRef: t.sourceRef, visibleClient: t.visibleClient, libelleClient: t.libelleClient,
      },
      select: { id: true },
    });
    ids.set(t.sourceRef, st.id);
    // Plan initial (pour comparer le réel au prévu).
    await tx.scheduleBaseline.create({ data: { organizationId: orgId, taskId: st.id, dateDebut: versDate(t.debut), dateFin: versDate(t.fin), label: "Plan initial" } });
  }
  for (const d of plan.dependances) {
    const pred = ids.get(d.de), succ = ids.get(d.vers);
    if (pred && succ && pred !== succ) await tx.taskDependency.create({ data: { organizationId: orgId, predecessorId: pred, successorId: succ, type: "FS" } });
  }
  await ecrireAchats(tx, orgId, projectId, plan.achats, ids);
  for (const e of plan.equipements) await tx.projectEquipmentNeed.create({ data: donneesEquipement(orgId, projectId, e) });
  for (const t of plan.todos) await tx.todo.create({ data: donneesTodo(orgId, projectId, t, o.responsableId) });
  return ids;
}

export function donneesAchat(orgId: string, projectId: string, a: PlanDemarrage["achats"][number], scheduleTaskId: string | null, ordre: number) {
  return {
    organizationId: orgId, projectId, origine: "AUTO_ESTIMATION", sourceRef: a.sourceRef, materialId: a.materialId, description: a.description, quantite: D(a.quantite), unite: a.unite,
    vendorId: a.vendorId, prixUnitaireEstime: a.prixUnitaire != null ? D(a.prixUnitaire) : null, prixDate: a.prixDate ? midi(a.prixDate.slice(0, 10)) : null, montantEstime: D(a.montant),
    dateRequise: versDate(a.dateRequise), dateCommandeAuPlusTard: versDate(a.dateCommandeAuPlusTard), modeApprovisionnement: a.mode, statut: "A_ACHETER", scheduleTaskId, ordre,
  };
}
export async function ecrireAchats(tx: Db, orgId: string, projectId: string, achats: PlanDemarrage["achats"], ids: Map<string, string>, ordreDepart = 0): Promise<void> {
  let ordre = ordreDepart;
  for (const a of achats) await tx.shoppingItem.create({ data: donneesAchat(orgId, projectId, a, a.tacheRef ? ids.get(a.tacheRef) ?? null : null, ordre++) });
}
export function donneesEquipement(orgId: string, projectId: string, e: PlanDemarrage["equipements"][number]) {
  return {
    organizationId: orgId, projectId, origine: "AUTO_ESTIMATION", sourceRef: e.sourceRef, equipmentTypeId: e.equipmentTypeId, description: e.description, debut: versDate(e.debut), fin: versDate(e.fin),
    mode: e.mode, statut: e.statut, loueurVendorId: e.loueurVendorId, coutEstime: D(e.cout),
  };
}
export function donneesTodo(orgId: string, projectId: string, t: PlanDemarrage["todos"][number], responsableId: string | null) {
  return {
    organizationId: orgId, projectId, titre: t.titre, description: t.description, echeance: midi(t.echeance), priorite: t.priorite, statut: "A_FAIRE" as const, assignedToId: responsableId,
    origine: t.origine, sourceRef: t.sourceRef, ancrage: t.ancrage, decalageJoursOuvrables: t.decalageJoursOuvrables,
  };
}

/** Client et projet de la soumission (créés au besoin — la signature en ligne ne convertit pas le lead elle-même). */
async function assurerProjet(tx: Db, orgId: string, quote: SoumissionChargee, userId: string | null): Promise<{ projectId: string; responsableId: string | null } | { error: string }> {
  if (quote.projectId) return { projectId: quote.projectId, responsableId: quote.project?.responsableId ?? quote.lead?.assignedToId ?? userId };
  const lead = quote.lead;
  let clientId = quote.clientId ?? lead?.clientId ?? null;
  // Client déjà servi qui revient (lot 5a) : même téléphone ou même courriel qu'UNE fiche client → on la reprend
  // (lecture hors transaction, correspondance exacte). Plusieurs fiches = doute : nouvelle fiche + note.
  let doute: number | null = null;
  if (!clientId && lead) {
    const { clientExistantPourLead } = await import("@/lib/clients/retrouver");
    const choix = await clientExistantPourLead(orgId, lead);
    if (choix.type === "unique") {
      clientId = choix.clientId;
      await tx.lead.update({ where: { id: lead.id }, data: { clientId } });
      await tx.fichePiece.updateMany({ where: { leadId: lead.id }, data: { clientId } });
    } else if (choix.type === "doute") doute = choix.clientIds.length;
  }
  if (!clientId) {
    if (!lead) return { error: "Soumission sans client ni lead : impossible de créer le projet." };
    const primary = lead.contacts[0];
    const client = await tx.client.create({
      data: {
        organizationId: orgId, name: primary?.nom || lead.title, assignedToId: lead.assignedToId ?? null, email: primary?.email ?? null, phone: primary?.telephone ?? null,
        address: lead.address, city: lead.city, postalCode: lead.postalCode,
        contacts: { create: lead.contacts.map((c, i) => ({ organizationId: orgId, nom: c.nom, lien: c.lien, email: c.email, telephone: c.telephone, isPrimary: i === 0, ordre: i })) },
      },
      select: { id: true },
    });
    clientId = client.id;
    await tx.lead.update({ where: { id: lead.id }, data: { clientId } });
    await tx.fichePiece.updateMany({ where: { leadId: lead.id }, data: { clientId } });
    if (doute) {
      const { noteDoute } = await import("@/lib/clients/retrouver");
      await tx.activity.create({ data: { organizationId: orgId, type: "NOTE", leadId: lead.id, clientId, contenu: noteDoute(doute, "conversion") } });
    }
  }
  let responsableId = lead?.assignedToId ?? userId ?? null;
  if (!responsableId) {
    const admin = await tx.membership.findFirst({ where: { actif: true, role: { in: ["SUPERADMIN", "ADMIN"] } }, orderBy: { createdAt: "asc" }, select: { userId: true } });
    responsableId = admin?.userId ?? null;
  }
  // Nom du projet : le titre du lead. 2e projet du même lead (ou soumission faite au client, sans lead) : le titre de
  // l'estimation, pour ne pas avoir deux projets du même nom.
  const dejaUnProjet = lead ? (await tx.project.count({ where: { leadId: lead.id } })) > 0 : true;
  const titreEstimation = dejaUnProjet ? (await tx.estimate.findFirst({ where: { quoteId: quote.id }, select: { titre: true } }))?.titre?.trim() : null;
  const nomProjet = titreEstimation || lead?.title || quote.client?.name || `Projet ${quote.numero}`;
  const project = await tx.project.create({
    data: {
      organizationId: orgId, name: nomProjet, clientId, leadId: quote.leadId, status: "PLANIFIE", budget: quote.sousTotal,
      address: lead?.address ?? null, city: lead?.city ?? null, lat: lead?.lat ?? null, lng: lead?.lng ?? null, geofenceRayonM: lead?.lat != null ? 150 : null,
      responsableId, description: lead?.description ?? null,
    },
    select: { id: true },
  });
  // Réservation atomique : deux signatures simultanées ne créent pas deux projets.
  const pris = await tx.quote.updateMany({ where: { id: quote.id, projectId: null }, data: { projectId: project.id, clientId } });
  if (!pris.count) throw new DejaGenere();
  if (lead) {
    await tx.quote.updateMany({ where: { leadId: lead.id, clientId: null }, data: { clientId } });
    await tx.fichePiece.updateMany({ where: { leadId: lead.id, projectId: null }, data: { projectId: project.id } });
    await tx.activity.create({ data: { organizationId: orgId, type: "CONVERSION", contenu: `Soumission ${quote.numero} signée : projet « ${nomProjet} » créé.`, leadId: lead.id, clientId, projectId: project.id, userId } });
  }
  return { projectId: project.id, responsableId };
}

class DejaGenere extends Error {}
const estDoublon = (e: unknown) => e instanceof DejaGenere || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002");

/** Ancienne tâche générique de la conversion d'un lead (« Réalisation — … ») : remplacée par le plan. */
const ANCIENNE_GENERIQUE = "Réalisation — ";

export async function startProject(quoteId: string, opts: OptionsDemarrage): Promise<ResultatDemarrage> {
  const { db, orgId } = await prismaOrg();
  const quote = await chargerSoumission(db, quoteId);
  if (!quote) return { ok: false, error: "Soumission introuvable." };
  if (quote.status !== "ACCEPTE") return { ok: false, error: `La soumission ${quote.numero} n'est pas acceptée : le projet démarre à la signature.` };

  // R1 — déjà généré : rien n'est recréé (la régénération passe par regenerateProjectPlan).
  if (quote.projectId && (await db.projectStart.findUnique({ where: { projectId: quote.projectId }, select: { id: true } }))) return { ok: true, etat: "DEJA_GENERE", projectId: quote.projectId };

  const calcul = await calculerDemarrage(db, orgId, quote, { dateDebut: opts.dateDebut, options: opts.options, lecture: opts.dryRun === true, userId: opts.userId });
  if (!calcul.ok) return calcul;

  if (calcul.aPreciser) {
    // R2 — pas de devinette : une tâche au responsable, aucune génération.
    const message = `Impossible de déduire les options signées de ${quote.numero} : précise-les (projet_demarrer avec « options ») pour générer le plan.`;
    if (!opts.dryRun) {
      const titre = `Préciser les options signées — ${quote.numero}`;
      const deja = await db.todo.findFirst({ where: { titre, statut: { not: "FAIT" } }, select: { id: true } });
      if (!deja) {
        await db.todo.create({
          data: {
            organizationId: orgId, titre, priorite: "HAUTE", statut: "A_FAIRE", assignedToId: quote.project?.responsableId ?? quote.lead?.assignedToId ?? opts.userId ?? null,
            description: `La soumission compte plusieurs options et la signature ne dit pas lesquelles sont retenues. Options : ${calcul.aPreciser.map((x) => `${x.numero} — ${x.titre}`).join(" ; ")}. Le plan du projet (tâches, liste d'achat) sera généré dès qu'elles sont précisées.`,
            ...(quote.projectId ? { projectId: quote.projectId } : quote.leadId ? { leadId: quote.leadId } : {}),
          },
        });
        const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
        await texterAdmin(`📋 ${quote.numero} signée : options retenues à préciser avant de générer le plan du projet. ${lienCrm(`/devis/${quote.id}`)}`, { cle: `demarrage-options:${quote.id}` }).catch((e) => journal.warn("[demarrage] avis options", (e as Error).message));
      }
    }
    return { ok: true, etat: "OPTIONS_A_PRECISER", projectId: quote.projectId, message, optionsOffertes: calcul.aPreciser };
  }

  const d = calcul.donnees;
  if (opts.dryRun) return { ok: true, etat: "APERCU", ...d };

  try {
    const projectId = await db.$transaction(
      async (tx) => {
        const p = await assurerProjet(tx, orgId, quote, opts.userId ?? null);
        if ("error" in p) throw new Error(p.error);
        // Niveau dossier (lot 5b) : fiches et planches de l'estimation de cette soumission → ce projet.
        await rattacherDossierDeLaSoumission(tx, quote.id, p.projectId);
        // R1 — la contrainte unique sur projectId arrête un double clic / une double signature.
        await tx.projectStart.create({
          data: {
            organizationId: orgId, projectId: p.projectId, quoteId: quote.id, estimateId: d.estimateId, optionsRetenues: d.optionsRetenues, dateSignature: versDate(d.dateSignature),
            dateDebutPrevue: versDate(d.plan.dateDebut), dateFinPrevue: versDate(d.plan.dateFin), dateDebutStatut: d.dateDebutStatut, acompteMontant: d.acompteMontant != null ? D(d.acompteMontant) : null,
            resume: d.resume as unknown as Prisma.InputJsonValue,
          },
        });
        // La tâche générique de la conversion (jamais avancée, sans tâche type) laisse la place au plan.
        await tx.scheduleTask.deleteMany({ where: { projectId: p.projectId, nom: { startsWith: ANCIENNE_GENERIQUE }, workTaskCode: null, progression: 0, termineeLe: null, origine: "MANUEL" } });
        const dernier = await tx.scheduleTask.findFirst({ where: { projectId: p.projectId }, orderBy: { ordre: "desc" }, select: { ordre: true } });
        await ecrirePlan(tx, orgId, p.projectId, d.plan, { responsableId: p.responsableId, ordreDepart: (dernier?.ordre ?? -1) + 1 });
        await tx.project.update({ where: { id: p.projectId }, data: { dateDebut: versDate(d.plan.dateDebut), dateFin: versDate(d.plan.dateFin), ...(quote.project?.responsableId ? {} : { responsableId: p.responsableId }) } });
        await tx.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `${phraseResume(d.resume)}.`, projectId: p.projectId, userId: opts.userId ?? null } });
        return p.projectId;
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
    if (d.acompteMontant != null && !opts.sansDepot) {
      // R9 — rappel INTERNE si le dépôt n'est pas reçu : lendemain matin de la date limite (signature + 3 j ouvrables).
      const { cal } = await calendrierOrg(db);
      const limite = cal.decaler(cal.prochain(d.dateSignature), 3);
      await db.scheduledJob
        .create({ data: { organizationId: orgId, type: "DEPOT_RAPPEL", status: "PENDING", runAt: new Date(`${cal.decaler(limite, 1)}T14:00:00.000Z`), payload: { projectId } as Prisma.InputJsonValue } })
        .catch((e) => journal.warn("[demarrage] rappel de dépôt non planifié", (e as Error).message));
    }
    // Rendu final de l'estimation → celui du projet s'il n'en a pas (au mieux : ne lève jamais).
    await (await import("@/lib/rendus/final")).transmettreRenduFinal(quote.id, projectId);
    journal.info(`[demarrage] ${quote.numero} : ${phraseResume(d.resume)} (projet ${projectId}, ${opts.mode})`);
    return { ok: true, etat: "GENERE", ...d, projectId };
  } catch (e) {
    if (estDoublon(e)) {
      const q = await db.quote.findUnique({ where: { id: quoteId }, select: { projectId: true } });
      if (q?.projectId) return { ok: true, etat: "DEJA_GENERE", projectId: q.projectId };
    }
    journal.error(`[demarrage] ${quote.numero} : génération du plan en échec`, e);
    return { ok: false, error: `Génération du plan impossible : ${(e as Error).message.slice(0, 300)}` };
  }
}
