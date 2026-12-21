"use server";

import { reglagesDe } from "@/lib/reglages";
import { lireReponse, verifierDemande, type ArticleDemande } from "@/lib/fournisseurs/demande-prix";
import { cleDesabonne, cleDesabonneCourriel, enregistrerReponse, prismaDeDemande } from "@/lib/fournisseurs/demande-prix-serveur";
import { organisationDisponible, resultatIndisponible } from "@/lib/organisation/statut";

const MAX_OCTETS = 15 * 1024 * 1024;

/** Page publique (lien signé) : le fournisseur inscrit ses prix et/ou dépose sa soumission. */
export async function repondreDemandePrix(id: string, sig: string, fd: FormData): Promise<{ ok: boolean; error?: string; prix?: number }> {
  if (!verifierDemande(id, sig)) return { ok: false, error: "Lien invalide" };
  // Page publique : l'organisation vient de la demande (lien signé), pas de la session.
  const ctx = await prismaDeDemande(id);
  if (ctx && !(await organisationDisponible(ctx.orgId))) return resultatIndisponible(); // module 13 R15/R17
  const d = ctx && (await ctx.db.supplierPriceRequest.findUnique({ where: { id }, select: { articles: true, statut: true } }));
  if (!d || d.statut === "ANNULEE") return { ok: false, error: "Cette demande n'est plus active." };
  const champs: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") champs[k] = v.slice(0, 2000);
  const f = fd.get("fichier");
  const fichier = f instanceof File && f.size > 0 ? f : null;
  if (fichier && fichier.size > MAX_OCTETS) return { ok: false, error: "Fichier trop gros (15 Mo au plus)." };
  if (fichier) champs._fichier = "1";
  const r = lireReponse(champs, d.articles as unknown as ArticleDemande[]);
  if (!r.ok) return r;
  return enregistrerReponse(id, r.reponse, fichier ? { nom: fichier.name, data: Buffer.from(await fichier.arrayBuffer()) } : null);
}

/** Désabonnement (LCAP) : plus aucune demande de prix à l'adresse du fournisseur ; la demande est annulée. */
export async function desabonnerFournisseur(id: string, sig: string): Promise<{ ok: boolean; error?: string }> {
  if (!verifierDemande(id, sig)) return { ok: false, error: "Lien invalide" };
  const ctx = await prismaDeDemande(id);
  if (ctx && !(await organisationDisponible(ctx.orgId))) return resultatIndisponible(); // module 13 R15/R17
  const d = ctx && (await ctx.db.supplierPriceRequest.findUnique({ where: { id }, select: { vendorId: true, courriel: true } }));
  if (!ctx || !d) return { ok: false, error: "Demande introuvable" };
  const maintenant = new Date().toISOString();
  const reglages = reglagesDe(ctx.orgId);
  for (const key of [cleDesabonne(d.vendorId), cleDesabonneCourriel(d.courriel)]) await reglages.ecrire(key, maintenant);
  await ctx.db.supplierPriceRequest.update({ where: { id }, data: { statut: "ANNULEE" } });
  return { ok: true };
}
