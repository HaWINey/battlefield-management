/**
 * R53 — Envoi d'une demande de prix à un fournisseur et enregistrement de sa réponse (côté serveur).
 * La réponse devient des prix datés (VendorPrice LISTE_FOURNISSEUR, rang 2) et la règle de livraison du fournisseur.
 */
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { sendEmail } from "@/lib/gmail";
import { nouvelleCle, stockage } from "@/lib/storage";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { journal } from "@/lib/journal";
import { nomExpediteur } from "@/lib/partenaires/gabarits";
import { identiteExpediteur, adressePostaleManquante } from "@/lib/actions/partenaire-followup";
import { courrielDemandePrix, lienDesabonnementFournisseur, lienReponse, type ArticleDemande, type ReponseFournisseur } from "./demande-prix";
import { urlApp } from "@/lib/config/url-app";

export const cleDesabonne = (vendorId: string) => `fournisseur:desabonne:${vendorId}`;
export const cleDesabonneCourriel = (courriel: string) => `fournisseur:desabonne-courriel:${courriel.trim().toLowerCase()}`;

/**
 * Organisation d'une demande de prix lue SANS session (page publique /fournisseur/prix/<id>/<sig>, lien signé) :
 * c'est la ligne trouvée qui donne l'organisation (étape 7, lot 2), jamais getOrgId() à l'aveugle. SQL brut sur la
 * clé primaire (la garde exige une organisation pour lire SupplierPriceRequest) ; null = demande inconnue.
 */
export async function orgDeDemande(id: string): Promise<string | null> {
  const [l] = await prismaPlateforme.$queryRaw<{ organizationId: string }[]>`SELECT "organizationId" FROM "SupplierPriceRequest" WHERE id = ${id}`;
  return l?.organizationId ?? null;
}

/** Client Prisma de l'organisation de la demande (page publique) ; null = demande inconnue. */
export async function prismaDeDemande(id: string) {
  const orgId = await orgDeDemande(id);
  return orgId ? { db: prismaPourOrg(prisma, orgId), orgId } : null;
}

export async function envoyerDemandePrix(o: {
  vendorId: string; courriel: string; contactNom: string | null; articles: ArticleDemande[]; adresseLivraison: string | null; dateSouhaitee: string | null;
  message: string | null; estimateId: string | null; envoyePar: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const v = await db.vendor.findUnique({ where: { id: o.vendorId }, select: { id: true, nom: true, courriel: true } });
  if (!v) return { ok: false, error: "Fournisseur introuvable" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.courriel)) return { ok: false, error: "Courriel invalide" };
  if (!o.articles.length) return { ok: false, error: "Choisissez au moins un matériau." };
  if (adressePostaleManquante()) return { ok: false, error: "ADRESSE_POSTALE_OPERATRICE manquante (pied de courriel obligatoire)." };
  // LCAP : le désabonnement vaut pour l'ADRESSE (et pour l'adresse de la fiche si c'est elle qui s'est désabonnée).
  const desabonnes = await (await reglagesOrg()).parCles([cleDesabonneCourriel(o.courriel), cleDesabonne(v.id)]);
  if (desabonnes.some((x) => x.key === cleDesabonneCourriel(o.courriel)) || (desabonnes.length && o.courriel.toLowerCase() === (v.courriel ?? "").toLowerCase()))
    return { ok: false, error: `${o.courriel} a demandé à ne plus recevoir nos demandes de prix.` };
  const d = await db.supplierPriceRequest.create({
    data: {
      organizationId: orgId, vendorId: v.id, courriel: o.courriel, articles: o.articles as unknown as Prisma.InputJsonValue, adresseLivraison: o.adresseLivraison, message: o.message,
      dateSouhaitee: o.dateSouhaitee ? new Date(`${o.dateSouhaitee}T12:00:00Z`) : null, estimateId: o.estimateId, envoyePar: o.envoyePar,
    },
  });
  const identite = await identiteExpediteur();
  const c = courrielDemandePrix({
    fournisseur: v.nom, contactNom: o.contactNom, articles: o.articles, adresseLivraison: o.adresseLivraison, dateSouhaitee: o.dateSouhaitee, message: o.message,
    lien: lienReponse(d.id), identite, lienDesabonnement: lienDesabonnementFournisseur(d.id),
  });
  try {
    await sendEmail({ to: o.courriel, subject: c.sujet, html: c.html, text: c.texte, fromName: nomExpediteur(identite), envoi: { categorie: "PARTENAIRE", source: "demande de prix fournisseur" } });
  } catch (e) {
    await db.supplierPriceRequest.delete({ where: { id: d.id } });
    journal.error("[demande-prix-fournisseur] envoi", (e as Error).message);
    return { ok: false, error: `Envoi impossible : ${(e as Error).message}` };
  }
  return { ok: true, id: d.id };
}

/** Réponse du fournisseur (page publique) : prix datés + règle de livraison + alerte à l'admin. */
export async function enregistrerReponse(id: string, r: ReponseFournisseur, fichier: { nom: string; data: Buffer } | null): Promise<{ ok: boolean; error?: string; prix?: number }> {
  const ctx = await prismaDeDemande(id);
  if (!ctx) return { ok: false, error: "Cette demande n'est plus active." };
  const { db, orgId } = ctx;
  const d = await db.supplierPriceRequest.findUnique({ where: { id }, include: { vendor: { select: { id: true, nom: true } } } });
  if (!d || d.statut === "ANNULEE") return { ok: false, error: "Cette demande n'est plus active." };
  let garde: { fichier: string; nom: string } | null = null;
  if (fichier) {
    const ext = (path.extname(fichier.nom).toLowerCase().match(/^\.(pdf|png|jpe?g|xlsx?|csv|docx?)$/) ?? [""])[0];
    if (!ext) return { ok: false, error: "Format de fichier non accepté (PDF, image, Excel, Word ou CSV)." };
    const nom = await nouvelleCle(`fournisseur-${d.vendorId}-${Date.now()}-${randomBytes(4).toString("hex")}${ext}`, orgId);
    await stockage(orgId).put(nom, fichier.data);
    garde = { fichier: nom, nom: fichier.nom.slice(0, 160) };
  }
  const jour = new Date(); jour.setUTCHours(12, 0, 0, 0);
  const articles = d.articles as unknown as ArticleDemande[];
  // Une nouvelle réponse REMPLACE la précédente (correction d'une faute de frappe, prix retiré).
  await db.vendorPrice.deleteMany({ where: { vendorId: d.vendorId, note: { startsWith: `Demande de prix ${d.id}` } } });
  const ecarts: string[] = [];
  for (const [materialId, p] of Object.entries(r.prix)) {
    const art = articles.find((a) => a.materialId === materialId);
    if (!art) continue;
    // Garde-fou : prix plus de 3 fois plus haut ou plus bas que les autres prix connus → signalé à l'admin (mauvaise unité?).
    const autres = await db.vendorPrice.findMany({ where: { materialId, NOT: { vendorId: d.vendorId } }, select: { prixUnitaire: true }, take: 20 });
    const ref = autres.map((x) => Number(x.prixUnitaire)).sort((a, b) => a - b)[Math.floor(autres.length / 2)];
    if (ref && (p.prix > ref * 3 || p.prix < ref / 3)) ecarts.push(`${art.nom} ${p.prix} $/${art.unite} (autres ≈ ${ref})`);
    await db.vendorPrice.create({ data: { organizationId: orgId, materialId, vendorId: d.vendorId, prixUnitaire: new Prisma.Decimal(p.prix), valideDu: jour, source: "LISTE_FOURNISSEUR", rangSource: 2, note: `Demande de prix ${d.id}${p.note ? ` — ${p.note}` : ""}`.slice(0, 300) } });
  }
  const L = r.livraison;
  if (L.fraisFixe !== null || L.fraisParTonne !== null) {
    // Seulement les champs remplis : un champ laissé vide ne efface pas une valeur déjà connue.
    const data = {
      ...(L.fraisFixe !== null ? { fraisFixe: new Prisma.Decimal(L.fraisFixe) } : {}),
      ...(L.fraisParTonne !== null ? { fraisParTonne: new Prisma.Decimal(L.fraisParTonne) } : {}),
      ...(L.capaciteTonnes !== null ? { capaciteTonnes: new Prisma.Decimal(L.capaciteTonnes) } : {}),
      ...(L.gratuitAuDela !== null ? { gratuitAuDela: new Prisma.Decimal(L.gratuitAuDela) } : {}),
      ...(L.delaiJours !== null ? { delaiJours: L.delaiJours } : {}),
    };
    await db.vendorDeliveryRule.upsert({ where: { vendorId: d.vendorId }, create: { organizationId: orgId, vendorId: d.vendorId, ...data }, update: data });
  }
  await db.supplierPriceRequest.update({
    where: { id }, data: { statut: "REPONDUE", reponduLe: new Date(), reponse: r as unknown as Prisma.InputJsonValue, ...(garde ? { fichier: garde.fichier, fichierNom: garde.nom } : {}) },
  });
  const n = Object.keys(r.prix).length;
  const recent = d.reponduLe && Date.now() - d.reponduLe.getTime() < 3_600_000;
  // Audit 2e organisation (C3) : notification (cloche) et alerte dans la compagnie du FOURNISSEUR (page publique, sans
  // session) ; texterAdmin ne texte l'admin que si cette compagnie est l'opératrice (sinon : avis à ses administrateurs).
  await avecOrganisation(orgId, async () => {
    if (ecarts.length) await texterAdminSeulement(`⚠ Prix à vérifier (mauvaise unité?) chez ${d.vendor.nom} : ${ecarts.slice(0, 3).join(" ; ")}`).catch(() => null);
    if (!recent) await texterAdminSeulement(`${d.vendor.nom} a répondu à la demande de prix : ${n} prix${garde ? " + soumission jointe" : ""}. ${(process.env.AUTH_URL ?? "https://crm.example.com").replace(/\/$/, "")}/fournisseurs/${d.vendorId}`).catch(() => null);
  });
  return { ok: true, prix: n };
}
