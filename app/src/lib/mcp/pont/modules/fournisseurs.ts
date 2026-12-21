/**
 * Pont MCP — module fournisseurs (plan 18) : fiches Vendor (fournisseurs de matériaux, partagées avec la comptabilité)
 * et demandes de prix aux fournisseurs (app/(app)/fournisseurs/…). Voir modules/leads.ts pour le modèle.
 */
import { majFournisseur } from "@/app/(app)/fournisseurs/actions";
import { envoyerDemande } from "@/app/(app)/fournisseurs/demande-prix/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { installerFabricantAction, modifierFabricantAction, modifierModuleFabricantAction, modifierRefFiniAction, preparerDemandeFabricantAction } from "@/app/(app)/fournisseurs/fabricants/actions";
import { lireDemandeFabricant } from "@/lib/fabricants/demande";
import { ErreurFabricant, finisArmoiresEtRefs, lireCatalogue, listerFabricants, traduireConfigurateur } from "@/lib/fabricants/serveur";
import { TYPES_FOURNISSEUR, libelleTypeFournisseur } from "@/lib/fournisseurs/types";
import type { Prisma } from "@prisma/client";
import { S, exigerRole, fd, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = TYPES_FOURNISSEUR.map((t) => t.cle);

const CHAMPS_FOURNISSEUR = {
  nom: S.texte("Nom du fournisseur"),
  typeFournisseur: S.choix([...TYPES, ""], "Type de fournisseur (vide = aucun)"),
  telephone: S.texte("Téléphone"),
  courriel: S.texte("Courriel"),
  siteWeb: S.texte("Site web"),
  ville: S.texte("Ville"),
  adresse: S.texte("Adresse"),
  notes: S.texte("Notes internes"),
  actif: S.bool("Fournisseur actif"),
};

export const ACTIONS_FOURNISSEURS: ActionMcp[] = [
  {
    nom: "fournisseurs.modifier",
    module: "fournisseurs",
    categorie: "interne",
    description:
      "Modifie la fiche d'un fournisseur de matériaux (Vendor, la même fiche que la comptabilité) : seuls les champs fournis changent (les autres sont relus et gardés). Rien n'est envoyé.",
    schema: { type: "object", properties: { id: S.id("Fournisseur (Vendor)"), ...CHAMPS_FOURNISSEUR }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const v = await db.vendor.findUnique({
        where: { id },
        select: { nom: true, typeFournisseur: true, telephone: true, courriel: true, siteWeb: true, ville: true, adresse: true, notes: true, actif: true },
      });
      if (!v) return { ok: false, error: "Fournisseur introuvable." };
      const m: Record<string, unknown> = { ...v };
      for (const k of Object.keys(CHAMPS_FOURNISSEUR)) if (a[k] !== undefined) m[k] = a[k];
      const t = (k: string) => (m[k] == null ? "" : str(m[k]));
      return majFournisseur(
        id,
        fd({
          nom: t("nom"), typeFournisseur: t("typeFournisseur"), telephone: t("telephone"), courriel: t("courriel"), siteWeb: t("siteWeb"),
          ville: t("ville"), adresse: t("adresse"), notes: t("notes"), actif: m.actif === true || m.actif === "true" || m.actif === "on",
        }),
      );
    },
  },
  {
    nom: "fournisseurs.demandePrix",
    module: "fournisseurs",
    categorie: "sortant",
    description:
      "Envoie une DEMANDE DE PRIX par courriel à un fournisseur de matériaux (courriel signé l'admin, avec la liste des matériaux de l'estimateur, un lien de réponse et un lien de désabonnement ; aucun de nos prix n'est montré). " +
      "Les prix reçus entrent ensuite dans l'estimateur. Refusé si l'adresse s'est désabonnée ; 60 matériaux au plus. " +
      "À ne pas confondre avec la campagne de demandes de prix aux SOUS-TRAITANTS (module sous_traitants), dont les nouveaux contacts sont EN PAUSE depuis le 2026-11-16.",
    schema: {
      type: "object",
      properties: {
        vendorId: S.id("Fournisseur (Vendor) — voir fournisseurs.lister"),
        courriel: S.texte("Courriel du destinataire (défaut : celui de la fiche)"),
        contactNom: S.texte("Nom du contact chez le fournisseur"),
        materiaux: {
          type: "array",
          description: "Matériaux de l'estimateur demandés (id de materiaux_estimateur) avec quantité facultative",
          items: { type: "object", properties: { materialId: { type: "string" }, quantite: { type: "number" } }, required: ["materialId"] },
        },
        adresseLivraison: S.texte("Adresse de livraison"),
        dateSouhaitee: S.date("Date de livraison souhaitée AAAA-MM-JJ"),
        message: S.texte("Message ajouté au courriel (jamais de prix)"),
        estimateId: S.id("Estimation reliée (facultatif)"),
      },
      required: ["vendorId", "materiaux"],
    },
    appeler: async (a) => {
      const vendorId = str(a.vendorId);
      let courriel = str(a.courriel);
      if (!courriel) {
        const v = await (await prismaOrg()).db.vendor.findUnique({ where: { id: vendorId }, select: { courriel: true } });
        courriel = v?.courriel ?? "";
      }
      if (!courriel) return { ok: false, error: "Aucun courriel : fournir `courriel` (la fiche n'en a pas)." };
      const materiaux = (Array.isArray(a.materiaux) ? a.materiaux : [])
        .map((m: Record<string, unknown>) => ({ materialId: str(m?.materialId), quantite: nombre(m?.quantite) ?? null }))
        .filter((m) => m.materialId);
      return envoyerDemande({
        vendorId, courriel, contactNom: strOu(a.contactNom) ?? null, materiaux, adresseLivraison: strOu(a.adresseLivraison) ?? null,
        dateSouhaitee: strOu(a.dateSouhaitee) ?? null, message: strOu(a.message) ?? null, estimateId: strOu(a.estimateId) ?? null,
      });
    },
  },
  // ── Lectures ──
  {
    nom: "fournisseurs.lister",
    module: "fournisseurs",
    outil: "fournisseurs_lister",
    categorie: "lecture",
    description:
      "Liste les fournisseurs de matériaux (page Fournisseurs) : id, nom, type, ville, téléphone, courriel, site, actif, source (GOOGLE = trouvé par Google, pas encore utilisé) et nombre de produits au catalogue. Filtres : recherche (nom, ville, notes), type, vue.",
    schema: {
      type: "object",
      properties: {
        recherche: S.texte("Mot dans le nom, la ville ou les notes"),
        type: S.choix(TYPES, "Type de fournisseur"),
        vue: S.choix(["actuels", "catalogue", "nouveaux"], "actuels = actifs et pas trouvés par Google ; catalogue = avec produits ; nouveaux = trouvés par Google"),
        limite: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const q = str(a.recherche);
      const type = str(a.type);
      const vue = str(a.vue);
      const where: Prisma.VendorWhereInput = {
        ...(q ? { OR: [{ nom: { contains: q, mode: "insensitive" } }, { ville: { contains: q, mode: "insensitive" } }, { notes: { contains: q, mode: "insensitive" } }] } : {}),
        ...(TYPES.includes(type as (typeof TYPES)[number]) ? { typeFournisseur: type } : {}),
        ...(vue === "catalogue" ? { produits: { some: {} } } : {}),
        ...(vue === "nouveaux" ? { source: "GOOGLE" } : {}),
        ...(vue === "actuels" ? { actif: true, AND: [{ OR: [{ source: null }, { source: { not: "GOOGLE" } }] }] } : {}),
      };
      const take = Math.min(Math.max(nombre(a.limite) ?? 30, 1), 50);
      const [vendors, total] = await Promise.all([
        db.vendor.findMany({
          where, orderBy: [{ actif: "desc" }, { nom: "asc" }], take,
          select: { id: true, nom: true, actif: true, source: true, typeFournisseur: true, ville: true, telephone: true, courriel: true, siteWeb: true },
        }),
        db.vendor.count({ where }),
      ]);
      const compte = await db.productListing.groupBy({ by: ["vendorId"], where: { actif: true, vendorId: { in: vendors.map((v) => v.id) } }, _count: { _all: true } });
      const produits = new Map(compte.map((c) => [c.vendorId, c._count._all]));
      return {
        total,
        fournisseurs: vendors.map((v) => ({ ...v, type: libelleTypeFournisseur(v.typeFournisseur), produits: produits.get(v.id) ?? 0 })),
      };
    },
  },
  {
    nom: "fournisseurs.fiche",
    module: "fournisseurs",
    outil: "fournisseur_fiche",
    categorie: "lecture",
    description:
      "Fiche d'un fournisseur de matériaux : coordonnées, notes, nombre de factures en comptabilité et de produits au catalogue, et ses 20 dernières demandes de prix (statut, date, courriel, matériaux demandés, réponse reçue).",
    schema: { type: "object", properties: { id: S.id("Fournisseur (Vendor)") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const v = await db.vendor.findUnique({
        where: { id: str(a.id) },
        select: { id: true, nom: true, typeFournisseur: true, telephone: true, courriel: true, siteWeb: true, ville: true, adresse: true, notes: true, actif: true, source: true },
      });
      if (!v) return { ok: false, error: "Fournisseur introuvable." };
      const [nbProduits, nbFactures, demandes] = await Promise.all([
        db.productListing.count({ where: { vendorId: v.id, actif: true } }),
        db.bill.count({ where: { vendorId: v.id } }),
        db.supplierPriceRequest.findMany({
          where: { vendorId: v.id }, orderBy: { envoyeeLe: "desc" }, take: 20,
          select: { id: true, statut: true, envoyeeLe: true, courriel: true, articles: true, reponse: true, adresseLivraison: true, dateSouhaitee: true, estimateId: true },
        }),
      ]);
      return { ...v, type: libelleTypeFournisseur(v.typeFournisseur), nbProduits, nbFactures, demandesPrix: demandes };
    },
  },

  // ── Fabricants d'armoires (plan Milmonde, 2026-12-10) ─────────────────────────────────────────────────────────
  {
    nom: "fournisseurs.fabricants",
    module: "fournisseurs",
    categorie: "lecture",
    description:
      "Fabricants d'armoires branchés (Milmonde…) et leur catalogue : modules (code, nom, catégorie, plages largeur / hauteur / profondeur en po, page du spec book, validé ou non), accessoires, en-tête par défaut de la page de présentation, référentiel (moulures, portes, options). " +
      "Sans `cle` : la liste des fabricants (et ceux pas encore installés). Filtres : code (contient), categorie (mural, bas, colonne, vanite_murale, vanite, lingerie), nonValides. `finis: true` ajoute la traduction de chaque fini d'armoires pour ce fabricant.",
    schema: { type: "object", properties: { cle: S.texte("Fabricant (« milmonde »)"), code: S.texte("Filtre sur le code"), categorie: S.texte("Filtre sur la catégorie"), nonValides: S.bool("Seulement les lignes à valider"), finis: S.bool("Ajouter les finis d'armoires et leur traduction") } },
    appeler: async (a) => {
      const cle = strOu(a.cle);
      if (!cle) return listerFabricants();
      try {
        const c = await lireCatalogue(cle, { code: strOu(a.code), categorie: strOu(a.categorie), nonValides: a.nonValides === true });
        return a.finis === true ? { ...c, finis: await finisArmoiresEtRefs(cle) } : c;
      } catch (e) {
        if (e instanceof ErreurFabricant) return { ok: false, error: e.message };
        throw e;
      }
    },
  },
  {
    nom: "fournisseurs.fabricantInstaller",
    module: "fournisseurs",
    categorie: "interne",
    description: "Installe (ou complète) un fabricant d'armoires : fiche fournisseur Milmonde, profil du fabricant, 134 modules et 23 accessoires du spec book. Ne remplace jamais une ligne déjà corrigée ou validée. Rien n'est envoyé.",
    schema: { type: "object", properties: { cle: S.texte("Fabricant (« milmonde »)") }, required: ["cle"] },
    appeler: (a) => installerFabricantAction(str(a.cle)),
  },
  {
    nom: "fournisseurs.fabricantModuleModifier",
    module: "fournisseurs",
    categorie: "interne",
    description: "Corrige une ligne du catalogue d'un fabricant (plages [min, max] en po ou null, nom, catégorie, page, notes) et / ou la marque validée contre le spec book (`valide: true`). Seuls les champs fournis changent.",
    schema: {
      type: "object",
      properties: {
        cle: S.texte("Fabricant"), code: S.texte("Code du module (W, BD, SB-TD…)"),
        largeur: { type: ["array", "null"], items: { type: "number" }, description: "[min, max] po" },
        hauteur: { type: ["array", "null"], items: { type: "number" }, description: "[min, max] po" },
        profondeur: { type: ["array", "null"], items: { type: "number" }, description: "[min, max] po" },
        nom: S.texte("Nom"), categorie: S.texte("Catégorie"), pageSpecBook: S.nombre("Page du spec book"), notes: S.liste("Notes"), valide: S.bool("Ligne revue contre le spec book"),
      },
      required: ["cle", "code"],
    },
    exemple: { cle: "milmonde", code: "W-A3", largeur: [18, 54], profondeur: [13.5, 13.625], valide: true },
    appeler: (a) => {
      const patch: Record<string, unknown> = {};
      for (const k of ["largeur", "hauteur", "profondeur", "nom", "categorie", "notes", "valide"]) if (a[k] !== undefined) patch[k] = a[k];
      if (a.pageSpecBook !== undefined) patch.pageSpecBook = a.pageSpecBook === null ? null : nombre(a.pageSpecBook) ?? null;
      return modifierModuleFabricantAction(str(a.cle), str(a.code), patch);
    },
  },
  {
    nom: "fournisseurs.fabricantModifier",
    module: "fournisseurs",
    categorie: "interne",
    description:
      "Réglages d'un fabricant : en-tête par défaut de la page de présentation (`enteteDefaut`, fusionné : construction, coulisses, pentures, grain, facadeTiroir, lustre…), livraison par défaut (OPERATRICE ou CHANTIER), courriel de soumission, table de correspondance configurateur → codes (`correspondance`, null = règles par défaut), actif.",
    schema: { type: "object", properties: { cle: S.texte("Fabricant"), enteteDefaut: S.objet("Valeurs de la page de présentation"), livraisonDefaut: S.choix(["OPERATRICE", "CHANTIER"]), courrielSoumission: S.texte("Courriel des soumissions"), correspondance: S.objet("Surcharges de la correspondance"), actif: S.bool("Actif") }, required: ["cle"] },
    exemple: { cle: "milmonde", enteteDefaut: { construction: "Mélamine blanche MB (uni 555)", pentures: "Sensys 110° (fermeture en douceur)", coulisses: "AvanTech YOU anthracite (std)", facadeTiroir: "Uni (slab)" }, livraisonDefaut: "OPERATRICE" },
    appeler: (a) => {
      const patch: Record<string, unknown> = {};
      for (const k of ["enteteDefaut", "livraisonDefaut", "courrielSoumission", "correspondance", "actif"]) if (a[k] !== undefined) patch[k] = a[k];
      return modifierFabricantAction(str(a.cle), patch);
    },
  },
  {
    nom: "fournisseurs.fabricantFiniRef",
    module: "fournisseurs",
    categorie: "interne",
    description: "Traduit un fini d'armoires du configurateur (« Grège », « Vert forêt ») en commande du fabricant : modèle de porte, matériau, essence, couleur (code du fabricant), finition, lustre. `ref: null` efface la traduction. Sans traduction, la demande au fabricant est bloquée.",
    schema: { type: "object", properties: { finiCle: S.texte("Clé du fini (famille armoires)"), cle: S.texte("Fabricant"), ref: { type: ["object", "null"], description: "{ modele, materiau, essence, couleur, finition, lustre, typePorte }" } }, required: ["finiCle", "cle", "ref"] },
    exemple: { finiCle: "grege", cle: "milmonde", ref: { modele: "Shaker 2 pièces (Howse)", materiau: "MDF", couleur: "H2O-BC-502", finition: "Basecoat", lustre: "10%" } },
    appeler: (a) => modifierRefFiniAction(str(a.finiCle), str(a.cle), (a.ref ?? null) as Record<string, string> | null),
  },
  {
    nom: "fournisseurs.fabricantTraduire",
    module: "fournisseurs",
    categorie: "lecture",
    description:
      "Traduit un configurateur 3D en dossier du fabricant, SANS rien enregistrer ni envoyer : version figée (signée, sinon la version courante avec le dernier choix du client), en-tête de la page de présentation, LISTE DES MODULES (code complet du fabricant comme W36-18-24.75 ou BD18, pentures G / D / G-D / H, côtés finis, intérieur fini, description), LISTE DES ACCESSOIRES (fillers, panneaux, moulures en longueurs de 96 po, boîte de hotte) et avertissements (hors plage, pentures à confirmer, fini sans traduction, fiches d'électros à joindre). " +
      "Montrer le tableau à l'admin et le laisser corriger avant toute demande de soumission.",
    schema: { type: "object", properties: { configurateurId: S.id("Configurateur"), cle: S.texte("Fabricant (défaut milmonde)"), version: S.nombre("Version précise (facultatif)") }, required: ["configurateurId"] },
    appeler: async (a) => {
      try {
        return await traduireConfigurateur(str(a.configurateurId), strOu(a.cle) ?? "milmonde", nombre(a.version) ?? null);
      } catch (e) {
        if (e instanceof ErreurFabricant) return { ok: false, error: e.message };
        throw e;
      }
    },
  },
  {
    nom: "fournisseurs.fabricantPreparer",
    module: "fournisseurs",
    categorie: "interne",
    description:
      "Prépare (ou refait) la DEMANDE DE SOUMISSION au fabricant d'armoires pour un configurateur, SANS RIEN ENVOYER : version figée (signée, sinon courante), LISTE DES MODULES et DES ACCESSOIRES au format du fabricant, page de présentation Milmonde REMPLIE (xlsx, leur gabarit), plans et élévations cotés avec les codes et numéros de ligne (PDF), au dossier « Fabricants d'armoires » (jamais visible du client, aucun nom de client : référence OPERATRICE-…). " +
      "Statut PRETE s'il n'y a aucun avertissement bloquant, sinon BROUILLON. Montre la vue en plan et les élévations (images) : les faire vérifier par l'admin (pentures, codes de coin, fillers) avant toute suite. " +
      "Options : type (SOUMISSION, COMMANDE, EXTRA, SERVICE), version, livraison (adresse ; défaut : réglage du fabricant), dateRequise, codesElectrosSeulement (électros donnés par leurs codes), notes, poMilmonde.",
    schema: {
      type: "object",
      properties: {
        configurateurId: S.id("Configurateur"), cle: S.texte("Fabricant (défaut milmonde)"), type: S.choix(["SOUMISSION", "COMMANDE", "EXTRA", "SERVICE"]), version: S.nombre("Version précise"),
        livraison: S.objet("{ noCivique, rue, ville, province, pays, codePostal, telephone, etage, acces: escalier|ascenseur, dateRequise }"),
        dateRequise: S.texte("Date de soumission requise (AAAA-MM-JJ)"), codesElectrosSeulement: S.bool("Électros donnés par leurs codes"), notes: S.texte("Notes de la page de présentation"), poMilmonde: S.texte("P.O. Milmonde (commande)"),
        images: S.nombre("Images montrées (0 à 6, défaut 4 : plan + élévations)"),
      },
      required: ["configurateurId"],
    },
    appeler: async (a) => {
      const opts = {
        type: (strOu(a.type) as "SOUMISSION" | "COMMANDE" | "EXTRA" | "SERVICE" | undefined) ?? undefined, version: nombre(a.version) ?? null,
        livraison: (a.livraison && typeof a.livraison === "object" ? a.livraison : null) as never, dateRequise: strOu(a.dateRequise) ?? null,
        codesElectrosSeulement: a.codesElectrosSeulement === true, notes: strOu(a.notes) ?? null, poMilmonde: strOu(a.poMilmonde) ?? null,
      };
      return preparerDemandeFabricantAction(str(a.configurateurId), strOu(a.cle) ?? "milmonde", opts, Math.max(0, Math.min(6, nombre(a.images) ?? 4)));
    },
  },
  {
    nom: "fournisseurs.fabricantDemande",
    module: "fournisseurs",
    categorie: "lecture",
    description: "Lit une demande au fabricant d'armoires (statut, référence, en-tête, livraison, lignes, accessoires, avertissements, liens du xlsx et du PDF des plans). Sans `id` : les demandes d'un configurateur (`configurateurId`), les plus récentes d'abord.",
    schema: { type: "object", properties: { id: S.id("Demande au fabricant"), configurateurId: S.id("Configurateur") } },
    appeler: async (a) => {
      if (strOu(a.id)) {
        try { return await lireDemandeFabricant(str(a.id)); } catch (e) { if (e instanceof ErreurFabricant) return { ok: false, error: e.message }; throw e; }
      }
      const { db } = await prismaOrg();
      return db.demandeFabricant.findMany({ where: strOu(a.configurateurId) ? { configurateurId: str(a.configurateurId) } : {}, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, reference: true, statut: true, type: true, configurateurId: true, configurateurVersion: true, createdAt: true, updatedAt: true, envoyeeLe: true, soumissionFabricantNo: true } });
    },
  },
];
