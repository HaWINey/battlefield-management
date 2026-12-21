/**
 * `devis.changerProjet` (chantier « fusion de projets », SPEC 3.2, 2026-12-17) : rattache une soumission (signée ou non)
 * à un AUTRE projet du MÊME client, en UNE transaction (erreur ⇒ rien ne change).
 *
 * - Seul `Quote.projectId` change sur la soumission : lignes, montants signés, `signedAt`, contrat, PDF et lien de
 *   signature (qui dépendent de la soumission seule) restent identiques.
 * - La suivent : ses factures (`Invoice.quoteId` + factures de versement « soumission SOU-… ») et leurs lignes, SEULEMENT
 *   sans écriture comptabilisée ni paiement (décision 1 : sinon refus) ; ses avenants (ChangeOrder.quoteId) ; ses
 *   demandes de service ; ses signatures du configurateur et leurs images ; le document du contrat signé et le
 *   certificat ; ses éléments de plan `ajout:<quoteId>:*` (tâches, achats, équipement, à-faire) avec les documents et
 *   observations de ces tâches ; les fiches et planches de son estimation qui étaient dans le projet de départ.
 * - Refus (règles pures, changer-projet-regles.ts) : autre client, même projet, projet archivé, soumission du plan de
 *   démarrage (décision 3 : fusion de projets), factures comptabilisées, liens de Gantt / heures / achats liés.
 * - Une Activity dans chacun des deux projets. RIEN n'est envoyé au client. Aucune écriture comptable touchée.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { facturesVersementSoumission } from "@/lib/projects/versements";
import { prefixeAjout } from "@/lib/projects/ajout-soumission";
import { refusChangerProjet } from "./changer-projet-regles";

export type ResultatChangerProjet =
  | { ok: false; error: string }
  | { ok: true; id: string; numero: string; ancienProjetId: string | null; projectId: string; nomProjet: string; deplaces: Record<string, number> };

class Refus extends Error {}

export async function changerProjetSoumission(organizationId: string, userId: string | null, quoteId: string, projectId: string): Promise<ResultatChangerProjet> {
  if (!quoteId || !projectId) return { ok: false, error: "Soumission et projet requis." };
  const db = prismaPourOrg(prisma, organizationId);
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.org_id', ${organizationId}, true)`;
        // Verrou de la soumission : deux déplacements simultanés passent l'un après l'autre.
        await tx.$executeRaw`SELECT 1 FROM "Quote" WHERE "id" = ${quoteId} AND "organizationId" = ${organizationId} FOR UPDATE`;
        const q = await tx.quote.findFirst({
          where: { id: quoteId, organizationId },
          select: { id: true, numero: true, projectId: true, clientId: true, leadId: true, lead: { select: { clientId: true } }, project: { select: { name: true } } },
        });
        if (!q) throw new Refus("Soumission introuvable.");
        const cible = await tx.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true, name: true, clientId: true, leadId: true, archivedAt: true, dateFin: true } });
        const source = q.projectId;

        // Lectures pour les refus.
        const planDepart = source ? await tx.projectStart.findUnique({ where: { projectId: source }, select: { quoteId: true } }) : null;
        const directes = await tx.invoice.findMany({ where: { quoteId: q.id, projectId: source }, select: { id: true, numero: true } });
        const versements = await facturesVersementSoumission(tx, { numero: q.numero, projectId: source });
        const factures = [...new Map([...directes, ...versements].map((f) => [f.id, f.numero])).entries()].map(([id, numero]) => ({ id, numero }));
        const factureIds = factures.map((f) => f.id);
        const paiements = factureIds.length ? await tx.payment.findMany({ where: { invoiceId: { in: factureIds } }, select: { id: true, invoiceId: true } }) : [];
        const ecritures = factureIds.length
          ? await tx.journalEntry.findMany({ where: { statut: "COMPTABILISE", sourceId: { in: [...factureIds, ...paiements.map((p) => p.id)] } }, select: { sourceId: true } })
          : [];
        const comptabilisees = new Set<string>(paiements.map((p) => p.invoiceId!).filter(Boolean));
        const factureDuPaiement = new Map(paiements.map((p) => [p.id, p.invoiceId]));
        for (const e of ecritures) if (e.sourceId) comptabilisees.add(factureDuPaiement.get(e.sourceId) ?? e.sourceId);

        const prefixe = prefixeAjout(q.id);
        const taches = source ? await tx.scheduleTask.findMany({ where: { projectId: source, sourceRef: { startsWith: prefixe } }, select: { id: true, dateFin: true } }) : [];
        const tacheIds = taches.map((t) => t.id);
        const liensGanttCroises = tacheIds.length
          ? await tx.taskDependency.count({
              where: { OR: [{ predecessorId: { in: tacheIds }, successorId: { notIn: tacheIds } }, { successorId: { in: tacheIds }, predecessorId: { notIn: tacheIds } }] },
            })
          : 0;
        const heuresPointees = tacheIds.length ? await tx.timeClockEntry.count({ where: { taskId: { in: tacheIds } } }) : 0;
        const achatsLies = source
          ? await tx.shoppingItem.count({ where: { projectId: source, sourceRef: { startsWith: prefixe }, OR: [{ billId: { not: null } }, { expenseId: { not: null } }, { purchaseOrderId: { not: null } }] } })
          : 0;

        const refus = refusChangerProjet({
          quote: { id: q.id, numero: q.numero, projectId: source, clientId: q.clientId, leadId: q.leadId, leadClientId: q.lead?.clientId ?? null },
          cible,
          quoteIdDuPlanDepart: planDepart?.quoteId ?? null,
          facturesComptabilisees: factures.filter((f) => comptabilisees.has(f.id)).map((f) => f.numero),
          liensGanttCroises,
          heuresPointees,
          achatsLies,
        });
        if (refus || !cible) throw new Refus(refus ?? "Projet introuvable.");

        const deplaces: Record<string, number> = {};
        const compte = (cle: string, n: number) => {
          if (n > 0) deplaces[cle] = (deplaces[cle] ?? 0) + n;
        };
        const vers = { projectId: cible.id };

        // 1. La soumission : SEUL projectId change (aucun champ gelé).
        await tx.quote.update({ where: { id: q.id }, data: vers });

        // 2. Ses factures (aucune comptabilisée ni payée, vérifié ci-dessus) et leurs lignes du projet de départ.
        if (factureIds.length) {
          compte("factures", (await tx.invoice.updateMany({ where: { id: { in: factureIds } }, data: vers })).count);
          compte("lignesFacture", (await tx.invoiceLine.updateMany({ where: { invoiceId: { in: factureIds }, projectId: source }, data: vers })).count);
        }

        // 3. Avenants, demandes de service, signatures du configurateur.
        const avenants = await tx.changeOrder.findMany({ where: { quoteId: q.id, ...(source ? { projectId: source } : {}) }, select: { id: true } });
        const avenantIds = avenants.map((a) => a.id);
        if (avenantIds.length) compte("avenants", (await tx.changeOrder.updateMany({ where: { id: { in: avenantIds } }, data: vers })).count);
        compte("demandesService", (await tx.demandeService.updateMany({ where: { quoteId: q.id, projectId: source }, data: vers })).count);
        const signatures = await tx.configurateurSignature.findMany({
          where: { OR: [{ quoteId: q.id }, ...(avenantIds.length ? [{ changeOrderId: { in: avenantIds } }] : [])], projectId: source },
          select: { id: true, imageDocumentIds: true, planDocumentId: true },
        });
        if (signatures.length) compte("signaturesConfigurateur", (await tx.configurateurSignature.updateMany({ where: { id: { in: signatures.map((s) => s.id) } }, data: vers })).count);

        // 4. Documents : contrat signé, certificat, images du configurateur, documents des tâches déplacées.
        const contrat = await tx.contratSigne.findUnique({ where: { quoteId: q.id }, select: { documentId: true, certificatDocumentId: true } });
        const docIds = [contrat?.documentId, contrat?.certificatDocumentId, ...signatures.flatMap((s) => [...s.imageDocumentIds, s.planDocumentId])].filter((x): x is string => !!x);
        const ouDocs: Prisma.DocumentWhereInput[] = [];
        if (docIds.length) ouDocs.push({ id: { in: docIds } });
        if (tacheIds.length) ouDocs.push({ scheduleTaskId: { in: tacheIds } });
        if (ouDocs.length) {
          // Rangé dans un dossier du projet de départ : sorti du dossier (racine des documents du projet cible).
          if (source) compte("documents", (await tx.document.updateMany({ where: { OR: ouDocs, projectId: source, folder: { projectId: source } }, data: { ...vers, folderId: null } })).count);
          compte("documents", (await tx.document.updateMany({ where: { OR: ouDocs, projectId: source }, data: vers })).count);
        }

        // 5. Éléments de plan ajoutés par cette soumission (`ajout:<quoteId>:`) : tâches (liens, affectations et
        //    avancements suivent leurs tâches), achats, équipement, à-faire, observations de rendement.
        if (source) {
          const ref = { projectId: source, sourceRef: { startsWith: prefixe } };
          compte("taches", (await tx.scheduleTask.updateMany({ where: ref, data: vers })).count);
          compte("achats", (await tx.shoppingItem.updateMany({ where: ref, data: vers })).count);
          compte("equipements", (await tx.projectEquipmentNeed.updateMany({ where: ref, data: vers })).count);
          compte("todos", (await tx.todo.updateMany({ where: ref, data: vers })).count);
          if (tacheIds.length) compte("observationsRendement", (await tx.taskProductivityObservation.updateMany({ where: { scheduleTaskId: { in: tacheIds } }, data: vers })).count);
        }

        // 6. Fiches et planches de son estimation qui étaient dans le projet de départ (ou sans projet).
        const est = await tx.estimate.findUnique({ where: { quoteId: q.id }, select: { ficheIds: true, plancheIds: true } });
        if (est) {
          if (est.ficheIds.length) compte("fiches", (await tx.fichePiece.updateMany({ where: { id: { in: est.ficheIds }, projectId: source }, data: vers })).count);
          const ou: Prisma.PlancheMateriauxWhereInput[] = [];
          if (est.plancheIds.length) ou.push({ id: { in: est.plancheIds } });
          if (est.ficheIds.length) ou.push({ ficheId: { in: est.ficheIds } });
          if (ou.length) compte("planches", (await tx.plancheMateriaux.updateMany({ where: { OR: ou, projectId: source }, data: vers })).count);
        }

        // 7. Date de fin du projet cible : allongée si les tâches déplacées finissent plus tard (jamais raccourcie).
        const fin = taches.reduce<Date | null>((m, t) => (!m || t.dateFin > m ? t.dateFin : m), null);
        if (fin && (!cible.dateFin || cible.dateFin < fin)) {
          await tx.project.update({ where: { id: cible.id }, data: { dateFin: fin } });
          await tx.projectStart.updateMany({ where: { projectId: cible.id, OR: [{ dateFinPrevue: null }, { dateFinPrevue: { lt: fin } }] }, data: { dateFinPrevue: fin } });
        }

        // 8. Une ligne de chronologie dans chacun des deux projets.
        const detail = Object.entries(deplaces).map(([k, n]) => `${k} ${n}`).join(", ") || "rien d'autre";
        const quand = new Date().toISOString().slice(0, 10);
        await tx.activity.create({
          data: { organizationId, type: "AUTRE", projectId: cible.id, userId, contenu: `Soumission ${q.numero} rattachée à ce projet le ${quand}${source ? ` (venue du projet « ${q.project?.name ?? source} »)` : ""}. Contenu signé inchangé. Déplacé avec elle : ${detail}.` },
        });
        if (source)
          await tx.activity.create({
            data: { organizationId, type: "AUTRE", projectId: source, userId, contenu: `Soumission ${q.numero} déplacée le ${quand} vers le projet « ${cible.name} » (${cible.id}). Déplacé avec elle : ${detail}.` },
          });

        return { ok: true as const, id: q.id, numero: q.numero, ancienProjetId: source, projectId: cible.id, nomProjet: cible.name, deplaces };
      },
      { timeout: 30_000, maxWait: 15_000 },
    );
  } catch (e) {
    if (e instanceof Refus) return { ok: false, error: e.message };
    journal.error(`[devis] changement de projet de la soumission ${quoteId} échoué`, e);
    return { ok: false, error: `Changement de projet impossible : ${((e as Error).message ?? String(e)).slice(0, 200)}. Rien n'a été changé.` };
  }
}
