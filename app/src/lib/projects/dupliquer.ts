/**
 * Dupliquer un projet (liste des projets, lot 2.5) : nouveau projet PLANIFIÉ avec les tâches du Gantt (progression
 * remise à 0, dépendances recopiées), la liste d'achat (tout à acheter, sans bon de commande ni facture liés) et
 * l'équipement (à réserver). JAMAIS les heures pointées, factures, dépenses, documents, photos, ni le plan de
 * démarrage (ProjectStart) : la copie est un point de départ, pas un historique.
 *
 * Dates : avec `dateDebut`, tout glisse en JOURS OUVRABLES (calendrier de l'entreprise) pour que le premier jour du
 * projet tombe ce jour-là ; sans date, les dates sont gardées telles quelles.
 * L'action `projets.dupliquer` (app/(app)/projets/lot-actions.ts) n'est qu'une enveloppe (rôle, accès, audit).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { calendrierOrg } from "./start";
import { versDate, versJour, type Jour } from "./calendrier";

export interface OptionsCopie {
  /** Client du nouveau projet (défaut : le même). */
  clientId?: string | null;
  /** Premier jour du nouveau projet (AAAA-MM-JJ) ; absent = dates gardées. */
  dateDebut?: string | null;
  /** Nom du nouveau projet (défaut : « <nom> (copie) »). */
  nom?: string | null;
  /** Utilisateur qui lance (note d'activité). */
  userId?: string | null;
}

export type ResultatCopie =
  | { ok: true; projectId: string; nom: string; taches: number; dependances: number; achats: number; equipements: number; decalage: boolean }
  | { ok: false; error: string };

const estJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function copierProjet(sourceId: string, o: OptionsCopie = {}): Promise<ResultatCopie> {
  const { db, orgId } = await prismaOrg();
  if (o.dateDebut && !estJour(o.dateDebut)) return { ok: false, error: "Date de début invalide (AAAA-MM-JJ attendu)." };
  const source = await db.project.findUnique({
    where: { id: sourceId },
    select: {
      id: true, name: true, clientId: true, secteur: true, dateDebut: true, dateFin: true, budget: true, address: true, city: true, lat: true, lng: true,
      geofenceRayonM: true, notifClient: true, heureArrivee: true, description: true, responsableId: true, priorite: true,
    },
  });
  if (!source) return { ok: false, error: "Projet introuvable." };

  const clientId = o.clientId?.trim() || source.clientId;
  const memeClient = clientId === source.clientId;
  const client = memeClient ? null : await db.client.findUnique({ where: { id: clientId }, select: { id: true, address: true, city: true } });
  if (!memeClient && !client) return { ok: false, error: "Client introuvable." };
  const nom = (o.nom?.trim() || `${source.name} (copie)`).slice(0, 200);

  const [taches, achats, equipements] = await Promise.all([
    db.scheduleTask.findMany({ where: { projectId: sourceId }, orderBy: [{ ordre: "asc" }, { dateDebut: "asc" }] }),
    db.shoppingItem.findMany({ where: { projectId: sourceId, statut: { not: "ANNULE" } }, orderBy: { ordre: "asc" } }),
    db.projectEquipmentNeed.findMany({ where: { projectId: sourceId, statut: { not: "ANNULE" } } }),
  ]);
  const dependances = taches.length
    ? await db.taskDependency.findMany({ where: { predecessorId: { in: taches.map((t) => t.id) }, successorId: { in: taches.map((t) => t.id) } } })
    : [];

  // Décalage en jours ouvrables : l'origine (début du projet, sinon 1re tâche) devient `dateDebut`.
  const origineDate = source.dateDebut ?? (taches.length ? taches.reduce((m, t) => (t.dateDebut < m ? t.dateDebut : m), taches[0].dateDebut) : null);
  const decalage = !!o.dateDebut && !!origineDate;
  const { cal } = decalage ? await calendrierOrg(db) : { cal: null };
  const origine = origineDate ? cal?.prochain(versJour(origineDate)) ?? versJour(origineDate) : null;
  const nouvelleOrigine = o.dateDebut && cal ? cal.prochain(o.dateDebut) : null;
  /** Un jour : même écart en jours ouvrables par rapport à l'origine. */
  const glisser = (d: Date): Date => {
    if (!cal || !origine || !nouvelleOrigine) return d;
    return versDate(cal.decaler(nouvelleOrigine, cal.ecart(origine, cal.prochain(versJour(d)))));
  };
  /** Une période : le début glisse, la durée en jours ouvrables est gardée. */
  const glisserPeriode = (debut: Date, fin: Date): [Date, Date] => {
    if (!cal) return [debut, fin];
    const d = glisser(debut);
    const n = Math.max(1, cal.compter(versJour(debut), versJour(fin)));
    return [d, versDate(cal.decaler(versJour(d) as Jour, n - 1))];
  };

  let dateDebut = source.dateDebut;
  let dateFin = source.dateFin;
  if (decalage) {
    if (source.dateDebut && source.dateFin) [dateDebut, dateFin] = glisserPeriode(source.dateDebut, source.dateFin);
    else {
      dateDebut = versDate(nouvelleOrigine!);
      dateFin = source.dateFin ? glisser(source.dateFin) : null;
    }
  } else if (o.dateDebut && !origineDate) {
    // Projet source sans aucune date : la date choisie devient le début, rien d'autre ne bouge.
    dateDebut = versDate(o.dateDebut);
  }

  const resultat = await db.$transaction(
    async (tx) => {
      const p = await tx.project.create({
        data: {
          organizationId: orgId, name: nom, clientId, status: "PLANIFIE", secteur: source.secteur, dateDebut, dateFin, budget: source.budget,
          address: memeClient ? source.address : client!.address, city: memeClient ? source.city : client!.city,
          lat: memeClient ? source.lat : null, lng: memeClient ? source.lng : null, geofenceRayonM: memeClient ? source.geofenceRayonM : null,
          notifClient: source.notifClient, heureArrivee: source.heureArrivee, description: source.description, responsableId: source.responsableId, priorite: source.priorite,
        },
        select: { id: true },
      });

      // Tâches : créées sans parent, puis la hiérarchie est rebranchée sur les nouvelles tâches.
      const ids = new Map<string, string>();
      for (const t of taches) {
        const [debut, fin] = glisserPeriode(t.dateDebut, t.dateFin);
        const n = await tx.scheduleTask.create({
          data: {
            organizationId: orgId, projectId: p.id, nom: t.nom, dateDebut: debut, dateFin: fin, dureeJours: t.dureeJours, progression: 0, isMilestone: t.isMilestone,
            couleur: t.couleur, assignedToUserId: t.assignedToUserId, ordre: t.ordre, workTaskCode: t.workTaskCode, unite: t.unite, quantitePrevue: t.quantitePrevue,
            heuresPrevues: t.heuresPrevues, origine: "MANUEL", visibleClient: t.visibleClient, libelleClient: t.libelleClient,
          },
          select: { id: true },
        });
        ids.set(t.id, n.id);
      }
      for (const t of taches) {
        if (t.parentTaskId && ids.has(t.parentTaskId)) await tx.scheduleTask.update({ where: { id: ids.get(t.id)! }, data: { parentTaskId: ids.get(t.parentTaskId)! } });
      }
      if (dependances.length) {
        await tx.taskDependency.createMany({
          data: dependances.map((d) => ({ organizationId: orgId, predecessorId: ids.get(d.predecessorId)!, successorId: ids.get(d.successorId)!, type: d.type, lagJours: d.lagJours })),
          skipDuplicates: true,
        });
      }
      if (achats.length) {
        await tx.shoppingItem.createMany({
          data: achats.map((a) => ({
            organizationId: orgId, projectId: p.id, origine: "MANUEL", materialId: a.materialId, description: a.description, quantite: a.quantite, unite: a.unite,
            vendorId: a.vendorId, prixUnitaireEstime: a.prixUnitaireEstime, prixDate: a.prixDate, montantEstime: a.montantEstime,
            dateRequise: a.dateRequise ? glisser(a.dateRequise) : null, dateCommandeAuPlusTard: a.dateCommandeAuPlusTard ? glisser(a.dateCommandeAuPlusTard) : null,
            modeApprovisionnement: a.modeApprovisionnement, statut: "A_ACHETER", scheduleTaskId: a.scheduleTaskId ? ids.get(a.scheduleTaskId) ?? null : null, note: a.note, ordre: a.ordre,
          })),
        });
      }
      if (equipements.length) {
        await tx.projectEquipmentNeed.createMany({
          data: equipements.map((e) => {
            const [debut, fin] = glisserPeriode(e.debut, e.fin);
            return { organizationId: orgId, projectId: p.id, origine: "MANUEL", equipmentTypeId: e.equipmentTypeId, description: e.description, debut, fin, mode: e.mode, statut: "A_RESERVER", loueurVendorId: e.loueurVendorId, coutEstime: e.coutEstime, note: e.note };
          }),
        });
      }
      await tx.activity.create({ data: { organizationId: orgId, type: "NOTE", projectId: p.id, userId: o.userId ?? null, contenu: `Projet créé par copie de « ${source.name} » : ${taches.length} tâche(s), ${achats.length} article(s) à acheter, ${equipements.length} équipement(s).` } });
      return p.id;
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
  return { ok: true, projectId: resultat, nom, taches: taches.length, dependances: dependances.length, achats: achats.length, equipements: equipements.length, decalage };
}
