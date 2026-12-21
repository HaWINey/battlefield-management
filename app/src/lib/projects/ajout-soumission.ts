/**
 * Module 16 — soumission signée dans un projet DÉJÀ démarré par une autre soumission (décision de l'admin, 2026-12-01) :
 * ses tâches, ses articles de liste d'achat, son équipement et ses à-faire s'AJOUTENT au plan existant, comme un
 * avenant. Le plan est calculé par le même générateur (`calculerDemarrage` → `construirePlan`), puis `planAjout`
 * (pur, testé) préfixe chaque clé par `ajout:<quoteId>:` :
 * - les éléments ajoutés sont repérables (origine = cette soumission) ;
 * - la régénération du plan d'origine (regenerer.ts) les ignore ;
 * - l'ajout est idempotent : déjà un élément de ce préfixe dans le projet = DEJA_AJOUTE (rien n'est réécrit).
 * Rien de l'existant n'est modifié ni supprimé ; seule la date de fin du projet s'allonge si l'ajout finit plus tard.
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { jourQuebec, versDate, versJour, type Jour } from "./calendrier";
import type { PlanDemarrage } from "./plan";
import { calculerDemarrage, calendrierOrg, ecrirePlan, type ResumeDemarrage } from "./start";
import { rattacherDossierDeLaSoumission } from "@/lib/dossiers/rattacher";

export const PREFIXE_AJOUT = "ajout:";
export const prefixeAjout = (quoteId: string) => `${PREFIXE_AJOUT}${quoteId}:`;
/** Élément ajouté par une autre soumission que celle du plan (ignoré par la régénération). */
export const estAjout = (sourceRef: string | null | undefined) => !!sourceRef && sourceRef.startsWith(PREFIXE_AJOUT);

/**
 * Plan d'une soumission ajoutée à un projet déjà démarré. PURE.
 * - jalons de début / fin renommés « Début — ajout SOU-… » / « Fin — ajout SOU-… » (servent aussi de marque) ;
 * - jalons et à-faire des gabarits retirés (ceux du projet existent déjà) ;
 * - à-faire suffixés du numéro ; « Confirmer la date » nommé pour cette soumission.
 */
export function planAjout(plan: PlanDemarrage, quoteId: string, numero: string): PlanDemarrage {
  const p = prefixeAjout(quoteId);
  const ref = (r: string) => `${p}${r}`;
  const taches = plan.taches
    .filter((t) => !(t.isMilestone && t.origine === "GABARIT"))
    .map((t) => ({
      ...t,
      sourceRef: ref(t.sourceRef),
      nom: t.sourceRef === "jalon:debut" ? `Début — ajout ${numero}` : t.sourceRef === "jalon:fin" ? `Fin — ajout ${numero}` : t.nom,
    }));
  const gardees = new Set(taches.map((t) => t.sourceRef));
  const dependances = plan.dependances.map((d) => ({ de: ref(d.de), vers: ref(d.vers) })).filter((d) => gardees.has(d.de) && gardees.has(d.vers));
  const achats = plan.achats.map((a) => ({ ...a, sourceRef: ref(a.sourceRef), tacheRef: a.tacheRef && gardees.has(ref(a.tacheRef)) ? ref(a.tacheRef) : null }));
  const equipements = plan.equipements.map((e) => ({ ...e, sourceRef: ref(e.sourceRef) }));
  const todos = plan.todos
    .filter((t) => t.origine !== "GABARIT")
    .map((t) => ({
      ...t,
      sourceRef: ref(t.sourceRef),
      titre: (t.sourceRef === "todo:confirmer-date" ? `Confirmer avec le client la date des travaux de ${numero}` : `${t.titre} (${numero})`).slice(0, 200),
    }));
  return { ...plan, taches, dependances, achats, equipements, todos };
}

export function resumePlan(plan: PlanDemarrage, avertissements: string[]): ResumeDemarrage {
  return {
    taches: plan.taches.filter((t) => !t.isMilestone).length,
    jalons: plan.taches.filter((t) => t.isMilestone).length,
    achats: plan.achats.length,
    equipements: plan.equipements.length,
    locations: plan.equipements.filter((e) => e.mode === "LOCATION").length,
    todos: plan.todos.length,
    avertissements,
  };
}

/** Début proposé de l'ajout : le jour ouvrable qui suit la fin du projet, s'il n'est pas passé (sinon calcul normal). */
export function debutApresProjet(finProjet: Jour | null, aujourdhui: Jour, prochainOuvrableApres: (j: Jour) => Jour): Jour | null {
  if (!finProjet) return null;
  const j = prochainOuvrableApres(finProjet);
  return j >= aujourdhui ? j : null;
}

export type ResultatAjout =
  | { ok: false; error: string }
  | { ok: true; etat: "DEJA_AJOUTE"; projectId: string; numero: string }
  | { ok: true; etat: "OPTIONS_A_PRECISER"; projectId: string; numero: string; message: string; optionsOffertes: { numero: number; titre: string }[] }
  | { ok: true; etat: "APERCU" | "AJOUTE"; projectId: string; nomProjet: string; numero: string; dateDebut: Jour; dateFin: Jour; optionsRetenues: number[]; resume: ResumeDemarrage; plan: PlanDemarrage };

/**
 * Ajoute au plan du projet (déjà démarré par une autre soumission) les éléments d'une soumission acceptée.
 * `dryRun` (défaut false ici ; l'entrée du connecteur met true) = aperçu sans rien écrire.
 */
export async function ajouterSoumissionAuPlan(quoteId: string, o: { dryRun?: boolean; dateDebut?: string | null; options?: number[] | null; userId?: string | null } = {}): Promise<ResultatAjout> {
  const { db, orgId } = await prismaOrg();
  const quote = await db.quote.findUnique({
    where: { id: quoteId },
    include: {
      lignes: { orderBy: { ordre: "asc" } },
      client: { select: { id: true, name: true, email: true, phone: true } },
      lead: { include: { contacts: { orderBy: { ordre: "asc" } } } },
      project: { select: { id: true, name: true, dateDebut: true, dateFin: true, responsableId: true, city: true, status: true } },
    },
  });
  if (!quote) return { ok: false, error: "Soumission introuvable." };
  if (quote.status !== "ACCEPTE") return { ok: false, error: `La soumission ${quote.numero} n'est pas acceptée.` };
  if (!quote.projectId || !quote.project) return { ok: false, error: `La soumission ${quote.numero} n'est rattachée à aucun projet : utiliser « Démarrer le projet ».` };
  const projectId = quote.projectId;
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { quoteId: true } });
  if (!ps) return { ok: false, error: "Le plan de ce projet n'a jamais été généré : utiliser « Démarrer le projet »." };
  if (ps.quoteId === quote.id) return { ok: false, error: `Le plan du projet vient déjà de ${quote.numero} (régénérer le plan pour le mettre à jour).` };

  const prefixe = prefixeAjout(quote.id);
  const dejaAjoute = async (c: typeof db | Prisma.TransactionClient) =>
    (await c.scheduleTask.count({ where: { projectId, sourceRef: { startsWith: prefixe } } })) +
      (await c.shoppingItem.count({ where: { projectId, sourceRef: { startsWith: prefixe } } })) +
      (await c.todo.count({ where: { projectId, sourceRef: { startsWith: prefixe } } })) >
    0;
  if (await dejaAjoute(db)) return { ok: true, etat: "DEJA_AJOUTE", projectId, numero: quote.numero };

  // Date de début : paramètre, date proposée sur la soumission, sinon le lendemain ouvrable de la fin du projet.
  let dateDebut: string | null = o.dateDebut ?? null;
  if (!dateDebut && !quote.dateDebutProposee) {
    const { cal } = await calendrierOrg(db);
    const derniere = await db.scheduleTask.findFirst({ where: { projectId }, orderBy: { dateFin: "desc" }, select: { dateFin: true } });
    const fins = [derniere?.dateFin, quote.project.dateFin].filter((d): d is Date => !!d).map(versJour).sort();
    dateDebut = debutApresProjet(fins.at(-1) ?? null, jourQuebec(new Date()), (j) => cal.decaler(cal.prochain(j), 1));
  }

  const calcul = await calculerDemarrage(db, orgId, quote, { dateDebut, options: o.options, statut: "A_CONFIRMER", lecture: o.dryRun === true, userId: o.userId });
  if (!calcul.ok) return calcul;
  if (calcul.aPreciser) {
    return { ok: true, etat: "OPTIONS_A_PRECISER", projectId, numero: quote.numero, message: `Impossible de déduire les options signées de ${quote.numero} : préciser « options » pour l'ajouter au plan du projet.`, optionsOffertes: calcul.aPreciser };
  }
  const d = calcul.donnees;
  const plan = planAjout(d.plan, quote.id, quote.numero);
  const resume = resumePlan(plan, d.resume.avertissements);
  const base = { projectId, nomProjet: quote.project.name, numero: quote.numero, dateDebut: plan.dateDebut, dateFin: plan.dateFin, optionsRetenues: d.optionsRetenues, resume, plan };
  if (o.dryRun) return { ok: true, etat: "APERCU", ...base };

  const fait = await db.$transaction(
    async (tx) => {
      // Verrou sur le plan du projet : deux signatures / rejeux simultanés passent l'un après l'autre.
      await tx.projectStart.update({ where: { projectId }, data: { projectId } });
      if (await dejaAjoute(tx)) return false;
      const dernier = await tx.scheduleTask.findFirst({ where: { projectId }, orderBy: { ordre: "desc" }, select: { ordre: true } });
      const responsableId = quote.project?.responsableId ?? quote.lead?.assignedToId ?? o.userId ?? null;
      await ecrirePlan(tx, orgId, projectId, plan, { responsableId, ordreDepart: (dernier?.ordre ?? -1) + 1 });
      // Niveau dossier (lot 5b) : fiches et planches de l'estimation de cette soumission → ce projet.
      await rattacherDossierDeLaSoumission(tx, quote.id, projectId);
      const fin = versDate(plan.dateFin);
      if (!quote.project?.dateFin || quote.project.dateFin < fin) await tx.project.update({ where: { id: projectId }, data: { dateFin: fin } });
      await tx.projectStart.updateMany({ where: { projectId, OR: [{ dateFinPrevue: null }, { dateFinPrevue: { lt: fin } }] }, data: { dateFinPrevue: fin } });
      await tx.activity.create({
        data: { organizationId: orgId, type: "AUTRE", contenu: `Soumission ${quote.numero} ajoutée au plan : ${resume.taches} tâche(s), ${resume.achats} article(s), ${resume.todos} à-faire (${plan.dateDebut} → ${plan.dateFin}).`, projectId, userId: o.userId ?? null },
      });
      return true;
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  if (!fait) return { ok: true, etat: "DEJA_AJOUTE", projectId, numero: quote.numero };
  // Le budget interne suit la liste d'achat si ses matériaux y sont liés (au mieux).
  await (await import("./budget")).synchroniserBudget(projectId).catch((e) => journal.warn("[demarrage] budget après ajout", (e as Error).message));
  // Le rendu final de l'estimation devient celui du projet s'il n'en a pas (au mieux, ne lève jamais).
  await (await import("@/lib/rendus/final")).transmettreRenduFinal(quote.id, projectId);
  journal.info(`[demarrage] ${quote.numero} ajoutée au plan du projet ${projectId} : ${resume.taches} tâche(s), ${resume.achats} article(s)`);
  return { ok: true, etat: "AJOUTE", ...base };
}
