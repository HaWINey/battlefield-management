/**
 * Plan 22 — contrat d'entreprise et garantie d'une soumission : accès à la base. Module SANS "use server" : l'appelant
 * (action serveur, connecteur, page publique dans l'organisation de la ligne) a déjà établi qui agit et pour quelle
 * organisation. Tout le calcul est dans les modules purs (regles, garantie, donnees, assembler, empreinte).
 */
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { ORG_OPERATEUR_ID, getIdentite } from "@/lib/organisation/parametres";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { garantieValide, type GarantieSoumission } from "@/lib/soumission-garantie";
import { versementsValides } from "@/lib/soumission-versements";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { assemblerContrat } from "./assembler";
import { construireDonnees, donneesManquantes, type SourceDonnees } from "./donnees";
import { empreinteContrat, statutContrat, type StatutContrat } from "./empreinte";
import { avecChoixParRoles, contexteOptions } from "@/lib/soumissions/selection-publique";
import { calculerMontants } from "@/lib/soumissions/montants";
import { accorderLignes, erreurLigne, memeGarantieImprimee, miroirSoumission, type PreferenceGarantie } from "./garantie";
import { BIBLIOTHEQUE_COURANTE, bibliothequeDeVersion } from "./modele";
import { proposerClauses } from "./regles";
import { contratHtml } from "./rendu-html";
import { codesDeLigne, estTypeTravaux, type AnalyseContrat, type Bloc, type ClauseModele, type ContexteContrat, type ContratDonnees, type CorrectionsContrat, type LigneGarantie, type Proposition } from "./types";

type Db = Awaited<ReturnType<typeof prismaOrg>>["db"];

export interface ModeleCharge { id: string; version: number; ordreGarantie: number; clauses: ClauseModele[] }

/**
 * Le contrat s'applique-t-il à cette organisation ? Le texte légal de la version 1 nomme Exemple Construction : il n'est
 * semé que pour l'organisation opératrice (décision de l'admin, 2026-12-01). Ailleurs : aucun contrat, envoi comme avant.
 */
export const contratDisponible = (orgId: string): boolean => orgId === ORG_OPERATEUR_ID;

/**
 * Modèle actif de l'organisation. La version courante de la bibliothèque du code est semée si elle n'existe pas encore
 * (une ContratClause par code) et devient la version active ; les versions précédentes restent en base, inactives.
 */
export async function assurerModele(): Promise<ModeleCharge | null> {
  const { db, orgId } = await prismaOrg();
  if (!contratDisponible(orgId)) return null;
  const b = BIBLIOTHEQUE_COURANTE;
  const lire = () => db.contratModele.findFirst({ where: { version: b.version }, include: { clauses: { orderBy: { ordre: "asc" } } } });
  let m = await lire();
  if (!m) {
    try {
      await db.$transaction(async (tx) => {
        await tx.contratModele.updateMany({ where: { actif: true }, data: { actif: false } });
        const cree = await tx.contratModele.create({ data: { organizationId: orgId, version: b.version, actif: true } });
        await tx.contratClause.createMany({ data: b.clauses.map((c) => ({ ...c, organizationId: orgId, modeleId: cree.id })) });
      });
    } catch (e) {
      // Deux semis en même temps : l'unicité (organisation, version) en refuse un, on relit.
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
    m = await lire();
  }
  if (!m) return null;
  return { id: m.id, version: m.version, ordreGarantie: bibliothequeDeVersion(m.version)?.ordreGarantie ?? b.ordreGarantie, clauses: m.clauses };
}

const ligneDe = (g: { typeTravaux: string; libelle: string; dureeMois: number; couverture: string; exclusions: string; visitesMax: number; ordre: number; confirmee: boolean }): LigneGarantie =>
  ({ typeTravaux: g.typeTravaux, libelle: g.libelle, dureeMois: g.dureeMois, couverture: g.couverture, exclusions: g.exclusions, visitesMax: g.visitesMax, ordre: g.ordre, confirmee: g.confirmee });

const texte = (v: string | null | undefined) => (v ?? "").trim();
const lireObjet = <T extends object>(v: unknown): T => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : ({} as T));

/** Année de construction, logements et unité de l'adresse des travaux (référentiel public, table de plateforme). */
async function adresseDeReference(db: Db, lead: { id: string; address: string | null; postalCode: string | null } | null) {
  const choisir = { anneeConstruction: true, nbLogements: true, unite: true } as const;
  if (!lead) return null;
  // Lead venu du porte-à-porte : la porte connaît l'adresse exacte.
  const porte = await db.porte.findFirst({ where: { leadId: lead.id, adresseRefId: { not: null } }, select: { adresseRefId: true } });
  if (porte?.adresseRefId) return prisma.adresseRef.findUnique({ where: { id: porte.adresseRefId }, select: choisir });
  // Sinon : numéro civique + code postal, seulement si UNE adresse y correspond (jamais deviner).
  const numero = /^\s*(\d+[A-Za-z]?)\b/.exec(lead.address ?? "")?.[1];
  const cp = texte(lead.postalCode).toUpperCase().replace(/\s+/g, "");
  if (!numero || cp.length !== 6) return null;
  const trouvees = await prisma.adresseRef.findMany({ where: { numero, codePostal: { in: [cp, `${cp.slice(0, 3)} ${cp.slice(3)}`] } }, select: choisir, take: 3 });
  return trouvees.length === 1 ? trouvees[0] : null;
}

export interface EtatContrat {
  quoteId: string;
  numero: string;
  signee: boolean;
  modele: { id: string; version: number };
  analyse: AnalyseContrat;
  /** Clauses du modèle avec leur proposition, dans l'ordre. */
  clauses: (ClauseModele & { proposition: Proposition })[];
  clausesRetenues: string[];
  garanties: (LigneGarantie & { id?: string })[];
  donnees: ContratDonnees;
  manquants: string[];
  /** Points à vérifier, non bloquants (étanchéité incluse, année inconnue…). */
  avertissements: string[];
  blocs: Bloc[];
  html: string;
  empreinte: string;
  statut: StatutContrat;
  valideLe: Date | null;
  valideParNom: string | null;
  corrections: CorrectionsContrat;
  contexte: ContexteContrat;
  suggestionsIa: unknown;
  /** Garantie imprimée dans le PDF de soumission ≠ lignes de garantie : le PDF sera refait à la validation. */
  pdfGarantieAJour: boolean;
  /**
   * Plan 24 : options de la soumission (null = devis simple, une ligne ou forfait). `aConfirmer` = rôles déduits du texte
   * pas encore posés par devis.optionsConfigurer : bloque contrat_valider (jamais la signature d'un contrat déjà validé).
   */
  options: { source: string; aConfirmer: boolean; min: number; recommande: number; max: number; roles: { ligneId: string; numero: number | null; role: string; groupe: string | null; requiert: number[]; parDefaut: boolean }[] } | null;
}

const MESSAGE_ROLES_A_CONFIRMER = "Rôles des options à confirmer (devis.optionsConfigurer) : lesquelles sont toujours incluses (BASE), une seule au choix (CHOIX) ou des ajouts (AJOUT). La validation du contrat attend cette confirmation.";

export interface OptionsChargement {
  /** Écrire les lignes de garantie suggérées / accordées (jamais depuis la page publique). */
  ecrire?: boolean;
  /** Signature à inscrire dans le contrat (gel à la signature). */
  signature?: { nom: string; date: string; ip: string | null };
  /** Totaux réellement signés (option retenue, rabais) à la place de ceux du devis. */
  totaux?: { sousTotal: number; tps: number; tvq: number; total: number };
}

/**
 * Tout le contrat d'une soumission : clauses proposées et raisons, garantie, données, texte rempli, empreinte, statut.
 * null : organisation sans contrat, ou soumission introuvable.
 */
export async function chargerContrat(quoteId: string, o: OptionsChargement = {}): Promise<EtatContrat | null> {
  const courant = await assurerModele();
  if (!courant) return null;
  let modele = courant;
  const { db, orgId } = await prismaOrg();
  const q = await db.quote.findUnique({
    where: { id: quoteId },
    include: {
      lignes: { orderBy: { ordre: "asc" } },
      client: { include: { contacts: { orderBy: { ordre: "asc" } } } },
      lead: { include: { contacts: { orderBy: { ordre: "asc" } }, categorieTravaux: { select: { code: true, libelle: true } } } },
      project: { select: { address: true, city: true } },
      contrat: true,
      garanties: { orderBy: { ordre: "asc" } },
    },
  });
  if (!q) return null;
  // Soumission déjà envoyée avec un contrat validé sur une version précédente du modèle : le client a reçu CE texte,
  // il le garde jusqu'à la signature (sinon une nouvelle version bloquerait sa signature en « à revalider »).
  if (q.status !== "BROUILLON" && q.contrat?.valideLe && q.contrat.modeleId !== courant.id) {
    const ancien = await chargerModele(db, q.contrat.modeleId);
    if (ancien) modele = ancien;
  }
  const [estimation, demarrage, reglages, preferences, identite] = await Promise.all([
    db.estimate.findFirst({ where: { quoteId }, select: { adresse: true, options: { select: { lignes: { select: { assemblyCode: true } } } } } }),
    db.projectStart.findFirst({ where: { quoteId }, select: { acompteMontant: true, dateDebutPrevue: true, dateFinPrevue: true } }),
    db.organizationSettings.findUnique({ where: { organizationId: orgId }, select: { neq: true, garantieMoisDefaut: true } }),
    db.garantiePreference.findMany(),
    getIdentite(orgId),
  ]);
  const type = q.typeSoumission ?? null;
  const politique = await db.pricingPolicy.findFirst({ where: { typeSoumission: type ?? "EXTERIEUR", actif: true }, orderBy: { valideDu: "desc" }, select: { acomptePct: true, arrondi: true } });
  const ref = await adresseDeReference(db, q.lead ? { id: q.lead.id, address: q.lead.address, postalCode: q.lead.postalCode } : null).catch(() => null);

  const brouillon = (lireObjet<{ draft?: SoumissionDraft }>(q.aiDraft).draft ?? null) as (SoumissionDraft & { garantieExplicite?: boolean }) | null;
  const corrections = lireObjet<CorrectionsContrat>(q.contrat?.corrections);
  const choix = lireObjet<Record<string, boolean>>(q.contrat?.choix);
  const jours = Array.isArray(q.estimationDetails) ? (q.estimationDetails as { jours?: unknown }[]).reduce((s, d) => s + (Number(d.jours) || 0), 0) : 0;

  const contexte: ContexteContrat = {
    typeSoumission: type,
    codesAssemblages: [...new Set((estimation?.options ?? []).flatMap((op) => op.lignes.map((l) => l.assemblyCode)))],
    lignes: [
      ...q.lignes.map((l) => l.description),
      ...(brouillon?.options ?? []).flatMap((op) => [op.titre, (op as { description?: string | null }).description ?? ""]),
      texte(brouillon?.projet),
    ].filter((l) => texte(l)),
    categorie: q.lead?.categorieTravaux ?? null,
    anneeConstruction: ref?.anneeConstruction ?? null,
    nbLogements: ref?.nbLogements ?? null,
    unite: ref?.unite ?? null,
    montant: Number(q.sousTotal),
    dureeJours: jours > 0 ? jours : null,
    corrections,
  };
  const analyse = proposerClauses(contexte, modele.clauses, choix);

  // ── Garantie : lignes de la base = source de vérité ; accordées aux types de travaux de la soumission ────────────
  const draftG = garantieValide(brouillon?.garantie);
  const dureeBrouillon = draftG ? (draftG.active ? draftG.dureeMois : 0) : brouillon?.garantie2ans ? 24 : reglages?.garantieMoisDefaut ?? null;
  let garanties: (LigneGarantie & { id?: string })[] = q.garanties.map((g) => ({ ...ligneDe(g), id: g.id }));
  if (!q.signedAt) {
    const accord = accorderLignes(garanties, analyse.typesTravaux, preferences as PreferenceGarantie[], dureeBrouillon, corrections.typesRetires ?? []);
    if (accord.change) {
      // Durée demandée expressément à la génération de la soumission : elle pré-remplit TOUTES les nouvelles lignes.
      const lignes = accord.lignes.map((l) => (!q.garanties.length && brouillon?.garantieExplicite && dureeBrouillon != null ? { ...l, dureeMois: dureeBrouillon } : l));
      if (o.ecrire) {
        await db.$transaction([
          db.garantieContrat.deleteMany({ where: { quoteId } }),
          db.garantieContrat.createMany({ data: lignes.map((l) => ({ ...l, organizationId: orgId, quoteId })) }),
        ]);
        garanties = (await db.garantieContrat.findMany({ where: { quoteId }, orderBy: { ordre: "asc" } })).map((g) => ({ ...ligneDe(g), id: g.id }));
      } else garanties = lignes;
    }
  }

  // ── Données du contrat ────────────────────────────────────────────────────────────────────────────────────────
  const contactLead = q.lead?.contacts[0];
  const contactClient = q.client?.contacts.find((c) => c.isPrimary) ?? q.client?.contacts[0];
  const nomClient = texte(q.client?.name) || texte(contactLead?.nom) || texte(brouillon?.client?.nom);
  const adresseBrouillon = texte(brouillon?.client?.adresse);
  const versements = versementsValides(brouillon?.versements) ? brouillon!.versements! : Number(brouillon?.acomptePct) > 0 && Number(brouillon?.acomptePct) < 100 ? [Math.round(Number(brouillon!.acomptePct)), 100 - Math.round(Number(brouillon!.acomptePct))] : null;
  const totaux = o.totaux ?? { sousTotal: Number(q.sousTotal), tps: Number(q.tps), tvq: Number(q.tvq), total: Number(q.total) };
  const source: SourceDonnees = {
    entreprise: {
      raisonSociale: identite.raisonSociale, nomCommercial: identite.nom, licenceRbq: identite.licenceRbq, neq: reglages?.neq ?? null,
      adresseComplete: identite.adresseComplete, telephone: identite.telephoneSoumissions, courriel: identite.courriel, siteWeb: identite.site, representant: identite.representant,
    },
    client: {
      noms: [nomClient],
      adresse: texte(q.client?.address) || texte(q.lead?.address) || adresseBrouillon || null,
      ville: texte(q.client?.address) ? q.client?.city ?? null : texte(q.lead?.address) ? q.lead?.city ?? null : null,
      codePostal: texte(q.client?.address) ? q.client?.postalCode ?? null : texte(q.lead?.address) ? q.lead?.postalCode ?? null : null,
      telephone: q.client?.phone ?? contactClient?.telephone ?? q.lead?.phone ?? contactLead?.telephone ?? brouillon?.client?.telephone ?? null,
      courriel: q.client?.email ?? contactClient?.email ?? contactLead?.email ?? brouillon?.client?.courriel ?? null,
    },
    adresseTravaux: [texte(q.project?.address), texte(q.project?.city)].filter(Boolean).join(", ")
      || [texte(q.lead?.address), texte(q.lead?.city), texte(q.lead?.postalCode)].filter(Boolean).join(", ")
      || texte(estimation?.adresse) || null,
    soumission: { numero: q.numero, ...totaux, dateValidite: q.dateValidite, versements },
    acompteFixe: demarrage?.acompteMontant != null ? Number(demarrage.acompteMontant) : null,
    politique: politique ? { acomptePct: Number(politique.acomptePct), arrondi: Number(politique.arrondi) } : null,
    dates: { debut: q.dateDebutProposee ?? demarrage?.dateDebutPrevue ?? null, fin: demarrage?.dateFinPrevue ?? null },
    signature: o.signature ?? null,
  };
  const donnees = construireDonnees(source, contexte, analyse);
  const clausesRetenues = analyse.propositions.filter((p) => p.inclure).map((p) => p.code);
  const retenues = new Set(clausesRetenues);
  const blocs = assemblerContrat({ clauses: modele.clauses.filter((c) => retenues.has(c.code)), donnees, garanties, etiquettes: analyse.etiquettes, amianteEnEvidence: analyse.amianteEnEvidence, ordreGarantie: modele.ordreGarantie });
  const rabaisContrat = contexteOptions(q.lignes, q.aiDraft).rabais;
  const empreinte = empreinteContrat({
    modeleVersion: modele.version, clausesRetenues, amianteEnEvidence: analyse.amianteEnEvidence, donnees, garanties: garanties.map(ligneDe),
    // Plan 24 : les rôles des options entrent dans l'empreinte SEULEMENT s'ils sont posés (les contrats déjà validés
    // sans rôles gardent leur empreinte) ; les poser ou les changer remet le contrat « à revalider ».
    lignes: q.lignes.map((l) => (l.role ? { description: l.description, montant: Number(l.montant), role: l.role, groupe: l.groupe, requiert: l.requiert, parDefaut: l.parDefaut } : { description: l.description, montant: Number(l.montant) })), pdf: q.pdfCustomPath,
    // Plan 25 : le rabais « si on fait tout » entre dans l'empreinte seulement s'il existe (empreintes d'avant inchangées).
    ...(rabaisContrat ? { rabaisEnsemble: rabaisContrat } : {}),
  });

  const avertissements: string[] = [];
  // Plan 24 : plusieurs options → le prix dépend du choix du client ; rôles déduits du texte = à confirmer avant de valider.
  const ctxOptions = contexteOptions(q.lignes, q.aiDraft);
  const optionsPlage = avecChoixParRoles(ctxOptions)
    ? calculerMontants(ctxOptions.lignes, { structure: ctxOptions.structure, recommandee: ctxOptions.recommandee, versements: ctxOptions.versements, rabais: ctxOptions.rabais })
    : null;
  const optionsAConfirmer = !q.signedAt && !!optionsPlage?.aConfirmer;
  if (optionsAConfirmer) avertissements.push(MESSAGE_ROLES_A_CONFIRMER);
  if (optionsPlage && !optionsPlage.exact) avertissements.push(`Prix selon les options choisies à la signature : de ${optionsPlage.min.ht.toFixed(2)} $ à ${optionsPlage.max.ht.toFixed(2)} $ avant taxes (affiché au départ : ${optionsPlage.recommande.ht.toFixed(2)} $). Le contrat signé portera le montant réellement choisi.`);
  if (analyse.etancheiteIncluse) avertissements.push("L'étanchéité fait partie de la soumission : la clause d'exclusion d'étanchéité est retirée. Vérifiez que c'est voulu.");
  if (analyse.etiquettes.DEMO_RENO.active && contexte.anneeConstruction == null && corrections.anneeConstruction == null) avertissements.push("Année de construction inconnue : la clause amiante est mise en évidence. Indiquez l'année si vous la connaissez.");
  if (analyse.etiquettes.LONG.raison.includes("inconnue")) avertissements.push("Durée du projet inconnue : indiquez le nombre de jours ouvrables pour décider de la clause de la toilette chimique.");
  if (donnees.dates.debutPrevue === "À confirmer") avertissements.push("Date de début prévue absente : le contrat indiquera « À confirmer ».");

  const imprimee: GarantieSoumission | null = draftG ?? (brouillon?.garantie2ans ? { active: true, dureeMois: 24, texte: null } : null);
  return {
    quoteId, numero: q.numero, signee: !!q.signedAt, modele: { id: modele.id, version: modele.version }, analyse,
    clauses: modele.clauses.map((c) => ({ ...c, proposition: analyse.propositions.find((p) => p.code === c.code)! })),
    clausesRetenues, garanties, donnees, manquants: donneesManquantes(donnees, source, garanties), avertissements,
    options: optionsPlage ? { source: ctxOptions.regles.source, aConfirmer: optionsAConfirmer, min: optionsPlage.min.ht, recommande: optionsPlage.recommande.ht, max: optionsPlage.max.ht, roles: ctxOptions.regles.options.map((o) => ({ ligneId: o.id, numero: o.numero, role: o.role, groupe: o.groupe, requiert: o.requiert, parDefaut: o.parDefaut })) } : null, blocs, html: contratHtml(blocs), empreinte,
    statut: statutContrat(q.contrat?.empreinteValidee, empreinte), valideLe: q.contrat?.valideLe ?? null, valideParNom: q.contrat?.valideParNom ?? null,
    corrections, contexte, suggestionsIa: q.contrat?.suggestionsIa ?? null,
    pdfGarantieAJour: !brouillon || memeGarantieImprimee(imprimee, miroirSoumission(garanties)),
  };
}

/** Fiche ContratSoumission de la soumission (créée au besoin). */
async function chargerModele(db: Db, id: string): Promise<ModeleCharge | null> {
  const m = await db.contratModele.findUnique({ where: { id }, include: { clauses: { orderBy: { ordre: "asc" } } } });
  if (!m) return null;
  const b = bibliothequeDeVersion(m.version);
  if (!b) return null;
  return { id: m.id, version: m.version, ordreGarantie: b.ordreGarantie, clauses: m.clauses };
}

async function assurerFiche(db: Db, orgId: string, quoteId: string, modeleId: string) {
  return db.contratSoumission.upsert({ where: { quoteId }, create: { organizationId: orgId, quoteId, modeleId }, update: {} });
}

type Refus = { ok: false; error: string };
const refus = (error: string): Refus => ({ ok: false, error });
const SIGNEE = "Soumission déjà signée : le contrat signé ne change plus jamais.";

/** Active ou retire une clause facultative à la main (`inclure: null` = revenir à la règle). */
export async function choisirClause(user: AuditUser, quoteId: string, code: string, inclure: boolean | null): Promise<{ ok: true } | Refus> {
  const e = await chargerContrat(quoteId, { ecrire: true });
  if (!e) return refus("Contrat non disponible pour cette soumission.");
  if (e.signee) return refus(SIGNEE);
  const clause = e.clauses.find((c) => c.code === code);
  if (!clause) return refus(`Clause inconnue : ${code}.`);
  if (clause.obligatoire) return refus("Cette clause est obligatoire : elle ne se retire pas.");
  const { db, orgId } = await prismaOrg();
  const fiche = await assurerFiche(db, orgId, quoteId, e.modele.id);
  const choix = { ...lireObjet<Record<string, boolean>>(fiche.choix) };
  if (inclure === null) delete choix[code];
  else choix[code] = inclure;
  await db.contratSoumission.update({ where: { quoteId }, data: { choix } });
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Contrat : clause ${code} ${inclure === null ? "remise à la règle" : inclure ? "ajoutée" : "retirée"}` });
  return { ok: true };
}

/** Corrections de l'équipe (année de construction, copropriété, construction neuve, durée). */
export async function corrigerContrat(user: AuditUser, quoteId: string, c: CorrectionsContrat): Promise<{ ok: true } | Refus> {
  const e = await chargerContrat(quoteId, { ecrire: true });
  if (!e) return refus("Contrat non disponible pour cette soumission.");
  if (e.signee) return refus(SIGNEE);
  if (c.anneeConstruction != null && (!Number.isInteger(c.anneeConstruction) || c.anneeConstruction < 1600 || c.anneeConstruction > new Date().getFullYear() + 1)) return refus("Année de construction invalide.");
  if (c.dureeJours != null && (!(c.dureeJours > 0) || c.dureeJours > 2000)) return refus("Durée en jours ouvrables invalide.");
  const { db, orgId } = await prismaOrg();
  const fiche = await assurerFiche(db, orgId, quoteId, e.modele.id);
  const corrections = { ...lireObjet<CorrectionsContrat>(fiche.corrections), ...c };
  await db.contratSoumission.update({ where: { quoteId }, data: { corrections: corrections as object } });
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: "Contrat : précisions sur le bâtiment et la durée mises à jour" });
  return { ok: true };
}

export type LigneSaisie = Partial<LigneGarantie> & Pick<LigneGarantie, "libelle" | "dureeMois">;

/**
 * Remplace les lignes de garantie d'une soumission NON signée (ajout, retrait, fusion : la liste fournie devient la
 * liste). Une ligne modifiée repasse à « non confirmée » sauf si `confirmee: true` est fourni.
 */
export async function modifierGaranties(user: AuditUser, quoteId: string, saisies: LigneSaisie[]): Promise<{ ok: true } | Refus> {
  const e = await chargerContrat(quoteId, { ecrire: true });
  if (!e) return refus("Contrat non disponible pour cette soumission.");
  if (e.signee) return refus(SIGNEE);
  if (!saisies.length) return refus("Gardez au moins une ligne de garantie (durée « Aucune » si aucune garantie n'est offerte).");
  if (saisies.length > 12) return refus("Trop de lignes de garantie (12 au plus).");
  const lignes: LigneGarantie[] = saisies.map((s, i) => ({
    typeTravaux: texte(s.typeTravaux) || "PERSO",
    libelle: texte(s.libelle).slice(0, 120),
    dureeMois: Number(s.dureeMois),
    couverture: texte(s.couverture).slice(0, 600),
    exclusions: texte(s.exclusions).slice(0, 1200),
    visitesMax: s.visitesMax == null ? 2 : Number(s.visitesMax),
    ordre: i,
    confirmee: s.confirmee === true,
  }));
  for (const l of lignes) {
    const err = erreurLigne(l);
    if (err) return refus(err);
  }
  const { db, orgId } = await prismaOrg();
  const fiche = await assurerFiche(db, orgId, quoteId, e.modele.id);
  // Types de travaux de la soumission laissés sans ligne : retirés par l'équipe, à ne pas recréer.
  const couverts = new Set(lignes.flatMap((l) => codesDeLigne(l.typeTravaux)));
  const typesRetires = e.analyse.typesTravaux.filter((t) => !couverts.has(t));
  await db.$transaction([
    db.garantieContrat.deleteMany({ where: { quoteId } }),
    db.garantieContrat.createMany({ data: lignes.map((l) => ({ ...l, organizationId: orgId, quoteId })) }),
    db.contratSoumission.update({ where: { quoteId }, data: { corrections: { ...lireObjet<CorrectionsContrat>(fiche.corrections), typesRetires } as object } }),
  ]);
  await recordAudit({
    entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user,
    summary: `Garantie choisie : ${lignes.map((l) => `${l.libelle} — ${l.dureeMois > 0 ? `${l.dureeMois} mois` : "aucune"}${l.confirmee ? " (confirmée)" : ""}`).join(" · ")}`.slice(0, 480),
  });
  return { ok: true };
}

/**
 * Durée demandée dans la soumission (generer_soumission / regenerer_soumission, écran de l'estimateur) : elle
 * pré-remplit TOUTES les lignes de garantie, qui redeviennent « à confirmer ». Une seule source de vérité.
 */
export async function appliquerGarantieDeLaSoumission(quoteId: string, g: GarantieSoumission): Promise<void> {
  const { db } = await prismaOrg();
  const lignes = await db.garantieContrat.findMany({ where: { quoteId } });
  if (!lignes.length) return; // pas encore de lignes : elles seront créées avec cette durée (garantieExplicite).
  const dureeMois = g.active ? g.dureeMois : 0;
  if (lignes.every((l) => l.dureeMois === dureeMois)) return;
  await db.garantieContrat.updateMany({ where: { quoteId }, data: { dureeMois, confirmee: false } });
}

export type ResultatValidation = { ok: true; empreinte: string; pdfRefait: boolean } | (Refus & { manquants?: string[] });

/**
 * Valide le contrat pour la version COURANTE de la soumission. Refusé tant qu'il manque une donnée ou qu'une garantie
 * n'est pas confirmée. Si la garantie imprimée dans le PDF de soumission ne correspond plus aux lignes, le PDF est
 * refait (même numéro, même lien) avant de poser l'empreinte.
 */
export async function validerContrat(user: AuditUser, quoteId: string): Promise<ResultatValidation> {
  let e = await chargerContrat(quoteId, { ecrire: true });
  if (!e) return refus("Contrat non disponible pour cette soumission.");
  if (e.signee) return refus(SIGNEE);
  if (e.manquants.length) return { ok: false, error: `À compléter avant de valider : ${e.manquants.join(" ")}`, manquants: e.manquants };
  if (e.options?.aConfirmer) return { ok: false, error: MESSAGE_ROLES_A_CONFIRMER, manquants: [MESSAGE_ROLES_A_CONFIRMER] };
  const { db, orgId } = await prismaOrg();
  let pdfRefait = false;
  if (!e.pdfGarantieAJour) {
    const r = await reimprimerSoumission(user, quoteId, miroirSoumission(e.garanties));
    if (!r.ok) return refus(r.error);
    pdfRefait = true;
    e = (await chargerContrat(quoteId))!;
  }
  await assurerFiche(db, orgId, quoteId, e.modele.id);
  await db.contratSoumission.update({ where: { quoteId }, data: { modeleId: e.modele.id, empreinteValidee: e.empreinte, valideLe: new Date(), valideParNom: user.name ?? user.email ?? "Équipe" } });
  // Mémoire des choix : valeur suggérée la prochaine fois pour ce type de travaux.
  for (const g of e.garanties) {
    const codes = codesDeLigne(g.typeTravaux).filter(estTypeTravaux);
    if (codes.length !== 1) continue;
    await db.garantiePreference.upsert({
      where: { organizationId_typeTravaux: { organizationId: orgId, typeTravaux: codes[0] } },
      create: { organizationId: orgId, typeTravaux: codes[0], dureeMois: g.dureeMois, couverture: g.couverture || null, visitesMax: g.visitesMax },
      update: { dureeMois: g.dureeMois, couverture: g.couverture || null, visitesMax: g.visitesMax },
    });
  }
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Contrat validé (modèle v${e.modele.version}, ${e.clausesRetenues.length} clauses, garantie confirmée)${pdfRefait ? " — PDF de soumission refait avec la garantie choisie" : ""}` });
  return { ok: true, empreinte: e.empreinte, pdfRefait };
}

/** Refait le PDF de soumission depuis le brouillon ENREGISTRÉ (aucun recalcul de prix), garantie = miroir des lignes. */
async function reimprimerSoumission(user: AuditUser, quoteId: string, garantie: GarantieSoumission): Promise<{ ok: true } | Refus> {
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { status: true, signedAt: true, brouillonAnnuleLe: true, aiDraft: true, typeSoumission: true, estimationDetails: true, _count: { select: { vues: true } } } });
  if (!q) return refus("Soumission introuvable.");
  const { refusRegeneration } = await import("@/lib/estimate/generer-soumission");
  const motif = refusRegeneration({ ...q, vues: q._count.vues });
  if (motif) return refus(`La garantie choisie diffère de celle imprimée dans le PDF de soumission, et ce PDF ne peut plus être refait. ${motif}`);
  const ai = lireObjet<{ draft?: SoumissionDraft; details?: unknown[]; markup?: number }>(q.aiDraft);
  if (!ai.draft?.options?.length) return refus("Cette soumission n'a pas de brouillon enregistré : impossible de refaire son PDF avec la garantie choisie.");
  const draft = structuredClone(ai.draft) as SoumissionDraft & { garantieExplicite?: boolean };
  draft.garantie = garantie;
  draft.garantie2ans = garantie.active && garantie.dureeMois === 24 && !garantie.texte;
  delete draft.garantieExplicite;
  const { regenererSoumissionPour } = await import("@/lib/soumission-generation");
  const estimationDetails = q.estimationDetails;
  const r = await regenererSoumissionPour(user, quoteId, draft, (ai.details?.length ? ai.details : null) as never, ai.markup, q.typeSoumission ?? "EXTERIEUR");
  if (!r.ok) return refus(r.error ?? "Régénération du PDF impossible.");
  // Les durées de l'estimation (Gantt, clause des projets longs) ne viennent pas du brouillon : on les garde.
  if (estimationDetails != null && !ai.details?.length) await db.quote.update({ where: { id: quoteId }, data: { estimationDetails: estimationDetails as object } });
  return { ok: true };
}

/**
 * Peut-on envoyer la soumission ? (send_quote, bouton « Envoyer ») null = oui. Le contrat est exigé pour un PREMIER
 * envoi (brouillon) ; une soumission déjà envoyée sans contrat (avant le plan 22) se renvoie comme avant.
 */
export async function refusEnvoi(quoteId: string, statut: string): Promise<string | null> {
  const e = await chargerContrat(quoteId);
  if (!e || e.signee) return null;
  if (statut !== "BROUILLON" && e.statut === "A_FAIRE") return null;
  if (e.statut === "VALIDE" && !e.manquants.length) return null;
  const quoi = e.statut === "A_REVALIDER" ? "La soumission a changé depuis la validation du contrat : le contrat et la garantie sont à revalider" : "Le contrat et la garantie de cette soumission ne sont pas encore validés";
  return `${quoi} (onglet « Contrat » de la soumission, ou outil contrat_valider).${e.manquants.length ? ` Il manque : ${e.manquants.join(" ")}` : ""}`;
}

/** Contrat tel que le client doit le voir sur la page de signature. null = soumission sans contrat (avant le plan 22). */
export async function contratPourSignature(quoteId: string): Promise<{ etat: EtatContrat; pret: boolean } | null> {
  const e = await chargerContrat(quoteId);
  if (!e || e.signee || e.statut === "A_FAIRE") return null;
  return { etat: e, pret: e.statut === "VALIDE" && !e.manquants.length };
}

/** Suggestions IA (drapeau « contrat_ia ») : enregistrées sur la fiche du contrat, JAMAIS appliquées d'office. */
export async function demanderSuggestionsIa(user: AuditUser, quoteId: string): Promise<{ ok: true; suggestions: unknown[] } | Refus> {
  const ia = await import("./ia");
  if (!(await ia.contratIaActif())) return refus("Les suggestions IA du contrat sont désactivées (drapeau « contrat_ia »).");
  const e = await chargerContrat(quoteId, { ecrire: true });
  if (!e) return refus("Contrat non disponible pour cette soumission.");
  if (e.signee) return refus(SIGNEE);
  let suggestions: unknown[];
  try {
    suggestions = await ia.suggererClauses(e.contexte.lignes, e.clauses, e.analyse.propositions);
  } catch (err) {
    return refus(`Suggestions IA indisponibles : ${(err as Error).message}`);
  }
  const { db, orgId } = await prismaOrg();
  await assurerFiche(db, orgId, quoteId, e.modele.id);
  await db.contratSoumission.update({ where: { quoteId }, data: { suggestionsIa: suggestions as object[] } });
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Contrat : ${suggestions.length} suggestion(s) IA proposée(s) (aucune appliquée)` });
  return { ok: true, suggestions };
}
