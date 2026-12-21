/**
 * CLÔTURE GUIDÉE d'un projet (lot 5.3) : la liste de fin, chaque étape cochée d'après les données quand c'est possible
 * (jamais saisie à la main), avec le lien vers l'endroit où la faire. `etapesCloture` est PURE (cloture.test.ts) ;
 * `listeCloture` charge les données. Aucune écriture ; le bouton « Marquer le projet terminé » du composant appelle
 * l'action existante projets.changerStatut.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { revenuProjet } from "./revenu";

export type CleEtapeCloture = "TACHES" | "DEFICIENCES" | "PHOTOS_APRES" | "FACTURE_FINALE" | "PAIEMENT" | "AVIS" | "CALIBRATION";
export type EtatEtape = "fait" | "a_faire" | "sans_objet";

export interface EtapeCloture {
  cle: CleEtapeCloture;
  libelle: string;
  etat: EtatEtape;
  /** Précision : « 2 tâches sur 5 encore ouvertes », « 3 photos après »… (jamais de montant). */
  detail: string | null;
  /** Où faire l'étape (fiche du projet, onglet et section). */
  lien: string;
}

export interface DonneesCloture {
  projectId: string;
  status: string;
  /** Tâches du Gantt hors jalons. */
  taches: { terminee: boolean }[];
  deficiences: { faite: boolean }[];
  photosApres: number;
  facture: number;
  vendu: number | null;
  paye: boolean;
  avisDemande: boolean;
  /** Tâches de l'estimateur (code de tâche type) : quantité réalisée notée ou non. */
  calibration: { notee: boolean }[];
}

export interface ListeCloture {
  projectId: string;
  status: string;
  etapes: EtapeCloture[];
  faites: number;
  /** Étapes qui comptent (hors « sans objet »). */
  total: number;
  /** Tout ce qui se déduit est fait. */
  complete: boolean;
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Fonction PURE. */
export function etapesCloture(d: DonneesCloture): ListeCloture {
  const base = `/projets/${d.projectId}`;
  const etapes: EtapeCloture[] = [];
  const ouvertes = d.taches.filter((t) => !t.terminee).length;
  etapes.push({
    cle: "TACHES", libelle: "Toutes les tâches de l'échéancier terminées", lien: `${base}?onglet=travaux#echeancier`,
    etat: !d.taches.length ? "sans_objet" : ouvertes ? "a_faire" : "fait",
    detail: !d.taches.length ? "aucune tâche dans l'échéancier" : ouvertes ? `${ouvertes} sur ${d.taches.length} encore ouverte${ouvertes > 1 ? "s" : ""}` : pluriel(d.taches.length, "tâche") + " terminée" + (d.taches.length > 1 ? "s" : ""),
  });
  const defOuvertes = d.deficiences.filter((x) => !x.faite).length;
  etapes.push({
    cle: "DEFICIENCES", libelle: "Déficiences corrigées (inspection finale)", lien: `${base}?onglet=travaux`,
    etat: defOuvertes ? "a_faire" : "fait",
    detail: !d.deficiences.length ? "aucune déficience notée" : defOuvertes ? `${pluriel(defOuvertes, "déficience")} à corriger` : `${pluriel(d.deficiences.length, "déficience")} corrigée${d.deficiences.length > 1 ? "s" : ""}`,
  });
  etapes.push({
    cle: "PHOTOS_APRES", libelle: "Photos « après » au dossier", lien: `${base}?onglet=dossier#documents`,
    etat: d.photosApres > 0 ? "fait" : "a_faire", detail: d.photosApres > 0 ? pluriel(d.photosApres, "photo") + " prise" + (d.photosApres > 1 ? "s" : "") + " depuis le début" : "aucune photo prise depuis le début du chantier",
  });
  const factureOk = d.facture > 0 && (d.vendu == null || d.facture >= d.vendu - 0.01);
  etapes.push({
    cle: "FACTURE_FINALE", libelle: "Facture finale envoyée", lien: `${base}?onglet=argent#factures`,
    etat: factureOk ? "fait" : "a_faire", detail: factureOk ? "tout le vendu est facturé" : d.facture > 0 ? "facturé en partie" : "aucune facture",
  });
  etapes.push({ cle: "PAIEMENT", libelle: "Paiement reçu", lien: `${base}?onglet=resume`, etat: d.paye ? "fait" : "a_faire", detail: d.paye ? "projet marqué payé" : null });
  etapes.push({ cle: "AVIS", libelle: "Demande d'avis au client", lien: `${base}?onglet=resume`, etat: d.avisDemande ? "fait" : "a_faire", detail: d.avisDemande ? "demande envoyée" : null });
  const sansQuantite = d.calibration.filter((c) => !c.notee).length;
  etapes.push({
    cle: "CALIBRATION", libelle: "Quantités réalisées notées (calibration des soumissions)", lien: `${base}?onglet=travaux#pointage`,
    etat: !d.calibration.length ? "sans_objet" : sansQuantite ? "a_faire" : "fait",
    detail: !d.calibration.length ? "aucune tâche de l'estimateur" : sansQuantite ? `${sansQuantite} sur ${d.calibration.length} sans quantité réalisée` : "toutes notées",
  });
  const comptees = etapes.filter((e) => e.etat !== "sans_objet");
  const faites = comptees.filter((e) => e.etat === "fait").length;
  return { projectId: d.projectId, status: d.status, etapes, faites, total: comptees.length, complete: faites === comptees.length };
}

const AVIS = ["demande d'avis", "avis google"];

/** Liste de clôture d'un projet (null s'il n'existe pas). */
export async function listeCloture(projectId: string): Promise<ListeCloture | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, status: true, paye: true, dateDebut: true, createdAt: true } });
  if (!p) return null;
  const depuis = p.dateDebut ?? p.createdAt;
  const [taches, deficiences, photos, revenu, avisActivite, avisTodo] = await Promise.all([
    db.scheduleTask.findMany({ where: { projectId, isMilestone: false }, select: { termineeLe: true, progression: true, workTaskCode: true, quantiteRealisee: true } }),
    db.punchListItem.findMany({ where: { projectId }, select: { statut: true } }),
    db.document.count({ where: { projectId, OR: [{ type: { startsWith: "image/" } }, { categorie: "PHOTO" }], AND: [{ OR: [{ prisLe: { gte: depuis } }, { prisLe: null, createdAt: { gte: depuis } }] }] } }),
    revenuProjet(projectId),
    // « ⭐ Demande d'avis Google envoyée au client » (projets.sendReviewRequest), ou une tâche du même nom cochée.
    db.activity.count({ where: { projectId, OR: AVIS.map((t) => ({ contenu: { contains: t, mode: "insensitive" as const } })) } }),
    db.todo.count({ where: { projectId, statut: "FAIT", OR: AVIS.map((t) => ({ titre: { contains: t, mode: "insensitive" as const } })) } }),
  ]);
  return etapesCloture({
    projectId, status: p.status,
    taches: taches.map((t) => ({ terminee: !!t.termineeLe || t.progression >= 100 })),
    deficiences: deficiences.map((x) => ({ faite: x.statut === "FAIT" })),
    photosApres: photos,
    facture: revenu?.facture ?? 0, vendu: revenu?.vendu ?? null,
    paye: p.paye,
    avisDemande: avisActivite + avisTodo > 0,
    calibration: taches.filter((t) => !!t.workTaskCode).map((t) => ({ notee: t.quantiteRealisee != null })),
  });
}
