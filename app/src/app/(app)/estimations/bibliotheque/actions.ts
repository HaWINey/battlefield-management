"use server";
import { catalogueCommunVisible, ERREUR_CATALOGUE_COMMUN } from "@/lib/catalogue/visibilite";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { requireRole } from "@/lib/session";
import { RANG_SOURCE } from "@/lib/estimate/charger";
import { fournisseursDuCatalogue, idsActifs } from "@/lib/catalogue/fournisseurs";

const CHEMIN = "/estimations/bibliotheque";
const num = (fd: FormData, k: string): number | null => {
  const s = String(fd.get(k) ?? "").replace(",", ".").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Tâche type : un taux modifié à la main devient « MANUEL » (le recalibrage le remettra à « CALIBRE », R37). */
export async function majTache(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN", "OFFICE");
  const id = String(fd.get("id"));
  const { db } = await prismaOrg();
  const avant = await db.workTask.findUniqueOrThrow({ where: { id } });
  const taux = num(fd, "tauxProduction");
  const data = {
    ...(taux !== null && taux > 0 && taux !== Number(avant.tauxProduction) ? { tauxProduction: taux, tauxSource: "MANUEL" } : {}),
    ...(num(fd, "equipeOptimale") ? { equipeOptimale: Math.max(1, Math.round(num(fd, "equipeOptimale")!)) } : {}),
    ...(num(fd, "heuresMinimum") !== null ? { heuresMinimum: Math.max(0, num(fd, "heuresMinimum")!) } : {}),
    tempsSechageH: num(fd, "tempsSechageH"),
  };
  await db.workTask.update({ where: { id }, data });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimateur — tâche ${avant.code} modifiée${"tauxProduction" in data ? ` (taux ${Number(avant.tauxProduction)} → ${taux})` : ""}` });
  revalidatePath(CHEMIN);
}

/** Nouveau prix daté d'un matériau (facture, liste du fournisseur, manuel) — l'ancien reste dans l'historique. */
export async function ajouterPrixMateriau(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN", "OFFICE");
  const materialId = String(fd.get("materialId"));
  const prix = num(fd, "prix");
  if (!prix || prix <= 0) return;
  const source = ["FACTURE", "LISTE_FOURNISSEUR", "IMPORT_COMPTE_PRO", "WEB_PUBLIC", "MANUEL"].includes(String(fd.get("source"))) ? String(fd.get("source")) : "MANUEL";
  const vendorId = String(fd.get("vendorId") ?? "") || null;
  const { db, orgId } = await prismaOrg();
  // Matériau et fournisseur de l'organisation (jamais un id d'une autre).
  await db.material.findUniqueOrThrow({ where: { id: materialId }, select: { id: true } });
  if (vendorId) await db.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { id: true } });
  await db.vendorPrice.create({ data: { organizationId: orgId, materialId, vendorId, prixUnitaire: prix, valideDu: new Date(new Date().toISOString().slice(0, 10)), source, rangSource: RANG_SOURCE[source] ?? 5, note: String(fd.get("note") ?? "").slice(0, 300) || null } });
  await recordAudit({ entityType: "QUOTE", entityId: materialId, action: "UPDATE", user, summary: `Estimateur — prix ajouté : ${prix} $ (${source})` });
  revalidatePath(CHEMIN);
}

export async function majEquipement(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN", "OFFICE");
  const id = String(fd.get("id"));
  const { db } = await prismaOrg();
  await db.equipmentType.update({
    where: { id },
    data: { locationJour: num(fd, "locationJour"), locationSemaine: num(fd, "locationSemaine"), locationMois: num(fd, "locationMois"), tauxInterneJour: num(fd, "tauxInterneJour"), possede: fd.get("possede") === "on", petitOutil: fd.get("petitOutil") === "on" },
  });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: "Estimateur — équipement modifié" });
  revalidatePath(CHEMIN);
}

const CHAMPS_POLITIQUE = ["tauxHoraireCout", "repasParPersonneJour", "heuresParJour", "tailleEquipeMax", "markupMateriaux", "markupEquipement", "markupSousTraitance", "markupMainOeuvre", "margeBruteMinPct", "contingenceDefautPct", "mobilisationForfait", "prixMinimumProjet", "arrondi", "acomptePct", "rayonInclusKm", "coutKmCamion"] as const;
export async function majPolitique(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN");
  const id = String(fd.get("id"));
  const data: Record<string, number> = {};
  for (const c of CHAMPS_POLITIQUE) { const v = num(fd, c); if (v !== null && v >= 0) data[c] = c === "tailleEquipeMax" ? Math.max(1, Math.round(v)) : v; }
  const { db } = await prismaOrg();
  const avant = (await db.pricingPolicy.findUniqueOrThrow({ where: { id } })) as unknown as Record<string, unknown>;
  await db.pricingPolicy.update({ where: { id }, data });
  const changes = Object.fromEntries(Object.entries(data).filter(([k, v]) => Number(avant[k]) !== v).map(([k, v]) => [k, { from: String(Number(avant[k])), to: String(v) }]));
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimateur — politique de prix modifiée (${Object.keys(changes).length} champ(s))`, changes });
  revalidatePath(CHEMIN);
}

export async function majConstante(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN");
  const id = String(fd.get("id"));
  const v = num(fd, "valeur");
  if (v === null) return;
  const { db } = await prismaOrg();
  const c = await db.estimateConstant.update({ where: { id }, data: { valeur: v } });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Estimateur — constante ${c.cle} = ${v}` });
  revalidatePath(CHEMIN);
}

/** « Tester » un assemblage (R2/T12.2) : calcul avec ses valeurs par défaut (100 pour une mesure requise sans défaut). */
export async function testerAssemblage(code: string): Promise<{ ok: boolean; texte: string }> {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const a = await db.assembly.findFirst({ where: { code, actif: true }, orderBy: { version: "desc" } });
  if (!a) return { ok: false, texte: "Assemblage introuvable" };
  const { chargerCatalogue } = await import("@/lib/estimate/charger");
  const { estimer } = await import("@/lib/estimate/engine");
  const cat = await chargerCatalogue(a.typeSoumission as "EXTERIEUR" | "RENOVATION_INTERIEURE");
  const params = (a.parametres as { cle: string; type: string; defaut?: unknown }[]) ?? [];
  const mesures = Object.fromEntries(params.filter((p) => p.type === "nombre" && p.defaut === undefined).map((p) => [p.cle, 100]));
  const r = estimer(cat, { options: [{ numero: 1, titre: a.nom, inclusDansForfait: false, lignes: [{ assemblyCode: code, mesures }] }], facteurs: {}, maintenant: new Date().toISOString() });
  const o = r.options[0];
  const essai = Object.entries(mesures).map(([k, v]) => `${k} = ${v}`).join(", ") || "valeurs par défaut";
  return {
    ok: o.bloquants.length === 0,
    texte: `Essai (${essai}) : ${o.prix.avantTaxes.toLocaleString("fr-CA")} $ avant taxes · ${o.planification.jours} j · ${o.planification.heuresPersonne.toFixed(1)} h-p · marge ${o.prix.margeBrutePct} %${o.bloquants.length ? ` — ${o.bloquants.join(" · ")}` : ""}`,
  };
}

/** R37 — Applique le taux proposé par la calibration : tauxSource = CALIBRE ; l'ancien taux reste dans l'historique (AuditLog). */
export async function appliquerCalibration(fd: FormData) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN", "OFFICE");
  const code = String(fd.get("code"));
  const { proposerTaux } = await import("@/lib/estimate/calibration");
  const { db, orgId } = await prismaOrg();
  const [t, obs] = await Promise.all([
    db.workTask.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code } } }),
    db.taskProductivityObservation.findMany({ where: { workTaskCode: code } }),
  ]);
  const p = proposerTaux(obs.map((o) => ({ tauxNormalise: Number(o.tauxNormalise), heuresPersonne: Number(o.heuresPersonne), date: o.date.toISOString() })), new Date().toISOString());
  if (!p) return;
  await db.workTask.update({ where: { organizationId_code: { organizationId: orgId, code } }, data: { tauxProduction: p.taux, tauxSource: "CALIBRE", tauxEchantillons: p.retenues } });
  await recordAudit({ entityType: "QUOTE", entityId: t.id, action: "UPDATE", user, summary: `Estimateur — tâche ${code} recalibrée : ${Number(t.tauxProduction)} → ${p.taux} ${t.unite}/h (${p.retenues} observations${p.ecartees ? `, ${p.ecartees} écartée(s)` : ""})`, changes: { tauxProduction: { from: String(Number(t.tauxProduction)), to: String(p.taux) }, tauxSource: { from: t.tauxSource, to: "CALIBRE" } } });
  revalidatePath(CHEMIN);
}

/** R50 — Candidats du catalogue des fournisseurs pour un matériau (recherche par mots, classés par ressemblance). */
export async function chercherProduits(materialId: string, q: string) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole("ADMIN", "OFFICE");
  const { classer, facteurSuggere, jetons } = await import("@/lib/catalogue/correspondance");
  const { db, orgId } = await prismaOrg();
  if (!catalogueCommunVisible(orgId)) return []; // catalogue commun bâti par Exemple : opératrice seulement
  const m = await db.material.findUniqueOrThrow({ where: { id: materialId }, select: { nom: true, unite: true } });
  const texte = q.trim() || m.nom;
  const mots = jetons(texte).filter((t) => /[a-z]{3,}/.test(t)).sort((a, b) => b.length - a.length);
  if (!mots.length) return [];
  // Postgres ne compare pas sans accents : chercher le mot tel que tapé (« apprêt ») ET sans accents (« COMPOSE »).
  const brut = texte.split(/[\s,/]+/).filter((t) => /\p{L}{3,}/u.test(t)).sort((a, b) => b.length - a.length)[0] ?? mots[0];
  const variantes = [...new Set([brut, mots[0]])];
  // Produits PAS encore reliés par CETTE organisation (liens par organisation) ; fournisseurs actifs du catalogue commun.
  const dejaRelies = (await db.materialProductLink.findMany({ select: { productListingId: true } })).map((l) => l.productListingId);
  const fournisseurs = await fournisseursDuCatalogue();
  const candidats = await prisma.productListing.findMany({
    where: { actif: true, prix: { not: null }, id: { notIn: dejaRelies }, vendorId: { in: idsActifs(fournisseurs) }, OR: variantes.map((v) => ({ nomProduit: { contains: v, mode: "insensitive" as const } })) },
    select: { id: true, nomProduit: true, categorie: true, uniteVente: true, prix: true, source: true, recupereLe: true, url: true, vendorId: true },
    take: 400,
  });
  return classer(texte, candidats.map((c) => ({ ...c, prix: c.prix === null ? null : Number(c.prix) })), 10).map((c) => ({
    id: c.id, nomProduit: c.nomProduit, fournisseur: fournisseurs.get(c.vendorId)?.nom ?? "—", prix: c.prix, source: c.source, date: c.recupereLe.toISOString().slice(0, 10), url: c.url,
    score: c.score, facteur: facteurSuggere(m.unite, c.nomProduit, c.uniteVente),
  }));
}

/** R50 — Relie (ou délie, materialId null) un produit fournisseur à un matériau, avec le facteur de conversion. */
export async function lierProduit(listingId: string, materialId: string | null, facteur: number | null) {
  await exigerFonctionActive("estimateur_v2"); // module 13 R6 (fonction incluse, côté serveur)
  const user = await requireRole("ADMIN", "OFFICE");
  if (materialId && !(facteur && facteur > 0 && facteur < 1e6)) return { ok: false as const, error: "Facteur de conversion requis (unités du matériau dans une unité vendue)." };
  // ProductListing est commun (catalogue de la plateforme) ; le LIEN est à l'organisation (MaterialProductLink) :
  // chaque organisation relie (ou délie) le produit à SON matériau sans toucher aux liens des autres.
  const { db, orgId } = await prismaOrg();
  if (!catalogueCommunVisible(orgId)) return { ok: false as const, error: ERREUR_CATALOGUE_COMMUN };
  const p = await prisma.productListing.findUniqueOrThrow({ where: { id: listingId }, select: { nomProduit: true } });
  let code: string | null = null;
  if (materialId) {
    code = (await db.material.findUniqueOrThrow({ where: { id: materialId }, select: { code: true } })).code;
    await db.materialProductLink.upsert({
      where: { organizationId_productListingId: { organizationId: orgId, productListingId: listingId } },
      create: { organizationId: orgId, materialId, productListingId: listingId, facteurConversion: facteur },
      update: { materialId, facteurConversion: facteur },
    });
  } else {
    await db.materialProductLink.deleteMany({ where: { productListingId: listingId } });
  }
  await recordAudit({ entityType: "FOURNISSEUR", entityId: listingId, action: "UPDATE", user, summary: materialId ? `Produit « ${p.nomProduit} » relié au matériau ${code} (facteur ${facteur})` : `Produit « ${p.nomProduit} » délié de l'estimateur` });
  revalidatePath(CHEMIN);
  return { ok: true as const };
}
