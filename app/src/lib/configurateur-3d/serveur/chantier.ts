/**
 * La 3D signée sur le chantier, côté serveur (I3 liste d'achat, I4 tâches du Gantt, H4 export pour l'ébéniste).
 * Organisation de la session (prismaOrg). L'appelant contrôle le rôle (action, entrée MCP, route) ; ici on contrôle la
 * visibilité du projet par les actions existantes qu'on appelle. Rien n'est envoyé à personne.
 *
 * Source : la DERNIÈRE version signée du projet (ConfigurateurSignature : version figée + choix figés), jamais la
 * version courante de l'éditeur. Les écritures passent par les actions existantes de la liste d'achat
 * (projets/demarrage-actions.ts : ajouterAchat, modifierAchat, statutAchats) et du Gantt (lib/actions/schedule.ts :
 * createTask, addDependency) : leurs règles (audit, budget, visibilité, cascade) s'appliquent telles quelles.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { computeEndDate, nextBusinessDay, shiftBusinessDays } from "@/lib/planning";
import { prixRetenu } from "@/lib/estimate/engine";
import { FAMILLE_DU_ROLE } from "../materials/catalogue";
import { calculerMetre, type Metre } from "../metre";
import { devisParSpecialite } from "../devis-specialites";
import { completerChoix, configSceneSchema, type Choix, type ConfigScene } from "../scene/schema";
import {
  achatsPrevus3d, ecartsAchats3d, placerTaches3d, tachesPrevues3d, CODES_TACHES_3D, ORIGINE_3D, PREFIXE_REF_3D,
  type AchatExistant, type EcartAchat3d, type LienAchat, type OptionsTaches3d, type TachePlacee3d, type TauxTache,
} from "../chantier-3d";
import { listeCaissons, type ListeCaissons } from "../caissons-ebeniste";
import { catalogueOrg, ErreurConfigurateur } from "./service";
import { pertesOrg } from "./estimation";

// ------------------------------------------------------------------ source : la version signée

export interface Source3dSignee {
  configurateurId: string;
  titre: string;
  version: number;
  quoteId: string | null;
  scene: ConfigScene;
  choix: Choix;
}

/** Dernière version signée rattachée au projet (signature du projet, ou d'une soumission du projet). null = aucune. */
export async function sourceSigneeDeProjet(projectId: string): Promise<Source3dSignee | null> {
  const { db } = await prismaOrg();
  const quotes = await db.quote.findMany({ where: { projectId }, select: { id: true } });
  const s = await db.configurateurSignature.findFirst({ where: { OR: [{ projectId }, { quoteId: { in: quotes.map((q) => q.id) } }] }, orderBy: { createdAt: "desc" } });
  if (!s) return null;
  return sourceDeSignature(s);
}

export async function sourceDeSignature(s: { configurateurId: string; version: number; quoteId: string | null; choix: unknown }): Promise<Source3dSignee> {
  const { db } = await prismaOrg();
  const [c, v] = await Promise.all([
    db.configurateur.findUnique({ where: { id: s.configurateurId }, select: { titre: true } }),
    db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: s.configurateurId, version: s.version } }, select: { scene: true } }),
  ]);
  if (!v) throw new ErreurConfigurateur(`Version ${s.version} du configurateur introuvable.`);
  const scene = configSceneSchema.parse(v.scene);
  return { configurateurId: s.configurateurId, titre: c?.titre ?? "Configurateur", version: s.version, quoteId: s.quoteId, scene, choix: completerChoix(scene, (s.choix as Partial<Choix> | null) ?? null) };
}

async function exigerSource(projectId: string): Promise<Source3dSignee> {
  const s = await sourceSigneeDeProjet(projectId);
  if (!s) throw new ErreurConfigurateur("Aucune conception 3D signée pour ce projet (figée à la signature de la soumission).");
  return s;
}

async function metreDe(s: Source3dSignee): Promise<Metre> {
  const [catalogue, pertes] = await Promise.all([catalogueOrg({ inclureInactifs: true }), pertesOrg()]);
  try {
    return calculerMetre(s.scene, s.choix, catalogue, pertes);
  } catch (e) {
    throw new ErreurConfigurateur(`Métré impossible : ${(e as Error).message}`);
  }
}

const familleDuRole = (scene: ConfigScene) => (role: string) =>
  scene.finis[role as keyof typeof scene.finis]?.catalogue ?? FAMILLE_DU_ROLE[role as keyof typeof FAMILLE_DU_ROLE] ?? null;

// ------------------------------------------------------------------ I3 : liste d'achat

/** Produit relié à chaque fini : matériau (direct ou par le produit relié), fournisseur du produit sinon du meilleur prix. */
export async function liensAchat(): Promise<Map<string, LienAchat | null>> {
  const { db } = await prismaOrg();
  const finis = await db.finiCatalogue.findMany({ where: { OR: [{ materialId: { not: null } }, { productListingId: { not: null } }] }, select: { famille: true, cle: true, materialId: true, productListingId: true } });
  const produits = finis.map((f) => f.productListingId).filter((x): x is string => !!x);
  const [listings, liensProduits] = await Promise.all([
    produits.length ? db.productListing.findMany({ where: { id: { in: produits } }, select: { id: true, nomProduit: true, uniteVente: true, prix: true, vendorId: true, vendor: { select: { nom: true } } } }) : Promise.resolve([]),
    produits.length ? db.materialProductLink.findMany({ where: { productListingId: { in: produits } }, select: { productListingId: true, materialId: true, facteurConversion: true } }) : Promise.resolve([]),
  ]);
  const idsMateriaux = [...new Set([...finis.map((f) => f.materialId), ...liensProduits.map((l) => l.materialId)].filter((x): x is string => !!x))];
  const materiaux = idsMateriaux.length
    ? await db.material.findMany({ where: { id: { in: idsMateriaux } }, select: { id: true, nom: true, unite: true, actif: true, prix: { select: { vendorId: true, prixUnitaire: true, valideDu: true, rangSource: true, source: true, vendor: { select: { nom: true } } } } } })
    : [];
  const out = new Map<string, LienAchat | null>();
  for (const f of finis) {
    const lien = f.productListingId ? liensProduits.find((l) => l.productListingId === f.productListingId) : undefined;
    const m = materiaux.find((x) => x.id === (f.materialId ?? lien?.materialId)) ?? null;
    const p = f.productListingId ? listings.find((x) => x.id === f.productListingId) ?? null : null;
    if (m && !m.actif && !p) { out.set(`${f.famille}/${f.cle}`, null); continue; }
    let vendorId = p?.vendorId ?? null, vendorNom = p?.vendor.nom ?? null;
    let prix: number | null = p?.prix != null ? Number(p.prix) / (lien?.facteurConversion != null ? Number(lien.facteurConversion) || 1 : 1) : null;
    if (!vendorId && m) {
      const r = prixRetenu(m.prix.filter((x) => x.vendorId).map((x) => ({ vendorId: x.vendorId!, vendorNom: x.vendor?.nom ?? "", prixUnitaire: Number(x.prixUnitaire), date: x.valideDu.toISOString().slice(0, 10), rangSource: x.rangSource, source: x.source })));
      if (r) { vendorId = r.vendorId; vendorNom = r.vendorNom; prix = r.prixUnitaire; }
    }
    if (!m && !p) { out.set(`${f.famille}/${f.cle}`, null); continue; }
    out.set(`${f.famille}/${f.cle}`, {
      materialId: m?.id ?? null, nom: m?.nom ?? p!.nomProduit, unite: m?.unite ?? p?.uniteVente ?? "unité", vendorId, vendorNom, prix: prix != null && Number.isFinite(prix) ? Math.round(prix * 10000) / 10000 : null,
    });
  }
  return out;
}

export interface ResultatAchats3d {
  mode: "apercu" | "applique";
  version: number;
  configurateurId: string;
  ecarts: { genre: EcartAchat3d["genre"]; texte: string }[];
  /** Postes sans produit du catalogue : à relier (catalogue des finis → materialId / productListingId). */
  aPreciser: string[];
  rienAChanger: boolean;
  application?: { ajoutees: number; misesAJour: number; annulees: number; erreurs: string[] };
}

/**
 * Liste d'achat depuis la 3D signée, en deux temps : `appliquer: false` (aperçu des écarts) puis `true`. Relancer ne
 * fait aucun doublon : seules les lignes 3D encore à acheter, hors bon de commande et jamais modifiées à la main
 * bougent (lib/configurateur-3d/chantier-3d.ts).
 */
export async function achatsDepuis3d(projectId: string, opts: { appliquer?: boolean } = {}): Promise<ResultatAchats3d> {
  const s = await exigerSource(projectId);
  const metre = await metreDe(s);
  const prevus = achatsPrevus3d(metre, await liensAchat(), familleDuRole(s.scene), s.version);
  const { db } = await prismaOrg();
  const existants: AchatExistant[] = (await db.shoppingItem.findMany({ where: { projectId, origine: ORIGINE_3D }, select: { id: true, origine: true, sourceRef: true, description: true, quantite: true, unite: true, materialId: true, vendorId: true, statut: true, modifieManuellement: true, purchaseOrderId: true } }))
    .map((e) => ({ ...e, quantite: Number(e.quantite) }));
  const ecarts = ecartsAchats3d(prevus, existants);
  const base: ResultatAchats3d = {
    mode: "apercu", version: s.version, configurateurId: s.configurateurId, ecarts: ecarts.map((e) => ({ genre: e.genre, texte: e.texte })),
    aPreciser: prevus.filter((p) => p.aPreciser).map((p) => p.description), rienAChanger: ecarts.every((e) => e.genre === "inchange" || e.genre === "garde"),
  };
  if (!opts.appliquer) return base;

  const { ajouterAchat, modifierAchat, statutAchats } = await import("@/app/(app)/projets/demarrage-actions");
  const app = { ajoutees: 0, misesAJour: 0, annulees: 0, erreurs: [] as string[] };
  const champs = (p: NonNullable<EcartAchat3d["prevu"]>) => ({
    description: p.description, quantite: p.quantite, unite: p.unite, materialId: p.materialId, vendorId: p.vendorId, prixUnitaireEstime: p.prixUnitaireEstime, mode: p.mode, note: p.note, sourceRef: p.sourceRef,
  });
  const verifier = (r: { ok: boolean; error?: string }, quoi: string) => { if (!r.ok) app.erreurs.push(`${quoi} : ${r.error ?? "refusé"}`); return r.ok; };
  const aAnnuler: string[] = [];
  for (const e of ecarts) {
    if ((e.genre === "ajout" || e.genre === "remplacer") && e.prevu) {
      if (verifier(await ajouterAchat(projectId, champs(e.prevu), "CONFIGURATEUR_3D"), e.prevu.description)) app.ajoutees++;
      if (e.genre === "remplacer" && e.id) aAnnuler.push(e.id);
    } else if (e.genre === "maj" && e.id && e.prevu) {
      const { materialId: _m, sourceRef: _s, ...c } = champs(e.prevu);
      if (verifier(await modifierAchat(e.id, c, true), e.prevu.description)) app.misesAJour++;
    } else if (e.genre === "annuler" && e.id) aAnnuler.push(e.id);
  }
  if (aAnnuler.length && verifier(await statutAchats(aAnnuler, "ANNULE"), "annulation")) app.annulees = aAnnuler.length;
  return { ...base, mode: "applique", application: app };
}

// ------------------------------------------------------------------ I4 : tâches du Gantt

export interface ResultatTaches3d {
  mode: "apercu" | "applique";
  version: number;
  configurateurId: string;
  debut: string;
  taches: (TachePlacee3d & { dejaAuPlan: boolean })[];
  dependances: { de: string; vers: string; lagJours: number }[];
  hypotheses: string[];
  application?: { creees: number; liens: number; erreurs: string[] };
}

const CAL = { fin: computeEndDate, decaler: shiftBusinessDays, prochain: nextBusinessDay };

/** Taux de production de l'entreprise (tâches types de l'estimateur V2) pour les codes utilisés. */
async function tauxOrg(): Promise<Record<string, TauxTache>> {
  const { db } = await prismaOrg();
  const lignes = await db.workTask.findMany({ where: { code: { in: CODES_TACHES_3D }, actif: true }, select: { code: true, nom: true, unite: true, tauxProduction: true, equipeOptimale: true, heuresMinimum: true, tempsSechageH: true } });
  return Object.fromEntries(lignes.map((t) => [t.code, { code: t.code, nom: t.nom, unite: t.unite, tauxProduction: Number(t.tauxProduction), equipeOptimale: t.equipeOptimale, heuresMinimum: Number(t.heuresMinimum), tempsSechageH: t.tempsSechageH != null ? Number(t.tempsSechageH) : null }]));
}

/**
 * Tâches du Gantt proposées depuis la 3D signée (aperçu), puis « Ajouter au plan » (`appliquer: true`) : seules les
 * tâches 3D absentes du plan sont créées (jamais d'écrasement), avec leurs dépendances. `dateDebut` (AAAA-MM-JJ) :
 * début voulu, sinon la date de début du projet, sinon le prochain jour ouvrable.
 */
export async function tachesDepuis3d(projectId: string, opts: { appliquer?: boolean; dateDebut?: string | null } & OptionsTaches3d = {}): Promise<ResultatTaches3d> {
  const s = await exigerSource(projectId);
  const metre = await metreDe(s);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const plan = tachesPrevues3d(metre, devisParSpecialite(s.scene, s.choix, catalogue, metre), await tauxOrg(), { demolition: opts.demolition, delaiComptoirJours: opts.delaiComptoirJours });
  const { db } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { dateDebut: true } });
  if (!projet) throw new ErreurConfigurateur("Projet introuvable.");
  if (opts.dateDebut && !/^\d{4}-\d{2}-\d{2}$/.test(opts.dateDebut)) throw new ErreurConfigurateur("Date de début invalide (AAAA-MM-JJ).");
  const aujourdhui = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const debut = opts.dateDebut ? new Date(`${opts.dateDebut}T00:00:00.000Z`) : projet.dateDebut ?? shiftBusinessDays(aujourdhui, 1);
  const places = placerTaches3d(plan, debut, CAL);
  const existantes = await db.scheduleTask.findMany({ where: { projectId, sourceRef: { startsWith: PREFIXE_REF_3D } }, select: { id: true, sourceRef: true } });
  const idDe = new Map(existantes.map((t) => [t.sourceRef!, t.id]));
  const base: ResultatTaches3d = {
    mode: "apercu", version: s.version, configurateurId: s.configurateurId, debut: places[0]?.debut ?? debut.toISOString().slice(0, 10),
    taches: places.map((t) => ({ ...t, dejaAuPlan: idDe.has(t.sourceRef) })), dependances: plan.dependances, hypotheses: plan.hypotheses,
  };
  if (!opts.appliquer) return base;

  const { createTask, addDependency } = await import("@/lib/actions/schedule");
  const app = { creees: 0, liens: 0, erreurs: [] as string[] };
  const nouvelles = new Set<string>();
  for (const t of places) {
    if (idDe.has(t.sourceRef)) continue;
    const fd = new FormData();
    fd.set("projectId", projectId);
    fd.set("nom", t.nom);
    fd.set("dateDebut", t.debut);
    fd.set("dureeJours", String(t.dureeJours));
    fd.set("origine", ORIGINE_3D);
    fd.set("sourceRef", t.sourceRef);
    if (t.workTaskCode) fd.set("workTaskCode", t.workTaskCode);
    if (t.unite) fd.set("unite", t.unite);
    if (t.quantite != null) fd.set("quantitePrevue", String(t.quantite));
    if (t.heures != null) fd.set("heuresPrevues", String(t.heures));
    const r = await createTask(fd);
    if (r.ok && r.id) { idDe.set(t.sourceRef, r.id); nouvelles.add(t.sourceRef); app.creees++; }
    else app.erreurs.push(`${t.nom} : ${r.error ?? "refusée"}`);
  }
  // dépendances qui touchent une tâche créée maintenant (dans l'ordre des dates : la cascade reste un no-op)
  const ordre = new Map(places.map((t, i) => [t.sourceRef, i]));
  const deps = plan.dependances.filter((d) => nouvelles.has(d.de) || nouvelles.has(d.vers)).sort((a, b) => (ordre.get(a.de) ?? 0) - (ordre.get(b.de) ?? 0));
  for (const d of deps) {
    const de = idDe.get(d.de), vers = idDe.get(d.vers);
    if (!de || !vers) continue;
    const r = await addDependency(de, vers, "FS", d.lagJours);
    if (r.ok) app.liens++;
    else if (!/existe déjà/.test(r.error ?? "")) app.erreurs.push(`Lien ${d.de} → ${d.vers} : ${r.error ?? "refusé"}`);
  }
  return { ...base, mode: "applique", application: app };
}

// ------------------------------------------------------------------ H4 : export pour l'ébéniste

export interface ExportEbeniste {
  liste: ListeCaissons;
  /** Lignes de l'en-tête (interne : titre, client ; anonyme : pièce et secteur seulement). */
  entete: string[];
  version: number;
  source: "signee" | "courante";
  configurateurId: string;
}

/**
 * Liste des caissons d'un configurateur : version signée (si elle existe, sinon la version courante avec le dernier
 * choix reçu, sinon les choix par défaut), ou une version précise. `variante` : « interne » (titre et client, pour
 * l'équipe) ou « anonyme » (pièce et secteur seulement, pour l'ébéniste ; garde-fou contre toute info du client).
 */
export async function exportEbeniste(configurateurId: string, opts: { variante?: "interne" | "anonyme"; version?: number | null; secteur?: string | null } = {}): Promise<ExportEbeniste> {
  const { db } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id: configurateurId }, select: { id: true, titre: true, version: true, leadId: true, clientId: true, ficheId: true, estimateId: true } });
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const signee = await db.configurateurSignature.findFirst({ where: { configurateurId, ...(opts.version ? { version: opts.version } : {}) }, orderBy: { createdAt: "desc" } });
  let src: { scene: ConfigScene; choix: Choix; version: number; source: "signee" | "courante" };
  if (signee) {
    const s = await sourceDeSignature(signee);
    src = { scene: s.scene, choix: s.choix, version: s.version, source: "signee" };
  } else {
    const version = opts.version ?? c.version;
    const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId, version } }, select: { scene: true } });
    if (!v) throw new ErreurConfigurateur(`Version ${version} du configurateur introuvable.`);
    const scene = configSceneSchema.parse(v.scene);
    const { choixDeLigne } = await import("./service");
    const recu = await db.configurateurChoix.findFirst({ where: { configurateurId }, orderBy: { createdAt: "desc" } });
    src = { scene, choix: completerChoix(scene, recu ? choixDeLigne(scene, recu) : null), version, source: "courante" };
  }
  const liste = listeCaissons(src.scene, src.choix, await catalogueOrg({ inclureInactifs: true }));
  const etat = src.source === "signee" ? `version ${src.version} signée` : `version ${src.version} (non signée)`;
  const { clientDeEstimation, titreAnonyme, textesDe } = await import("@/lib/sous-traitants/conception-3d");
  const e = { leadId: c.leadId, clientId: c.clientId, adresse: null as string | null };
  const { infos, secteur } = await clientDeEstimation(e);
  if (opts.variante === "anonyme") {
    const { libelleTypePiece } = await import("@/lib/fiches/types");
    const fiche = c.ficheId ? await db.fichePiece.findUnique({ where: { id: c.ficheId }, select: { type: true } }) : null;
    const entete = [`Liste des caissons — ${titreAnonyme(fiche ? libelleTypePiece(fiche.type) : null, opts.secteur?.trim() || secteur)}`, `Conception 3D, ${etat}`];
    const { infosClientTrouvees } = await import("@/lib/sous-traitants/travaux-specialites");
    const fuites = infosClientTrouvees([...entete, ...textesDe(liste)].join("\n"), infos);
    if (fuites.length) throw new ErreurConfigurateur(`Export anonyme refusé : info du client trouvée (${[...new Set(fuites)].join(", ")}).`);
    return { liste, entete, version: src.version, source: src.source, configurateurId };
  }
  const client = c.clientId ? await db.client.findUnique({ where: { id: c.clientId }, select: { name: true, address: true, city: true } }) : null;
  const lead = !client && c.leadId ? await db.lead.findUnique({ where: { id: c.leadId }, select: { title: true, address: true, city: true } }) : null;
  const qui = client ? [client.name, [client.address, client.city].filter(Boolean).join(", ")] : lead ? [lead.title, [lead.address, lead.city].filter(Boolean).join(", ")] : [];
  const entete = [`Liste des caissons — ${c.titre} (interne)`, ...(qui.filter(Boolean).length ? [qui.filter(Boolean).join(" — ")] : []), `Conception 3D, ${etat}`];
  return { liste, entete, version: src.version, source: src.source, configurateurId };
}
