/**
 * Module 16 — régénération du plan (R12) et changement de la date de début (R13).
 *
 * R12 : le plan est recalculé et comparé à la base par `sourceRef`. Seuls les éléments générés (origine AUTO_* /
 * GABARIT) NON modifiés à la main sont touchés : ajout des nouveaux, mise à jour des quantités et dates, ANNULE pour
 * ceux qui ont disparu s'ils sont A_ACHETER / A_RESERVER. Un article déjà COMMANDE / RECU qui n'est plus prévu reste,
 * avec un avertissement. Les éléments manuels ne sont jamais touchés. `confirmer: false` = aperçu du diff.
 * R13 : toutes les tâches non terminées sont décalées du même nombre de jours ouvrables (durées et dépendances
 * gardées), avec les achats non commandés, les tâches administratives ancrées et l'équipement.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { versDate, versJour, type Jour } from "./calendrier";
import { calculerDemarrage, calendrierOrg, donneesAchat, donneesEquipement, donneesTodo } from "./start";
import type { PlanDemarrage } from "./plan";
import { estAjout } from "./ajout-soumission";

type Db = PrismaClient | Prisma.TransactionClient;
const D = (n: number) => new Prisma.Decimal(n);
const midi = (j: Jour) => new Date(`${j}T12:00:00.000Z`);
const GENERES = ["AUTO_ESTIMATION", "GABARIT"];

export interface LigneDiff { type: "TACHE" | "ACHAT" | "EQUIPEMENT" | "TODO"; action: "AJOUTER" | "MODIFIER" | "ANNULER" | "RETIRER" | "GARDER"; libelle: string; detail?: string }
export interface DiffPlan { lignes: LigneDiff[]; avertissements: string[]; ajouts: number; modifications: number; annulations: number }

export type ResultatRegeneration = { ok: false; error: string } | ({ ok: true; applique: boolean } & DiffPlan);

interface Etat {
  taches: { id: string; sourceRef: string | null; origine: string; modifieManuellement: boolean; nom: string; dateDebut: Date; dateFin: Date; dureeJours: number; termineeLe: Date | null; progression: number; heuresPrevues: Prisma.Decimal | null; quantitePrevue: Prisma.Decimal | null }[];
  achats: { id: string; sourceRef: string | null; origine: string; modifieManuellement: boolean; description: string; quantite: Prisma.Decimal; statut: string; dateRequise: Date | null; dateCommandeAuPlusTard: Date | null; vendorId: string | null }[];
  equipements: { id: string; sourceRef: string | null; origine: string; modifieManuellement: boolean; description: string; statut: string; debut: Date; fin: Date }[];
  todos: { id: string; sourceRef: string | null; origine: string | null; titre: string; statut: string; echeance: Date | null }[];
}

/** Compare un plan recalculé à l'état de la base. Fonction PURE (testée). */
export function diffPlan(plan: PlanDemarrage, etatComplet: Etat): DiffPlan & { ops: Operation[] } {
  // Éléments ajoutés par une autre soumission du projet (ajout-soumission.ts) : hors du plan d'origine, jamais touchés.
  const sauf = <T extends { sourceRef: string | null }>(l: T[]) => l.filter((x) => !estAjout(x.sourceRef));
  const etat: Etat = { taches: sauf(etatComplet.taches), achats: sauf(etatComplet.achats), equipements: sauf(etatComplet.equipements), todos: sauf(etatComplet.todos) };
  const lignes: LigneDiff[] = [];
  const avertissements: string[] = [];
  const ops: Operation[] = [];
  const j = (d: Date | null) => (d ? versJour(d) : "");

  // Tâches
  const tParRef = new Map(etat.taches.filter((t) => t.sourceRef).map((t) => [t.sourceRef!, t]));
  for (const t of plan.taches) {
    const e = tParRef.get(t.sourceRef);
    if (!e) { lignes.push({ type: "TACHE", action: "AJOUTER", libelle: t.nom, detail: `${t.debut} → ${t.fin}` }); ops.push({ op: "tache+", t }); continue; }
    if (e.modifieManuellement || e.termineeLe || !GENERES.includes(e.origine)) continue;
    const change = j(e.dateDebut) !== t.debut || j(e.dateFin) !== t.fin || e.nom !== t.nom || Number(e.heuresPrevues ?? 0) !== (t.heures ?? 0) || Number(e.quantitePrevue ?? 0) !== (t.quantite ?? 0);
    if (change) { lignes.push({ type: "TACHE", action: "MODIFIER", libelle: t.nom, detail: `${j(e.dateDebut)} → ${j(e.dateFin)} devient ${t.debut} → ${t.fin}` }); ops.push({ op: "tache~", id: e.id, t }); }
  }
  const refsT = new Set(plan.taches.map((t) => t.sourceRef));
  for (const e of etat.taches) {
    if (!e.sourceRef || refsT.has(e.sourceRef) || !GENERES.includes(e.origine) || e.modifieManuellement) continue;
    if (e.termineeLe || e.progression > 0) { avertissements.push(`Tâche commencée qui n'est plus prévue : « ${e.nom} » (gardée).`); continue; }
    lignes.push({ type: "TACHE", action: "RETIRER", libelle: e.nom }); ops.push({ op: "tache-", id: e.id });
  }

  // Liste d'achat
  const aParRef = new Map(etat.achats.filter((a) => a.sourceRef).map((a) => [a.sourceRef!, a]));
  for (const a of plan.achats) {
    const e = aParRef.get(a.sourceRef);
    if (!e) { lignes.push({ type: "ACHAT", action: "AJOUTER", libelle: a.description, detail: `${a.quantite} ${a.unite}` }); ops.push({ op: "achat+", a }); continue; }
    if (e.modifieManuellement || e.origine !== "AUTO_ESTIMATION") continue;
    const qte = Number(e.quantite) !== a.quantite;
    const dates = j(e.dateRequise) !== a.dateRequise || j(e.dateCommandeAuPlusTard) !== a.dateCommandeAuPlusTard;
    if (e.statut === "COMMANDE" || e.statut === "RECU") {
      if (qte) avertissements.push(`« ${a.description} » est déjà ${e.statut === "RECU" ? "reçu" : "commandé"} (${Number(e.quantite)} ${a.unite}) : il en faut maintenant ${a.quantite} ${a.unite}.`);
      continue;
    }
    if (qte || dates || e.statut === "ANNULE") {
      lignes.push({ type: "ACHAT", action: "MODIFIER", libelle: a.description, detail: qte ? `${Number(e.quantite)} → ${a.quantite} ${a.unite}` : `requis le ${a.dateRequise}` });
      ops.push({ op: "achat~", id: e.id, a });
    }
  }
  const refsA = new Set(plan.achats.map((a) => a.sourceRef));
  for (const e of etat.achats) {
    if (!e.sourceRef || refsA.has(e.sourceRef) || e.origine !== "AUTO_ESTIMATION" || e.modifieManuellement || e.statut === "ANNULE") continue;
    if (e.statut === "COMMANDE" || e.statut === "RECU") { avertissements.push(`Article ${e.statut === "RECU" ? "reçu" : "commandé"} qui n'est plus prévu : « ${e.description} » (${Number(e.quantite)}).`); lignes.push({ type: "ACHAT", action: "GARDER", libelle: e.description, detail: "article commandé qui n'est plus prévu" }); continue; }
    lignes.push({ type: "ACHAT", action: "ANNULER", libelle: e.description }); ops.push({ op: "achat-", id: e.id });
  }

  // Équipement
  const eParRef = new Map(etat.equipements.filter((x) => x.sourceRef).map((x) => [x.sourceRef!, x]));
  for (const q of plan.equipements) {
    const e = eParRef.get(q.sourceRef);
    if (!e) { lignes.push({ type: "EQUIPEMENT", action: "AJOUTER", libelle: q.description, detail: `${q.debut} → ${q.fin}` }); ops.push({ op: "eq+", e: q }); continue; }
    if (e.modifieManuellement || e.origine !== "AUTO_ESTIMATION") continue;
    if (j(e.debut) !== q.debut || j(e.fin) !== q.fin || e.statut === "ANNULE") {
      if (e.statut === "RESERVE" && q.mode === "LOCATION") avertissements.push(`« ${q.description} » est déjà réservé du ${j(e.debut)} au ${j(e.fin)} : les dates prévues deviennent ${q.debut} → ${q.fin}.`);
      lignes.push({ type: "EQUIPEMENT", action: "MODIFIER", libelle: q.description, detail: `${q.debut} → ${q.fin}` }); ops.push({ op: "eq~", id: e.id, e: q, garderStatut: e.statut !== "ANNULE" });
    }
  }
  const refsE = new Set(plan.equipements.map((x) => x.sourceRef));
  for (const e of etat.equipements) {
    if (!e.sourceRef || refsE.has(e.sourceRef) || e.origine !== "AUTO_ESTIMATION" || e.modifieManuellement || e.statut === "ANNULE") continue;
    if (e.statut !== "A_RESERVER" && e.statut !== "RESERVE") { avertissements.push(`Équipement ${e.statut === "SUR_CHANTIER" ? "sur le chantier" : "retourné"} qui n'est plus prévu : « ${e.description} ».`); continue; }
    if (e.statut === "RESERVE") avertissements.push(`« ${e.description} » était réservé et n'est plus prévu : annuler la réservation.`);
    lignes.push({ type: "EQUIPEMENT", action: "ANNULER", libelle: e.description }); ops.push({ op: "eq-", id: e.id });
  }

  // Tâches administratives (celles déjà faites ne bougent plus)
  const dParRef = new Map(etat.todos.filter((x) => x.sourceRef).map((x) => [x.sourceRef!, x]));
  for (const t of plan.todos) {
    const e = dParRef.get(t.sourceRef);
    if (!e) { lignes.push({ type: "TODO", action: "AJOUTER", libelle: t.titre, detail: `échéance ${t.echeance}` }); ops.push({ op: "todo+", t }); continue; }
    if (e.statut === "FAIT") continue;
    if (j(e.echeance) !== t.echeance || e.titre !== t.titre) { lignes.push({ type: "TODO", action: "MODIFIER", libelle: t.titre, detail: `échéance ${t.echeance}` }); ops.push({ op: "todo~", id: e.id, t }); }
  }
  const refsD = new Set(plan.todos.map((x) => x.sourceRef));
  for (const e of etat.todos) {
    if (!e.sourceRef || refsD.has(e.sourceRef) || !GENERES.includes(e.origine ?? "") || e.statut === "FAIT" || e.sourceRef === "todo:depot-relance") continue;
    lignes.push({ type: "TODO", action: "RETIRER", libelle: e.titre }); ops.push({ op: "todo-", id: e.id });
  }

  const compte = (a: LigneDiff["action"][]) => lignes.filter((l) => a.includes(l.action)).length;
  return { lignes, avertissements, ajouts: compte(["AJOUTER"]), modifications: compte(["MODIFIER"]), annulations: compte(["ANNULER", "RETIRER"]), ops };
}

type Operation =
  | { op: "tache+"; t: PlanDemarrage["taches"][number] } | { op: "tache~"; id: string; t: PlanDemarrage["taches"][number] } | { op: "tache-"; id: string }
  | { op: "achat+"; a: PlanDemarrage["achats"][number] } | { op: "achat~"; id: string; a: PlanDemarrage["achats"][number] } | { op: "achat-"; id: string }
  | { op: "eq+"; e: PlanDemarrage["equipements"][number] } | { op: "eq~"; id: string; e: PlanDemarrage["equipements"][number]; garderStatut: boolean } | { op: "eq-"; id: string }
  | { op: "todo+"; t: PlanDemarrage["todos"][number] } | { op: "todo~"; id: string; t: PlanDemarrage["todos"][number] } | { op: "todo-"; id: string };

async function lireEtat(db: Db, projectId: string): Promise<Etat> {
  const [taches, achats, equipements, todos] = await Promise.all([
    db.scheduleTask.findMany({ where: { projectId }, select: { id: true, sourceRef: true, origine: true, modifieManuellement: true, nom: true, dateDebut: true, dateFin: true, dureeJours: true, termineeLe: true, progression: true, heuresPrevues: true, quantitePrevue: true } }),
    db.shoppingItem.findMany({ where: { projectId }, select: { id: true, sourceRef: true, origine: true, modifieManuellement: true, description: true, quantite: true, statut: true, dateRequise: true, dateCommandeAuPlusTard: true, vendorId: true } }),
    db.projectEquipmentNeed.findMany({ where: { projectId }, select: { id: true, sourceRef: true, origine: true, modifieManuellement: true, description: true, statut: true, debut: true, fin: true } }),
    db.todo.findMany({ where: { projectId, sourceRef: { not: null } }, select: { id: true, sourceRef: true, origine: true, titre: true, statut: true, echeance: true } }),
  ]);
  return { taches, achats, equipements, todos };
}

/**
 * R12 — recalcule le plan depuis l'estimation à jour et applique le diff (`confirmer: true`) ou le montre.
 * `options` : nouvelles options retenues (changement d'options) ; sinon celles de la génération.
 */
export async function regenerateProjectPlan(projectId: string, o: { confirmer?: boolean; options?: number[] | null; userId?: string | null } = {}): Promise<ResultatRegeneration> {
  const { db, orgId } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId } });
  if (!ps) return { ok: false, error: "Le plan de ce projet n'a jamais été généré : utiliser « Démarrer le projet »." };
  const quote = await db.quote.findUnique({
    where: { id: ps.quoteId },
    include: { lignes: { orderBy: { ordre: "asc" } }, client: { select: { id: true, name: true, email: true, phone: true } }, lead: { include: { contacts: { orderBy: { ordre: "asc" } } } }, project: { select: { id: true, name: true, dateDebut: true, dateFin: true, responsableId: true, city: true, status: true } } },
  });
  if (!quote) return { ok: false, error: "Soumission du projet introuvable." };
  const calcul = await calculerDemarrage(db, orgId, quote, {
    dateDebut: ps.dateDebutPrevue ? versJour(ps.dateDebutPrevue) : null,
    options: o.options?.length ? o.options : ps.optionsRetenues,
    statut: ps.dateDebutStatut === "CONFIRMEE" ? "CONFIRMEE" : "A_CONFIRMER",
    lecture: !o.confirmer,
  });
  if (!calcul.ok) return calcul;
  if (calcul.aPreciser) return { ok: false, error: "Options retenues introuvables dans l'estimation : préciser « options »." };
  const d = calcul.donnees;
  // La signature d'origine reste la référence des échéances ancrées sur la signature.
  const plan = d.plan;
  const { ops, ...diff } = diffPlan(plan, await lireEtat(db, projectId));
  if (!o.confirmer) return { ok: true, applique: false, ...diff };

  const responsableId = quote.project?.responsableId ?? null;
  await db.$transaction(
    async (tx) => {
      const ids = new Map<string, string>((await tx.scheduleTask.findMany({ where: { projectId, sourceRef: { not: null } }, select: { id: true, sourceRef: true } })).map((t) => [t.sourceRef!, t.id]));
      let ordre = ((await tx.scheduleTask.findFirst({ where: { projectId }, orderBy: { ordre: "desc" }, select: { ordre: true } }))?.ordre ?? -1) + 1;
      for (const x of ops) {
        if (x.op === "tache+") {
          const t = x.t;
          const st = await tx.scheduleTask.create({ data: { organizationId: orgId, projectId, nom: t.nom, dateDebut: versDate(t.debut), dateFin: versDate(t.fin), dureeJours: t.dureeJours, isMilestone: t.isMilestone, ordre: ordre++, assignedToUserId: t.sousTraitantId ? null : responsableId, workTaskCode: t.workTaskCode, unite: t.unite, quantitePrevue: t.quantite != null ? D(t.quantite) : null, heuresPrevues: t.heures != null ? D(t.heures) : null, sousTraitantId: t.sousTraitantId, origine: t.origine, sourceRef: t.sourceRef, visibleClient: t.visibleClient, libelleClient: t.libelleClient }, select: { id: true } });
          ids.set(t.sourceRef, st.id);
          await tx.scheduleBaseline.create({ data: { organizationId: orgId, taskId: st.id, dateDebut: versDate(t.debut), dateFin: versDate(t.fin), label: "Plan régénéré" } });
        } else if (x.op === "tache~") {
          const t = x.t;
          await tx.scheduleTask.update({ where: { id: x.id }, data: { nom: t.nom, dateDebut: versDate(t.debut), dateFin: versDate(t.fin), dureeJours: t.dureeJours, heuresPrevues: t.heures != null ? D(t.heures) : null, quantitePrevue: t.quantite != null ? D(t.quantite) : null, libelleClient: t.libelleClient } });
        } else if (x.op === "tache-") await tx.scheduleTask.delete({ where: { id: x.id } });
      }
      for (const dep of plan.dependances) {
        const pred = ids.get(dep.de), succ = ids.get(dep.vers);
        if (pred && succ && pred !== succ) await tx.taskDependency.upsert({ where: { predecessorId_successorId: { predecessorId: pred, successorId: succ } }, create: { organizationId: orgId, predecessorId: pred, successorId: succ, type: "FS" }, update: {} });
      }
      let ordreAchat = await tx.shoppingItem.count({ where: { projectId } });
      for (const x of ops) {
        if (x.op === "achat+") await tx.shoppingItem.create({ data: donneesAchat(orgId, projectId, x.a, x.a.tacheRef ? ids.get(x.a.tacheRef) ?? null : null, ordreAchat++) });
        else if (x.op === "achat~") await tx.shoppingItem.update({ where: { id: x.id }, data: { quantite: D(x.a.quantite), montantEstime: D(x.a.montant), prixUnitaireEstime: x.a.prixUnitaire != null ? D(x.a.prixUnitaire) : null, dateRequise: versDate(x.a.dateRequise), dateCommandeAuPlusTard: versDate(x.a.dateCommandeAuPlusTard), statut: "A_ACHETER", scheduleTaskId: x.a.tacheRef ? ids.get(x.a.tacheRef) ?? null : null } });
        else if (x.op === "achat-") await tx.shoppingItem.update({ where: { id: x.id }, data: { statut: "ANNULE" } });
        else if (x.op === "eq+") await tx.projectEquipmentNeed.create({ data: donneesEquipement(orgId, projectId, x.e) });
        else if (x.op === "eq~") await tx.projectEquipmentNeed.update({ where: { id: x.id }, data: { debut: versDate(x.e.debut), fin: versDate(x.e.fin), coutEstime: D(x.e.cout), ...(x.garderStatut ? {} : { statut: x.e.statut }) } });
        else if (x.op === "eq-") await tx.projectEquipmentNeed.update({ where: { id: x.id }, data: { statut: "ANNULE" } });
        else if (x.op === "todo+") await tx.todo.create({ data: donneesTodo(orgId, projectId, x.t, responsableId) });
        else if (x.op === "todo~") await tx.todo.update({ where: { id: x.id }, data: { titre: x.t.titre, description: x.t.description, echeance: midi(x.t.echeance), ancrage: x.t.ancrage, decalageJoursOuvrables: x.t.decalageJoursOuvrables } });
        else if (x.op === "todo-") await tx.todo.delete({ where: { id: x.id } });
      }
      await tx.projectStart.update({ where: { projectId }, data: { regenereLe: new Date(), optionsRetenues: d.optionsRetenues, estimateId: d.estimateId, dateFinPrevue: versDate(plan.dateFin), acompteMontant: d.acompteMontant != null ? D(d.acompteMontant) : null, resume: { ...d.resume, avertissements: [...d.resume.avertissements, ...diff.avertissements] } as unknown as Prisma.InputJsonValue } });
      await tx.project.update({ where: { id: projectId }, data: { dateFin: versDate(plan.dateFin) } });
      await tx.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Plan régénéré : ${diff.ajouts} ajout(s), ${diff.modifications} modification(s), ${diff.annulations} retrait(s)${diff.avertissements.length ? ` — ${diff.avertissements.join(" ")}` : ""}.`, projectId, userId: o.userId ?? null } });
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  journal.info(`[demarrage] plan régénéré (projet ${projectId}) : +${diff.ajouts} ~${diff.modifications} -${diff.annulations}`);
  return { ok: true, applique: true, ...diff };
}

export interface ResultatChangementDate { ok: true; decalageJoursOuvrables: number; dateDebut: Jour; dateFin: Jour; taches: number; achats: number; todos: number; equipements: number; alertes: string[] }

/**
 * R13 — nouvelle date de début : tout ce qui n'est pas terminé / commandé glisse du même nombre de jours ouvrables.
 * La date devient CONFIRMEE. L'avis au client (notifierClient) est une demande d'approbation faite par l'appelant.
 */
export async function changerDateDebut(projectId: string, date: string, o: { userId?: string | null } = {}): Promise<ResultatChangementDate | { ok: false; error: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(versDate(date).getTime())) return { ok: false, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const { db, orgId } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId } });
  if (!ps?.dateDebutPrevue) return { ok: false, error: "Le plan de ce projet n'est pas généré : utiliser « Démarrer le projet » avec la date voulue." };
  const { cal } = await calendrierOrg(db);
  const ancien = cal.prochain(versJour(ps.dateDebutPrevue));
  const nouveau = cal.prochain(date);
  const delta = cal.ecart(ancien, nouveau);
  const glisser = (d: Date): Jour => cal.decaler(cal.prochain(versJour(d)), delta);
  const alertes: string[] = [];
  if (nouveau !== date) alertes.push(`Le ${date} n'est pas un jour ouvrable : début reporté au ${nouveau}.`);

  const r = await db.$transaction(
    async (tx) => {
      const taches = await tx.scheduleTask.findMany({ where: { projectId, termineeLe: null, progression: { lt: 100 } }, select: { id: true, dateDebut: true, dateFin: true, isMilestone: true } });
      let fin = nouveau;
      for (const t of taches) {
        const debutT = glisser(t.dateDebut);
        // Durée en jours ouvrables gardée telle quelle.
        const duree = t.isMilestone ? 1 : Math.max(1, cal.compter(cal.prochain(versJour(t.dateDebut)), versJour(t.dateFin)));
        const finT = cal.jourN(debutT, duree);
        if (finT > fin) fin = finT;
        if (delta !== 0) await tx.scheduleTask.update({ where: { id: t.id }, data: { dateDebut: versDate(debutT), dateFin: versDate(finT) } });
      }
      const achats = await tx.shoppingItem.findMany({ where: { projectId, statut: { not: "ANNULE" } }, select: { id: true, description: true, statut: true, dateRequise: true, dateCommandeAuPlusTard: true, commandeLe: true, vendorId: true, modeApprovisionnement: true } });
      const delais = new Map((await tx.vendorDeliveryRule.findMany({ where: { vendorId: { in: achats.map((a) => a.vendorId).filter((v): v is string => !!v) } }, select: { vendorId: true, delaiJours: true } })).map((x) => [x.vendorId, x.delaiJours ?? 0]));
      let nAchats = 0;
      for (const a of achats) {
        if (!a.dateRequise) continue;
        const requise = glisser(a.dateRequise);
        if (a.statut === "A_ACHETER") {
          if (delta !== 0) { await tx.shoppingItem.update({ where: { id: a.id }, data: { dateRequise: versDate(requise), ...(a.dateCommandeAuPlusTard ? { dateCommandeAuPlusTard: versDate(glisser(a.dateCommandeAuPlusTard)) } : {}) } }); nAchats++; }
        } else if (a.statut === "COMMANDE") {
          // Commande déjà passée : arrive-t-elle à temps pour la nouvelle date requise ?
          const delai = a.modeApprovisionnement === "LIVRAISON" && a.vendorId ? delais.get(a.vendorId) ?? 0 : 0;
          const arrivee = cal.decaler(cal.prochain(versJour(a.commandeLe ?? new Date())), delai);
          if (arrivee > requise) alertes.push(`« ${a.description} » : commandé, arrivée prévue le ${arrivee}, après la nouvelle date requise (${requise}).`);
          if (delta !== 0) await tx.shoppingItem.update({ where: { id: a.id }, data: { dateRequise: versDate(requise) } });
        }
      }
      const eqs = await tx.projectEquipmentNeed.findMany({ where: { projectId, statut: { in: ["A_RESERVER", "RESERVE"] } }, select: { id: true, description: true, statut: true, mode: true, debut: true, fin: true } });
      for (const e of eqs) {
        if (delta === 0) continue;
        if (e.statut === "RESERVE" && e.mode === "LOCATION") alertes.push(`« ${e.description} » est déjà réservé : déplacer la réservation.`);
        await tx.projectEquipmentNeed.update({ where: { id: e.id }, data: { debut: versDate(glisser(e.debut)), fin: versDate(glisser(e.fin)) } });
      }
      const todos = await tx.todo.findMany({ where: { projectId, statut: { not: "FAIT" }, ancrage: { in: ["DEBUT", "FIN"] } }, select: { id: true, ancrage: true, decalageJoursOuvrables: true } });
      // Comme à la génération : jamais d'échéance avant la signature.
      const signature = ps.dateSignature ? cal.prochain(versJour(ps.dateSignature)) : null;
      for (const t of todos) {
        const e = cal.decaler(t.ancrage === "FIN" ? fin : nouveau, t.decalageJoursOuvrables ?? 0);
        await tx.todo.update({ where: { id: t.id }, data: { echeance: midi(signature && e < signature ? signature : e) } });
      }
      // La date est maintenant confirmée : la tâche « Confirmer la date de début » est faite.
      await tx.todo.updateMany({ where: { projectId, sourceRef: "todo:confirmer-date", statut: { not: "FAIT" } }, data: { statut: "FAIT" } });
      await tx.projectStart.update({ where: { projectId }, data: { dateDebutPrevue: versDate(nouveau), dateFinPrevue: versDate(fin), dateDebutStatut: "CONFIRMEE" } });
      await tx.project.update({ where: { id: projectId }, data: { dateDebut: versDate(nouveau), dateFin: versDate(fin) } });
      await tx.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Date de début ${delta === 0 ? "confirmée" : `déplacée de ${delta > 0 ? "+" : ""}${delta} jour(s) ouvrable(s)`} : ${nouveau} (fin prévue ${fin}).${alertes.length ? ` ${alertes.join(" ")}` : ""}`, projectId, userId: o.userId ?? null } });
      return { fin, taches: delta === 0 ? 0 : taches.length, achats: nAchats, todos: todos.length, equipements: delta === 0 ? 0 : eqs.length };
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  return { ok: true, decalageJoursOuvrables: delta, dateDebut: nouveau, dateFin: r.fin, taches: r.taches, achats: r.achats, todos: r.todos, equipements: r.equipements, alertes };
}
