/**
 * Configurateur 3D côté serveur : création (fiche, gabarit, scène), versions, notes, lien client, choix reçus,
 * gabarits, catalogue de finis, captures. Organisation : celle de la session (prismaOrg) ou de la ligne
 * (pages publiques, via dansOrgDeLigne en amont).
 */

import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage, nouvelleCle } from "@/lib/storage";
import { chargerFiche } from "@/lib/fiches/donnees";
import { CATALOGUE_PILOTE, type FiniCatalogueEntree } from "../materials/catalogue";
import { appliquerOperations, ErreurOperation } from "../scene/operations";
import { choixParDefaut, completerChoix, configSceneSchema, type Choix, type ConfigScene, type FamilleFini, type TextureFini } from "../scene/schema";
import { validerScene, type ResultatValidation } from "../scene/valider";
import { vueLaPlusTouchee, type Touche } from "../scene/vues";
import { sceneDepuisFiche } from "../depuis-fiche";
import { appliquerReglagesOptions, CLE_REGLAGE_OPTIONS, reglagesOptionsValides } from "../reglages-options";
import { reglagesOrg } from "@/lib/reglages";
import { comparerScenes } from "../scene/diff";
import { GABARITS_INTEGRES, gabaritIntegre, PREFIXE_INTEGRE } from "../gabarits";
import { urlApp } from "@/lib/config/url-app";

export class ErreurConfigurateur extends Error {}

export const STATUTS = ["BROUILLON", "COQUILLE_VALIDEE", "PRET", "ENVOYE", "CHOIX_RECUS", "ARCHIVE"] as const;
export type Statut = (typeof STATUTS)[number];

/** Base des URL du CRM (liens éditeur et client). */
export function baseCrm(): string {
  return urlApp();
}
export const lienEditeur = (id: string) => `${baseCrm()}/configurateurs/${id}`;
export const lienClient = (token: string) => `${baseCrm()}/c/${token}`;

// ------------------------------------------------------------------ catalogue

type LigneCatalogue = { famille: string; cle: string; nom: string; couleurHex: string; texture: string; rugosite: number | null; metal: number | null; ordre: number; imageEchantillonDocumentId: string | null; visibleClient: boolean; actif: boolean };

function versEntree(l: LigneCatalogue, avecImage = true): FiniCatalogueEntree {
  return {
    famille: l.famille as FamilleFini, cle: l.cle, nom: l.nom, couleurHex: l.couleurHex, texture: l.texture as TextureFini,
    rugosite: l.rugosite, metal: l.metal, ordre: l.ordre,
    imageUrl: avecImage && l.imageEchantillonDocumentId ? `/api/files/${l.imageEchantillonDocumentId}` : null,
  };
}

/** Catalogue de finis de l'organisation ; rempli avec les finis du pilote au premier usage. */
export async function catalogueOrg(opts: { inclureInactifs?: boolean; clientSeulement?: boolean } = {}): Promise<FiniCatalogueEntree[]> {
  const { db, orgId } = await prismaOrg();
  let lignes = await db.finiCatalogue.findMany({ orderBy: [{ famille: "asc" }, { ordre: "asc" }] });
  // premier usage, ou finis du pilote ajoutés depuis (ex. couleurs de peinture) : on complète sans rien écraser
  const connues = new Set(lignes.map((l) => `${l.famille}/${l.cle}`));
  if (CATALOGUE_PILOTE.some((f) => !connues.has(`${f.famille}/${f.cle}`))) {
    await db.finiCatalogue.createMany({
      data: CATALOGUE_PILOTE.map((f) => ({ organizationId: orgId, famille: f.famille, cle: f.cle, nom: f.nom, couleurHex: f.couleurHex, texture: f.texture, rugosite: f.rugosite ?? null, metal: f.metal ?? null, ordre: f.ordre ?? 0 })),
      skipDuplicates: true,
    });
    lignes = await db.finiCatalogue.findMany({ orderBy: [{ famille: "asc" }, { ordre: "asc" }] });
  }
  return lignes.filter((l) => (opts.inclureInactifs || l.actif) && (!opts.clientSeulement || l.visibleClient)).map((l) => versEntree(l));
}

export interface ModifFini {
  famille: FamilleFini;
  cle: string;
  nom?: string;
  couleurHex?: string;
  texture?: TextureFini;
  rugosite?: number | null;
  metal?: number | null;
  ordre?: number;
  actif?: boolean;
  visibleClient?: boolean;
  gamme?: string | null;
  materialId?: string | null;
  productListingId?: string | null;
  imageEchantillonDocumentId?: string | null;
}

/** Ajoute ou modifie un fini du catalogue (clé stable par famille). */
export async function modifierFini(m: ModifFini): Promise<{ cree: boolean }> {
  if (!/^[a-z0-9-]{1,60}$/.test(m.cle)) throw new ErreurConfigurateur("Clé invalide : minuscules, chiffres et tirets seulement.");
  if (m.couleurHex && !/^#[0-9a-fA-F]{6}$/.test(m.couleurHex)) throw new ErreurConfigurateur("Couleur invalide : #RRGGBB.");
  await catalogueOrg();
  const { db, orgId } = await prismaOrg();
  const exist = await db.finiCatalogue.findFirst({ where: { famille: m.famille, cle: m.cle } });
  const { famille, cle, ...reste } = m;
  const data = Object.fromEntries(Object.entries(reste).filter(([, v]) => v !== undefined));
  if (exist) {
    await db.finiCatalogue.update({ where: { id: exist.id }, data });
    return { cree: false };
  }
  if (!m.nom || !m.couleurHex) throw new ErreurConfigurateur("Nouveau fini : « nom » et « couleurHex » sont obligatoires.");
  await db.finiCatalogue.create({ data: { organizationId: orgId, famille, cle, nom: m.nom, couleurHex: m.couleurHex, texture: m.texture ?? "aucune", ...data } });
  return { cree: true };
}

// ------------------------------------------------------------------ lecture

export async function chargerConfigurateur(id: string) {
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({
    where: { id },
    include: {
      lead: { select: { id: true, title: true, phone: true, assignedToId: true, contacts: { where: { isPrimary: true }, take: 1 } } },
      client: { select: { id: true, name: true } },
      project: { select: { id: true, name: true } },
      partages: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!c) return null;
  return { ...c, scene: configSceneSchema.parse(c.scene) };
}
export type ConfigurateurCharge = NonNullable<Awaited<ReturnType<typeof chargerConfigurateur>>>;

async function exiger(id: string): Promise<ConfigurateurCharge> {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  return c;
}

export async function notesOuvertes(id: string) {
  const { db } = await prismaOrg();
  return db.configurateurNote.findMany({ where: { configurateurId: id }, orderBy: { createdAt: "asc" } });
}

// ------------------------------------------------------------------ création

export interface EntreeCreation {
  titre?: string;
  ficheId?: string | null;
  gabaritId?: string | null;
  scene?: unknown;
  leadId?: string | null;
  clientId?: string | null;
  projectId?: string | null;
  estimateId?: string | null;
  plancheId?: string | null;
  avecAmenagement?: boolean;
}

export async function creerConfigurateur(auteur: { id?: string | null; nom: string }, e: EntreeCreation) {
  const { db, orgId } = await prismaOrg();
  let scene: unknown = e.scene;
  let leadId = e.leadId ?? null, clientId = e.clientId ?? null, projectId = e.projectId ?? null;
  let titre = e.titre ?? "";
  const ignores: string[] = [];
  if (!scene && e.ficheId) {
    const f = await chargerFiche(e.ficheId);
    if (!f) throw new ErreurConfigurateur("Fiche de mesures introuvable.");
    const r = sceneDepuisFiche(f.saisie, { avecAmenagement: e.avecAmenagement, titreClient: titre || undefined });
    scene = r.scene;
    ignores.push(...r.ignores);
    leadId ??= f.leadId; clientId ??= f.clientId;
    titre ||= `${f.saisie.nom}${f.clientNom ? ` — ${f.clientNom}` : f.leadTitre ? ` — ${f.leadTitre}` : ""}`;
  }
  if (!scene && e.gabaritId?.startsWith(PREFIXE_INTEGRE)) {
    scene = gabaritIntegre(e.gabaritId);
    if (!scene) throw new ErreurConfigurateur("Gabarit intégré introuvable.");
    titre ||= GABARITS_INTEGRES.find((g) => `${PREFIXE_INTEGRE}${g.id}` === e.gabaritId)?.nom ?? "";
  }
  if (!scene && e.gabaritId) {
    const g = await db.configurateurGabarit.findUnique({ where: { id: e.gabaritId } });
    if (!g) throw new ErreurConfigurateur("Gabarit introuvable.");
    scene = g.scene;
    titre ||= g.nom;
  }
  if (!scene) throw new ErreurConfigurateur("Donner une fiche de mesures (ficheId), un gabarit (gabaritId) ou une scène complète.");
  // réglages des options de l'entreprise (Réglages → Configurateur 3D) : coquille et gabarits intégrés seulement, à la création
  if (!e.scene && (e.ficheId || e.gabaritId?.startsWith(PREFIXE_INTEGRE))) {
    const reglages = reglagesOptionsValides(await (await reglagesOrg()).lire(CLE_REGLAGE_OPTIONS));
    scene = appliquerReglagesOptions(scene as ConfigScene, reglages, { amenagements: true }).scene;
  }
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const v = validerScene(scene, { catalogue });
  if (!v.ok || !v.scene) throw new ErreurConfigurateur(`Scène invalide :\n- ${v.erreurs.join("\n- ")}`);
  if (leadId && !clientId) {
    const l = await db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
    clientId = l?.clientId ?? null;
  }
  const c = await db.configurateur.create({
    data: {
      organizationId: orgId, titre: titre || v.scene.client.titre, scene: v.scene as unknown as Prisma.InputJsonValue, version: 1,
      ficheId: e.ficheId ?? null, gabaritId: e.gabaritId && !e.gabaritId.startsWith(PREFIXE_INTEGRE) ? e.gabaritId : null, leadId, clientId, projectId, estimateId: e.estimateId ?? null, plancheId: e.plancheId ?? null,
      creeParId: auteur.id ?? null,
    },
  });
  await db.configurateurVersion.create({ data: { organizationId: orgId, configurateurId: c.id, version: 1, scene: v.scene as unknown as Prisma.InputJsonValue, resume: e.ficheId ? "Coquille créée depuis la fiche de mesures" : e.gabaritId ? "Créé depuis un gabarit" : "Scène créée", auteur: auteur.nom } });
  capturesServeur(c.id);
  return { id: c.id, version: 1, avertissements: v.avertissements, ignores, lien: lienEditeur(c.id) };
}

// ------------------------------------------------------------------ modification

export interface ResultatModification {
  ok: boolean;
  version?: number;
  resume?: string[];
  erreurs?: string[];
  avertissements?: string[];
  /** Vue la plus touchée (capture de contrôle). */
  vue?: string | null;
  touche?: Touche;
}

/** Applique des opérations ; refuse SANS enregistrer si la scène devient invalide. */
export async function modifierConfigurateur(auteur: { nom: string }, id: string, operations: unknown, resumeLibre?: string | null): Promise<ResultatModification> {
  const c = await exiger(id);
  if (c.statut === "ARCHIVE") throw new ErreurConfigurateur("Configurateur archivé : le désarchiver avant de le modifier.");
  let r;
  try {
    r = appliquerOperations(c.scene, operations);
  } catch (e) {
    if (e instanceof ErreurOperation) return { ok: false, erreurs: [e.message] };
    throw e;
  }
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const v: ResultatValidation = validerScene(r.scene, { catalogue });
  if (!v.ok || !v.scene) return { ok: false, erreurs: v.erreurs, avertissements: v.avertissements };
  const version = await enregistrerVersion(c.id, c.version, v.scene, resumeLibre?.trim() || r.resume.join(" ; "), auteur.nom);
  const vue = vueLaPlusTouchee(v.scene, r.touche);
  return { ok: true, version, resume: r.resume, avertissements: v.avertissements, vue: vue?.id ?? null, touche: r.touche };
}

/** Captures des vues par la carte graphique du serveur, en arrière-plan (import différé : rendu-gpu importe ce module). */
function capturesServeur(id: string): void {
  if (!process.env.RENDU3D_URL) return;
  void import("./rendu-gpu").then((m) => m.capturerEnFond(id)).catch(() => undefined);
}

async function enregistrerVersion(id: string, versionCourante: number, scene: ConfigScene, resume: string, auteur: string): Promise<number> {
  const { db, orgId } = await prismaOrg();
  const version = versionCourante + 1;
  // verrou optimiste : la version ne doit pas avoir bougé entre-temps
  const maj = await db.configurateur.updateMany({ where: { id, version: versionCourante }, data: { scene: scene as unknown as Prisma.InputJsonValue, version } });
  if (maj.count !== 1) throw new ErreurConfigurateur("Le configurateur vient d'être modifié ailleurs : relire puis recommencer.");
  await db.configurateurVersion.create({ data: { organizationId: orgId, configurateurId: id, version, scene: scene as unknown as Prisma.InputJsonValue, resume: resume.slice(0, 2000), auteur } });
  capturesServeur(id);
  return version;
}

/** Retour à une version précédente (crée une NOUVELLE version identique à l'ancienne). */
export async function revenirVersion(auteur: { nom: string }, id: string, version: number): Promise<{ version: number }> {
  const c = await exiger(id);
  const { db } = await prismaOrg();
  const ancienne = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: id, version } } });
  if (!ancienne) throw new ErreurConfigurateur(`Version ${version} introuvable.`);
  const scene = configSceneSchema.parse(ancienne.scene);
  const v = await enregistrerVersion(id, c.version, scene, `Retour à la version ${version}`, auteur.nom);
  return { version: v };
}

/** Compare deux versions : liste des changements + les deux scènes (plans côte à côte). */
export async function comparerVersions(id: string, va: number, vb: number) {
  const { db } = await prismaOrg();
  const [a, b] = await Promise.all([va, vb].map((v) => db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: id, version: v } } })));
  if (!a || !b) throw new ErreurConfigurateur(`Version ${!a ? va : vb} introuvable.`);
  const sa = configSceneSchema.parse(a.scene), sb = configSceneSchema.parse(b.scene);
  return { a: { version: va, resume: a.resume, scene: sa }, b: { version: vb, resume: b.resume, scene: sb }, changements: comparerScenes(sa, sb) };
}

export async function historique(id: string) {
  const { db } = await prismaOrg();
  return db.configurateurVersion.findMany({ where: { configurateurId: id }, orderBy: { version: "desc" }, select: { version: true, resume: true, auteur: true, createdAt: true }, take: 200 });
}

export async function changerStatut(id: string, statut: Statut): Promise<void> {
  const { db } = await prismaOrg();
  await db.configurateur.update({ where: { id }, data: { statut } });
}

export async function renommer(id: string, titre: string): Promise<void> {
  const t = titre.trim();
  if (!t) throw new ErreurConfigurateur("Titre vide.");
  const { db } = await prismaOrg();
  await db.configurateur.update({ where: { id }, data: { titre: t.slice(0, 160) } });
}

export async function supprimerConfigurateur(id: string): Promise<void> {
  const { db } = await prismaOrg();
  await db.configurateur.delete({ where: { id } });
}

// ------------------------------------------------------------------ notes

export interface EntreeNote { x: number; y: number; z: number; texte: string; zoneId?: string | null; elementId?: string | null }

export async function ajouterNote(auteur: { nom: string }, id: string, n: EntreeNote) {
  const c = await exiger(id);
  const texte = n.texte.trim();
  if (!texte) throw new ErreurConfigurateur("Note vide.");
  if (![n.x, n.y, n.z].every((v) => Number.isFinite(v))) throw new ErreurConfigurateur("Position de la note invalide.");
  const { db, orgId } = await prismaOrg();
  const derniere = await db.configurateurNote.findFirst({ where: { configurateurId: id }, orderBy: { numero: "desc" }, select: { numero: true } });
  return db.configurateurNote.create({
    data: { organizationId: orgId, configurateurId: id, version: c.version, numero: (derniere?.numero ?? 0) + 1, x: n.x, y: n.y, z: n.z, texte: texte.slice(0, 2000), zoneId: n.zoneId ?? null, elementId: n.elementId ?? null, auteurNom: auteur.nom },
  });
}

export async function resoudreNote(noteId: string, statut: "APPLIQUEE" | "REJETEE" | "OUVERTE", reponse?: string | null) {
  const { db } = await prismaOrg();
  return db.configurateurNote.update({ where: { id: noteId }, data: { statut, reponse: reponse?.slice(0, 2000) ?? null, resolueLe: statut === "OUVERTE" ? null : new Date() } });
}

export async function supprimerNote(noteId: string) {
  const { db } = await prismaOrg();
  await db.configurateurNote.delete({ where: { id: noteId } });
}

// ------------------------------------------------------------------ partage (lien client)

export async function partager(id: string, opts: { jours?: number | null } = {}) {
  const c = await exiger(id);
  if (!c.scene.zones.some((z) => z.visibleClient) && !Object.keys(c.scene.finis).length) {
    throw new ErreurConfigurateur("Rien à montrer au client : aucune zone visible et aucun fini.");
  }
  const { db, orgId } = await prismaOrg();
  const token = randomBytes(32).toString("base64url");
  const jours = opts.jours ?? 90;
  const p = await db.configurateurPartage.create({
    data: { organizationId: orgId, configurateurId: id, token, versionFigee: c.version, expireLe: jours > 0 ? new Date(Date.now() + jours * 86_400_000) : null },
  });
  if (c.statut === "BROUILLON" || c.statut === "COQUILLE_VALIDEE") await db.configurateur.update({ where: { id }, data: { statut: "PRET" } });
  return { partageId: p.id, token, lien: lienClient(token), versionFigee: c.version, expireLe: p.expireLe };
}

export async function revoquerPartage(partageId: string) {
  const { db } = await prismaOrg();
  await db.configurateurPartage.update({ where: { id: partageId }, data: { revoqueLe: new Date() } });
}

/** Dernier lien client valide (non révoqué, non expiré). */
export function partageActif<T extends { revoqueLe: Date | null; expireLe: Date | null; createdAt: Date }>(partages: T[], maintenant = new Date()): T | null {
  return partages.filter((p) => !p.revoqueLe && (!p.expireLe || p.expireLe > maintenant)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

// ------------------------------------------------------------------ captures (envoyées par l'éditeur)

export const MAX_CAPTURE = 5 * 1024 * 1024;

export function estPng(buf: Buffer): boolean {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}
export function estJpeg(buf: Buffer): boolean {
  return buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

/** Enregistre la capture 3D d'une vue pour la version courante (sert à l'aperçu pour Claude). */
export async function enregistrerCapture(id: string, vueId: string, buf: Buffer, version: number) {
  const png = estPng(buf);
  if ((!png && !estJpeg(buf)) || buf.length > MAX_CAPTURE) throw new ErreurConfigurateur("Capture invalide (PNG ou JPEG de 5 Mo au plus).");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(vueId)) throw new ErreurConfigurateur("Vue invalide.");
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id }, select: { captures: true, version: true } });
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  if (version !== c.version) return { ignoree: true };
  const cle = await nouvelleCle(`configurateurs/${id}/${vueId}-${randomUUID()}.${png ? "png" : "jpg"}`);
  await stockage().put(cle, buf, png ? "image/png" : "image/jpeg");
  const anciennes = (c.captures ?? {}) as Record<string, { cle: string; version: number; le: string }>;
  const precedente = anciennes[vueId]?.cle;
  const captures = { ...anciennes, [vueId]: { cle, version, le: new Date().toISOString() } };
  await db.configurateur.update({ where: { id }, data: { captures } });
  if (precedente) await stockage().delete?.(precedente).catch(() => undefined);
  return { ignoree: false };
}

/** Captures 3D de la version courante (les autres sont périmées). */
export async function capturesCourantes(id: string): Promise<{ vue: string; png: Buffer }[]> {
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id }, select: { captures: true, version: true } });
  if (!c) return [];
  const out: { vue: string; png: Buffer }[] = [];
  for (const [vue, x] of Object.entries((c.captures ?? {}) as Record<string, { cle: string; version: number }>)) {
    if (x.version !== c.version) continue;
    const buf = await stockage().get(x.cle).catch(() => null);
    if (buf) out.push({ vue, png: Buffer.isBuffer(buf) ? buf : Buffer.from(buf as Uint8Array) });
  }
  return out;
}

/**
 * Capture d'une vue pour une version donnée (page client : image pendant le chargement de la 3D).
 * null si la capture de cette vue n'est pas celle de la version demandée.
 */
export async function captureDeVersion(id: string, vue: string, version: number): Promise<{ octets: Buffer; type: string } | null> {
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id }, select: { captures: true } });
  const x = ((c?.captures ?? {}) as Record<string, { cle: string; version: number }>)[vue];
  if (!x || x.version !== version) return null;
  const buf = await stockage().get(x.cle).catch(() => null);
  if (!buf) return null;
  const octets = Buffer.isBuffer(buf) ? buf : Buffer.from(buf as Uint8Array);
  return { octets, type: estPng(octets) ? "image/png" : "image/jpeg" };
}

// ------------------------------------------------------------------ gabarits

export async function enregistrerGabarit(id: string, nom: string, description?: string | null, piece?: string | null) {
  const c = await exiger(id);
  const { db, orgId } = await prismaOrg();
  // textes du client retirés ; l'apparence de la page (vue et ambiance de départ, menu) reste dans le gabarit
  const { vueDepart, ambiance, sections } = c.scene.client;
  const scene: ConfigScene = { ...c.scene, client: { titre: "Votre projet", sousTitre: c.scene.client.sousTitre, ...(vueDepart ? { vueDepart } : {}), ...(ambiance ? { ambiance } : {}), ...(sections ? { sections } : {}) } };
  const n = nom.trim().slice(0, 120);
  if (!n) throw new ErreurConfigurateur("Nom du gabarit vide.");
  const g = await db.configurateurGabarit.upsert({
    where: { organizationId_nom: { organizationId: orgId, nom: n } },
    update: { scene: scene as unknown as Prisma.InputJsonValue, description: description ?? null, piece: piece ?? null },
    create: { organizationId: orgId, nom: n, scene: scene as unknown as Prisma.InputJsonValue, description: description ?? null, piece: piece ?? null },
  });
  return { id: g.id, nom: g.nom };
}

/** Gabarits de l'organisation, puis gabarits intégrés (id « integre:… »). */
export async function listerGabarits() {
  const { db } = await prismaOrg();
  const propres = await db.configurateurGabarit.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, description: true, piece: true, updatedAt: true } });
  return [
    ...propres.map((g) => ({ ...g, integre: false })),
    ...GABARITS_INTEGRES.map((g) => ({ id: `${PREFIXE_INTEGRE}${g.id}`, nom: g.nom, description: g.description, piece: g.piece, updatedAt: null, integre: true })),
  ];
}

// ------------------------------------------------------------------ choix reçus

export async function choixRecus(id: string) {
  const { db } = await prismaOrg();
  return db.configurateurChoix.findMany({ where: { configurateurId: id }, orderBy: { createdAt: "desc" } });
}

/** Choix d'une ligne reçue, complétés par les défauts de la scène figée. */
export function choixDeLigne(scene: ConfigScene, l: { variantes: unknown; finis: unknown }): Choix {
  const def = choixParDefaut(scene);
  // couleur par mur, styles et aménagements rangés dans le JSON des finis sous « __murs », « __styles », « __amenagements »
  const { __murs, __styles, __amenagements, ...finis } = ((l.finis ?? {}) as Record<string, unknown>);
  return {
    variantes: { ...def.variantes, ...((l.variantes ?? {}) as Record<string, string>) }, finis: { ...def.finis, ...(finis as Record<string, string>) },
    murs: { ...((__murs ?? {}) as Record<string, string>) },
    ...(def.styles || __styles ? { styles: { ...(def.styles ?? {}), ...((__styles ?? {}) as Record<string, string>) } } : {}),
    ...(__amenagements && typeof __amenagements === "object" ? { amenagements: completerChoix(scene, { amenagements: __amenagements as Record<string, never[]> }).amenagements ?? {} } : {}),
  };
}
