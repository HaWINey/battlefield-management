import type { ClientType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { lireCsv } from "@/lib/fichiers/csv";

/**
 * Import de clients depuis un CSV (assistant de démarrage, module 13 R14). Aucun import de clients n'existait : lecture
 * par le lecteur CSV du navigateur de fichiers (lib/fichiers/csv.ts : « ; », « , » ou tabulation, guillemets, BOM).
 * En-têtes reconnus (français ou anglais, sans accents ni casse) ; une colonne « nom » est requise. Doublons : même
 * courriel déjà présent dans l'organisation (ou plus haut dans le fichier) → ignoré. 5 000 lignes au plus.
 */

export const MAX_LIGNES_IMPORT = 5000;

const ENTETES: Record<string, keyof LigneClient> = {
  nom: "name", name: "name", client: "name", "nom complet": "name", entreprise: "name",
  courriel: "email", email: "email", "adresse courriel": "email", "e-mail": "email", mail: "email",
  telephone: "phone", tel: "phone", phone: "phone", cellulaire: "phone", mobile: "phone",
  adresse: "address", address: "address", rue: "address",
  ville: "city", city: "city", municipalite: "city",
  "code postal": "postalCode", codepostal: "postalCode", postal: "postalCode", "postal code": "postalCode", zip: "postalCode",
  type: "type",
  notes: "notes", note: "notes", commentaire: "notes", commentaires: "notes",
};

export interface LigneClient {
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  type: ClientType;
  notes: string | null;
}

const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

function typeClient(v: string): ClientType {
  const t = normal(v);
  if (/commerc|entreprise|business/.test(t)) return "COMMERCIAL";
  if (/institut|municip|public/.test(t)) return "INSTITUTIONNEL";
  return "RESIDENTIEL";
}

export interface AnalyseImport {
  lignes: LigneClient[];
  erreurs: string[];
  colonnes: string[];
}

/** Lecture PURE du CSV → lignes de clients valides et erreurs (numéro de ligne du fichier). */
export function analyserCsvClients(texte: string): AnalyseImport {
  const g = lireCsv(texte ?? "");
  const [entete, ...corps] = g;
  const map = (entete ?? []).map((h) => ENTETES[normal(h)] ?? null);
  const colonnes = map.filter((x): x is keyof LigneClient => !!x);
  if (!map.includes("name")) return { lignes: [], erreurs: ["Colonne « nom » introuvable dans la première ligne."], colonnes };
  const lignes: LigneClient[] = [];
  const erreurs: string[] = [];
  corps.forEach((cellules, i) => {
    if (cellules.every((c) => !c.trim())) return;
    const brut: Partial<Record<keyof LigneClient, string>> = {};
    map.forEach((cle, j) => { if (cle && !brut[cle]) brut[cle] = (cellules[j] ?? "").trim(); });
    const name = (brut.name ?? "").slice(0, 200);
    if (!name) { erreurs.push(`Ligne ${i + 2} : nom vide.`); return; }
    const email = brut.email ? brut.email.toLowerCase().slice(0, 200) : "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { erreurs.push(`Ligne ${i + 2} : courriel invalide (${email.slice(0, 60)}).`); return; }
    const t = (k: keyof LigneClient, max = 300) => (brut[k] ? String(brut[k]).slice(0, max) || null : null);
    lignes.push({ name, email: email || null, phone: t("phone", 50), address: t("address"), city: t("city", 120), postalCode: t("postalCode", 20), type: typeClient(brut.type ?? ""), notes: t("notes", 2000) });
  });
  if (lignes.length > MAX_LIGNES_IMPORT) return { lignes: [], erreurs: [`Fichier trop long : ${lignes.length} clients (${MAX_LIGNES_IMPORT} au plus).`], colonnes };
  return { lignes, erreurs: erreurs.slice(0, 50), colonnes };
}

/** Importe dans l'organisation. Retourne les comptes (créés, doublons ignorés, erreurs). */
export async function importerClients(orgId: string, texte: string): Promise<{ crees: number; doublons: number; erreurs: string[] }> {
  const a = analyserCsvClients(texte);
  if (!a.lignes.length) return { crees: 0, doublons: 0, erreurs: a.erreurs.length ? a.erreurs : ["Aucun client à importer."] };
  const db = prismaPourOrg(prisma, orgId);
  const courriels = [...new Set(a.lignes.map((l) => l.email).filter((e): e is string => !!e))];
  const existants = new Set(
    courriels.length ? (await db.client.findMany({ where: { email: { in: courriels } }, select: { email: true } })).map((c) => c.email?.toLowerCase()) : [],
  );
  const vus = new Set<string>();
  let doublons = 0;
  const data = a.lignes.filter((l) => {
    if (!l.email) return true;
    if (existants.has(l.email) || vus.has(l.email)) { doublons++; return false; }
    vus.add(l.email);
    return true;
  }).map((l) => ({ ...l, organizationId: orgId }));
  let crees = 0;
  for (let i = 0; i < data.length; i += 500) crees += (await db.client.createMany({ data: data.slice(i, i + 500) })).count;
  return { crees, doublons, erreurs: a.erreurs };
}
