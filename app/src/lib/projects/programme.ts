/**
 * Programme de chantier d'une journée, par personne : employés (assignés aux tâches du Gantt) et sous-traitants (tâches
 * confiées ou accès actif au projet ce jour-là). Sert à l'aperçu, au bouton « Envoyer le programme », au texto automatique
 * de la veille aux employés et à la page « Ma journée ».
 *
 * Règles : JAMAIS de prix ni de coût dans un programme ; un employé sans cellulaire ne reçoit rien (il est signalé) ; les
 * envois aux SOUS-TRAITANTS passent toujours par l'approbation ; les employés sont de l'interne (envoi direct).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { getIdentite } from "@/lib/organisation/parametres";
import { contientMontant, textoSansMontant } from "@/lib/courriel/transactionnels";
import { lireARetenir, textesPourEquipe } from "./a-retenir";
import { jourQuebec, plusJours, versDate, type Jour } from "./calendrier";
import { nomChantierPublic } from "@/lib/portail/nom-chantier";
import { urlApp } from "@/lib/config/url-app";

export interface ChantierDuJour {
  projectId: string;
  projet: string;
  adresse: string | null;
  /** Heure d'arrivée annoncée (HH:MM). */
  heure: string;
  taches: string[];
  equipement: string[];
  responsable: string | null;
  /** « À retenir / à surveiller » du chantier (importants marqués ❗). */
  aSurveiller?: string[];
}

export interface DestinataireProgramme {
  /** « emp:<resourceId> », « usr:<userId> » (compte sans fiche d'employé) ou « st:<sousTraitantId> ». */
  cle: string;
  type: "EMPLOYE" | "SOUS_TRAITANT";
  nom: string;
  telephone: string | null;
  userId: string | null;
  chantiers: ChantierDuJour[];
  /** Texto prêt à partir (sans montant). */
  texte: string;
}

const dateLongue = (j: Jour) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(/^(\S+) 1 /, "$1 1er ");

/** Texto du programme d'une personne. Fonction PURE (testée). `lien` : page « Ma journée » ou portail. */
export function texteProgramme(d: { nom: string; chantiers: ChantierDuJour[] }, jour: Jour, o: { entreprise: string; lien?: string | null }): string {
  const prenom = d.nom.trim().split(/\s+/)[0] || d.nom;
  const lignes = [`Bonjour ${prenom}, ton programme du ${dateLongue(jour)} (${o.entreprise}) :`];
  for (const c of d.chantiers) {
    lignes.push(`• ${c.projet}${c.adresse ? ` — ${c.adresse}` : ""}, arrivée ${c.heure.replace(":", " h ")}`);
    if (c.taches.length) lignes.push(`  À faire : ${c.taches.slice(0, 4).join(" ; ")}${c.taches.length > 4 ? ` (+${c.taches.length - 4})` : ""}`);
    if (c.equipement.length) lignes.push(`  Équipement : ${c.equipement.slice(0, 4).join(", ")}`);
    for (const a of sansMontant(c.aSurveiller).slice(0, 4)) lignes.push(`  ⚠ ${a}`);
    if (c.responsable) lignes.push(`  Questions : ${c.responsable}`);
  }
  if (o.lien) lignes.push(`Détails : ${o.lien}`);
  return textoSansMontant(lignes.join("\n"));
}

/** Un point qui contient un montant ne part jamais dans un texto ni dans le programme (il reste sur la fiche). */
const sansMontant = (l: string[] | undefined): string[] => (l ?? []).filter((x) => !contientMontant(x));

const baseUrl = () => urlApp();

/** Programme d'une journée (tous les chantiers, ou un seul projet), regroupé par personne. Lecture seule. */
export async function programmeDuJour(jour: Jour, o: { projectId?: string } = {}): Promise<DestinataireProgramme[]> {
  const { db } = await prismaOrg();
  const debut = versDate(jour);
  const actif = { status: { in: ["PLANIFIE", "EN_COURS"] as ("PLANIFIE" | "EN_COURS")[] }, archivedAt: null, ...(o.projectId ? { id: o.projectId } : {}) };
  const [taches, attributions, equipements, identite] = await Promise.all([
    db.scheduleTask.findMany({
      where: { isMilestone: false, termineeLe: null, dateDebut: { lte: debut }, dateFin: { gte: debut }, project: actif },
      orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
      select: {
        nom: true, projectId: true, assignedToUserId: true, sousTraitantId: true,
        assignedToUser: { select: { id: true, name: true } },
        assignments: { select: { resource: { select: { id: true, nom: true, type: true, telephone: true, userId: true, actif: true } } } },
        sousTraitant: { select: { id: true, nom: true, contactNom: true, phone: true } },
        project: { select: { id: true, numero: true, name: true, address: true, city: true, heureArrivee: true, aRetenir: true, responsable: { select: { name: true } } } },
      },
    }),
    // Sous-traitants attitrés au projet ce jour-là (accès actif), même sans tâche confiée.
    db.attributionSousTraitant.findMany({
      where: { retireLe: null, debutAcces: { lte: new Date(debut.getTime() + 86_399_000) }, OR: [{ finAcces: null }, { finAcces: { gte: debut } }], project: actif },
      select: { projectId: true, sousTraitant: { select: { id: true, nom: true, contactNom: true, phone: true } }, project: { select: { id: true, numero: true, name: true, address: true, city: true, heureArrivee: true, aRetenir: true, responsable: { select: { name: true } } } } },
    }),
    db.projectEquipmentNeed.findMany({ where: { statut: { notIn: ["ANNULE", "RETOURNE"] }, debut: { lte: debut }, fin: { gte: debut }, project: actif }, select: { projectId: true, description: true } }),
    getIdentite(),
  ]);
  // Fiche d'employé de chaque compte assigné directement à une tâche (pour son cellulaire).
  const userIds = [...new Set(taches.map((t) => t.assignedToUserId).filter((x): x is string => !!x))];
  const fiches = userIds.length ? await db.resource.findMany({ where: { userId: { in: userIds }, type: "EMPLOYE" }, select: { id: true, nom: true, telephone: true, userId: true, actif: true } }) : [];

  const dest = new Map<string, Omit<DestinataireProgramme, "texte">>();
  type Projet = (typeof taches)[number]["project"];
  const chantier = (d: Omit<DestinataireProgramme, "texte">, p: Projet): ChantierDuJour => {
    let c = d.chantiers.find((x) => x.projectId === p.id);
    if (!c) {
      // Sous-traitant : nom NEUTRE (« Chantier 0412 · Lévis »), jamais le nom du projet = nom du client (L1-06).
      c = { projectId: p.id, projet: d.type === "SOUS_TRAITANT" ? nomChantierPublic(p) : p.name, adresse: [p.address, p.city].filter(Boolean).join(", ") || null, heure: p.heureArrivee, taches: [], equipement: equipements.filter((e) => e.projectId === p.id).map((e) => e.description), responsable: p.responsable?.name ?? null, aSurveiller: textesPourEquipe(lireARetenir(p.aRetenir)) };
      d.chantiers.push(c);
    }
    return c;
  };
  const ajouter = (cle: string, base: Omit<DestinataireProgramme, "texte" | "chantiers" | "cle">, p: Projet, tache: string | null) => {
    const d = dest.get(cle) ?? { cle, ...base, chantiers: [] };
    const c = chantier(d, p);
    if (tache && !c.taches.includes(tache)) c.taches.push(tache);
    dest.set(cle, d);
  };

  for (const t of taches) {
    if (t.sousTraitant) { ajouter(`st:${t.sousTraitant.id}`, { type: "SOUS_TRAITANT", nom: t.sousTraitant.contactNom || t.sousTraitant.nom, telephone: t.sousTraitant.phone, userId: null }, t.project, t.nom); continue; }
    const vus = new Set<string>();
    if (t.assignedToUser) {
      const f = fiches.find((x) => x.userId === t.assignedToUser!.id);
      const cle = f ? `emp:${f.id}` : `usr:${t.assignedToUser.id}`;
      vus.add(cle);
      ajouter(cle, { type: "EMPLOYE", nom: f?.nom ?? t.assignedToUser.name, telephone: f?.telephone ?? null, userId: t.assignedToUser.id }, t.project, t.nom);
    }
    for (const a of t.assignments) {
      const r = a.resource;
      if (r.type !== "EMPLOYE" || !r.actif || vus.has(`emp:${r.id}`)) continue;
      ajouter(`emp:${r.id}`, { type: "EMPLOYE", nom: r.nom, telephone: r.telephone, userId: r.userId }, t.project, t.nom);
    }
  }
  for (const a of attributions) ajouter(`st:${a.sousTraitant.id}`, { type: "SOUS_TRAITANT", nom: a.sousTraitant.contactNom || a.sousTraitant.nom, telephone: a.sousTraitant.phone, userId: null }, a.project, null);

  return [...dest.values()]
    .sort((a, b) => a.type.localeCompare(b.type) || a.nom.localeCompare(b.nom, "fr"))
    .map((d) => ({ ...d, texte: texteProgramme(d, jour, { entreprise: identite.nom, lien: d.type === "EMPLOYE" ? (d.userId ? `${baseUrl()}/m/jour?d=${jour}` : null) : `${baseUrl()}/portail` }) }));
}

/** Par où le programme rejoint la personne : canal de chantier (compte du CRM), texto (cellulaire), ou rien. */
export const moyenDe = (d: Pick<DestinataireProgramme, "type" | "userId" | "telephone">): "chat" | "texto" | "aucun" =>
  d.type === "EMPLOYE" && d.userId ? "chat" : d.telephone ? "texto" : "aucun";

/** Message du programme d'UN chantier pour son canal : chaque personne est mentionnée (notification). PUR. */
export function messageCanal(c: ChantierDuJour, jour: Jour, personnes: { nom: string; userId: string | null; type: "EMPLOYE" | "SOUS_TRAITANT"; taches: string[] }[]): string {
  const lignes = [`📋 Programme du ${dateLongue(jour)}`, `📍 ${c.adresse ?? "adresse à confirmer"} · arrivée ${c.heure.replace(":", " h ")}`];
  for (const p of personnes) {
    const qui = p.userId ? `<@${p.userId}>` : `${p.nom}${p.type === "SOUS_TRAITANT" ? " (sous-traitant)" : ""}`;
    lignes.push(`${qui} : ${p.taches.length ? p.taches.slice(0, 6).join(" ; ") : "sur le chantier"}`);
  }
  if (c.equipement.length) lignes.push(`🧰 Équipement : ${c.equipement.slice(0, 6).join(", ")}`);
  for (const a of sansMontant(c.aSurveiller).slice(0, 8)) lignes.push(`⚠ À surveiller : ${a}`);
  if (c.responsable) lignes.push(`Questions : ${c.responsable}, ou ici dans ce canal.`);
  return textoSansMontant(lignes.join("\n"));
}

export interface ResultatPublication {
  /** Canaux de chantier où le programme a été publié. */
  canaux: { projectId: string; projet: string; canal: string; cree: boolean }[];
  textos: string[];
  /** Employés assignés qui n'ont ni compte ni cellulaire : rien reçu. */
  sansMoyen: string[];
  echecs: string[];
}

/**
 * Publie le programme du jour : un message dans le canal de CHAQUE chantier (créé au besoin, employés mentionnés), et
 * un texto aux employés assignés qui n'ont pas de compte mais un cellulaire. Les sous-traitants ne reçoivent rien ici
 * (ils figurent dans le message du canal pour l'équipe ; leur texto passe par l'approbation : `envoyerProgrammeTextos`).
 */
export async function publierProgramme(jour: Jour, o: { projectId?: string; auteurId?: string | null } = {}): Promise<ResultatPublication> {
  const { db, orgId } = await prismaOrg();
  const { assurerCanalProjet, publierDansCanal } = await import("@/lib/chat/chantier");
  const r: ResultatPublication = { canaux: [], textos: [], sansMoyen: [], echecs: [] };
  const dest = await programmeDuJour(jour, o);
  const projets = new Map<string, ChantierDuJour>();
  for (const d of dest) for (const c of d.chantiers) if (!projets.has(c.projectId)) projets.set(c.projectId, c);
  for (const [projectId, c] of projets) {
    const personnes = dest.filter((d) => d.chantiers.some((x) => x.projectId === projectId)).map((d) => ({ nom: d.nom, userId: d.type === "EMPLOYE" ? d.userId : null, type: d.type, taches: d.chantiers.find((x) => x.projectId === projectId)!.taches }));
    if (!personnes.some((p) => p.type === "EMPLOYE")) continue; // chantier sans employé assigné : rien à publier à l'équipe
    try {
      const canal = await assurerCanalProjet(projectId, { creeParId: o.auteurId ?? null, membres: personnes.map((p) => p.userId) });
      if (!canal) continue;
      await publierDansCanal(canal.canalId, messageCanal(c, jour, personnes), o.auteurId ?? null);
      await db.activity.create({ data: { organizationId: orgId, type: "NOTE", contenu: `💬 Programme du ${jour} publié dans le canal #${canal.nom} (${personnes.filter((p) => p.type === "EMPLOYE").map((p) => p.nom).join(", ")}).`, projectId, userId: o.auteurId ?? null } });
      r.canaux.push({ projectId, projet: c.projet, canal: canal.nom, cree: canal.cree });
    } catch (e) {
      journal.error(`[programme] canal du projet ${projectId}`, e);
      r.echecs.push(`${c.projet} : ${(e as Error).message.slice(0, 120)}`);
    }
  }
  // Employés sans compte : texto s'ils ont un cellulaire, sinon signalés.
  const sansCompte = dest.filter((d) => d.type === "EMPLOYE" && !d.userId);
  r.sansMoyen = sansCompte.filter((d) => !d.telephone).map((d) => d.nom);
  if (sansCompte.some((d) => d.telephone)) {
    const t = await envoyerProgrammeTextos(jour, "EMPLOYE", { projectId: o.projectId, cles: sansCompte.filter((d) => d.telephone).map((d) => d.cle) });
    r.textos = t.envoyes;
    r.echecs.push(...t.echecs);
  }
  return r;
}

export interface ResultatEnvoi { envoyes: string[]; sansTelephone: string[]; echecs: string[] }

/** Envoie le programme par texto aux destinataires d'un type (un texto par personne) et le note sur chaque projet. */
export async function envoyerProgrammeTextos(jour: Jour, type: "EMPLOYE" | "SOUS_TRAITANT", o: { projectId?: string; cles?: string[] } = {}): Promise<ResultatEnvoi> {
  const { db, orgId } = await prismaOrg();
  const { startChat } = await import("@/lib/sms");
  const r: ResultatEnvoi = { envoyes: [], sansTelephone: [], echecs: [] };
  for (const d of (await programmeDuJour(jour, o)).filter((x) => x.type === type && (!o.cles?.length || o.cles.includes(x.cle)))) {
    if (!d.telephone) { r.sansTelephone.push(d.nom); continue; }
    try {
      // Employés : INTERNE ; sous-traitants (après approbation) : PARTENAIRE.
      await startChat(d.telephone, d.texte, d.type === "EMPLOYE"
        ? { categorie: "INTERNE", source: "programme du chantier (employé)" }
        : { categorie: "PARTENAIRE", source: "programme du chantier (sous-traitant)" });
      r.envoyes.push(d.nom);
      for (const c of d.chantiers) await db.activity.create({ data: { organizationId: orgId, type: "NOTE", contenu: `📲 Programme du ${jour} envoyé à ${d.nom} (${type === "EMPLOYE" ? "employé" : "sous-traitant"}).`, projectId: c.projectId } });
    } catch (e) {
      journal.warn(`[programme] texto à ${d.nom} en échec`, (e as Error).message);
      r.echecs.push(`${d.nom} : ${(e as Error).message.slice(0, 100)}`);
    }
  }
  return r;
}

/**
 * Worker (soirée) : programme du LENDEMAIN publié dans le canal de chaque chantier qui a des employés assignés, une seule
 * fois par chantier et par jour (clé du job). Réglage OrganizationSettings.programmeEmployesAuto. Jamais de texto aux
 * sous-traitants ici (approbation).
 */
export async function genererProgrammesVeille(maintenant = new Date()): Promise<number> {
  const { db, orgId } = await prismaOrg();
  const heure = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hour12: false }).format(maintenant));
  if (heure < 17 || heure >= 20) return 0; // entre 17 h et 20 h, heure de Québec
  const reglage = await db.organizationSettings.findFirst({ select: { programmeEmployesAuto: true } });
  if (reglage && !reglage.programmeEmployesAuto) return 0;
  const demain = plusJours(jourQuebec(maintenant), 1);
  const projets = new Set((await programmeDuJour(demain)).filter((d) => d.type === "EMPLOYE").flatMap((d) => d.chantiers.map((c) => c.projectId)));
  let crees = 0;
  for (const projectId of projets) {
    const key = `${projectId}:${demain}`;
    if (await db.scheduledJob.findFirst({ where: { type: "PROGRAMME_CHANTIER", payload: { path: ["key"], equals: key } }, select: { id: true } })) continue;
    await db.scheduledJob.create({ data: { organizationId: orgId, type: "PROGRAMME_CHANTIER", runAt: maintenant, status: "PENDING", payload: { key, jour: demain, projectId } as Prisma.InputJsonValue } });
    crees++;
  }
  return crees;
}

/** Job PROGRAMME_CHANTIER : le programme est RECALCULÉ à la publication (une tâche déplacée entre-temps est prise en compte). */
export async function traiterProgrammeChantier(job: { payload: unknown }): Promise<void> {
  const p = job.payload as { jour?: string; projectId?: string };
  if (!p.jour || !p.projectId) return;
  const r = await publierProgramme(p.jour, { projectId: p.projectId, auteurId: null });
  if (r.echecs.length) throw new Error(r.echecs.join(" ; "));
}
