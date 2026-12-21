/**
 * L4-07 — « File du jour » (code PUR) : les leads à traiter, un après l'autre, tirés du Bilan (lib/tableau-bord/bilan.ts).
 * Aucune nouvelle logique de tri : ordre du Bilan (urgent, puis à appeler, chacun déjà trié par score), un lead une fois.
 * Seuls les éléments reliés à un lead entrent (un RDV de client sans lead, non). Les leads archivés, bidon ou désabonnés
 * sont retirés (`garderPourFile`), même si le Bilan les montrait.
 */
import type { BilanFunnel, Item } from "./bilan";
import { raisonBidon } from "./bilan-regles";

/** Listes du Bilan qui alimentent la file (onglets « Urgent » et « À appeler »). */
export type ListeFile = "urgent" | "aContacter" | "tout";

export function lireListeFile(v: string | null | undefined): ListeFile {
  return v === "urgent" || v === "aContacter" ? v : "tout";
}

export type ElementFile = Item & { leadId: string };

/** Leads de la file, dans l'ordre du Bilan, sans doublon. */
export function extraireFile(bilan: Pick<BilanFunnel, "urgent" | "aContacter">, liste: ListeFile = "tout"): ElementFile[] {
  const sources = liste === "urgent" ? [bilan.urgent] : liste === "aContacter" ? [bilan.aContacter] : [bilan.urgent, bilan.aContacter];
  const vus = new Set<string>();
  const res: ElementFile[] = [];
  for (const items of sources) {
    for (const it of items) {
      if (!it.leadId || vus.has(it.leadId)) continue;
      vus.add(it.leadId);
      res.push(it as ElementFile);
    }
  }
  return res;
}

export interface LeadPourFile {
  title: string;
  description: string | null;
  details: unknown;
  phone: string | null;
  archivedAt: Date | null;
  optOut: boolean;
}

/** Le lead peut-il être dans la file ? (pas archivé, pas bidon, pas désabonné) */
export function garderPourFile(l: LeadPourFile | null | undefined): boolean {
  if (!l || l.archivedAt || l.optOut) return false;
  return !raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone });
}

/** Retire de la file le lead courant (geste fait) ou le remet à la fin (« Passer »). */
export function avancerFile(ids: string[], geste: "fait" | "passe"): string[] {
  if (!ids.length) return ids;
  const [premier, ...reste] = ids;
  return geste === "passe" ? [...reste, premier] : reste;
}
