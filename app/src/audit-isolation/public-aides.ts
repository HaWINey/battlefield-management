/**
 * Audit « 2e organisation » — aides des fichiers public*.int.test.ts (fichiers, liens publics, routes sans session).
 * Importé APRÈS les vi.mock du fichier de test (charge des modules de l'application).
 *
 *  - empreinteOperatrice() : nombre de lignes de Exemple dans les tables qu'une entrée publique peut toucher + fichiers à la
 *    racine du stockage (espace de Exemple) → « compter chez Exemple avant / après » ;
 *  - instantaneOperatrice() / nettoyerNouveautesOperatrice() : ce que le CODE fautif aurait écrit chez Exemple pendant le fichier est
 *    effacé à la fin (le banc ne nettoie que ses propres objets) ;
 *  - sortantsSuspects() : envois simulés au nom de Exemple ou vers l'admin / Jean ;
 *  - textesArbre() : texte d'un arbre React renvoyé par une page serveur (sans moteur de rendu : les composants serveur
 *    asynchrones sont appelés, les composants clients ne le sont pas, leurs props texte sont lues) ;
 *  - creerDocumentTest() : document + fichier réel dans une organisation (effacé avec elle, ou par l'appelant chez Exemple).
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { estIdOrganisation, nouvelleCle, stockage } from "@/lib/storage";
import { estContactInterne } from "@/lib/notify-admin";
import type { Prisma } from "@prisma/client";
import { gabaritIntegre } from "@/lib/configurateur-3d/gabarits";
import { configSceneSchema } from "@/lib/configurateur-3d/scene/schema";
import type { Banc } from "./banc";
import { sortants, type ReponseRoute, type Sortant } from "./aides";

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Dernier segment d'une URL (signature d'un lien public). */
export const sigDe = (url: string): string => new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";

/** Change UN caractère d'un jeton / d'une signature (même longueur, même alphabet). */
export function altere(jeton: string): string {
  const i = Math.floor(jeton.length / 2);
  const c = jeton[i];
  const r = c === "a" ? "b" : c === "0" ? "1" : /[0-9]/.test(c) ? "0" : "a";
  return jeton.slice(0, i) + r + jeton.slice(i + 1);
}

// ── Réponses ────────────────────────────────────────────────────────────────────

/** Refus « propre » : 400 / 401 / 403 / 404 / 409 / 410 / 413, ou notFound() levé par le handler. */
export function refuse(r: ReponseRoute): boolean {
  if (r.status === 0) return !!r.erreur?.introuvable;
  return [400, 401, 403, 404, 409, 410, 413].includes(r.status);
}

/** Le corps de la réponse ne contient aucun des marqueurs donnés (texte ou octets bruts). */
export function sansMarqueur(r: ReponseRoute, ...marqueurs: string[]): boolean {
  const brut = r.octets.toString("latin1");
  return marqueurs.every((m) => !r.texte.includes(m) && !brut.includes(m));
}

// ── Exemple : avant / après ────────────────────────────────────────────────────────

/** Tables qu'une entrée publique peut toucher (création de fiche, journal, job, tâche, pièce, avis, cloche…). */
export const MODELES_OPERATRICE = [
  "referrer", "auditLog", "scheduledJob", "todo", "document", "activity", "sousTraitantMessage", "notification",
  "campagneEvenement", "appointment", "lead", "client", "vendorPrice", "jetonActivation", "partageFichier", "configurateurPartage",
] as const;
type ModeleOperatrice = (typeof MODELES_OPERATRICE)[number];
type DelegueCompte = { count: (a?: unknown) => Promise<number>; findMany: (a: unknown) => Promise<{ id: string }[]>; deleteMany: (a: unknown) => Promise<unknown> };
const delegue = (org: string, m: ModeleOperatrice) => (prismaPourOrg(prisma, org) as unknown as Record<string, DelegueCompte>)[m];

/** Fichiers de l'espace de Exemple (racine du stockage : tout sauf « <idOrganisation>/ » et les dossiers de travail). */
export async function fichiersOperatrice(dossierStockage: string): Promise<string[]> {
  const liste: string[] = [];
  const parcourir = async (dossier: string, rel: string) => {
    for (const nom of await readdir(dossier).catch(() => [] as string[])) {
      if (!rel && (estIdOrganisation(nom) || nom === ".morceaux")) continue;
      const plein = path.join(dossier, nom);
      const s = await stat(plein).catch(() => null);
      if (!s) continue;
      if (s.isDirectory()) await parcourir(plein, `${rel}${nom}/`);
      else liste.push(`${rel}${nom}`);
    }
  };
  await parcourir(dossierStockage, "");
  return liste.sort();
}

/** Fichiers rangés sous « <org>/ » dans le stockage de test. */
export async function fichiersOrg(dossierStockage: string, org: string): Promise<string[]> {
  if (org === ORG_OPERATEUR_ID) return fichiersOperatrice(dossierStockage);
  const liste: string[] = [];
  const parcourir = async (dossier: string, rel: string) => {
    for (const nom of await readdir(dossier).catch(() => [] as string[])) {
      const plein = path.join(dossier, nom);
      const s = await stat(plein).catch(() => null);
      if (!s) continue;
      if (s.isDirectory()) await parcourir(plein, `${rel}${nom}/`);
      else liste.push(`${rel}${nom}`);
    }
  };
  await parcourir(path.join(dossierStockage, org), `${org}/`);
  return liste.sort();
}

/** Somme des tailles des fichiers sous « <org>/ » (ce que le recalcul du stockage devrait trouver pour org). */
export async function octetsSous(dossierStockage: string, org: string): Promise<number> {
  let total = 0;
  for (const f of await fichiersOrg(dossierStockage, org)) total += (await stat(path.join(dossierStockage, f))).size;
  return total;
}

/** Compte des lignes de Exemple (par le superviseur : client de l'application posé sur org_principale) + fichiers de Exemple. */
export async function empreinteOperatrice(b: Banc): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const m of MODELES_OPERATRICE) r[m] = await delegue(b.rose.id, m).count();
  r.fichiers = (await fichiersOperatrice(b.dossierStockage)).length;
  return r;
}

export type InstantaneOperatrice = Record<ModeleOperatrice, Set<string>>;

export async function instantaneOperatrice(): Promise<InstantaneOperatrice> {
  const s = {} as InstantaneOperatrice;
  for (const m of MODELES_OPERATRICE) s[m] = new Set((await delegue(ORG_OPERATEUR_ID, m).findMany({ select: { id: true } })).map((x) => x.id));
  return s;
}

/**
 * Efface chez Exemple les lignes apparues depuis l'instantané (écrites par le code fautif pendant ce fichier : les fichiers
 * de test tournent l'un après l'autre). Au mieux : base jetable.
 */
export async function nettoyerNouveautesOperatrice(avant: InstantaneOperatrice | null): Promise<void> {
  if (!avant) return;
  const nouveaux: Partial<Record<ModeleOperatrice, string[]>> = {};
  for (const m of MODELES_OPERATRICE) {
    const ids = (await delegue(ORG_OPERATEUR_ID, m).findMany({ select: { id: true } }).catch(() => [])).map((x) => x.id).filter((id) => !avant[m].has(id));
    if (ids.length) nouveaux[m] = ids;
  }
  // Une fiche d'une autre organisation peut pointer vers un Referrer de Exemple (constat C2) : lien retiré avant l'effacement.
  if (nouveaux.referrer?.length) {
    await prismaPlateforme.$executeRawUnsafe(`UPDATE "SousTraitant" SET "referrerId" = NULL WHERE "referrerId" = ANY($1::text[])`, nouveaux.referrer).catch(() => null);
  }
  for (const m of ["campagneEvenement", "vendorPrice", "notification", "activity", "todo", "auditLog", "scheduledJob", "sousTraitantMessage", "appointment", "partageFichier", "configurateurPartage", "jetonActivation", "document", "referrer", "lead", "client"] as ModeleOperatrice[]) {
    const ids = nouveaux[m];
    if (ids?.length) await delegue(ORG_OPERATEUR_ID, m).deleteMany({ where: { id: { in: ids } } }).catch(() => null);
  }
}

// ── Sortants ────────────────────────────────────────────────────────────────────

const CHIFFRES_INTERNES = ["4185550100", "4185550142"];

/** Le destinataire est-il l'admin / Jean (NOTIFY_*), ou un numéro interne de Exemple ? */
export function versAdmin(s: Sortant): boolean {
  const d = s.destinataire ?? "";
  if (estContactInterne(d, d)) return true;
  const chiffres = d.replace(/\D/g, "");
  return CHIFFRES_INTERNES.some((c) => chiffres.includes(c)) || /admin\.admin|jeanexemple/i.test(d);
}

/** Envois simulés (garde / bloqué) faits AU NOM de Exemple ou VERS l'admin depuis le dernier viderSortants(). */
export async function sortantsSuspects(b: Banc): Promise<Sortant[]> {
  return (await sortants()).filter((s) => s.etape !== "http" && (s.org === b.rose.id || versAdmin(s)));
}

// ── Arbre React d'une page serveur ──────────────────────────────────────────────

const PROPS_TEXTE = ["alt", "aria-label", "title", "href", "src", "placeholder", "content", "value", "defaultValue", "fait"];

interface ElementReact {
  $$typeof?: symbol;
  type?: unknown;
  props?: Record<string, unknown>;
}

/**
 * Textes d'un arbre React (page serveur appelée comme une fonction) : chaînes des enfants, props texte usuelles,
 * dangerouslySetInnerHTML ; composants serveur ASYNCHRONES appelés (cadres qui lisent l'identité) ; composants clients
 * (« use client ») NON appelés, seulement leurs props.
 */
export async function textesArbre(noeud: unknown, profondeur = 0): Promise<string> {
  if (profondeur > 60 || noeud === null || noeud === undefined || typeof noeud === "boolean") return "";
  if (typeof noeud === "string" || typeof noeud === "number") return String(noeud);
  if (Array.isArray(noeud)) return (await Promise.all(noeud.map((n) => textesArbre(n, profondeur + 1)))).join(" ");
  if (typeof (noeud as Promise<unknown>).then === "function") return textesArbre(await noeud, profondeur + 1);
  const e = noeud as ElementReact;
  if (typeof e !== "object" || !e.props) return "";
  const morceaux: string[] = [];
  for (const p of PROPS_TEXTE) if (typeof e.props[p] === "string") morceaux.push(e.props[p] as string);
  const html = (e.props.dangerouslySetInnerHTML as { __html?: string } | undefined)?.__html;
  if (html) morceaux.push(html);
  // Props objets (identité passée à un composant client, ex. `identite={…}`) : chaînes de premier niveau.
  for (const [k, v] of Object.entries(e.props)) {
    if (k === "children" || !v || typeof v !== "object" || Array.isArray(v) || (v as ElementReact).$$typeof) continue;
    for (const x of Object.values(v as Record<string, unknown>)) if (typeof x === "string") morceaux.push(x);
  }
  if (typeof e.type === "function" && (e.type as { constructor?: { name?: string } }).constructor?.name === "AsyncFunction") {
    morceaux.push(await textesArbre(await (e.type as (p: unknown) => Promise<unknown>)(e.props), profondeur + 1));
  } else {
    morceaux.push(await textesArbre(e.props.children, profondeur + 1));
  }
  return morceaux.join(" ");
}

// ── Objets de test ──────────────────────────────────────────────────────────────

/** Document + fichier réel (contenu = `texte`) dans `org` ; rend son id et sa clé. */
export async function creerDocumentTest(org: string, texte: string, extra: Record<string, unknown> = {}, ext = "txt", type = "text/plain"): Promise<{ id: string; cle: string }> {
  const cle = await avecOrganisation(org, async () => {
    const c = await nouvelleCle(`zz-public-${randomBytes(6).toString("hex")}.${ext}`);
    await stockage().put(c, Buffer.from(texte), type);
    return c;
  });
  const d = await prismaPourOrg(prisma, org).document.create({
    data: { organizationId: org, nom: `Doc ${texte}.${ext}`, cheminFichier: cle, type, taille: Buffer.byteLength(texte), ...extra },
    select: { id: true },
  });
  return { id: d.id, cle };
}

/** Efface un document de test (et son fichier) d'une organisation. */
export async function effacerDocumentTest(org: string, d: { id: string; cle: string } | null | undefined): Promise<void> {
  if (!d) return;
  await prismaPourOrg(prisma, org).document.deleteMany({ where: { id: d.id } }).catch(() => null);
  await avecOrganisation(org, () => stockage().delete(d.cle)).catch(() => null);
}

/**
 * Rend VALIDE le configurateur semé par le banc (sa scène minimale ne passe pas configSceneSchema et il n'a aucune
 * ConfigurateurVersion : resoudreToken() rendait null pour TOUS les jetons, valides compris → les tests « lien refusé »
 * passaient sans témoin). Pose la version 1 (celle que vise versionFigee des partages) avec la scène d'un gabarit
 * intégré, validée ici ; le configurateur et ses versions partent avec le banc (cascade).
 */
export async function rendreConfigurateurValide(org: string, configurateurId: string, marqueur: string): Promise<void> {
  const brute = gabaritIntegre("cuisine-u");
  if (!brute) throw new Error("gabarit intégré « cuisine-u » introuvable");
  const scene = configSceneSchema.parse({ ...brute, client: { ...brute.client, titre: `Configurateur ${marqueur}`.slice(0, 120) } });
  const db = prismaPourOrg(prisma, org);
  const json = scene as unknown as Prisma.InputJsonValue;
  await db.configurateur.update({ where: { id: configurateurId }, data: { scene: json, version: 1 } });
  await db.configurateurVersion.upsert({
    where: { configurateurId_version: { configurateurId, version: 1 } },
    create: { organizationId: org, configurateurId, version: 1, scene: json, resume: "Banc d'isolation : scène valide", auteur: "banc" },
    update: { scene: json },
  });
}

/** Fini du catalogue de `org` dont l'échantillon est le document `documentId` (photo servie par /echantillon/<doc>). */
export async function creerFiniEchantillon(org: string, documentId: string, suffixe: string): Promise<string> {
  const f = await prismaPourOrg(prisma, org).finiCatalogue.create({
    data: { organizationId: org, famille: "comptoirs", cle: `zz-banc-${suffixe}-${randomBytes(3).toString("hex")}`, nom: "Échantillon du banc", couleurHex: "#888888", imageEchantillonDocumentId: documentId, visibleClient: true },
    select: { id: true },
  });
  return f.id;
}

/** Petite image PNG valide (1×1) pour les routes qui exigent une image. */
export const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
