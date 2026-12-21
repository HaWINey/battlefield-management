/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, phase 7 T7.1–T7.3, T3.7) — lectures et écritures de la motivation et de la
 * carte d'affaires QR (serveur seulement). Les chiffres viennent de lib/pap/stats.ts (statsPap, groupé par vendeur ou par
 * jour) ; les calculs sont les fonctions pures de lib/pap/motivation.ts.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { statsPap } from "./stats";
import { listerVendeurs } from "./vendeurs";
import { chercherDoublons, deciderDoublon, normaliserTelephone } from "./lead";
import { lireReglagesPap } from "./reglages";
import {
  BADGES, CHIFFRES_VIDES, LIBELLES_MESURE, MESURES, PERIODES, badgesDe, bornesPeriode, classer, estMesure, estPeriode, etatCompetition,
  jourQuebec, progression, rangDe, trierVictoires, valeurObjectif, type Badge, type BilanVendeur, type ChiffresVendeur, type DemandeCarte,
  type EntreeCompetition, type EntreeObjectif, type LigneClassement, type Mesure, type Periode, type Progression, type Victoire,
} from "./motivation";

const JOUR_MS = 86_400_000;
/** Début des bilans cumulés (badges) : avant la 1re sortie du module. */
const DEBUT_BILANS = "2026-01-01";

export interface VendeurLigne { id: string; nom: string }

export async function vendeursActifs(orgId: string): Promise<VendeurLigne[]> {
  return (await listerVendeurs(orgId, { actifsSeulement: true })).map((v) => ({ id: v.id, nom: v.nom })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/** Chiffres par vendeur sur une période (AAAA-MM-JJ, fin incluse). */
export async function chiffresParVendeur(orgId: string, debut: string, fin: string): Promise<Map<string, ChiffresVendeur>> {
  const r = await statsPap(orgId, { debut, fin, groupe: "vendeur" });
  const m = new Map<string, ChiffresVendeur>();
  for (const l of r?.lignes ?? []) m.set(l.cle, { portes: l.portes, contacts: l.contacts, rdv: l.rdv, ventes: l.ventes });
  return m;
}

export type Classements = Record<Mesure, LigneClassement[]>;

function classements(vendeurs: VendeurLigne[], chiffres: Map<string, ChiffresVendeur>): Classements {
  return Object.fromEntries(MESURES.map((m) => [m, classer(vendeurs, chiffres, m)])) as Classements;
}

export interface ClassementPeriode { periode: Periode; debut: string; fin: string; classements: Classements; chiffres: Record<string, ChiffresVendeur> }

export async function classementPeriode(orgId: string, periode: Periode, vendeurs: VendeurLigne[], maintenant = new Date()): Promise<ClassementPeriode> {
  const b = bornesPeriode(periode, maintenant);
  const chiffres = await chiffresParVendeur(orgId, b.debut, b.fin);
  return { periode, ...b, classements: classements(vendeurs, chiffres), chiffres: Object.fromEntries(chiffres) };
}

// ─── Objectifs ────────────────────────────────────────────────────────────────

export interface ObjectifVue {
  id: string; vendeurId: string | null; vendeur: string; mesure: Mesure; periode: Periode; cible: number; actif: boolean;
  libelle: string; progression: Progression;
}

/** Objectifs actifs (ou tous) avec leur progression sur la période en cours. */
export async function objectifsAvecProgression(orgId: string, vendeurs: VendeurLigne[], opts: { tous?: boolean; vendeurId?: string; maintenant?: Date; cache?: Map<Periode, Map<string, ChiffresVendeur>> } = {}): Promise<ObjectifVue[]> {
  const db = prismaPourOrg(prisma, orgId);
  const objectifs = await db.objectifPap.findMany({
    where: { ...(opts.tous ? {} : { actif: true }), ...(opts.vendeurId ? { OR: [{ vendeurId: opts.vendeurId }, { vendeurId: null }] } : {}) },
    orderBy: [{ periode: "asc" }, { mesure: "asc" }, { createdAt: "asc" }],
  });
  const cache = opts.cache ?? new Map<Periode, Map<string, ChiffresVendeur>>();
  const out: ObjectifVue[] = [];
  for (const o of objectifs) {
    if (!estMesure(o.mesure) || !estPeriode(o.periode)) continue;
    if (!cache.has(o.periode)) {
      const b = bornesPeriode(o.periode, opts.maintenant ?? new Date());
      cache.set(o.periode, await chiffresParVendeur(orgId, b.debut, b.fin));
    }
    const valeur = valeurObjectif({ vendeurId: o.vendeurId, mesure: o.mesure }, cache.get(o.periode)!);
    const vendeur = o.vendeurId ? vendeurs.find((v) => v.id === o.vendeurId)?.nom ?? "Ancien vendeur" : "Équipe";
    out.push({
      id: o.id, vendeurId: o.vendeurId, vendeur, mesure: o.mesure, periode: o.periode, cible: o.cible, actif: o.actif,
      libelle: `${o.cible} ${LIBELLES_MESURE[o.mesure].toLowerCase()} ${o.periode === "JOUR" ? "par jour" : o.periode === "SEMAINE" ? "par semaine" : "par mois"}`,
      progression: progression(valeur, o.cible),
    });
  }
  return out;
}

export async function enregistrerObjectif(orgId: string, id: string | null, e: EntreeObjectif & { actif?: boolean }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const db = prismaPourOrg(prisma, orgId);
  if (e.vendeurId) {
    const m = await prisma.membership.findFirst({ where: { organizationId: orgId, userId: e.vendeurId, role: "VENDEUR_PAP" }, select: { id: true } });
    if (!m) return { ok: false, error: "Vendeur inconnu." };
  }
  const data = { vendeurId: e.vendeurId ?? null, mesure: e.mesure, periode: e.periode, cible: e.cible, ...(e.actif !== undefined ? { actif: e.actif } : {}) };
  if (id) {
    const r = await db.objectifPap.updateMany({ where: { id, organizationId: orgId }, data });
    return r.count ? { ok: true, id } : { ok: false, error: "Objectif introuvable." };
  }
  const o = await db.objectifPap.create({ data: { organizationId: orgId, ...data }, select: { id: true } });
  return { ok: true, id: o.id };
}

export async function supprimerObjectif(orgId: string, id: string): Promise<boolean> {
  return (await prismaPourOrg(prisma, orgId).objectifPap.deleteMany({ where: { id, organizationId: orgId } })).count === 1;
}

// ─── Compétitions ─────────────────────────────────────────────────────────────

export interface CompetitionVue {
  id: string; nom: string; mesure: Mesure; debut: string; fin: string; prix: string | null; actif: boolean;
  etat: "A_VENIR" | "EN_COURS" | "TERMINEE"; classement: LigneClassement[];
}

/** Dates d'une compétition : stockées à minuit UTC du jour civil (AAAA-MM-JJ). */
const jourStocke = (d: Date) => d.toISOString().slice(0, 10);

export async function competitions(orgId: string, vendeurs: VendeurLigne[], opts: { tous?: boolean; enCoursSeulement?: boolean; maintenant?: Date } = {}): Promise<CompetitionVue[]> {
  const db = prismaPourOrg(prisma, orgId);
  const aujourdhui = jourQuebec(opts.maintenant ?? new Date());
  const lignes = await db.competitionPap.findMany({
    where: { ...(opts.tous ? {} : { actif: true }), ...(opts.enCoursSeulement ? { debut: { lte: new Date(`${aujourdhui}T00:00:00Z`) }, fin: { gte: new Date(`${aujourdhui}T00:00:00Z`) } } : {}) },
    orderBy: { debut: "desc" },
    take: 20,
  });
  const out: CompetitionVue[] = [];
  for (const c of lignes) {
    if (!estMesure(c.mesure)) continue;
    const debut = jourStocke(c.debut);
    const fin = jourStocke(c.fin);
    const etat = etatCompetition({ debut, fin }, aujourdhui);
    // Classement en direct (en cours : jusqu'à aujourd'hui ; terminée : figé à la fin ; à venir : vide).
    const chiffres = etat === "A_VENIR" ? new Map<string, ChiffresVendeur>() : await chiffresParVendeur(orgId, debut, etat === "EN_COURS" ? aujourdhui : fin);
    out.push({ id: c.id, nom: c.nom, mesure: c.mesure, debut, fin, prix: c.prix, actif: c.actif, etat, classement: classer(vendeurs, chiffres, c.mesure) });
  }
  return out;
}

export async function enregistrerCompetition(orgId: string, id: string | null, e: EntreeCompetition & { actif?: boolean }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const db = prismaPourOrg(prisma, orgId);
  const data = {
    nom: e.nom.trim().slice(0, 80), mesure: e.mesure, debut: new Date(`${e.debut}T00:00:00Z`), fin: new Date(`${e.fin}T00:00:00Z`),
    prix: e.prix?.trim().slice(0, 200) || null, ...(e.actif !== undefined ? { actif: e.actif } : {}),
  };
  if (id) {
    const r = await db.competitionPap.updateMany({ where: { id, organizationId: orgId }, data });
    return r.count ? { ok: true, id } : { ok: false, error: "Compétition introuvable." };
  }
  const c = await db.competitionPap.create({ data: { organizationId: orgId, ...data }, select: { id: true } });
  return { ok: true, id: c.id };
}

export async function supprimerCompetition(orgId: string, id: string): Promise<boolean> {
  return (await prismaPourOrg(prisma, orgId).competitionPap.deleteMany({ where: { id, organizationId: orgId } })).count === 1;
}

// ─── Badges ───────────────────────────────────────────────────────────────────

/** Bilan cumulé d'un vendeur (statsPap groupé par jour, depuis DEBUT_BILANS). */
export async function bilanVendeur(orgId: string, vendeurId: string, maintenant = new Date()): Promise<BilanVendeur> {
  const r = await statsPap(orgId, { debut: DEBUT_BILANS, fin: jourQuebec(maintenant), groupe: "jour", vendeurId });
  const jours = (r?.lignes ?? []).map((l) => ({ jour: l.cle, portes: l.portes, rdv: l.rdv }));
  const somme = (k: "portes" | "contacts" | "rdv" | "ventes") => (r?.lignes ?? []).reduce((s, l) => s + l[k], 0);
  return { portes: somme("portes"), contacts: somme("contacts"), rdv: somme("rdv"), ventes: somme("ventes"), jours };
}

export interface BadgesVendeur { vendeurId: string; nom: string; obtenus: Badge[]; total: number }

export async function badgesVendeurs(orgId: string, vendeurs: VendeurLigne[], maintenant = new Date()): Promise<BadgesVendeur[]> {
  const out: BadgesVendeur[] = [];
  for (const v of vendeurs) out.push({ vendeurId: v.id, nom: v.nom, obtenus: badgesDe(await bilanVendeur(orgId, v.id, maintenant)), total: BADGES.length });
  return out;
}

// ─── Fil des victoires ────────────────────────────────────────────────────────

/** RDV pris et ventes signées des leads porte-à-porte depuis `jours` jours (aucun montant, aucun nom de client). */
export async function victoires(orgId: string, jours = 7, maintenant = new Date()): Promise<Victoire[]> {
  const db = prismaPourOrg(prisma, orgId);
  const depuis = new Date(maintenant.getTime() - jours * JOUR_MS);
  const [rdv, ventes] = await Promise.all([
    db.appointment.findMany({
      where: { createdAt: { gte: depuis }, statut: { not: "ANNULE" }, lead: { source: "PORTE_A_PORTE", vendeurPapId: { not: null } } },
      select: { id: true, createdAt: true, lead: { select: { vendeurPapId: true, city: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.quote.findMany({
      where: { status: "ACCEPTE", signedAt: { gte: depuis }, lead: { vendeurPapId: { not: null } } },
      select: { id: true, signedAt: true, lead: { select: { vendeurPapId: true, city: true } } },
      orderBy: { signedAt: "desc" },
      take: 50,
    }),
  ]);
  const ids = [...new Set([...rdv.map((r) => r.lead.vendeurPapId!), ...ventes.map((v) => v.lead!.vendeurPapId!)])];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  const nom = (id: string) => users.find((u) => u.id === id)?.name ?? "Un vendeur";
  return trierVictoires([
    ...rdv.map((r) => ({ id: `rdv:${r.id}`, type: "RDV" as const, vendeurId: r.lead.vendeurPapId!, vendeur: nom(r.lead.vendeurPapId!), ville: r.lead.city, le: r.createdAt.toISOString() })),
    ...ventes.map((q) => ({ id: `vente:${q.id}`, type: "VENTE" as const, vendeurId: q.lead!.vendeurPapId!, vendeur: nom(q.lead!.vendeurPapId!), ville: q.lead!.city, le: q.signedAt!.toISOString() })),
  ]);
}

// ─── Tableaux (pages, mode TV, terrain) ───────────────────────────────────────

export interface TableauMotivation {
  genereLe: string;
  vendeurs: VendeurLigne[];
  periodes: ClassementPeriode[];
  objectifs: ObjectifVue[];
  competitions: CompetitionVue[];
  badges: BadgesVendeur[];
  victoires: Victoire[];
}

/** Page Classements : les 3 périodes, objectifs, compétitions, badges et victoires. */
export async function tableauMotivation(orgId: string, maintenant = new Date()): Promise<TableauMotivation> {
  const vendeurs = await vendeursActifs(orgId);
  const periodes: ClassementPeriode[] = [];
  const cache = new Map<Periode, Map<string, ChiffresVendeur>>();
  for (const p of PERIODES) {
    const c = await classementPeriode(orgId, p, vendeurs, maintenant);
    periodes.push(c);
    cache.set(p, new Map(Object.entries(c.chiffres)));
  }
  const [objectifs, comps, badges, fil] = await Promise.all([
    objectifsAvecProgression(orgId, vendeurs, { tous: true, maintenant, cache }),
    competitions(orgId, vendeurs, { tous: true, maintenant }),
    badgesVendeurs(orgId, vendeurs, maintenant),
    victoires(orgId, 7, maintenant),
  ]);
  return { genereLe: maintenant.toISOString(), vendeurs, periodes, objectifs, competitions: comps, badges, victoires: fil };
}

export interface TableauTv { genereLe: string; jour: ClassementPeriode; semaine: ClassementPeriode; competitions: CompetitionVue[]; victoires: Victoire[] }

/** Mode TV (rafraîchi toutes les 30 s) : jour, semaine, compétitions en cours, victoires. Pas de badges (coûteux). */
export async function tableauTv(orgId: string, maintenant = new Date()): Promise<TableauTv> {
  const vendeurs = await vendeursActifs(orgId);
  const [jour, semaine, comps, fil] = await Promise.all([
    classementPeriode(orgId, "JOUR", vendeurs, maintenant),
    classementPeriode(orgId, "SEMAINE", vendeurs, maintenant),
    competitions(orgId, vendeurs, { enCoursSeulement: true, maintenant }),
    victoires(orgId, 7, maintenant),
  ]);
  return { genereLe: maintenant.toISOString(), jour, semaine, competitions: comps, victoires: fil.slice(0, 12) };
}

export interface MaProgressionVue {
  objectifs: ObjectifVue[];
  rangs: { periode: Periode; mesure: Mesure; rang: number | null; sur: number; valeur: number }[];
  aujourdhui: ChiffresVendeur;
}

/** /terrain : objectifs du vendeur (les siens et ceux de l'équipe), son rang du jour et de la semaine. */
export async function maProgression(orgId: string, vendeurId: string, maintenant = new Date()): Promise<MaProgressionVue> {
  const vendeurs = await vendeursActifs(orgId);
  const liste = vendeurs.some((v) => v.id === vendeurId) ? vendeurs : [...vendeurs, { id: vendeurId, nom: "Moi" }];
  const [jour, semaine] = await Promise.all([classementPeriode(orgId, "JOUR", liste, maintenant), classementPeriode(orgId, "SEMAINE", liste, maintenant)]);
  const cache = new Map<Periode, Map<string, ChiffresVendeur>>([["JOUR", new Map(Object.entries(jour.chiffres))], ["SEMAINE", new Map(Object.entries(semaine.chiffres))]]);
  const objectifs = await objectifsAvecProgression(orgId, liste, { vendeurId, maintenant, cache });
  const rangs = [jour, semaine].flatMap((p) =>
    (["PORTES", "RDV"] as Mesure[]).map((m) => ({
      periode: p.periode, mesure: m, rang: rangDe(p.classements[m], vendeurId), sur: liste.length,
      valeur: p.classements[m].find((l) => l.vendeurId === vendeurId)?.valeur ?? 0,
    })),
  );
  return { objectifs: objectifs.sort((a, b) => PERIODES.indexOf(a.periode) - PERIODES.indexOf(b.periode)), rangs, aujourdhui: jour.chiffres[vendeurId] ?? CHIFFRES_VIDES };
}

// ─── Commissions : soumissions signées sans commission (bouton « Forcer le calcul ») ──────────

export interface SoumissionSansCommission { quoteId: string; numero: string; lead: string; vendeurId: string; vendeur: string; signeeLe: string | null; sousTotal: number }

export async function soumissionsSansCommission(orgId: string): Promise<SoumissionSansCommission[]> {
  const db = prismaPourOrg(prisma, orgId);
  const quotes = await db.quote.findMany({
    where: { status: "ACCEPTE", lead: { vendeurPapId: { not: null } } },
    select: { id: true, numero: true, signedAt: true, sousTotal: true, lead: { select: { title: true, vendeurPapId: true } } },
    orderBy: { signedAt: "desc" },
    take: 200,
  });
  if (!quotes.length) return [];
  const avec = await db.commissionPap.findMany({ where: { quoteId: { in: quotes.map((q) => q.id) }, statut: { not: "ANNULEE" } }, select: { quoteId: true } });
  const deja = new Set(avec.map((c) => c.quoteId));
  const restantes = quotes.filter((q) => !deja.has(q.id));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(restantes.map((q) => q.lead!.vendeurPapId!))] } }, select: { id: true, name: true, email: true } });
  return restantes.map((q) => ({
    quoteId: q.id, numero: q.numero, lead: q.lead!.title, vendeurId: q.lead!.vendeurPapId!,
    vendeur: users.find((u) => u.id === q.lead!.vendeurPapId)?.name ?? "Vendeur", signeeLe: q.signedAt?.toISOString() ?? null, sousTotal: Number(q.sousTotal),
  }));
}

// ─── Carte d'affaires publique /v/<slug> ──────────────────────────────────────

export interface CartePublique {
  /** null : vendeur désactivé ou parti → la page montre l'entreprise seule (aucune attribution). */
  vendeur: { id: string; prenom: string; photo: boolean; presentation: string | null } | null;
  slug: string;
  photos: string[];
}

/** Carte d'un slug, dans l'organisation courante (avecOrganisation par l'appelant). null = slug inconnu. */
export async function carteDuSlug(orgId: string, slug: string): Promise<CartePublique | null> {
  const db = prismaPourOrg(prisma, orgId);
  const profil = await db.vendeurPap.findFirst({ where: { slug, organizationId: orgId }, select: { userId: true, photoDocumentId: true, presentation: true } });
  if (!profil) return null;
  const m = await prisma.membership.findFirst({ where: { organizationId: orgId, userId: profil.userId, role: "VENDEUR_PAP" }, select: { actif: true, user: { select: { name: true, active: true } } } });
  const actif = !!m && m.actif && m.user.active;
  return {
    slug,
    vendeur: actif ? { id: profil.userId, prenom: (m!.user.name ?? "").trim().split(/\s+/)[0] || "Votre conseiller", photo: !!profil.photoDocumentId, presentation: profil.presentation } : null,
    photos: await photosChantiers(orgId),
  };
}

/**
 * Photos de chantiers de TERRASSEMENT dont le client a coché « photos de référence » (Client.photosReference) : les
 * images les plus récentes, jamais le nom ni l'adresse. Servies réduites (sans métadonnées) par
 * /api/pap/motivation/photo/<slug>/<id>.
 */
export async function photosChantiers(orgId: string, max = 6): Promise<string[]> {
  const db = prismaPourOrg(prisma, orgId);
  const docs = await db.document.findMany({
    where: {
      type: { startsWith: "image/" },
      project: { client: { photosReference: true }, lead: { categorieTravaux: { code: "TERRASSEMENT" } } },
    },
    select: { id: true, projectId: true },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  // Au plus 2 photos par chantier, pour varier.
  const parProjet = new Map<string, number>();
  const out: string[] = [];
  for (const d of docs) {
    const n = parProjet.get(d.projectId ?? "") ?? 0;
    if (n >= 2) continue;
    parProjet.set(d.projectId ?? "", n + 1);
    out.push(d.id);
    if (out.length >= max) break;
  }
  return out;
}

/** Document servable par la carte publique : photo du vendeur (actif), ou photo d'un chantier de référence. */
export async function documentPublicDeCarte(orgId: string, slug: string, docId: string): Promise<{ id: string; cheminFichier: string; type: string | null; nom: string } | null> {
  const carte = await carteDuSlug(orgId, slug);
  if (!carte) return null;
  const db = prismaPourOrg(prisma, orgId);
  let permis = carte.photos.includes(docId);
  if (!permis && carte.vendeur?.photo) {
    const p = await db.vendeurPap.findFirst({ where: { slug, organizationId: orgId }, select: { photoDocumentId: true } });
    permis = p?.photoDocumentId === docId;
  }
  if (!permis) return null;
  const d = await db.document.findFirst({ where: { id: docId, organizationId: orgId, type: { startsWith: "image/" } }, select: { id: true, cheminFichier: true, type: true, nom: true } });
  return d;
}

export async function photoVendeurDe(orgId: string, slug: string): Promise<string | null> {
  const p = await prismaPourOrg(prisma, orgId).vendeurPap.findFirst({ where: { slug, organizationId: orgId }, select: { photoDocumentId: true } });
  return p?.photoDocumentId ?? null;
}

export const SOURCE_CONSENTEMENT_CARTE = "PORTE_A_PORTE:carte-qr";

export type ResultatLeadCarte = { ok: true; leadId: string; nouveau: boolean } | { ok: false; error: string };

/**
 * Lead né de la carte QR (T7.3) : mêmes règles de doublons que la fiche de porte (lib/pap/lead.ts, §7 règle 1), source
 * PORTE_A_PORTE, vendeurPapId = le vendeur de la carte (base de sa commission, §7 règle 2) s'il est actif, consentement
 * Loi 25 coché, aucune séquence automatique (engagementStatus HANDOFF, règle 4) : une tâche « Rappeler » va aux
 * estimateurs (pap:estimateurs) et l'admin reçoit un texto. Porte signée (?p=) : rattachée au lead.
 */
export async function creerLeadCarte(orgId: string, vendeurId: string | null, d: DemandeCarte, porteId: string | null, maintenant = new Date()): Promise<ResultatLeadCarte> {
  const db = prismaPourOrg(prisma, orgId);
  const porte = porteId ? await db.porte.findFirst({ where: { id: porteId, organizationId: orgId } }) : null;
  const ref = porte?.adresseRefId ? await prisma.adresseRef.findUnique({ where: { id: porte.adresseRefId } }) : null;
  const adresse = ref ? `${ref.numero}${ref.unite ? `-${ref.unite}` : ""} ${ref.rue}` : (porte?.adresseManuelle ?? null);
  const telephone = normaliserTelephone(d.telephone);
  const decision = deciderDoublon(await chercherDoublons(orgId, { telephone, courriel: d.courriel, adresse }));
  const reglages = await lireReglagesPap(orgId);
  const responsable = reglages.estimateurs[0] ?? null;
  const vendeur = vendeurId ? await prisma.user.findUnique({ where: { id: vendeurId }, select: { name: true } }) : null;
  const par = vendeur?.name ? `la carte QR de ${vendeur.name}` : "une carte QR";

  if (decision.action === "RATTACHER") {
    const l = decision.lead;
    if (porte) await db.porte.updateMany({ where: { id: porte.id }, data: { leadId: l.id } });
    await db.todo.create({
      data: {
        organizationId: orgId, leadId: l.id, priorite: "HAUTE", statut: "A_FAIRE",
        titre: `📇 Demande d'estimation par ${par} : ${d.nom} (dossier déjà actif)`,
        description: `Nouvelle demande reçue sur la carte d'affaires (${maintenant.toISOString().slice(0, 10)}). Aucun nouveau lead : dossier existant.${d.message ? `\nMessage : ${d.message.slice(0, 500)}` : ""}`,
        ...(l.responsableId ? { assignedToId: l.responsableId } : responsable ? { assignedToId: responsable } : {}),
      },
    });
    return { ok: true, leadId: l.id, nouveau: false };
  }

  const categorie = await db.categorieTravaux.findFirst({ where: { code: d.typeCode, actif: true, organizationId: orgId }, select: { id: true } });
  const lead = await db.lead.create({
    data: {
      organizationId: orgId,
      title: d.nom.slice(0, 120),
      source: "PORTE_A_PORTE",
      stage: "NOUVEAU",
      engagementStatus: "HANDOFF",
      description: d.message,
      address: adresse,
      city: ref?.ville ?? porte?.ville ?? null,
      postalCode: ref?.codePostal ?? null,
      lat: porte?.lat ?? null,
      lng: porte?.lng ?? null,
      phone: telephone ? `+1${telephone}` : null,
      consentAt: maintenant,
      consentSource: SOURCE_CONSENTEMENT_CARTE,
      vendeurPapId: vendeurId,
      categorieTravauxId: categorie?.id ?? null,
      clientId: decision.clientId,
      ...(responsable ? { assignedToId: responsable } : {}),
      details: { porteAPorte: { origine: "carte-qr", porteId: porte?.id ?? null, vendeurId } },
      contacts: { create: [{ organizationId: orgId, nom: d.nom.slice(0, 120), telephone: telephone ? `+1${telephone}` : null, email: d.courriel, isPrimary: true, ordre: 0 }] },
    },
    select: { id: true },
  });
  if (porte) await db.porte.updateMany({ where: { id: porte.id }, data: { leadId: lead.id } });
  await db.todo.create({
    data: {
      organizationId: orgId, leadId: lead.id, priorite: "HAUTE", statut: "A_FAIRE",
      titre: `📇 Rappeler ${d.nom} : demande d'estimation par ${par}`,
      description: `Demande reçue sur la carte d'affaires publique. Aucun texto automatique n'a été envoyé : à rappeler pour fixer le RDV d'estimation.${d.message ? `\nMessage : ${d.message.slice(0, 500)}` : ""}`,
      ...(responsable ? { assignedToId: responsable } : {}),
    },
  });
  journal.info(`[pap] lead ${lead.id} né de la carte QR (vendeur ${vendeurId ?? "aucun"}, porte ${porte?.id ?? "aucune"})`);
  return { ok: true, leadId: lead.id, nouveau: true };
}
