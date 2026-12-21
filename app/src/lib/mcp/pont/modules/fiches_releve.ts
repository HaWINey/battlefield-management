/**
 * Pont MCP — relevé de mesures REEKON, lots D à J (2026-12-14) : relevé guidé, méthodes avancées, vérifications,
 * plan de maison, sorties et aval, direct / voix, outils Bluetooth. Même module « fiches » que modules/fiches.ts.
 * Fichier assemblé à partir des notes d'intégration de chaque lot ((notes internes)).
 */
import { noterOutil, type OutilEnvoi } from "@/app/(app)/fiches/reekon/outils-actions";
import { cocherControle, enregistrerCotesPhoto, lireControle, lireCotesPhotos } from "@/app/(app)/fiches/guide-actions";
import { elevationEnSvg, elevationsFiche } from "@/lib/fiches/guide/elevation";
import { quantitesDemolition, type HypothesesDemolition } from "@/lib/fiches/guide/demolition";
import type { CotesPhoto } from "@/lib/fiches/guide/photo-cotee";
import { randomUUID } from "node:crypto";
import { remplacerMurs, versMursSaisie } from "@/lib/fiches/methodes/commun";
import { calculerDeuxStations, mursDeuxStations, nomObservation, type ReleveDeuxStations } from "@/lib/fiches/methodes/deux-stations";
import { analyserDecalages, appliquerArc, capMurFiche, ecartSimplification, problemeDecalages, remplacerMurParSegments, segmentsEnMurs, simplifier, type Decalage } from "@/lib/fiches/methodes/decalages";
import { comparerPlanReel, contourEnMurs, lireDxf } from "@/lib/fiches/methodes/plan-importe";
import { lireRapportVerifications, portesDuDossier, verifierPassage, type DemandeObjet } from "@/app/(app)/fiches/verifications-actions";
import {
  ajouterEtagePlan, ajouterPieceAuPlan, ajouterPieceNeuve, appliquerGabarit, creerPlanMaison, deplacerEtagePlan, deplacerPieceDuPlan,
  dupliquerFiche, enregistrerGabarit, listerGabarits, reglerNordPlanMaison, renommerEtagePlan, renommerPlanMaison, retirerEtagePlan,
  retirerPieceDuPlan, supprimerGabarit, supprimerPlanMaison,
} from "@/app/(app)/fiches/maison-actions";
import { chargerPlanMaison, listerPlansMaison, resumePlanMaison } from "@/lib/fiches/maison/donnees";
import type { PlacementPiece } from "@/lib/fiches/maison/assemblage";
import {
  creerLienReleve, exporterDxfFiche, exporterPdfReleve, exporterTableurFiche, lancerControleInstallation, lireControlesInstallation,
  lireListeCoupe, lireQuantitesFiche, listerLiensReleve, marquerReleveTermine, revoquerLienReleve,
} from "@/app/(app)/fiches/sorties-actions";
import { TABLES_EXPORT, type TableExport } from "@/lib/fiches/sorties/tableur";
import { interpreterVoix, presentsReleve, relevesEnCours, relireSaisieDirect } from "@/app/(app)/fiches/terrain-actions";
import { chargerFiche } from "@/lib/fiches/donnees";
import { prismaOrg } from "@/lib/organisation/db";
import { TYPES_PIECE, type TypePiece } from "@/lib/fiches/types";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const objet = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

export const ACTIONS_FICHES_RELEVE: ActionMcp[] = [
  // ══ Lot J ══
  {
    nom: "fiches.outilsNoter",
    module: "fiches",
    categorie: "interne",
    description: "Note (crée ou met à jour) un outil de mesure Bluetooth REEKON connu : { identifiant (device_id 16 hex ou identifiant du navigateur), identifiantSource : outil | navigateur, typeAppareil (1 T1, 2-3 T1M, 5 T1R), produit, nom, micrologiciel, versionProtocole, pile (0-100) }. Dernière connexion = maintenant. Normalement fait par le navigateur au branchement.",
    schema: { type: "object", properties: { outil: { type: "object", description: "OutilEnvoi" } }, required: ["outil"] },
    appeler: (a) => noterOutil(objet<OutilEnvoi>(a.outil)),
  },

  // ══ Lot J ══
  {
    nom: "fiches.outilsLister",
    module: "fiches",
    categorie: "lecture",
    description: "Outils de mesure Bluetooth REEKON connus (ruban T1 / T1M / T1R branchés en direct) : identifiant, modèle, nom, micrologiciel, pile et dernière connexion, plus récents d'abord.",
    schema: { type: "object", properties: {}, required: [] },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      return (await prismaOrg()).db.outilMesure.findMany({
        orderBy: { derniereConnexion: "desc" },
        take: 50,
        select: { id: true, identifiant: true, identifiantSource: true, typeAppareil: true, produit: true, nom: true, micrologiciel: true, versionProtocole: true, pile: true, derniereConnexion: true },
      });
    },
  },

  // ══ Lot D ══
  // ── Relevé guidé (lot D) ───────────────────────────────────────────────────
  {
    nom: "fiches.guideCotesPhotoEnregistrer",
    module: "fiches",
    categorie: "interne",
    description:
      "Enregistre TOUTES les cotes posées sur une photo d'une fiche de mesures (remplace les précédentes ; liste vide = toutes retirées). " +
      "cotes = { version: 1, cotes: [{ id (lettres, chiffres, - ou _), a: {x, y}, b: {x, y} (coordonnées RELATIVES 0..1 sur la largeur et la hauteur de la photo), mm (entier, ou null = à mesurer), libelle (60 car. au plus) }] }, 40 cotes au plus. " +
      "La photo doit être rattachée à la fiche ou à un de ses murs (fiches.guide.cotesPhotoLire donne les documentId).",
    schema: { type: "object", properties: { documentId: S.id("Photo (Document)"), cotes: S.objet("{ version: 1, cotes: [...] }") }, required: ["documentId", "cotes"] },
    exemple: { documentId: "cm…", cotes: { version: 1, cotes: [{ id: "c1", a: { x: 0.12, y: 0.4 }, b: { x: 0.88, y: 0.4 }, mm: 2438, libelle: "Largeur du comptoir" }] } },
    appeler: (a) => enregistrerCotesPhoto(str(a.documentId), objet<CotesPhoto>(a.cotes)),
  },
  {
    nom: "fiches.guideCotesPhotoLire",
    module: "fiches",
    categorie: "lecture",
    description: "Photos d'une fiche de mesures (photos d'ensemble et photos des murs) avec les cotes posées dessus : documentId, murId, nom, cotes (points relatifs 0..1, mm, libellé).",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => lireCotesPhotos(str(a.ficheId)),
  },
  {
    nom: "fiches.guideControleCocher",
    module: "fiches",
    categorie: "interne",
    description: "Coche (coche:true) ou décoche un point de la liste de contrôle de la pièce, pour ce que la fiche ne peut pas savoir seule (panneau électrique vu, pas de retombée…). pointId : voir fiches.guide.controleLire. Une case cochée ne remplace jamais une mesure qui manque.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), pointId: S.texte("Identifiant du point (ex. panneau, retombee, photos)"), coche: S.bool("Vrai = coché") }, required: ["ficheId", "pointId", "coche"] },
    appeler: (a) => cocherControle(str(a.ficheId), str(a.pointId), booleen(a.coche)),
  },
  {
    nom: "fiches.guideControleLire",
    module: "fiches",
    categorie: "lecture",
    description: "Liste de contrôle du métier de la pièce (cuisine, salle de bain, sous-sol, générique) évaluée sur la fiche enregistrée : chaque point fait / manquant / à cocher / coché, le détail, la cible à mesurer, le pourcentage et la PROCHAINE chose à mesurer. Pour savoir si un relevé est complet avant de quitter le client.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => lireControle(str(a.ficheId)),
  },
  {
    nom: "fiches.guideElevations",
    module: "fiches",
    categorie: "lecture",
    description: "Élévation (vue de face cotée) de chaque mur d'une fiche : titre, longueur, schématique ou non, ce qui manque pour coter juste, hypothèses (valeurs supposées), et, avec svg:true, le SVG de chaque mur (ouvertures, prises et services à leur hauteur, armoires, dosseret, céramique, éléments à démolir hachurés, chaîne de cotes). unite : pi-po (défaut), po, cm ou m.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), unite: S.choix(["pi-po", "po", "cm", "m"], "Unité des cotes"), svg: S.bool("Joindre le SVG de chaque mur"), armoiresExistantesADemolir: S.bool("Hachurer les armoires existantes") }, required: ["ficheId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const f = await chargerFiche(str(a.ficheId));
      if (!f) return { ok: false, error: "Fiche introuvable." };
      const unite = (["pi-po", "po", "cm", "m"] as const).find((u) => u === str(a.unite)) ?? "pi-po";
      return elevationsFiche(f.saisie, { unite, armoiresExistantesADemolir: booleen(a.armoiresExistantesADemolir) }).map((e) => ({
        murRef: e.murRef, titre: e.titre, longueurMm: e.longueurMm, hauteurMm: e.hauteurMm, schematique: e.schematique, aDemolir: e.aDemolir,
        manques: e.manques, hypotheses: e.hypotheses, ...(booleen(a.svg) ? { svg: elevationEnSvg(e, { largeurPx: 1000 }) } : {}),
      }));
    },
  },
  {
    nom: "fiches.guideDemolition",
    module: "fiches",
    categorie: "lecture",
    description: "Quantités de DÉMOLITION d'une fiche : murs « À démolir » (pi² d'une face, ouvertures déduites, et pi lin.), armoires / vanités / îlot / comptoirs existants (pi lin.), éléments marqués « à démolir » (à l'unité), rebuts en verges cubes et nombre de conteneurs, avec les hypothèses en clair. Aucun prix. hypotheses (facultatif, partiel) : { armoiresExistantesADemolir, epaisseurCloisonMm, foisonnement, capaciteConteneurVg3, remplissageUtile, vg3ParPiLin:{bas,haut,pleineHauteur,vanite,ilot,comptoir}, vg3ParUnite:{TYPE: vg3} }.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), hypotheses: S.objet("Hypothèses à changer (facultatif)") }, required: ["ficheId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const f = await chargerFiche(str(a.ficheId));
      if (!f) return { ok: false, error: "Fiche introuvable." };
      return quantitesDemolition(f.saisie, (a.hypotheses ? objet<Partial<HypothesesDemolition>>(a.hypotheses) : {}) ?? {});
    },
  },

  // ══ Lot E ══
  // ── Méthodes de relevé avancées (lot E) : des CALCULS, rien n'est enregistré ──────────────
  {
    nom: "fiches.methodesDeuxStations",
    module: "fiches",
    categorie: "lecture",
    description:
      "Calcule une pièce relevée par DEUX STATIONS au laser (rien n'est enregistré). Deux marques A et B dans la pièce, distance A–B (baseMm), puis pour chaque coin, DANS L'ORDRE DU CONTOUR, sa distance depuis A et depuis B (et C si une 3e station). Le côté de la ligne A → B (debout sur A face à B : gauche | droite) se donne pour le 1er coin ; les autres sont déduits (forcer un coin par cote). Rend la position des coins, l'écart de chaque mesure, la mesure suspecte, les avertissements (coin aligné avec les stations…) et les murs (longueur mm + cap, sens horaire). Avec ficheId : rend aussi saisieProposee, la saisie COMPLÈTE de la fiche avec ces murs (ouvertures des murs disparus détachées), à passer telle quelle à fiche_enregistrer (refusé si la fiche a des variantes).",
    schema: {
      type: "object",
      properties: {
        releve: S.objet("{ baseMm, stationC?: { depuisA, depuisB, cote: gauche|droite }, coins: [{ distances: { A, B, C? } en mm, cote?: gauche|droite }], controles?: [{ de, a, mm }] (distance entre deux coins, rangs à partir de 0) }"),
        ficheId: S.id("Fiche où poser les murs (facultatif)"),
      },
      required: ["releve"],
    },
    exemple: { releve: { baseMm: 1603, coins: [{ distances: { A: 1921, B: 3130 }, cote: "gauche" }, { distances: { A: 3176, B: 1844 } }, { distances: { A: 3176, B: 2000 } }, { distances: { A: 1921, B: 3225 } }] } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const res = calculerDeuxStations(objet<ReleveDeuxStations>(a.releve));
      if (!res) return { ok: false, error: "Il manque la distance A–B (baseMm)." };
      const murs = mursDeuxStations(res);
      const sortie = { ok: true, ...res, suspecte: res.suspecte && { ...res.suspecte, mesure: nomObservation(res.suspecte.ref) }, murs: murs?.murs ?? null, aireMm2: murs?.aireMm2 ?? null };
      const ficheId = strOu(a.ficheId);
      if (!ficheId || !murs) return sortie;
      const f = await chargerFiche(ficheId);
      if (!f) return { ok: false, error: "Fiche introuvable." };
      return { ...sortie, saisieProposee: remplacerMurs(f.saisie, versMursSaisie(murs.murs, f.saisie.murs, () => randomUUID())) };
    },
  },
  {
    nom: "fiches.methodesDecalages",
    module: "fiches",
    categorie: "lecture",
    description:
      "Calcule un mur COURBE ou IRRÉGULIER relevé par ligne de base + décalages (rien n'est enregistré) : une ligne tendue d'un coin du mur à l'autre et, tous les X po, la distance perpendiculaire de la ligne au mur. positionMm = distance depuis le début de la ligne (le coin GAUCHE vu de l'intérieur face au mur) ; decalageMm positif = le mur est derrière la ligne (vers l'extérieur), négatif = côté pièce. Rend le profil, le meilleur arc (cordeMm, flecheMm signée comme MurSaisie.flecheMm, écart maximal), la simplification en segments droits à toleranceMm (défaut 6), l'aire ajoutée (+) ou retranchée (−). Avec ficheId + murRef (+ forme arc | segments, défaut arc) : rend aussi saisieProposee (saisie COMPLÈTE) à passer à fiche_enregistrer.",
    schema: {
      type: "object",
      properties: {
        decalages: { type: "array", items: { type: "object" }, description: "[{ positionMm, decalageMm }] dans l'ordre de la ligne, au moins 3, les deux bouts compris" },
        toleranceMm: S.nombre("Tolérance de la simplification en segments (mm, défaut 6)"),
        ficheId: S.id("Fiche (facultatif)"),
        murRef: S.texte("ref du mur relevé (avec ficheId)"),
        forme: S.choix(["arc", "segments"], "Mur courbe (arc) ou suite de murs droits (segments)"),
      },
      required: ["decalages"],
    },
    exemple: { decalages: [{ positionMm: 0, decalageMm: 0 }, { positionMm: 610, decalageMm: 160 }, { positionMm: 1220, decalageMm: 240 }, { positionMm: 1830, decalageMm: 160 }, { positionMm: 2440, decalageMm: 0 }], ficheId: "…", murRef: "…", forme: "arc" },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const pts = objet<Decalage[]>(a.decalages) ?? [];
      const probleme = problemeDecalages(pts);
      if (probleme) return { ok: false, error: probleme };
      const r = analyserDecalages(pts)!;
      const garde = simplifier(r.profil, nombre(a.toleranceMm) ?? 6);
      const sortie = { ok: true, ...r, segments: { points: garde, ecartMaxMm: ecartSimplification(r.profil, garde) } };
      const ficheId = strOu(a.ficheId), murRef = strOu(a.murRef);
      if (!ficheId || !murRef) return sortie;
      const f = await chargerFiche(ficheId);
      const mur = f?.saisie.murs.find((m) => m.ref === murRef);
      if (!f || !mur) return { ok: false, error: "Fiche ou mur introuvable." };
      const saisieProposee = str(a.forme) === "segments"
        ? remplacerMurParSegments(f.saisie, murRef, segmentsEnMurs(garde, capMurFiche(mur)), () => randomUUID())
        : r.arc ? appliquerArc(f.saisie, murRef, r.arc) : null;
      return { ...sortie, saisieProposee };
    },
  },
  {
    nom: "fiches.methodesPlanContreReel",
    module: "fiches",
    categorie: "lecture",
    description:
      "Plan contre réel : compare, mur par mur, les cotes d'un plan (planMm, dans l'ordre des murs de la fiche) aux longueurs CONFIRMÉES de la fiche : écart (réel − plan, mm) et verdict (concorde ≤ 6 mm, petit-ecart ≤ 25 mm ou 1 %, ecart, a-mesurer) ; signale un plan entier mis à la mauvaise échelle (echelleDouteuse).",
    schema: {
      type: "object",
      properties: { ficheId: S.id("Fiche"), planMm: { type: "array", items: { type: "number" }, description: "Cote du plan de chaque mur (mm), même ordre que les murs de la fiche" } },
      required: ["ficheId", "planMm"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const f = await chargerFiche(str(a.ficheId));
      if (!f) return { ok: false, error: "Fiche introuvable." };
      const plan = (Array.isArray(a.planMm) ? a.planMm : []).map((v) => nombre(v) ?? 0);
      if (plan.length !== f.saisie.murs.length) return { ok: false, error: `La fiche a ${f.saisie.murs.length} murs : donnez une cote du plan par mur, dans le même ordre.` };
      const c = comparerPlanReel(plan, f.saisie.murs.map((m) => (m.longueur.etat === "CONFIRMEE" ? m.longueur.mm : null)));
      return { ok: true, ...c, murs: f.saisie.murs.map((m, i) => ({ ref: m.ref, nom: m.nom || `Mur ${i + 1}` })) };
    },
  },
  {
    nom: "fiches.methodesLireDxf",
    module: "fiches",
    categorie: "lecture",
    description:
      "Lit un plan DXF ASCII (le TEXTE du fichier ; rien n'est enregistré) : unités ($INSUNITS), nombre d'entités LINE / LWPOLYLINE / ARC / CIRCLE lues et ignorées, et pour chaque polyligne FERMÉE (souvent une pièce) ses murs en mm (longueur + cap, sens horaire, bombés ignorés) quand l'échelle est connue ($INSUNITS ou mmParUnite). Les murs se posent ensuite par fiche_enregistrer (état ESTIMEE : cotes de plan, à vérifier au ruban).",
    schema: { type: "object", properties: { texte: S.texte("Contenu du fichier DXF (ASCII)"), mmParUnite: S.nombre("mm par unité du dessin, si $INSUNITS manque") }, required: ["texte"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const d = lireDxf(typeof a.texte === "string" ? a.texte : "");
      if (!d) return { ok: false, error: "Ce n'est pas un DXF ASCII lisible." };
      const mmParUnite = nombre(a.mmParUnite) ?? d.mmParUnite;
      const parGenre: Record<string, number> = {};
      for (const e of d.entites) parGenre[e.genre] = (parGenre[e.genre] ?? 0) + 1;
      const pieces = mmParUnite
        ? d.entites.flatMap((e, i) => {
            if (e.genre !== "polyligne" || !e.fermee) return [];
            const m = contourEnMurs(e.points.map((p): [number, number] => [p[0], -p[1]]), { mmParUnite });
            return m ? [{ entite: i, calque: e.calque, murs: m.murs, aireMm2: Math.round(m.aireMm2) }] : [];
          })
        : [];
      return { ok: true, unitesCode: d.unitesCode, mmParUnite, parGenre, ignorees: d.ignorees, pieces };
    },
  },

  // ══ Lot F ══
  {
    nom: "fiches.verificationsLire",
    module: "fiches",
    categorie: "lecture",
    description:
      "Vérifications intelligentes d'une fiche de mesures : rapport trié par gravité (corriger, surveiller, ok) sur l'équerre de chaque coin (diagonale requise), l'aplomb et le ventre des murs, le niveau du plancher, les dégagements (passage devant l'îlot, portes d'électros ouvertes, débattement et largeur des portes, toilette, vanité, triangle de travail), la cuisine (longueur disponible par mur, caissons standards et fileurs, évier centré sous la fenêtre, armoires sous une retombée), la salle de bain (drain, raccordement de toilette, bases de douche possibles, bain de 60 po, pente) et le passage du frigo ou du bain par les portes. Donne une note sur 100, les mesures manquantes qui empêchent une vérification et des LIGNES PROPOSÉES pour l'estimation (code, libellé, quantité, unité, raison ; jamais de prix). Les repères sont des repères usuels à valider, pas le Code. ventresMm facultatif : ventre mesuré par ref de mur (mm).",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), ventresMm: S.objet("Facultatif : { <ref du mur>: ventre en mm entiers }") }, required: ["ficheId"] },
    appeler: (a) => lireRapportVerifications(str(a.ficheId), a.ventresMm !== undefined ? { ventresMm: objet<Record<string, number>>(a.ventresMm) } : undefined),
  },
  {
    nom: "fiches.verificationsPortes",
    module: "fiches",
    categorie: "lecture",
    description: "Portes et ouvertures mesurées de toutes les pièces du même dossier qu'une fiche (même projet, lead ou client) : largeur, hauteur (80 po supposés si non mesurée), pièce ; et largeur des corridors relevés. Sert à bâtir le trajet de fiches.verifications.passage.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => portesDuDossier(str(a.ficheId)),
  },
  {
    nom: "fiches.verificationsPassage",
    module: "fiches",
    categorie: "lecture",
    description:
      "« Est-ce que ça rentre ? » : un objet passe-t-il le long d'un trajet ? objet = { cle } du catalogue (frigo-36, frigo-30, cuisiniere-30, lave-vaisselle-24, laveuse, bain-60x30, bain-60x32, base-douche-60x32, vanite-36, vanite-48, gypse-4x8, gypse-4x12, caisson-36), dimensions modifiables en mm (largeurMm, profondeurMm, hauteurMm, peutCoucher), ou { comptoirLongueurMm } pour un comptoir d'une pièce. etapes dans l'ordre (1 à 20) : { genre: \"porte\", largeurMm, hauteurMm?, porteRetiree?, nom? } | { genre: \"couloir\", largeurMm, plafondMm? } | { genre: \"virage\", largeurAvantMm, largeurApresMm, plafondMm? } (virage à 90°, l'objet peut être redressé vers le plafond) | { genre: \"emplacement\", largeurMm, profondeurMm?, hauteurMm?, degagements?: aucun|frigo|bain|vanite }. Réponse : oui / justesse / non, marge en mm de chaque étape, premier point de blocage.",
    schema: {
      type: "object",
      properties: { objet: S.objet("{ cle } ou dimensions en mm, ou { comptoirLongueurMm }"), etapes: { type: "array", description: "Étapes du trajet, dans l'ordre", items: { type: "object" } } },
      required: ["objet", "etapes"],
    },
    exemple: {
      objet: { cle: "frigo-36" },
      etapes: [
        { genre: "porte", largeurMm: 813, hauteurMm: 2032, porteRetiree: false, nom: "porte d'entrée" },
        { genre: "virage", largeurAvantMm: 914, largeurApresMm: 914, plafondMm: 2438 },
        { genre: "porte", largeurMm: 762, porteRetiree: true, nom: "porte de la cuisine" },
        { genre: "emplacement", largeurMm: 940, profondeurMm: 864, hauteurMm: 1830, degagements: "frigo" },
      ],
    },
    appeler: (a) => verifierPassage(objet<DemandeObjet>(a.objet), objet<unknown[]>(a.etapes) ?? []),
  },

  // ══ Lot G ══
  // ── Plan de maison (plan mesures-reekon § 8) ───────────────────────────────
  {
    nom: "fiches.maisonCreer",
    module: "fiches",
    categorie: "interne",
    description: "Crée un PLAN DE MAISON (un étage « Rez-de-chaussée ») rattaché à un projet (prend son client et son lead), un lead ou un client. On y pose ensuite les fiches de mesures du même dossier (fiches.maisonAjouterPiece) pour voir les murs communs, les portes entre pièces, l'avant / après et le bilan d'étage. Renvoie l'id.",
    schema: { type: "object", properties: { nom: S.texte("Nom (défaut : Plan de la maison)"), projectId: S.id("Projet"), leadId: S.id("Lead"), clientId: S.id("Client") }, required: [] },
    appeler: (a) => creerPlanMaison({ nom: strOu(a.nom) ?? null, projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null }),
  },
  {
    nom: "fiches.maisonRenommer",
    module: "fiches",
    categorie: "interne",
    description: "Renomme un plan de maison (120 caractères au plus).",
    schema: { type: "object", properties: { id: S.id("Plan de maison"), nom: S.texte("Nouveau nom") }, required: ["id", "nom"] },
    appeler: (a) => renommerPlanMaison(str(a.id), str(a.nom)),
  },
  {
    nom: "fiches.maisonSupprimer",
    module: "fiches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un plan de maison et ses poses de pièces ; les fiches de mesures des pièces restent intactes.",
    schema: { type: "object", properties: { id: S.id("Plan de maison") }, required: ["id"] },
    appeler: (a) => supprimerPlanMaison(str(a.id)),
  },
  {
    nom: "fiches.maisonNord",
    module: "fiches",
    categorie: "interne",
    description: "Règle la flèche du nord d'un plan de maison : angle en degrés (0 = haut de la page, sens horaire) ; nordDeg absent ou vide = pas de nord.",
    schema: { type: "object", properties: { id: S.id("Plan de maison"), nordDeg: S.nombre("Angle du nord en degrés (vide = aucun)") }, required: ["id"] },
    appeler: (a) => reglerNordPlanMaison(str(a.id), nombre(a.nordDeg) ?? null),
  },
  {
    nom: "fiches.maisonAjouterPiece",
    module: "fiches",
    categorie: "interne",
    description: "Pose une fiche de mesures EXISTANTE (même projet, lead ou client que le plan) sur un étage du plan de maison. Position facultative (xMm, yMm en mm, rotationDeg en degrés sens horaire, miroir) ; sans position, la pièce est posée à droite des autres. Les murs ne se collent pas tout seuls ici : donner la position voulue (épaisseur de cloison courante 114 mm, mur extérieur 165 mm), puis relire par fiches.maisonLire (constats).",
    schema: {
      type: "object",
      properties: { planId: S.id("Plan de maison"), ficheId: S.id("Fiche de mesures"), etageId: S.texte("Étage (ex. e1, voir fiches.maisonLire)"), xMm: S.nombre("x (mm)"), yMm: S.nombre("y (mm)"), rotationDeg: S.nombre("Rotation (degrés)"), miroir: S.bool("Miroir gauche-droite") },
      required: ["planId", "ficheId", "etageId"],
    },
    appeler: (a) => {
      const pose: PlacementPiece | null = a.xMm === undefined && a.yMm === undefined ? null : { xMm: nombre(a.xMm) ?? Number.NaN, yMm: nombre(a.yMm) ?? Number.NaN, rotationDeg: nombre(a.rotationDeg) ?? 0, miroir: booleen(a.miroir) };
      return ajouterPieceAuPlan(str(a.planId), str(a.ficheId), str(a.etageId), pose);
    },
  },
  {
    nom: "fiches.maisonAjouterPieceNeuve",
    module: "fiches",
    categorie: "interne",
    description: "Crée une NOUVELLE fiche de mesures dans le dossier du plan (4 murs à mesurer, ou copie d'un gabarit avec gabaritId) et la pose sur l'étage. Renvoie ficheId (à remplir par fiche_enregistrer ou au croquis).",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), etageId: S.texte("Étage (ex. e1)"), type: S.choix(TYPES_PIECE, "Type de pièce (ignoré avec un gabarit)"), nom: S.texte("Nom"), gabaritId: S.id("Gabarit de pièce (facultatif)") }, required: ["planId", "etageId"] },
    appeler: (a) => ajouterPieceNeuve(str(a.planId), str(a.etageId), { type: (strOu(a.type) ?? "AUTRE") as TypePiece, nom: strOu(a.nom) ?? null, gabaritId: strOu(a.gabaritId) ?? null }),
  },
  {
    nom: "fiches.maisonRetirerPiece",
    module: "fiches",
    categorie: "interne",
    description: "Retire une pièce d'un plan de maison. Sa fiche de mesures n'est PAS supprimée.",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), ficheId: S.id("Fiche de mesures") }, required: ["planId", "ficheId"] },
    appeler: (a) => retirerPieceDuPlan(str(a.planId), str(a.ficheId)),
  },
  {
    nom: "fiches.maisonDeplacerPiece",
    module: "fiches",
    categorie: "interne",
    description: "Déplace, tourne ou retourne une pièce posée sur un plan de maison, ou la change d'étage. Champs absents = inchangés (la pose actuelle est relue et fusionnée). x / y en mm, rotation en degrés (sens horaire), miroir gauche-droite.",
    schema: {
      type: "object",
      properties: { planId: S.id("Plan de maison"), ficheId: S.id("Fiche de mesures"), xMm: S.nombre("x (mm)"), yMm: S.nombre("y (mm)"), rotationDeg: S.nombre("Rotation (degrés)"), miroir: S.bool("Miroir"), etageId: S.texte("Nouvel étage (facultatif)") },
      required: ["planId", "ficheId"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const planId = str(a.planId), ficheId = str(a.ficheId);
      const actuelle = await (await prismaOrg()).db.piecePlanMaison.findFirst({ where: { planId, ficheId }, select: { xMm: true, yMm: true, rotationDeg: true, miroir: true } });
      if (!actuelle) return { ok: false, error: "Cette pièce n'est pas sur le plan." };
      return deplacerPieceDuPlan(planId, ficheId, {
        xMm: nombre(a.xMm) ?? actuelle.xMm,
        yMm: nombre(a.yMm) ?? actuelle.yMm,
        rotationDeg: nombre(a.rotationDeg) ?? actuelle.rotationDeg,
        miroir: a.miroir === undefined ? actuelle.miroir : booleen(a.miroir),
        ...(strOu(a.etageId) ? { etageId: str(a.etageId) } : {}),
      });
    },
  },
  {
    nom: "fiches.maisonEtageAjouter",
    module: "fiches",
    categorie: "interne",
    description: "Ajoute un étage à un plan de maison (8 au plus ; nom proposé : Étage, Sous-sol…). Renvoie etageId et la liste des étages.",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), nom: S.texte("Nom de l'étage (facultatif)") }, required: ["planId"] },
    appeler: (a) => ajouterEtagePlan(str(a.planId), strOu(a.nom) ?? null),
  },
  {
    nom: "fiches.maisonEtageRenommer",
    module: "fiches",
    categorie: "interne",
    description: "Renomme un étage d'un plan de maison.",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), etageId: S.texte("Étage (ex. e2)"), nom: S.texte("Nouveau nom") }, required: ["planId", "etageId", "nom"] },
    appeler: (a) => renommerEtagePlan(str(a.planId), str(a.etageId), str(a.nom)),
  },
  {
    nom: "fiches.maisonEtageRetirer",
    module: "fiches",
    categorie: "interne",
    description: "Retire un étage VIDE d'un plan de maison (refusé s'il porte des pièces ou si c'est le dernier). Ne supprime aucune fiche.",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), etageId: S.texte("Étage (ex. e2)") }, required: ["planId", "etageId"] },
    appeler: (a) => retirerEtagePlan(str(a.planId), str(a.etageId)),
  },
  {
    nom: "fiches.maisonEtageDeplacer",
    module: "fiches",
    categorie: "interne",
    description: "Déplace un étage d'un rang dans la liste (-1 avant, +1 après).",
    schema: { type: "object", properties: { planId: S.id("Plan de maison"), etageId: S.texte("Étage"), sens: { type: "number", enum: [-1, 1], description: "-1 avant, +1 après" } }, required: ["planId", "etageId", "sens"] },
    appeler: (a) => deplacerEtagePlan(str(a.planId), str(a.etageId), Number(a.sens) < 0 ? -1 : 1),
  },
  {
    nom: "fiches.dupliquerFiche",
    module: "fiches",
    categorie: "interne",
    description: "Duplique une fiche de mesures en une NOUVELLE fiche du même client / lead / projet, telle quelle ou en MIROIR (gauche-droite ou haut-bas : ordre des murs, caps, positions des ouvertures et des éléments, pentures et diagonales retournés). Copiés : murs, éléments, diagonales, notes ; pas les photos ni les variantes. Une position impossible à recalculer sans inventer (mur ou largeur pas mesuré) devient « non mesurée » et est signalée dans `avertissements`. Avec planId, la copie est aussi posée sur ce plan de maison.",
    schema: {
      type: "object",
      properties: { ficheId: S.id("Fiche à dupliquer"), miroir: S.choix(["gauche-droite", "haut-bas"], "Miroir (absent = copie identique)"), nom: S.texte("Nom de la copie"), planId: S.id("Plan de maison où la poser (facultatif)"), etageId: S.texte("Étage du plan (défaut : le premier)") },
      required: ["ficheId"],
    },
    appeler: (a) => dupliquerFiche(str(a.ficheId), { miroir: (strOu(a.miroir) ?? null) as "gauche-droite" | "haut-bas" | null, nom: strOu(a.nom) ?? null, planId: strOu(a.planId) ?? null, etageId: strOu(a.etageId) ?? null }),
  },
  {
    nom: "fiches.gabaritEnregistrer",
    module: "fiches",
    categorie: "interne",
    description: "Enregistre la forme et les mesures d'une fiche comme GABARIT de pièce réutilisable (aucun client, aucune photo, aucune note n'y est gardé).",
    schema: { type: "object", properties: { ficheId: S.id("Fiche de mesures"), nom: S.texte("Nom du gabarit") }, required: ["ficheId", "nom"] },
    appeler: (a) => enregistrerGabarit(str(a.ficheId), str(a.nom)),
  },
  {
    nom: "fiches.gabaritLister",
    module: "fiches",
    categorie: "lecture",
    description: "Liste les gabarits de pièces de l'entreprise (id, nom, type, nombre de murs et d'éléments), filtrés par type de pièce au besoin.",
    schema: { type: "object", properties: { type: S.choix(TYPES_PIECE, "Type de pièce (facultatif)") }, required: [] },
    appeler: (a) => listerGabarits((strOu(a.type) ?? null) as TypePiece | null),
  },
  {
    nom: "fiches.gabaritAppliquer",
    module: "fiches",
    categorie: "interne",
    description: "Crée une NOUVELLE fiche de mesures à partir d'un gabarit, rattachée à un projet, un lead ou un client — ou, avec planId, dans le dossier de ce plan de maison et posée sur l'étage.",
    schema: {
      type: "object",
      properties: { gabaritId: S.id("Gabarit"), nom: S.texte("Nom de la pièce (défaut : celui du gabarit)"), projectId: S.id("Projet"), leadId: S.id("Lead"), clientId: S.id("Client"), planId: S.id("Plan de maison"), etageId: S.texte("Étage du plan") },
      required: ["gabaritId"],
    },
    appeler: (a) => appliquerGabarit(str(a.gabaritId), { nom: strOu(a.nom) ?? null, projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null, planId: strOu(a.planId) ?? null, etageId: strOu(a.etageId) ?? null }),
  },
  {
    nom: "fiches.gabaritSupprimer",
    module: "fiches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un gabarit de pièce (les fiches déjà créées à partir de lui ne changent pas).",
    schema: { type: "object", properties: { id: S.id("Gabarit") }, required: ["id"] },
    appeler: (a) => supprimerGabarit(str(a.id)),
  },

  // ══ Lot G ══
  {
    nom: "fiches.maisonLire",
    module: "fiches",
    categorie: "lecture",
    description:
      "Plan de maison complet : par étage, les pièces posées (ficheId, pose x / y mm, rotation, miroir, aire), les MURS COMMUNS (longueur partagée, épaisseur sur le plan et attendue, portion de chaque mur depuis son début), les INCOHÉRENCES (porte absente d'un côté, porte décalée ou de largeur différente avec l'écart en mm, épaisseur de mur commun, statut différent des deux côtés, chevauchement de pièces), le bilan (aire des pièces, périmètre extérieur et emprise approximatifs, hors tout) et les travaux (pi linéaires démolis / construits, ouvertures créées / fermées). svg:true joint le dessin de chaque étage (mode avant | apres | superpose).",
    schema: { type: "object", properties: { id: S.id("Plan de maison"), svg: S.bool("Joindre le SVG de chaque étage"), mode: S.choix(["avant", "apres", "superpose"], "Vue du SVG"), unite: S.choix(["cm", "po"], "Unité des cotes du SVG") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const plan = await chargerPlanMaison(str(a.id));
      if (!plan) return { ok: false, error: "Plan introuvable." };
      const mode = strOu(a.mode);
      return { ok: true, ...resumePlanMaison(plan, { svg: booleen(a.svg), mode: mode === "avant" || mode === "apres" ? mode : "superpose", unite: strOu(a.unite) === "po" ? "po" : "cm" }) };
    },
  },
  {
    nom: "fiches.maisonLister",
    module: "fiches",
    categorie: "lecture",
    description: "Plans de maison d'un projet, d'un lead ou d'un client (id, nom, nombre de pièces, dernière modification, lien).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), leadId: S.id("Lead"), clientId: S.id("Client") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const rows = await listerPlansMaison({ projectId: strOu(a.projectId), leadId: strOu(a.leadId), clientId: strOu(a.clientId) });
      return rows.map((p) => ({ ...p, lien: `/fiches/maison/${p.id}` }));
    },
  },

  // ══ Lot H ══
  // ── Sorties et aval du relevé (lot H) ──────────────────────────────────────
  {
    nom: "fiches.sortiesPdf",
    module: "fiches",
    categorie: "interne",
    description: "PDF du relevé de mesures d'une fiche : plan coté, tableau des murs avec l'état de chaque mesure, ouvertures, éléments, note de confiance, constats, quantités, journal des mesures. sansClient:true = copie neutre (aucun nom, adresse, note ni journal ; refus si une info du client y reste). enregistrer:true = rangé dans les Fichiers (dossier « Relevés de mesures ») et renvoie documentId + lien ; sinon renvoie le PDF en base64. Aucun prix.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), unite: S.choix(["cm", "po"], "Unité des cotes (défaut cm)"), sansClient: S.bool("Version sans infos du client"), enregistrer: S.bool("Ranger dans les Fichiers au lieu de renvoyer le contenu"), avecQuantites: S.bool("Page des quantités (défaut oui)") }, required: ["ficheId"] },
    appeler: (a) => exporterPdfReleve(str(a.ficheId), { unite: (strOu(a.unite) as "cm" | "po" | undefined) ?? "cm", sansClient: booleen(a.sansClient), enregistrer: a.enregistrer === undefined ? true : booleen(a.enregistrer), avecQuantites: a.avecQuantites === undefined ? true : booleen(a.avecQuantites) }),
  },
  {
    nom: "fiches.sortiesDxf",
    module: "fiches",
    categorie: "interne",
    description: "Plan de la fiche en DXF (AutoCAD R12, mm) : calques MURS, OUVERTURES, ELEMENTS, COTES, TEXTES ; murs courbes en arcs. sansClient:true = titre et noms neutres. enregistrer:true (défaut ici) = rangé dans les Fichiers, renvoie documentId + lien.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), sansClient: S.bool("Version sans infos du client"), enregistrer: S.bool("Ranger dans les Fichiers (défaut oui)") }, required: ["ficheId"] },
    appeler: (a) => exporterDxfFiche(str(a.ficheId), { sansClient: booleen(a.sansClient), enregistrer: a.enregistrer === undefined ? true : booleen(a.enregistrer) }),
  },
  {
    nom: "fiches.sortiesTableur",
    module: "fiches",
    categorie: "interne",
    description: `Export tableur d'une fiche : format xlsx (classeur : murs, ouvertures, éléments, journal des mesures, quantités) ou csv (une table : ${TABLES_EXPORT.join(", ")} ; point-virgule, virgule décimale, pour Excel en français). sansClient:true = copie neutre sans journal. enregistrer:true (défaut ici) = rangé dans les Fichiers.`,
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), format: S.choix(["xlsx", "csv"], "Défaut xlsx"), table: S.choix(TABLES_EXPORT, "Table du CSV (défaut murs)"), sansClient: S.bool("Version sans infos du client"), enregistrer: S.bool("Ranger dans les Fichiers (défaut oui)") }, required: ["ficheId"] },
    appeler: (a) => exporterTableurFiche(str(a.ficheId), { format: (strOu(a.format) as "csv" | "xlsx" | undefined) ?? "xlsx", table: strOu(a.table) as TableExport | undefined, sansClient: booleen(a.sansClient), enregistrer: a.enregistrer === undefined ? true : booleen(a.enregistrer) }),
  },
  {
    nom: "fiches.sortiesQuantites",
    module: "fiches",
    outil: "quantites_releve",
    categorie: "lecture",
    description:
      "Quantités tirées d'un relevé pour l'estimation, chacune avec son état (MESUREE / ESTIMEE) et sa confiance (0-100) : murs nets mur par mur (ouvertures déduites), plafond, plancher, périmètre, plinthes, cadrages, peinture (gallons), gypse (feuilles 4×8/10/12, chutes réutilisées), céramique de plancher et de mur (calepinage, boîtes), démolition et rebuts ; plus la note de confiance du relevé et les pièces à couper. " +
      "options (toutes facultatives, mm) : { peinture:{couverturePi2,couches,pertePct}, gypse:{formatsPi:[8,10,12],pertePct,plafond}, ceramiquePlancher:{carreau:{largeurMm,longueurMm},jointMm,pose:DROITE|DECALEE|DIAGONALE,pertePct,piCarresParBoite,carreauxParBoite,origine:CENTRE|COIN,sansSous:[types]}, ceramiqueMur:{carreau,...,zones:[{murRef,basMm,hautMm}]}, largeurCadrageMm, demolition:{amenagement,plancher,foisonnement} }.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), options: S.objet("Options de calcul (voir la description)") }, required: ["ficheId"] },
    exemple: { ficheId: "…", options: { peinture: { couches: 2 }, ceramiquePlancher: { carreau: { largeurMm: 305, longueurMm: 610 }, pose: "DECALEE", piCarresParBoite: 15.5 } } },
    appeler: (a) => lireQuantitesFiche(str(a.ficheId), a.options === undefined ? undefined : objet<unknown>(a.options)),
  },
  {
    nom: "fiches.sortiesListeCoupe",
    module: "fiches",
    categorie: "lecture",
    description: "Liste de coupe optimisée (plinthes et cadrages du relevé, plus des pièces ajoutées : moulures, comptoirs) : nombre de longueurs à acheter par format, plan de coupe de chaque longueur, trait de scie, chutes, onglets notés. options : { stocksPi:[8,12,16], traitMm (défaut 3), margeBoutMm, chuteUtileMinMm, inclure:[plinthes,cadrages], largeurCadrageMm, piecesEnPlus:[{libelle,longueurMm,quantite,onglets:0|1|2,jointPermis}] }.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), options: S.objet("Options de coupe (voir la description)") }, required: ["ficheId"] },
    appeler: (a) => lireListeCoupe(str(a.ficheId), a.options === undefined ? undefined : objet<unknown>(a.options)),
  },
  {
    nom: "fiches.controleLancer",
    module: "fiches",
    categorie: "interne",
    description: "Contrôle à l'installation : compare des mesures reprises le jour de la pose au relevé de référence (copie figée au « relevé terminé », sinon la fiche) ; écart, tolérance, verdict par mesure et résumé « conforme / à ajuster ». mesures:[{cible,mm}] avec cible = mur:<ref> | hauteur:<ref> | plafond | element:<ref>:<largeur|hauteur|position|profondeur|hauteurSol> | diagonale:<refMur>:<refMur> (refs de fiches.lireFiche). Ou depuisJournalLe (ISO) : prend les mesures retenues du journal du ruban depuis ce moment. Enregistré dans l'historique des contrôles.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), mesures: { type: "array", items: { type: "object", properties: { cible: { type: "string" }, mm: { type: "number" } }, required: ["cible", "mm"] }, description: "Mesures reprises (mm)" }, depuisJournalLe: S.dateHeure("Sinon : mesures du journal depuis ce moment"), toleranceMm: S.nombre("Tolérance en mm (défaut 6)"), nom: S.texte("Nom du contrôle (ex. Pose des armoires)") }, required: ["ficheId"] },
    appeler: (a) => lancerControleInstallation(str(a.ficheId), { mesures: a.mesures === undefined ? undefined : objet<unknown>(a.mesures), depuisJournalLe: strOu(a.depuisJournalLe) ?? null, toleranceMm: nombre(a.toleranceMm), nom: strOu(a.nom) ?? null }),
  },
  {
    nom: "fiches.controleLister",
    module: "fiches",
    categorie: "lecture",
    description: "Historique des contrôles à l'installation d'une fiche (20 derniers) : verdict, résumé, lignes avec écarts, tolérance, référence utilisée, qui et quand.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => lireControlesInstallation(str(a.ficheId)),
  },
  {
    nom: "fiches.partageCreer",
    module: "fiches",
    categorie: "sortant",
    description: "Crée un lien PUBLIC (page /partage/…) vers le PDF du relevé SANS aucune info du client (copie neutre vérifiée, aucun prix), pour un sous-traitant ou un fabricant. jours : 7, 30 (défaut), 90 ou null (sans fin). Renvoie l'adresse ; révocable par fiches.partage.revoquer.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), jours: S.nombre("7, 30 ou 90 ; absent = 30"), sansFin: S.bool("Lien sans date de fin"), unite: S.choix(["cm", "po"], "Unité des cotes") }, required: ["ficheId"] },
    appeler: (a) => creerLienReleve(str(a.ficheId), { jours: booleen(a.sansFin) ? null : nombre(a.jours) ?? 30, unite: (strOu(a.unite) as "cm" | "po" | undefined) ?? "cm" }),
  },
  {
    nom: "fiches.partageLister",
    module: "fiches",
    categorie: "lecture",
    description: "Liens de partage actifs du relevé d'une fiche (adresse, expiration, vues).",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => listerLiensReleve(str(a.ficheId)),
  },
  {
    nom: "fiches.partageRevoquer",
    module: "fiches",
    categorie: "interne",
    description: "Coupe un lien de partage de relevé (id de fiches.partage.lister) : la page publique répond « lien invalide ».",
    schema: { type: "object", properties: { partageId: S.id("Lien de partage") }, required: ["partageId"] },
    appeler: (a) => revoquerLienReleve(str(a.partageId)),
  },
  {
    nom: "fiches.releveTerminer",
    module: "fiches",
    categorie: "interne",
    description: "Marque le relevé d'une fiche terminé (copie figée = référence du contrôle à l'installation) ; si la fiche vient d'un lead encore avant la soumission (nouveau, contacté, appel sans réponse, RDV booké), le lead passe à « Soumission à faire » par l'action d'étape habituelle (lead_changer_etape). termine:false = rouvrir (l'étape ne recule jamais). Rien n'est envoyé au client.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), termine: S.bool("false = rouvrir (défaut true)") }, required: ["ficheId"] },
    appeler: (a) => marquerReleveTermine(str(a.ficheId), a.termine === undefined ? true : booleen(a.termine)),
  },

  // ══ Lot I ══
  {
    nom: "fiches.directPresents",
    module: "fiches",
    outil: "releve_presents",
    categorie: "lecture",
    description: "Qui est sur ce relevé en ce moment (relevé à deux en direct) : prénom, rôle (terrain = mesure sur place, bureau = regarde), cible en cours et phrase lisible (« Jean mesure le mur 3 »). Liste vide = personne.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => presentsReleve(str(a.ficheId)),
  },
  {
    nom: "fiches.directEnCours",
    module: "fiches",
    categorie: "lecture",
    description: "Relevés ouverts en ce moment dans l'entreprise : fiche, nom, lien du croquis et qui est dessus.",
    schema: { type: "object", properties: {}, required: [] },
    appeler: () => relevesEnCours(),
  },
  {
    nom: "fiches.directRelire",
    module: "fiches",
    categorie: "lecture",
    description: "Saisie enregistrée d'une fiche (murs, éléments, mesures en mm) et heure du dernier enregistrement, telle qu'un appareil du relevé en direct la relit après une coupure. Pour le détail complet (client, variantes), utiliser fiche_lire.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => relireSaisieDirect(str(a.ficheId)),
  },
  {
    nom: "fiches.voixInterpreter",
    module: "fiches",
    categorie: "lecture",
    description: "Ce que le relevé comprendrait d'une phrase dite au bouton « Appuyer pour parler » (n'écrit rien) : suivant, précédent, annuler, refaire, cible (mur 3, plafond, diagonale…), élément à poser (fenêtre, porte, prise, prise 240, drain, eau…), mesure en mm (« 42 pouces et 3/8 », « 8 pieds 2 », « 1220 mm »), note, ou inconnu. uniteNue = unité d'un nombre dit sans unité (po par défaut).",
    schema: { type: "object", properties: { texte: S.texte("Phrase telle que transcrite"), uniteNue: S.choix(["po", "pi", "mm", "cm", "m"], "Unité d'un nombre sans unité") }, required: ["texte"] },
    appeler: (a) => interpreterVoix(str(a.texte), strOu(a.uniteNue) ? str(a.uniteNue) : "po"),
  },
];
