/**
 * Outils MCP « catalogue des fournisseurs » pour bâtir les soumissions (estimateur V2) :
 *  - chercher_produits : produits des fournisseurs (ProductListing : Patrick Morin, Pavé Sélect…) avec leur prix ;
 *  - materiaux_estimateur : matériaux de l'estimateur (Material), leurs prix retenus et les produits reliés ;
 *  - lier_produit_materiau : relie un produit à un matériau → son prix sert dans les calculs (comme la
 *    bibliothèque /estimations/bibliotheque, action lierProduit) ;
 *  - enregistrer_prix_materiau / creer_materiau / enregistrer_tarif_equipement : Claude garde les coûts qu'il trouve
 *    (facture, soumission ou liste d'un fournisseur, site web, prix donné par l'admin) pour les prochaines soumissions.
 *    Source et provenance OBLIGATOIRES : jamais un prix inventé ou « estimé ».
 * Dans le moteur, un matériau est identifié par son CODE (charger.ts) : c'est aussi la « ref » d'un ajustement.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { catalogueCommunVisible, ERREUR_CATALOGUE_COMMUN } from "@/lib/catalogue/visibilite";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { libelleGrilleInterne } from "@/lib/organisation/voix";
import type { McpTool } from "@/lib/mcp/tools";
import { RANG_SOURCE } from "@/lib/estimate/charger";
import { fournisseursDuCatalogue } from "@/lib/catalogue/fournisseurs";

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const nb = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
};
const num = (d: Prisma.Decimal | number | null | undefined): number | null => (d == null ? null : Number(d));

const ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ";
const SANS = "aaaaaaceeeeiiiinooooouuuuyyoa";
export const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Ids des produits actifs dont le texte (nom, marque, catégorie, SKU) contient CHAQUE mot, SANS tenir compte des
 * accents ni de la casse (« polyuréthane » trouve « Vernis polyurethane »). Le filtre « début de mot » vient après.
 */
async function idsParMots(mots: string[]): Promise<string[]> {
  const texte = Prisma.sql`translate(lower(coalesce("nomProduit",'') || ' ' || coalesce(marque,'') || ' ' || coalesce(categorie,'') || ' ' || sku), ${ACCENTS}, ${SANS})`;
  const conditions = mots.map((m) => Prisma.sql`${texte} like ${"%" + sansAccent(m).replace(/[%_\\]/g, "") + "%"}`);
  const rows = await prisma.$queryRaw<{ id: string }[]>`select id from "ProductListing" where actif and ${Prisma.join(conditions, " and ")} limit 2000`;
  return rows.map((r) => r.id);
}

export const OUTILS_CATALOGUE: McpTool[] = [
  {
    name: "chercher_produits",
    description:
      "Catalogue des fournisseurs (Patrick Morin : tout le catalogue de leur site, ~13 500 produits, prix détail en ligne ; Pavé Sélect…) : cherche des produits par mots entiers (tous requis ; « mot* » = début de mot ; ex. « coulis sans sable », « vernis uréthane », « lame diamant »). " +
      "Retourne id, SKU, nom, marque, catégorie, prix avant taxes (spécial compris), unité de vente, fournisseur, lien et le matériau de l'estimateur déjà relié. " +
      "Pour qu'un prix serve dans une soumission : lier_produit_materiau (ou ajustement « prixUnitaire » sur la ligne). Ne jamais inventer un prix absent du catalogue.",
    inputSchema: {
      type: "object",
      required: ["recherche"],
      properties: {
        recherche: { type: "string", description: "Mots à chercher (tous doivent apparaître)" },
        fournisseur: { type: "string", description: "Nom du fournisseur (ex. « Patrick Morin »)" },
        categorie: { type: "string", description: "Mot dans la catégorie du fournisseur (ex. « Peinture », « Céramique »)" },
        avecPrix: { type: "boolean", description: "Seulement les produits avec un prix (défaut vrai)" },
        limite: { type: "number", description: "Défaut 25, max 100" },
      },
    },
    handler: async (a) => {
      const recherche = s(a.recherche);
      // Catalogue commun (ProductListing global) ; le matériau relié est celui de l'organisation (MaterialProductLink).
      const { db, orgId } = await prismaOrg();
      if (!catalogueCommunVisible(orgId)) return { error: ERREUR_CATALOGUE_COMMUN };
      const motsBruts = recherche.split(/\s+/).map((m) => m.trim().replace(/\*$/, "")).filter((m) => m.length >= 2).slice(0, 8);
      if (!motsBruts.length) return { error: "recherche requise (au moins un mot de 2 lettres)" };
      const ids = await idsParMots(motsBruts);
      const limite = Math.min(100, Math.max(1, Math.round(nb(a.limite) ?? 25)));
      const fournisseurs = await fournisseursDuCatalogue();
      const filtreFournisseur = s(a.fournisseur).toLowerCase(); // comme `contains` insensible à la casse (ILIKE)
      const trouves = await prisma.productListing.findMany({
        where: {
          actif: true,
          id: { in: ids },
          AND: [
            filtreFournisseur ? { vendorId: { in: [...fournisseurs].filter(([, v]) => v.nom.toLowerCase().includes(filtreFournisseur)).map(([id]) => id) } } : {},
            s(a.categorie) ? { categorie: { contains: s(a.categorie), mode: "insensitive" } } : {},
            a.avecPrix === false ? {} : { prix: { not: null } },
          ],
        },
        orderBy: [{ enSpecial: "desc" }, { prix: "asc" }],
        take: 1000,
        select: {
          id: true, sku: true, nomProduit: true, marque: true, categorie: true, prix: true, prixRegulier: true, enSpecial: true, disponible: true,
          uniteVente: true, url: true, source: true, recupereLe: true, vendorId: true,
        },
      });
      // Début de mot exigé (« coulis » ne ramène pas « coulissant »… sauf si on cherche « coulis* »).
      const debutMot = recherche.split(/\s+/).filter((m) => m.length >= 2).slice(0, 8).map((m) => {
        const brut = m.replace(/\*$/, "");
        const motif = brut.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^a-z0-9])${motif}${m.endsWith("*") ? "" : "(s|x|e|es)?(?![a-z])"}`, "i");
      });
      const produits = trouves
        .filter((p) => debutMot.every((r) => r.test(sansAccent(`${p.nomProduit} ${p.marque ?? ""} ${p.categorie ?? ""} ${p.sku}`))))
        .slice(0, limite);
      const liens = new Map(
        (await db.materialProductLink.findMany({ where: { productListingId: { in: produits.map((p) => p.id) } }, include: { material: { select: { code: true, nom: true, unite: true } } } }))
          .map((l) => [l.productListingId, l]),
      );
      return {
        nombre: produits.length,
        produits: produits.map((p) => ({
          id: p.id, sku: p.sku, nom: p.nomProduit, marque: p.marque, categorie: p.categorie, fournisseur: fournisseurs.get(p.vendorId)?.nom ?? "—",
          prix: num(p.prix), prixRegulier: num(p.prixRegulier), enSpecial: p.enSpecial, disponible: p.disponible, uniteVente: p.uniteVente,
          source: p.source, prixLuLe: p.recupereLe.toISOString().slice(0, 10), lien: p.url,
          materiauRelie: ((l) => (l ? { code: l.material.code, nom: l.material.nom, unite: l.material.unite, facteurConversion: num(l.facteurConversion) } : null))(liens.get(p.id)),
        })),
      };
    },
  },
  {
    name: "materiaux_estimateur",
    description:
      "Matériaux de l'estimateur V2 (codes utilisés par les recettes) : code, nom, unité, unité d'achat, prix connus (grille, listes, produits reliés) et produits reliés. " +
      "`sansPrix: true` = seulement ceux qui n'ont aucun prix (à relier avec chercher_produits + lier_produit_materiau). " +
      "Sans `recherche` : liste COURTE (code, nom, unité, meilleur prix, nombre de prix) ; avec `recherche`, ou `detail: true`, tous les prix connus de chaque matériau.",
    inputSchema: {
      type: "object",
      properties: {
        recherche: { type: "string", description: "Mot dans le code ou le nom" },
        sansPrix: { type: "boolean" },
        detail: { type: "boolean", description: "Tous les prix connus de chaque matériau (réponse longue)" },
        limite: { type: "number", description: "Défaut 50, max 300" },
      },
    },
    handler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const grille = libelleGrilleInterne(orgId === ORG_OPERATEUR_ID);
      const q = s(a.recherche);
      const mats = await db.material.findMany({
        where: {
          actif: true,
          ...(q ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { nom: { contains: q, mode: "insensitive" } }] } : {}),
        },
        orderBy: { code: "asc" },
        // « sansPrix » : filtrer sur TOUS les matériaux avant de limiter (sinon ceux après les 50 premiers codes manquaient).
        take: a.sansPrix === true ? 2000 : Math.min(300, Math.max(1, Math.round(nb(a.limite) ?? 50))),
        include: {
          prix: { where: { OR: [{ valideAu: null }, { valideAu: { gte: new Date() } }] }, orderBy: { valideDu: "desc" }, take: 5, include: { vendor: { select: { nom: true } } } },
          liensProduits: { where: { productListing: { actif: true } }, include: { productListing: { select: { nomProduit: true, sku: true, prix: true, source: true, recupereLe: true, vendorId: true } } } },
        },
      });
      const fournisseurs = mats.some((m) => m.liensProduits.length) ? await fournisseursDuCatalogue() : new Map<string, { nom: string }>();
      const lignes = mats.map((m) => {
        const prix = [
          ...m.prix.map((p) => ({ origine: p.vendor?.nom ?? grille, prixUnitaire: Number(p.prixUnitaire), date: p.valideDu.toISOString().slice(0, 10), source: p.source })),
          ...m.liensProduits.filter((l) => l.productListing.prix != null).map(({ productListing: p, facteurConversion }) => ({
            origine: `${fournisseurs.get(p.vendorId)?.nom ?? "—"} — ${p.nomProduit} (SKU ${p.sku})`,
            prixUnitaire: Math.round((Number(p.prix) / (Number(facteurConversion) || 1)) * 10000) / 10000,
            date: p.recupereLe.toISOString().slice(0, 10), source: p.source,
          })),
        ];
        return { code: m.code, nom: m.nom, categorie: m.categorie, unite: m.unite, uniteAchat: m.uniteAchat, prix, nbProduitsRelies: m.liensProduits.length };
      });
      if (a.sansPrix === true) return lignes.filter((l) => !l.prix.length).slice(0, Math.min(300, Math.max(1, Math.round(nb(a.limite) ?? 300))));
      if (q || a.detail === true) return lignes;
      // Liste courte : le prix le plus bas connu suffit pour choisir ; le détail vient avec `recherche` ou `detail`.
      return lignes.map((l) => {
        const meilleur = l.prix.length ? l.prix.reduce((m, p) => (p.prixUnitaire < m.prixUnitaire ? p : m)) : null;
        return { code: l.code, nom: l.nom, unite: l.unite, uniteAchat: l.uniteAchat, meilleurPrix: meilleur ? { prixUnitaire: meilleur.prixUnitaire, origine: meilleur.origine.slice(0, 60), date: meilleur.date } : null, nbPrix: l.prix.length };
      });
    },
  },
  {
    name: "lier_produit_materiau",
    description:
      "Relie un produit fournisseur (id de chercher_produits) à un matériau de l'estimateur (code de materiaux_estimateur) : son prix sert ensuite dans les soumissions. " +
      "`facteur` = combien d'unités du MATÉRIAU il y a dans UNE unité vendue (ex. matériau en L, produit = contenant de 3,78 L → 3.78 ; matériau en kg, sac de 10 kg → 10 ; même unité → 1). " +
      "`materiau_code` vide = délier. Montrer le choix à l'utilisateur avant de relier si le produit n'est pas évident.",
    inputSchema: {
      type: "object",
      required: ["produit_id"],
      properties: {
        produit_id: { type: "string" },
        materiau_code: { type: "string", description: "Code du matériau ; vide pour délier" },
        facteur: { type: "number", description: "Unités du matériau dans une unité vendue" },
      },
    },
    handler: async (a) => {
      const { db, orgId } = await prismaOrg();
      if (!catalogueCommunVisible(orgId)) return { error: ERREUR_CATALOGUE_COMMUN };
      const produit = await prisma.productListing.findUnique({ where: { id: s(a.produit_id) }, select: { id: true, nomProduit: true, prix: true, vendorId: true } });
      if (!produit) return { error: "Produit introuvable" };
      // Catalogue commun : le LIEN est à l'organisation (MaterialProductLink) ; ceux des autres organisations ne sont jamais touchés.
      const code = s(a.materiau_code);
      if (!code) {
        await db.materialProductLink.deleteMany({ where: { productListingId: produit.id } });
        return { ok: true, delie: produit.nomProduit };
      }
      const mat = await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code } }, select: { id: true, code: true, nom: true, unite: true } });
      if (!mat) return { error: `Matériau « ${code} » introuvable — voir materiaux_estimateur` };
      const facteur = nb(a.facteur);
      if (!(facteur && facteur > 0 && facteur < 1e6)) return { error: "facteur requis (> 0) : unités du matériau dans une unité vendue" };
      await db.materialProductLink.upsert({
        where: { organizationId_productListingId: { organizationId: orgId, productListingId: produit.id } },
        create: { organizationId: orgId, materialId: mat.id, productListingId: produit.id, facteurConversion: facteur },
        update: { materialId: mat.id, facteurConversion: facteur },
      });
      const fournisseur = (await fournisseursDuCatalogue()).get(produit.vendorId)?.nom ?? "—";
      return {
        ok: true,
        produit: `${produit.nomProduit} (${fournisseur})`,
        materiau: `${mat.code} — ${mat.nom}`,
        prixParUniteMateriau: produit.prix != null ? Math.round((Number(produit.prix) / facteur) * 10000) / 10000 : null,
        unite: mat.unite,
        note: "Le prix sert au prochain calcul (estimer, ou Recalculer dans l'écran de l'estimation).",
      };
    },
  },
  {
    name: "enregistrer_prix_materiau",
    description:
      "Garde un PRIX RÉEL de matériau pour les prochaines soumissions (VendorPrice, historique conservé). prix_unitaire = coût avant taxes PAR UNITÉ DU MATÉRIAU (voir materiaux_estimateur : ex. 89 $ le gallon pour un matériau en L → 23.54). " +
      "Source obligatoire : FACTURE (rang 1), SOUMISSION_FOURNISSEUR ou LISTE_FOURNISSEUR (2), WEB_PUBLIC (4, prix détail en ligne), MANUEL (5, prix dit par l'utilisateur). `provenance` obligatoire (lien, numéro de facture, « L'admin au téléphone le … »). " +
      "JAMAIS un prix deviné ou moyen : sans prix réel, ne rien enregistrer et le dire.",
    inputSchema: {
      type: "object",
      required: ["materiau_code", "prix_unitaire", "source", "provenance"],
      properties: {
        materiau_code: { type: "string" },
        prix_unitaire: { type: "number", description: "$ avant taxes par unité du matériau" },
        source: { type: "string", enum: ["FACTURE", "SOUMISSION_FOURNISSEUR", "LISTE_FOURNISSEUR", "WEB_PUBLIC", "MANUEL"] },
        provenance: { type: "string", description: "D'où vient ce prix (lien, facture, conversation…)" },
        fournisseur: { type: "string", description: "Nom du fournisseur (relié s'il existe dans le CRM)" },
        url: { type: "string" },
        valide_jusqua: { type: "string", description: "AAAA-MM-JJ si le prix expire (spécial, soumission)" },
      },
    },
    handler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const mat = await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code: s(a.materiau_code) } }, select: { id: true, code: true, nom: true, unite: true } });
      if (!mat) return { error: `Matériau « ${s(a.materiau_code)} » introuvable — voir materiaux_estimateur ou creer_materiau` };
      const prix = nb(a.prix_unitaire);
      if (!(prix && prix > 0 && prix < 1e6)) return { error: "prix_unitaire invalide (> 0)" };
      const source = s(a.source);
      if (!(source in RANG_SOURCE)) return { error: "source invalide" };
      const provenance = s(a.provenance);
      if (provenance.length < 5) return { error: "provenance obligatoire (d'où vient ce prix)" };
      const nomF = s(a.fournisseur);
      const vendor = nomF ? await db.vendor.findFirst({ where: { nom: { contains: nomF, mode: "insensitive" }, actif: true }, select: { id: true, nom: true } }) : null;
      const fin = s(a.valide_jusqua) ? new Date(s(a.valide_jusqua)) : null;
      const p = await db.vendorPrice.create({
        data: {
          organizationId: orgId, materialId: mat.id, vendorId: vendor?.id ?? null, prixUnitaire: prix, source, rangSource: RANG_SOURCE[source] ?? 5,
          valideDu: new Date(new Date().toISOString().slice(0, 10)), valideAu: fin && !isNaN(fin.getTime()) ? fin : null,
          url: s(a.url) || null,
          note: `${provenance}${nomF && !vendor ? ` — fournisseur : ${nomF}` : ""} (enregistré par Claude)`.slice(0, 300),
        },
      });
      return { ok: true, id: p.id, materiau: `${mat.code} — ${mat.nom}`, prix: `${prix} $ / ${mat.unite}`, fournisseur: vendor?.nom ?? (nomF || null), relieAuFournisseur: !!vendor, note: "Utilisé dès le prochain calcul (le moteur prend le prix le plus sûr et le plus récent par fournisseur)." };
    },
  },
  {
    name: "creer_materiau",
    description:
      "Crée un matériau de l'estimateur qui n'existe pas encore (code en MAJUSCULES_SOULIGNÉS, ex. MEMBRANE_DITRA). Vérifier d'abord materiaux_estimateur. Ne met AUCUN prix : enregistrer_prix_materiau ou lier_produit_materiau ensuite. " +
      "Pour qu'une recette l'utilise, il faut aussi l'ajouter à la recette (bibliothèque).",
    inputSchema: {
      type: "object",
      required: ["code", "nom", "categorie", "unite"],
      properties: {
        code: { type: "string" }, nom: { type: "string" },
        categorie: { type: "string", description: "AGREGATS | PAVE | BETON | BOIS | GYPSE | PEINTURE | CERAMIQUE | ARMOIRES | PLOMBERIE | ELECTRICITE | QUINCAILLERIE | ISOLATION | DISPOSITION | AUTRE" },
        unite: { type: "string", description: "Unité de calcul (pi², L, kg, un., pi lin.…)" },
        unite_achat: { type: "string", description: "Unité d'achat si différente (sac, boîte…)" },
        increment_achat: { type: "number", description: "Pas d'achat en unités du matériau (ex. sac de 25 kg → 25)" },
      },
    },
    handler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const code = s(a.code).toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 60);
      if (code.length < 3) return { error: "code invalide" };
      if (await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code } } })) return { error: `Le matériau ${code} existe déjà` };
      const inc = nb(a.increment_achat);
      const m = await db.material.create({
        data: { organizationId: orgId, code, nom: s(a.nom).slice(0, 200), categorie: s(a.categorie).toUpperCase() || "AUTRE", unite: s(a.unite) || "un.", uniteAchat: s(a.unite_achat) || s(a.unite) || "un.", incrementAchat: inc && inc > 0 ? inc : 1 },
      });
      return { ok: true, code: m.code, nom: m.nom, unite: m.unite };
    },
  },
  {
    name: "enregistrer_tarif_equipement",
    description:
      "Tarif RÉEL d'un équipement pour les prochaines soumissions : location (jour / semaine / mois, avant taxes) ou équipement possédé par l'entreprise (taux interne par jour). Crée l'équipement s'il n'existe pas (code + nom). " +
      "`provenance` obligatoire (loueur et lien, ou le nom de la personne qui le donne). Jamais un tarif deviné.",
    inputSchema: {
      type: "object",
      required: ["code", "provenance"],
      properties: {
        code: { type: "string", description: "ex. MEULEUSE_BETON, ASPIRATEUR_HEPA" },
        nom: { type: "string", description: "Requis pour créer un nouvel équipement" },
        location_jour: { type: "number" }, location_semaine: { type: "number" }, location_mois: { type: "number" },
        possede: { type: "boolean", description: "L'entreprise possède l'équipement" },
        taux_interne_jour: { type: "number", description: "Coût interne par jour si possédé" },
        petit_outil: { type: "boolean", description: "Petit outil couvert par les frais fixes (coût 0)" },
        provenance: { type: "string" },
      },
    },
    handler: async (a) => {
      const { db, orgId } = await prismaOrg();
      const code = s(a.code).toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 60);
      if (s(a.provenance).length < 3) return { error: "provenance obligatoire" };
      const val = (k: string) => { const x = nb(a[k]); return x !== null && x >= 0 && x < 1e6 ? x : undefined; };
      const data = {
        ...(val("location_jour") !== undefined ? { locationJour: val("location_jour") } : {}),
        ...(val("location_semaine") !== undefined ? { locationSemaine: val("location_semaine") } : {}),
        ...(val("location_mois") !== undefined ? { locationMois: val("location_mois") } : {}),
        ...(val("taux_interne_jour") !== undefined ? { tauxInterneJour: val("taux_interne_jour") } : {}),
        ...(typeof a.possede === "boolean" ? { possede: a.possede } : {}),
        ...(typeof a.petit_outil === "boolean" ? { petitOutil: a.petit_outil } : {}),
      };
      if (!Object.keys(data).length) return { error: "aucun tarif fourni" };
      const existe = await db.equipmentType.findUnique({ where: { organizationId_code: { organizationId: orgId, code } } });
      if (!existe && !s(a.nom)) return { error: `Équipement ${code} introuvable : donner « nom » pour le créer` };
      const e = existe
        ? await db.equipmentType.update({ where: { organizationId_code: { organizationId: orgId, code } }, data })
        : await db.equipmentType.create({ data: { organizationId: orgId, code, nom: s(a.nom).slice(0, 200), ...data } });
      return {
        ok: true, code: e.code, nom: e.nom, cree: !existe, provenance: s(a.provenance),
        tarifs: { jour: num(e.locationJour), semaine: num(e.locationSemaine), mois: num(e.locationMois), possede: e.possede, tauxInterneJour: num(e.tauxInterneJour), petitOutil: e.petitOutil },
      };
    },
  },
];
