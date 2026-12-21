/**
 * TABLEAU DU JOUR (L9-06, version sans migration, vague 19) : pour UN jour, chaque chantier avec ses employés, ses
 * machines (ressources EQUIPE / EQUIPEMENT du Gantt + besoins d'équipement du projet) et ses camions, ce qui n'est
 * affecté nulle part (« disponibles »), les absents (agenda d'équipe) et les CONFLITS (signal, jamais un blocage).
 *
 * Sources (rien de nouveau en base) :
 *  - affectations = tâches du Gantt actives ce jour-là (compte assigné + TaskAssignment), comme le programme du
 *    chantier (lib/projects/programme.ts) ; on affecte depuis la grille par schedule.assignResource ;
 *  - camions = flotte (Vehicle) : un camion SUIT son conducteur habituel (déduit, aucune affectation de véhicule
 *    n'existe dans le modèle) ;
 *  - absences = agenda d'équipe (types bloquants, lib/planification/conflits.ts) ;
 *  - heures pointées du jour (TimeClockEntry) par chantier et par personne : lecture seulement.
 * « Horaire du lendemain » : APERÇU du texte par employé (copié à la main) ; l'envoi reste celui du programme.
 * Jamais de prix ni de coût. `assemblerTableauJour` et `texteHoraire` sont PURES (jour.test.ts).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { contientMontant } from "@/lib/courriel/transactionnels";
import { debutJourQuebec, finJourQuebec } from "@/lib/fuseau-quebec";
import { jourQuebec, plusJours, versDate, type Jour } from "@/lib/projects/calendrier";

// ── Entrée de l'assemblage (lue en base par lireTableauJour) ───────────────────────────────────────────────

export interface TacheBrute {
  id: string;
  nom: string;
  projet: { id: string; numero: string | null; nom: string; adresse: string | null; heure: string; responsable: string | null };
  /** Compte assigné directement à la barre. */
  assigne: { userId: string; nom: string } | null;
  sousTraitant: string | null;
  affectations: { assignmentId: string; resourceId: string; nom: string; type: "EMPLOYE" | "EQUIPE" | "EQUIPEMENT"; actif: boolean }[];
}

export interface EntreeTableauJour {
  jour: Jour;
  taches: TacheBrute[];
  /** Employés actifs (Resource EMPLOYE). */
  employes: { id: string; nom: string; userId: string | null }[];
  /** Équipes et équipements actifs du Gantt (Resource EQUIPE / EQUIPEMENT). */
  machines: { id: string; nom: string; type: "EQUIPE" | "EQUIPEMENT" }[];
  /** Flotte (ni vendue ni inactive). `conducteurId` = Resource EMPLOYE du conducteur habituel. */
  vehicules: { id: string; nom: string; type: string; horsService: boolean; conducteurId: string | null }[];
  /** Besoins d'équipement des projets ce jour-là (ProjectEquipmentNeed), sans coût. */
  besoins: { projectId: string; description: string; mode: string; statut: string }[];
  /** Indisponibilité du jour par userId (titre de l'événement d'agenda). */
  indispos: Map<string, string>;
  /** Heures pointées du jour (heures null = quart encore ouvert). */
  pointages: { resourceId: string; nom: string; projectId: string | null; projet: string | null; heures: number | null }[];
  entreprise?: string;
}

// ── Sortie ────────────────────────────────────────────────────────────────────────────────────────────────

export interface AffectationVue { assignmentId: string; tache: string }

export interface PersonneChantier {
  /** « emp:<resourceId> » ou « usr:<userId> » (compte sans fiche d'employé). */
  cle: string;
  resourceId: string | null;
  nom: string;
  taches: string[];
  /** Affectations retirables (TaskAssignment) ; une assignation directe de la barre n'en a pas. */
  affectations: AffectationVue[];
  indispo: string | null;
  conflit: boolean;
}

export interface MachineChantier { resourceId: string; nom: string; type: "EQUIPE" | "EQUIPEMENT"; taches: string[]; affectations: AffectationVue[]; conflit: boolean }
export interface VehiculeChantier { vehicleId: string; nom: string; type: string; conducteurId: string; conducteur: string; horsService: boolean; conflit: boolean }

export interface ChantierTableau {
  projectId: string;
  projet: string;
  numero: string | null;
  adresse: string | null;
  heure: string;
  responsable: string | null;
  taches: { id: string; nom: string }[];
  employes: PersonneChantier[];
  machines: MachineChantier[];
  vehicules: VehiculeChantier[];
  besoins: { description: string; mode: string; statut: string }[];
  sousTraitants: string[];
}

export interface ConflitJour {
  genre: "PERSONNE" | "MACHINE" | "CAMION" | "INDISPONIBLE" | "HORS_SERVICE";
  cle: string;
  nom: string;
  projets: string[];
  texte: string;
}

export interface HoraireEmploye { cle: string; nom: string; chantiers: string[]; texte: string }

export interface HeuresPersonne { resourceId: string; nom: string; heures: number; enCours: boolean }

export interface TableauJour {
  jour: Jour;
  chantiers: ChantierTableau[];
  disponibles: {
    employes: { resourceId: string; nom: string }[];
    machines: { resourceId: string; nom: string; type: "EQUIPE" | "EQUIPEMENT" }[];
    vehicules: { vehicleId: string; nom: string; type: string; conducteur: string | null; horsService: boolean }[];
  };
  absents: { cle: string; nom: string; titre: string }[];
  conflits: ConflitJour[];
  horaires: HoraireEmploye[];
  pointage: {
    parChantier: { projectId: string | null; projet: string; heures: number; personnes: HeuresPersonne[] }[];
    total: number;
  };
}

const arrondi = (n: number) => Math.round(n * 100) / 100;
const triNom = <T extends { nom: string }>(l: T[]) => l.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

/** Fonction PURE : la grille du jour à partir des lectures. */
export function assemblerTableauJour(e: EntreeTableauJour): TableauJour {
  const chantiers = new Map<string, ChantierTableau>();
  const employeParUser = new Map(e.employes.filter((x) => x.userId).map((x) => [x.userId!, x]));
  const employeParId = new Map(e.employes.map((x) => [x.id, x]));
  const userDeCle = new Map<string, string>();
  for (const x of e.employes) if (x.userId) userDeCle.set(`emp:${x.id}`, x.userId);

  const chantierDe = (p: TacheBrute["projet"]): ChantierTableau => {
    let c = chantiers.get(p.id);
    if (!c) {
      c = {
        projectId: p.id, projet: p.nom, numero: p.numero, adresse: p.adresse, heure: p.heure, responsable: p.responsable,
        taches: [], employes: [], machines: [], vehicules: [],
        besoins: e.besoins.filter((b) => b.projectId === p.id).map(({ description, mode, statut }) => ({ description, mode, statut })),
        sousTraitants: [],
      };
      chantiers.set(p.id, c);
    }
    return c;
  };
  const personne = (c: ChantierTableau, cle: string, resourceId: string | null, nom: string): PersonneChantier => {
    let p = c.employes.find((x) => x.cle === cle);
    if (!p) {
      p = { cle, resourceId, nom, taches: [], affectations: [], indispo: null, conflit: false };
      c.employes.push(p);
    }
    return p;
  };
  const ajouterTache = (l: string[], t: string) => { if (!l.includes(t)) l.push(t); };

  for (const t of e.taches) {
    const c = chantierDe(t.projet);
    if (!c.taches.some((x) => x.id === t.id)) c.taches.push({ id: t.id, nom: t.nom });
    if (t.sousTraitant && !c.sousTraitants.includes(t.sousTraitant)) c.sousTraitants.push(t.sousTraitant);
    if (t.assigne) {
      const f = employeParUser.get(t.assigne.userId);
      const cle = f ? `emp:${f.id}` : `usr:${t.assigne.userId}`;
      if (!f) userDeCle.set(cle, t.assigne.userId);
      ajouterTache(personne(c, cle, f?.id ?? null, f?.nom ?? t.assigne.nom).taches, t.nom);
    }
    for (const a of t.affectations) {
      if (!a.actif) continue;
      if (a.type === "EMPLOYE") {
        const p = personne(c, `emp:${a.resourceId}`, a.resourceId, a.nom);
        ajouterTache(p.taches, t.nom);
        p.affectations.push({ assignmentId: a.assignmentId, tache: t.nom });
      } else {
        let m = c.machines.find((x) => x.resourceId === a.resourceId);
        if (!m) { m = { resourceId: a.resourceId, nom: a.nom, type: a.type, taches: [], affectations: [], conflit: false }; c.machines.push(m); }
        ajouterTache(m.taches, t.nom);
        m.affectations.push({ assignmentId: a.assignmentId, tache: t.nom });
      }
    }
  }

  // Camions : chacun suit son conducteur habituel sur ses chantiers du jour.
  for (const v of e.vehicules) {
    if (!v.conducteurId) continue;
    const conducteur = employeParId.get(v.conducteurId)?.nom ?? "conducteur";
    for (const c of chantiers.values()) {
      if (c.employes.some((p) => p.resourceId === v.conducteurId)) c.vehicules.push({ vehicleId: v.id, nom: v.nom, type: v.type, conducteurId: v.conducteurId, conducteur, horsService: v.horsService, conflit: false });
    }
  }

  const liste = [...chantiers.values()].sort((a, b) => a.heure.localeCompare(b.heure) || a.projet.localeCompare(b.projet, "fr"));
  const conflits: ConflitJour[] = [];

  // Personnes : deux chantiers le même jour, ou un chantier pendant une absence.
  const projetsDe = new Map<string, { nom: string; projets: string[] }>();
  for (const c of liste) for (const p of c.employes) {
    const x = projetsDe.get(p.cle) ?? { nom: p.nom, projets: [] };
    x.projets.push(c.projet);
    projetsDe.set(p.cle, x);
    const uid = userDeCle.get(p.cle);
    p.indispo = uid ? e.indispos.get(uid) ?? null : null;
  }
  for (const [cle, x] of projetsDe) {
    const uid = userDeCle.get(cle);
    const indispo = uid ? e.indispos.get(uid) ?? null : null;
    if (x.projets.length > 1) conflits.push({ genre: "PERSONNE", cle, nom: x.nom, projets: x.projets, texte: `${x.nom} est sur ${x.projets.length} chantiers : ${x.projets.join(", ")}` });
    if (indispo) conflits.push({ genre: "INDISPONIBLE", cle, nom: x.nom, projets: x.projets, texte: `${x.nom} est absent (« ${indispo} ») mais placé sur ${x.projets.join(", ")}` });
    if (x.projets.length > 1 || indispo) for (const c of liste) for (const p of c.employes) if (p.cle === cle) p.conflit = true;
  }
  // Machines du Gantt sur deux chantiers.
  const machinesDe = new Map<string, { nom: string; projets: string[] }>();
  for (const c of liste) for (const m of c.machines) {
    const x = machinesDe.get(m.resourceId) ?? { nom: m.nom, projets: [] };
    x.projets.push(c.projet);
    machinesDe.set(m.resourceId, x);
  }
  for (const [id, x] of machinesDe) {
    if (x.projets.length < 2) continue;
    conflits.push({ genre: "MACHINE", cle: `res:${id}`, nom: x.nom, projets: x.projets, texte: `${x.nom} est prévue sur ${x.projets.length} chantiers : ${x.projets.join(", ")}` });
    for (const c of liste) for (const m of c.machines) if (m.resourceId === id) m.conflit = true;
  }
  // Camions : sur deux chantiers (son conducteur l'est), ou hors service alors que son conducteur travaille.
  for (const v of e.vehicules) {
    const projets = liste.filter((c) => c.vehicules.some((x) => x.vehicleId === v.id)).map((c) => c.projet);
    if (projets.length > 1) conflits.push({ genre: "CAMION", cle: `veh:${v.id}`, nom: v.nom, projets, texte: `${v.nom} (avec son conducteur habituel) est attendu sur ${projets.length} chantiers : ${projets.join(", ")}` });
    if (projets.length && v.horsService) conflits.push({ genre: "HORS_SERVICE", cle: `veh:${v.id}`, nom: v.nom, projets, texte: `${v.nom} est hors service : son conducteur habituel est attendu sur ${projets.join(", ")}` });
    if (projets.length > 1 || (projets.length && v.horsService)) for (const c of liste) for (const x of c.vehicules) if (x.vehicleId === v.id) x.conflit = true;
  }

  // Disponibles et absents.
  const places = new Set(liste.flatMap((c) => c.employes.map((p) => p.cle)));
  const absents: TableauJour["absents"] = [];
  const employesDispo: TableauJour["disponibles"]["employes"] = [];
  for (const x of e.employes) {
    const titre = x.userId ? e.indispos.get(x.userId) : undefined;
    if (titre) absents.push({ cle: `emp:${x.id}`, nom: x.nom, titre });
    else if (!places.has(`emp:${x.id}`)) employesDispo.push({ resourceId: x.id, nom: x.nom });
  }
  const machinesPlacees = new Set(machinesDe.keys());
  const vehiculesPlaces = new Set(liste.flatMap((c) => c.vehicules.map((v) => v.vehicleId)));

  for (const c of liste) {
    triNom(c.employes);
    triNom(c.machines);
  }

  return {
    jour: e.jour,
    chantiers: liste,
    disponibles: {
      employes: triNom(employesDispo),
      machines: triNom(e.machines.filter((m) => !machinesPlacees.has(m.id)).map((m) => ({ resourceId: m.id, nom: m.nom, type: m.type }))),
      vehicules: triNom(e.vehicules.filter((v) => !vehiculesPlaces.has(v.id)).map((v) => ({ vehicleId: v.id, nom: v.nom, type: v.type, conducteur: v.conducteurId ? employeParId.get(v.conducteurId)?.nom ?? null : null, horsService: v.horsService }))),
    },
    absents: triNom(absents),
    conflits,
    horaires: horairesDe(liste, e.jour, e.entreprise ?? null),
    pointage: pointageDe(e.pointages),
  };
}

const dateLongue = (j: Jour) =>
  new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(/^(\S+) 1 /, "$1 1er ");

/** Texte de l'horaire d'une personne (APERÇU, copié à la main). PUR ; un point qui contient un montant est retiré. */
export function texteHoraire(nom: string, jour: Jour, chantiers: { projet: string; adresse: string | null; heure: string; taches: string[]; camions: string[]; machines: string[] }[], entreprise: string | null = null): string {
  const prenom = nom.trim().split(/\s+/)[0] || nom;
  const net = (l: string[]) => l.filter((x) => !contientMontant(x));
  const lignes = [`Bonjour ${prenom}, ton horaire du ${dateLongue(jour)}${entreprise ? ` (${entreprise})` : ""} :`];
  for (const c of chantiers) {
    lignes.push(`• ${c.projet}${c.adresse ? ` — ${c.adresse}` : ""}, arrivée ${c.heure.replace(":", " h ")}`);
    const taches = net(c.taches);
    const machines = net(c.machines);
    if (taches.length) lignes.push(`  À faire : ${taches.slice(0, 4).join(" ; ")}${taches.length > 4 ? ` (+${taches.length - 4})` : ""}`);
    if (c.camions.length) lignes.push(`  Camion : ${c.camions.join(", ")}`);
    if (machines.length) lignes.push(`  Machines : ${machines.slice(0, 5).join(", ")}`);
  }
  const texte = lignes.join("\n");
  // Filet : un montant ailleurs (nom de projet, adresse) = pas d'aperçu plutôt qu'un texte avec un prix.
  return contientMontant(texte) ? `Aperçu retiré pour ${prenom} : un nom de chantier ou une adresse contient un montant.` : texte;
}

function horairesDe(chantiers: ChantierTableau[], jour: Jour, entreprise: string | null): HoraireEmploye[] {
  const parCle = new Map<string, { nom: string; resourceId: string | null; chantiers: ChantierTableau[] }>();
  for (const c of chantiers) for (const p of c.employes) {
    const x = parCle.get(p.cle) ?? { nom: p.nom, resourceId: p.resourceId, chantiers: [] };
    x.chantiers.push(c);
    parCle.set(p.cle, x);
  }
  return [...parCle.entries()]
    .map(([cle, x]) => ({
      cle,
      nom: x.nom,
      chantiers: x.chantiers.map((c) => c.projet),
      texte: texteHoraire(x.nom, jour, x.chantiers.map((c) => ({
        projet: c.projet,
        adresse: c.adresse,
        heure: c.heure,
        taches: c.employes.find((p) => p.cle === cle)?.taches ?? [],
        // Son camion seulement (celui dont il est le conducteur habituel).
        camions: c.vehicules.filter((v) => v.conducteurId === x.resourceId).map((v) => v.nom),
        machines: [...c.machines.map((m) => m.nom), ...c.besoins.map((b) => b.description)],
      })), entreprise),
    }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

function pointageDe(pointages: EntreeTableauJour["pointages"]): TableauJour["pointage"] {
  const parProjet = new Map<string, { projectId: string | null; projet: string; personnes: Map<string, HeuresPersonne> }>();
  for (const p of pointages) {
    const k = p.projectId ?? "";
    const g = parProjet.get(k) ?? { projectId: p.projectId, projet: p.projet ?? "Sans chantier", personnes: new Map() };
    const h = g.personnes.get(p.resourceId) ?? { resourceId: p.resourceId, nom: p.nom, heures: 0, enCours: false };
    if (p.heures == null) h.enCours = true;
    else h.heures = arrondi(h.heures + p.heures);
    g.personnes.set(p.resourceId, h);
    parProjet.set(k, g);
  }
  const parChantier = [...parProjet.values()]
    .map((g) => {
      const personnes = triNom([...g.personnes.values()]);
      return { projectId: g.projectId, projet: g.projet, heures: arrondi(personnes.reduce((s, x) => s + x.heures, 0)), personnes };
    })
    .sort((a, b) => (a.projectId ? 0 : 1) - (b.projectId ? 0 : 1) || a.projet.localeCompare(b.projet, "fr"));
  return { parChantier, total: arrondi(parChantier.reduce((s, g) => s + g.heures, 0)) };
}

/** « AAAA-MM-JJ » valide, sinon demain (heure de Québec). */
export function jourDemande(v: string | null | undefined, maintenant = new Date()): Jour {
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(versDate(v).getTime()) && versDate(v).toISOString().startsWith(v)) return v;
  return plusJours(jourQuebec(maintenant), 1);
}

/** Heures d'un quart : heures enregistrées, sinon sortie − entrée − pauses non payées ; null = quart ouvert. PUR. */
export function heuresDuQuart(q: { heuresTravaillees: number | null; clockIn: Date; clockOut: Date | null; pauses: { debut: Date; fin: Date | null; paye: boolean }[] }): number | null {
  if (q.heuresTravaillees != null) return q.heuresTravaillees;
  if (!q.clockOut) return null;
  const pauses = q.pauses.filter((p) => !p.paye && p.fin).reduce((s, p) => s + (p.fin!.getTime() - p.debut.getTime()), 0);
  return arrondi(Math.max(0, q.clockOut.getTime() - q.clockIn.getTime() - pauses) / 3_600_000);
}

// ── Lecture groupée ──────────────────────────────────────────────────────────────────────────────────────

/** Tableau d'un jour (entreprise courante). Lecture seule ; aucun prix ni coût n'est lu. */
export async function lireTableauJour(jour: Jour): Promise<TableauJour> {
  const { db } = await prismaOrg();
  const debut = versDate(jour); // tâches du Gantt : minuit UTC
  const actif = { status: { in: ["PLANIFIE", "EN_COURS"] as ("PLANIFIE" | "EN_COURS")[] }, archivedAt: null };
  const { indisposParUtilisateur } = await import("@/lib/planification/conflits");
  const { getIdentite } = await import("@/lib/organisation/parametres");
  const [taches, employes, machines, vehicules, besoins, quarts, indisposBrutes, identite] = await Promise.all([
    db.scheduleTask.findMany({
      where: { isMilestone: false, termineeLe: null, dateDebut: { lte: debut }, dateFin: { gte: debut }, project: actif },
      orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
      take: 500,
      select: {
        id: true, nom: true,
        assignedToUser: { select: { id: true, name: true } },
        sousTraitant: { select: { nom: true } },
        assignments: { select: { id: true, resource: { select: { id: true, nom: true, type: true, actif: true } } } },
        project: { select: { id: true, numero: true, name: true, address: true, city: true, heureArrivee: true, responsable: { select: { name: true } } } },
      },
    }),
    db.resource.findMany({ where: { type: "EMPLOYE", actif: true }, select: { id: true, nom: true, userId: true }, orderBy: { nom: "asc" }, take: 200 }),
    db.resource.findMany({ where: { type: { in: ["EQUIPE", "EQUIPEMENT"] }, actif: true }, select: { id: true, nom: true, type: true }, orderBy: { nom: "asc" }, take: 200 }),
    db.vehicle.findMany({ where: { actif: true, statut: { not: "VENDU" } }, select: { id: true, nom: true, numeroUnite: true, type: true, statut: true, conducteurHabituelId: true }, orderBy: { nom: "asc" }, take: 200 }),
    db.projectEquipmentNeed.findMany({ where: { statut: { notIn: ["ANNULE", "RETOURNE"] }, debut: { lte: debut }, fin: { gte: debut }, project: actif }, select: { projectId: true, description: true, mode: true, statut: true } }),
    db.timeClockEntry.findMany({
      where: { clockIn: { gte: debutJourQuebec(jour), lt: finJourQuebec(jour) } },
      select: { resourceId: true, heuresTravaillees: true, clockIn: true, clockOut: true, resource: { select: { nom: true } }, project: { select: { id: true, name: true } }, breaks: { select: { debut: true, fin: true, paye: true } } },
      take: 500,
    }),
    indisposParUtilisateur(debutJourQuebec(jour), finJourQuebec(jour)).catch(() => new Map<string, { du: Jour; au: Jour; titre: string }[]>()),
    getIdentite(),
  ]);

  const indispos = new Map<string, string>();
  for (const [uid, plages] of indisposBrutes) {
    const p = plages.find((x) => x.du <= jour && x.au >= jour);
    if (p) indispos.set(uid, p.titre);
  }

  return assemblerTableauJour({
    jour,
    entreprise: identite.nom,
    taches: taches.map((t) => ({
      id: t.id,
      nom: t.nom,
      projet: {
        id: t.project.id, numero: t.project.numero, nom: t.project.name,
        adresse: [t.project.address, t.project.city].filter(Boolean).join(", ") || null,
        heure: t.project.heureArrivee, responsable: t.project.responsable?.name ?? null,
      },
      assigne: t.assignedToUser ? { userId: t.assignedToUser.id, nom: t.assignedToUser.name } : null,
      sousTraitant: t.sousTraitant?.nom ?? null,
      affectations: t.assignments.map((a) => ({ assignmentId: a.id, resourceId: a.resource.id, nom: a.resource.nom, type: a.resource.type, actif: a.resource.actif })),
    })),
    employes,
    machines: machines.map((m) => ({ id: m.id, nom: m.nom, type: m.type as "EQUIPE" | "EQUIPEMENT" })),
    vehicules: vehicules.map((v) => ({ id: v.id, nom: v.numeroUnite ? `${v.nom} (${v.numeroUnite})` : v.nom, type: v.type, horsService: v.statut === "HORS_SERVICE", conducteurId: v.conducteurHabituelId })),
    besoins,
    indispos,
    pointages: quarts.map((q) => ({
      resourceId: q.resourceId,
      nom: q.resource.nom,
      projectId: q.project?.id ?? null,
      projet: q.project?.name ?? null,
      heures: heuresDuQuart({ heuresTravaillees: q.heuresTravaillees == null ? null : Number(q.heuresTravaillees), clockIn: q.clockIn, clockOut: q.clockOut, pauses: q.breaks }),
    })),
  });
}
