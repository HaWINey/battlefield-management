/**
 * Utilitaires d'upload côté navigateur : traversée récursive des dossiers
 * glissés (webkitGetAsEntry) et garde-fous communs.
 */

/**
 * Cloudflare (tunnel) limite ~100 Mo par REQUÊTE — on garde une marge. Sert encore
 * aux pièces jointes du chat (envoyées d'un bloc) ; les fichiers du CRM, eux, passent
 * par `televerserFichier` qui découpe les gros fichiers en morceaux.
 */
export const MAX_UPLOAD_MB = 95;

/** Plafond par fichier pour `televerserFichier` (même valeur que le serveur). */
export const MAX_FICHIER_GO = 5;
/** Au-delà, envoi par morceaux de 4 Mo (en deçà : une seule requête, comme avant). */
const SEUIL_MORCEAUX = 8 * 1024 * 1024;
/**
 * Après chaque requête, pause = la moitié de sa durée : l'envoi n'occupe qu'environ
 * les 2/3 de la bande montante et le reste de l'ordinateur garde du réseau
 * (sinon la connexion sature et « coupe » pendant un gros téléversement).
 */
const PART_PAUSE = 0.5;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ATTENTES_ESSAIS_MS = [2_000, 5_000, 15_000];

const JUNK = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

export function isJunkFile(f: File): boolean {
  return JUNK.has(f.name) || f.name.startsWith("._");
}

function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  // readEntries retourne au plus ~100 entrées par appel : on boucle.
  const reader = dir.createReader();
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) return resolve(all);
        all.push(...batch);
        next();
      }, reject);
    next();
  });
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function walk(entry: FileSystemEntry, out: FichierAvecChemin[]): Promise<void> {
  if (entry.isFile) {
    try {
      const f = await entryFile(entry as FileSystemFileEntry);
      // fullPath = « /Chantier/Photos/a.jpg » : sert à recréer les dossiers.
      if (!isJunkFile(f)) out.push({ fichier: f, chemin: entry.fullPath.replace(/^\/+/, "") || f.name });
    } catch {
      // fichier illisible : on continue
    }
  } else if (entry.isDirectory) {
    const children = await readAllEntries(entry as FileSystemDirectoryEntry);
    for (const child of children) await walk(child, out);
  }
}

/** Un fichier et son chemin relatif dans ce qui a été glissé/choisi (« Chantier/Photos/a.jpg »). */
export interface FichierAvecChemin {
  fichier: File;
  chemin: string;
}

/**
 * Comme filesFromDataTransfer, mais garde le CHEMIN de chaque fichier pour
 * recréer l'arborescence. À appeler AVANT toute attente dans le gestionnaire
 * de dépôt (le navigateur vide dataTransfer après l'événement).
 */
export async function fichiersAvecChemins(dt: DataTransfer): Promise<FichierAvecChemin[]> {
  const entries = Array.from(dt.items ?? [])
    .map((i) => (typeof i.webkitGetAsEntry === "function" ? i.webkitGetAsEntry() : null))
    .filter((e): e is FileSystemEntry => e !== null);
  if (entries.length === 0) {
    return Array.from(dt.files ?? []).filter((f) => !isJunkFile(f)).map((f) => ({ fichier: f, chemin: f.name }));
  }
  const out: FichierAvecChemin[] = [];
  for (const e of entries) await walk(e, out);
  return out;
}

/** Fichiers d'un <input type="file"> (avec webkitdirectory : chemins « Dossier/sous/a.jpg »). */
export function fichiersDeSelection(liste: FileList | File[] | null): FichierAvecChemin[] {
  return Array.from(liste ?? [])
    .filter((f) => !isJunkFile(f))
    .map((f) => ({ fichier: f, chemin: f.webkitRelativePath || f.name }));
}

/**
 * Extrait TOUS les fichiers d'un drop, y compris le contenu des dossiers
 * (récursif). Sans dossiers, équivaut à dataTransfer.files.
 */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const entries = Array.from(dt.items ?? [])
    .map((i) => (typeof i.webkitGetAsEntry === "function" ? i.webkitGetAsEntry() : null))
    .filter((e): e is FileSystemEntry => e !== null);

  if (entries.length === 0) {
    return Array.from(dt.files ?? []).filter((f) => !isJunkFile(f));
  }

  const out: FichierAvecChemin[] = [];
  for (const e of entries) await walk(e, out);
  return out.map((x) => x.fichier);
}

/** Sépare les fichiers envoyables de ceux qui dépassent la limite. */
export function splitOversized(files: File[]): { ok: File[]; tooBig: File[] } {
  const ok: File[] = [];
  const tooBig: File[] = [];
  for (const f of files) (f.size > MAX_FICHIER_GO * 1024 ** 3 ? tooBig : ok).push(f);
  return { ok, tooBig };
}

/** Liens du Document créé (client, projet, dossier, prospect, section…). */
export type LiensTeleversement = Partial<Record<"clientId" | "projectId" | "scheduleTaskId" | "dailyLogId" | "folderId" | "leadId" | "categorie", string>>;

export type ResultatTeleversement = { ok: true; id: string } | { ok: false; error: string };

async function messageErreur(res: Response): Promise<string> {
  const corps = (await res.json().catch(() => null)) as { error?: string } | null;
  if (corps?.error) return corps.error;
  if (res.status === 413) return "Fichier refusé : trop gros pour un envoi d'un bloc.";
  return `Erreur du serveur (${res.status})`;
}

/**
 * Téléverse UN fichier, de n'importe quel type et jusqu'à MAX_FICHIER_GO.
 * Gros fichier : morceaux de 8 Mo envoyés dans l'ordre ; un morceau qui échoue
 * (réseau coupé, serveur qui redémarre) est renvoyé 3 fois avant d'abandonner.
 * `onProgres` reçoit une fraction 0 → 1.
 * `options.idClient` (lot 5, L5-02) : clé d'idempotence créée sur l'appareil, passée telle quelle au serveur ; un
 * renvoi de la même clé rend le Document déjà reçu (aucun doublon, fichier pas renvoyé en morceaux).
 */
export async function televerserFichier(
  fichier: File,
  liens: LiensTeleversement,
  onProgres?: (fraction: number) => void,
  options: { idClient?: string } = {},
): Promise<ResultatTeleversement> {
  if (fichier.size > MAX_FICHIER_GO * 1024 ** 3) return { ok: false, error: `Plus de ${MAX_FICHIER_GO} Go` };
  try {
    if (fichier.size <= SEUIL_MORCEAUX) {
      const fd = new FormData();
      // Nom explicite : sinon Chrome envoie « Dossier/sous/a.jpg » pour un dossier choisi.
      fd.append("file", fichier, fichier.name.split(/[\\/]/).pop() || fichier.name);
      for (const [k, v] of Object.entries(liens)) if (v) fd.append(k, v);
      if (options.idClient) fd.append("idClient", options.idClient);
      const t0 = performance.now();
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (!res.ok) return { ok: false, error: await messageErreur(res) };
      const id = ((await res.json()) as { id: string }).id;
      onProgres?.(1);
      await pause((performance.now() - t0) * PART_PAUSE);
      return { ok: true, id };
    }

    const debut = await fetch("/api/upload/morceaux", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nom: fichier.name.split(/[\\/]/).pop() || fichier.name, taille: fichier.size, type: fichier.type, liens, ...(options.idClient ? { idClient: options.idClient } : {}) }),
    });
    if (!debut.ok) return { ok: false, error: await messageErreur(debut) };
    const reponseDebut = (await debut.json()) as { id: string; tailleMorceau: number; deja?: boolean };
    // Déjà reçu (même idClient) : le Document existe, rien à renvoyer.
    if (reponseDebut.deja) { onProgres?.(1); return { ok: true, id: reponseDebut.id }; }
    const { id, tailleMorceau } = reponseDebut;
    const base = `/api/upload/morceaux/${encodeURIComponent(id)}`;
    const nombre = Math.ceil(fichier.size / tailleMorceau);

    for (let i = 0; i < nombre; i++) {
      const morceau = fichier.slice(i * tailleMorceau, Math.min(fichier.size, (i + 1) * tailleMorceau));
      let erreur = "";
      for (let essai = 0; essai <= ATTENTES_ESSAIS_MS.length; essai++) {
        if (essai > 0) await new Promise((r) => setTimeout(r, ATTENTES_ESSAIS_MS[essai - 1]));
        const t0 = performance.now();
        const res = await fetch(`${base}?i=${i}`, { method: "PUT", body: morceau }).catch(() => null);
        if (res?.ok) { erreur = ""; await pause((performance.now() - t0) * PART_PAUSE); break; }
        erreur = res ? await messageErreur(res) : "Connexion perdue";
        // Erreur définitive (envoi expiré, refusé) : inutile de réessayer.
        if (res && res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) break;
      }
      if (erreur) {
        await fetch(base, { method: "DELETE" }).catch(() => null);
        return { ok: false, error: erreur };
      }
      onProgres?.((i + 1) / nombre);
    }

    const fin = await fetch(base, { method: "POST" });
    if (!fin.ok) return { ok: false, error: await messageErreur(fin) };
    return { ok: true, id: ((await fin.json()) as { id: string }).id };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Erreur inconnue" };
  }
}
