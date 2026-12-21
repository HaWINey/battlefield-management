/**
 * R54 — Chargement des alertes de prix (page Estimations) et avis quotidien à l'admin (texto) des NOUVELLES hausses.
 */
import { prisma, sqlOrg } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { idReglage, reglagesDe } from "@/lib/reglages";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { chargerCatalogue } from "./charger";
import { fournisseursDuCatalogue } from "@/lib/catalogue/fournisseurs";
import { cleHausse, hausses, specials, type EstimationAlerte, type Hausse, type Special } from "./alertes-prix";
import type { Catalogue, ResultatEstimation, TypeSoumission } from "./types";
import { urlApp } from "@/lib/config/url-app";

export async function chargerAlertesPrix(): Promise<{ hausses: Hausse[]; specials: Special[] }> {
  const orgId = await getOrgId();
  const estimations = await (await prismaOrg()).db.estimate.findMany({ where: { quoteId: { not: null } }, select: { id: true, titre: true, typeSoumission: true, quoteId: true, resultat: true } });
  if (!estimations.length) return { hausses: [], specials: [] };
  const quotes = await (await prismaOrg()).db.quote.findMany({ where: { id: { in: estimations.map((e) => e.quoteId!) } }, select: { id: true, numero: true, status: true } });
  const liste: EstimationAlerte[] = estimations.flatMap((e) => {
    const q = quotes.find((x) => x.id === e.quoteId);
    if (!q || !e.resultat || q.status === "REFUSE" || q.status === "EXPIRE") return [];
    return [{ id: e.id, titre: e.titre, typeSoumission: e.typeSoumission, quoteNumero: q.numero, signee: q.status === "ACCEPTE", resultat: e.resultat as unknown as ResultatEstimation }];
  });
  const types = [...new Set(liste.filter((e) => !e.signee).map((e) => e.typeSoumission))];
  const catalogues: Record<string, Catalogue> = {};
  for (const t of types) catalogues[t] = await chargerCatalogue(t as TypeSoumission, new Date(), orgId);
  // Produits en spécial reliés à un matériau de l'organisation (liens par organisation, MaterialProductLink).
  const liens = liste.some((e) => e.signee)
    ? await prismaPourOrg(prisma, orgId).materialProductLink.findMany({
        where: { productListing: { actif: true, enSpecial: true, prix: { not: null } } },
        select: { facteurConversion: true, material: { select: { code: true } }, productListing: { select: { prix: true, prixRegulier: true, nomProduit: true, url: true, vendorId: true } } },
      })
    : [];
  const fournisseurs = liens.length ? await fournisseursDuCatalogue() : new Map<string, { nom: string; actif: boolean }>();
  const enSpecial = liens.filter((l) => fournisseurs.get(l.productListing.vendorId)?.actif);
  return {
    hausses: hausses(liste, catalogues),
    specials: specials(liste, enSpecial.map(({ productListing: p, facteurConversion, material }) => {
      const f = Number(facteurConversion) || 1;
      return { materialCode: material.code, nomProduit: p.nomProduit, fournisseur: fournisseurs.get(p.vendorId)!.nom, prixParUnite: Number(p.prix) / f, prixRegulierParUnite: p.prixRegulier === null ? null : Number(p.prixRegulier) / f, url: p.url };
    })),
  };
}

const CLE_JOUR = "alertes-prix:jour";
const CLE_PREVENUES = "alertes-prix:prevenues";

/** Une fois par jour (après 7 h, heure de Québec) : texto à l'admin pour les hausses pas encore signalées. */
export async function alertesPrixQuotidiennes(maintenant = new Date()): Promise<number> {
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(maintenant);
  const heure = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "numeric", hourCycle: "h23" }).format(maintenant));
  if (heure < 7) return 0;
  // Réservation atomique du jour : deux passages simultanés du worker n'envoient pas deux textos.
  // Réglages de l'organisation active (lot 6).
  const orgId = await getOrgId();
  const reglages = reglagesDe(orgId);
  const pris = await sqlOrg(orgId).$executeRaw`
    insert into "AppSetting"("organizationId", key, value) values (${orgId}, ${CLE_JOUR}, ${jour})
    on conflict ("organizationId", key) do update set value = excluded.value where "AppSetting".value <> excluded.value`;
  if (!pris) return 0;
  let h: Awaited<ReturnType<typeof chargerAlertesPrix>>["hausses"];
  try {
    h = (await chargerAlertesPrix()).hausses;
  } catch (e) {
    await prismaPourOrg(prisma, orgId).appSetting.update({ where: idReglage(orgId, CLE_JOUR), data: { value: "" } }).catch(() => null); // réessai au prochain passage
    throw e;
  }
  const deja = new Set<string>(JSON.parse((await reglages.lire(CLE_PREVENUES)) ?? "[]"));
  const nouvelles = h.filter((x) => !deja.has(cleHausse(x)));
  if (!nouvelles.length) return 0;
  const soumissions = [...new Set(nouvelles.map((x) => x.quoteNumero ?? x.titre))];
  await texterAdminSeulement(`Hausse de prix (> 5 %) sur ${nouvelles.length} matériau(x) de ${soumissions.length} soumission(s) non signée(s) : ${soumissions.slice(0, 4).join(", ")}. À revoir avant la signature : ${urlApp()}/estimations`);
  const toutes = [...deja, ...nouvelles.map(cleHausse)].slice(-500);
  await reglages.ecrire(CLE_PREVENUES, JSON.stringify(toutes));
  return nouvelles.length;
}
