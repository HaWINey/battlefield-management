/**
 * Import des permis de la Ville de Québec (lib/scrapers/permis-quebec.ts) dans PermisSignal.
 * AJOUT SEULEMENT : un permis déjà connu n'est jamais modifié (son statut de suivi est gardé).
 * Automatique une fois par jour (worker /poll, après 4 h heure de Québec) — désactivable par
 * PERMIS_AUTO=false. Le fichier source est public (CC-BY 4.0) et sans données personnelles.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { heureQuebec } from "@/lib/heures-silence";
import { lirePermisQuebec } from "@/lib/scrapers/permis-quebec";

export const CLE_DERNIER_IMPORT = "permis:dernier-import";
export const JOURS_PAR_DEFAUT = 180;

export interface IssueImportPermis {
  at: string;
  lues: number;
  retenus: number;
  nouveaux: number;
  erreur?: string;
}

export async function dernierImportPermis(): Promise<IssueImportPermis | null> {
  const s = await (await reglagesOrg()).lire(CLE_DERNIER_IMPORT);
  try { return s !== null ? (JSON.parse(s) as IssueImportPermis) : null; } catch { return null; }
}

async function memoriser(i: IssueImportPermis) {
  const value = JSON.stringify(i);
  await (await reglagesOrg()).ecrire(CLE_DERNIER_IMPORT, value);
}

export async function importerPermis(jours = JOURS_PAR_DEFAUT): Promise<IssueImportPermis> {
  const at = new Date().toISOString();
  try {
    // PERMIS_CSV_URL : copie locale du fichier (bancs d'essai sans internet) ; défaut = Données Québec.
    const { retenus, lues } = await lirePermisQuebec(jours, process.env.PERMIS_CSV_URL || undefined);
    let nouveaux = 0;
    for (let i = 0; i < retenus.length; i += 500) {
      const { db, orgId } = await prismaOrg();
      const r = await db.permisSignal.createMany({ data: retenus.slice(i, i + 500).map((p) => ({ ...p, organizationId: orgId })), skipDuplicates: true });
      nouveaux += r.count;
    }
    const issue = { at, lues, retenus: retenus.length, nouveaux };
    await memoriser(issue);
    return issue;
  } catch (e) {
    const issue = { at, lues: 0, retenus: 0, nouveaux: 0, erreur: (e as Error).message.slice(0, 300) };
    await memoriser(issue);
    throw e;
  }
}

let enCours = false;

/** Appelé à chaque passage du worker : un import par jour, après 4 h (heure de Québec). */
export async function permisAutoQuotidien(maintenant = new Date()): Promise<void> {
  if ((process.env.PERMIS_AUTO ?? "true").toLowerCase() === "false" || process.env.NODE_ENV === "test") return;
  if (heureQuebec(maintenant) < 4) return;
  const d = await dernierImportPermis();
  const jour = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(x);
  if (d && jour(new Date(d.at)) === jour(maintenant)) return;
  if (enCours) return;
  enCours = true;
  try { await importerPermis(); } finally { enCours = false; }
}
