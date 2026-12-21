/**
 * Stockage des fichiers téléversés et générés — point d'entrée UNIQUE (plus aucun `fs` direct
 * sur le dossier des téléversements ailleurs dans le code).
 *
 *   STORAGE_DRIVER=local (défaut) : disque sous UPLOAD_DIR, chemins identiques à avant ;
 *   STORAGE_DRIVER=s3             : S3 / MinIO (voir ./s3.ts), objets privés, URL signées.
 *
 * Clés = noms internes déjà enregistrés en base (« uuid.png ») ou chemins relatifs des sous-dossiers
 * (« rendus-ia/… », « visualiseur/<id>/… », caches « .thumbs/… » et « .affichage/… »).
 */
import { creerStockageLocal } from "./local";
import { configS3DepuisEnv, creerStockageS3, type ConfigS3 } from "./s3";
import type { Contenu, Stockage } from "./types";
import { promises as fs } from "node:fs";
import { AccesCleRefuse, cleAppartientA, cleOrganisation, normaliserCle, normaliserPrefixe } from "./cle";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

export * from "./types";
export {
  AccesCleRefuse,
  CleInvalide,
  cleAppartientA,
  cleOrganisation,
  cleTeleversement,
  estIdOrganisation,
  normaliserCle,
  organisationDeCle,
  organisationProprietaire,
  prefixeDeCle,
  prefixeOrganisation,
} from "./cle";
export { dossierDeTravail } from "./local";

/** Taille d'un contenu en mémoire ; null pour un flux (mesurée après l'écriture). */
function tailleContenu(c: Contenu): number | null {
  return Buffer.isBuffer(c) || c instanceof Uint8Array ? c.byteLength : null;
}

let s3EnCache: { signature: string; stockage: Stockage } | null = null;

export function piloteConfigure(env: Record<string, string | undefined> = process.env): "local" | "s3" {
  const p = (env.STORAGE_DRIVER ?? "local").trim().toLowerCase() || "local";
  if (p !== "local" && p !== "s3") throw new Error(`STORAGE_DRIVER inconnu : « ${p} » (local ou s3).`);
  return p;
}

/** Pilote configuré, SANS garde d'organisation (réservé à ce module et aux tests des pilotes). */
function stockageBrut(): Stockage {
  if (piloteConfigure() === "local") return creerStockageLocal();
  const config: ConfigS3 = configS3DepuisEnv();
  const signature = JSON.stringify(config);
  if (s3EnCache?.signature !== signature) s3EnCache = { signature, stockage: creerStockageS3(config) };
  return s3EnCache.stockage;
}

/** Organisation active (session, organisation imposée par avecOrganisation, job) ; import dynamique (pas de cycle). */
async function organisationActive(): Promise<string> {
  const { getOrgId } = await import("@/lib/organisation/contexte");
  return getOrgId();
}

/**
 * Clé d'un NOUVEAU fichier de l'organisation (étape 7 R7) : « <organizationId>/<cleRelative> », ou
 * `cleRelative` telle quelle pour l'opératrice (Exemple : chemins inchangés). Sans `orgId` : organisation active.
 */
export async function nouvelleCle(cleRelative: string, orgId?: string): Promise<string> {
  return cleOrganisation(orgId ?? (await organisationActive()), cleRelative);
}

/**
 * Le stockage configuré (relu à chaque appel ; le client S3 est gardé tant que la config ne change pas),
 * GARDÉ par organisation (étape 7 R7) : toute clé lue, écrite, listée ou effacée doit appartenir à
 * l'organisation (`orgId`, sinon l'organisation active) — racine pour l'opératrice, « <id>/… » pour une
 * autre — sinon AccesCleRefuse (code EACCES), rien n'est touché. Organisation indéterminable (session
 * refusée…) : règle de l'opératrice, donc exactement le comportement d'avant pour Exemple, et jamais une
 * clé préfixée d'une organisation. Une liste ne rend que les clés de l'organisation.
 * `sansQuota` (module 13 R17, export et suppression d'une entreprise seulement) : ni contrôle ni compteur de quota.
 */
export function stockage(orgId?: string, options: { sansQuota?: boolean } = {}): Stockage {
  const st = stockageBrut();
  let org: Promise<string> | null = null;
  const organisation = () =>
    (org ??= orgId ? Promise.resolve(orgId) : organisationActive().catch((e: unknown) => {
        // Mode strict du repli (lib/organisation/repli.ts) : aucune organisation connue = erreur, jamais Exemple en silence.
        if ((e as Error)?.name === "ContexteOrganisationManquant") throw e;
        return ORG_OPERATEUR_ID;
      }));
  const garder = async (cle: string): Promise<void> => {
    normaliserCle(cle);
    if (!cleAppartientA(cle, await organisation())) throw new AccesCleRefuse(cle);
  };
  const garderPrefixe = async (prefixe: string): Promise<string> => {
    normaliserPrefixe(prefixe);
    const o = await organisation();
    // Préfixe vide : toute la racine — permis seulement à l'opératrice (la liste est filtrée ensuite).
    if (prefixe !== "" && !cleAppartientA(prefixe + "x", o)) throw new AccesCleRefuse(prefixe);
    if (prefixe === "" && o !== ORG_OPERATEUR_ID) throw new AccesCleRefuse(prefixe);
    return o;
  };
  const apres = <T>(cle: string, f: () => Promise<T>): Promise<T> => garder(cle).then(f);
  // Module 13 R9 : quota de l'organisation. Sans limite (Exemple, plan OPERATEUR) : null → écriture d'avant, rien de plus.
  const regle = async () => {
    // Module 13 R17 : export de l'entreprise (« <org>/.exports/ ») et suppression de l'entreprise : hors quota.
    if (options.sansQuota) return null;
    const { regleStockage } = await import("@/lib/acces/stockage");
    return regleStockage(await organisation());
  };
  const ecrire = async (cle: string, taille: number | null, f: () => Promise<void>): Promise<void> => {
    const r = await regle();
    if (!r) return f();
    const ancienne = (await st.stat(cle))?.taille ?? 0;
    await r.verifier(taille, ancienne);
    await f();
    const finale = taille ?? (await st.stat(cle))?.taille ?? 0;
    await r.ajuster(finale - ancienne);
  };
  return {
    pilote: st.pilote,
    put: (cle, contenu, type, options) => apres(cle, () => ecrire(cle, tailleContenu(contenu), () => st.put(cle, contenu, type, options))),
    putFichier: (cle, chemin, type, options) =>
      apres(cle, async () => ecrire(cle, (await fs.stat(chemin).catch(() => null))?.size ?? null, () => st.putFichier(cle, chemin, type, options))),
    get: (cle) => apres(cle, () => st.get(cle)),
    getStream: (cle, plage) => apres(cle, () => st.getStream(cle, plage)),
    exists: (cle) => apres(cle, () => st.exists(cle)),
    delete: (cle) =>
      apres(cle, async () => {
        const r = await regle();
        if (!r) return st.delete(cle);
        const taille = (await st.stat(cle))?.taille ?? 0;
        const efface = await st.delete(cle);
        if (efface) await r.ajuster(-taille);
        return efface;
      }),
    deletePrefix: async (prefixe) => {
      if (prefixe === "") throw new AccesCleRefuse(prefixe);
      await garderPrefixe(prefixe);
      const r = await regle();
      if (!r) return st.deletePrefix(prefixe);
      const taille = (await st.list(prefixe)).reduce((t, e) => t + e.taille, 0);
      await st.deletePrefix(prefixe);
      await r.ajuster(-taille);
    },
    stat: (cle) => apres(cle, () => st.stat(cle)),
    list: async (prefixe) => {
      const o = await garderPrefixe(prefixe);
      return (await st.list(prefixe)).filter((e) => cleAppartientA(e.cle, o));
    },
    getSignedUrl: (cle, ttl) => apres(cle, () => st.getSignedUrl(cle, ttl)),
    versFichierLocal: (cle) => apres(cle, () => st.versFichierLocal(cle)),
  };
}
