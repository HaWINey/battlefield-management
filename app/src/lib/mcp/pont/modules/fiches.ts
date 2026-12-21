/**
 * Pont MCP — module fiches (plan 18) : fiches de relevé / mesures de pièce (app/(app)/fiches/actions.ts,
 * croquis-actions.ts, variantes-actions.ts). Voir modules/leads.ts pour le modèle.
 *
 * Format de la saisie (lib/fiches/types.ts, FicheSaisie) — TOUT en millimètres entiers :
 *   { type, nom, hauteurPlafond: Mesure, notes?, murs: MurSaisie[], elements: ElementSaisie[] }
 *   Mesure = { mm: entier | null, etat: "CONFIRMEE" | "ESTIMEE" | "NON_MESUREE" } (mm null ⇔ NON_MESUREE)
 *   Mur = { ref, direction: E|S|O|N, longueur: Mesure, nom?, note? } — boucle fermée, sens horaire vu de dessus.
 *   Élément = { ref, type, nom?, murRef | null, position, largeur, profondeur, hauteur, hauteurSol: Mesure, coin?, relation?,
 *     referenceRef?, x?, y?, rotation?, note? }
 *   « ref » = id existant (relu par fiches.lireFiche) ou nouvel UUID. Enregistrer REMPLACE tout : un mur ou un élément absent
 *   de la saisie est SUPPRIMÉ. On passe donc toujours la saisie complète relue puis modifiée.
 * Non catalogué : fiches.croquis.photo (ajouterPhotoMur) — exige un fichier téléversé.
 */
import { journaliserMesures, type MesureJournal } from "@/app/(app)/fiches/ruban-actions";
import { creerFiche, enregistrerFiche, supprimerFiche } from "@/app/(app)/fiches/actions";
import { creerCroquis, enregistrerCroquis, rattacherFicheAuProjet } from "@/app/(app)/fiches/croquis-actions";
import {
  basculerElementRetire,
  basculerMurRetire,
  creerVariante,
  deplacerVariante,
  enregistrerElementsVariante,
  majVariante,
  renommerVariante,
  supprimerVariante,
} from "@/app/(app)/fiches/variantes-actions";
import { chargerFiche } from "@/lib/fiches/donnees";
import { chargerVariantes } from "@/lib/fiches/variantes-donnees";
import { FINIS, type CategorieFini } from "@/lib/fiches/finis";
import { TYPES_PIECE, type ElementSaisie, type FicheSaisie, type TypePiece } from "@/lib/fiches/types";
import { prismaOrg } from "@/lib/organisation/db";
import { apercuAvisPlanche, creerPlanche, enregistrerPlanche, envoyerAvisPlanche, proposerPlanche, rattacherPlancheProjet, retirerRenduPlanche, supprimerPlanche } from "@/app/(app)/fiches/planches-actions";
import { AMBIANCES, GAMMES_PLANCHE, elementsDePiece, normaliserElements } from "@/lib/materiaux/elements";
import { filtrePlanches } from "@/lib/materiaux/donnees";
import { dossiersFiche } from "@/lib/dossiers/barre";
import { S, booleen, exigerRole, str, strOu, type ActionMcp } from "../types";

const objet = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

const SAISIE = S.objet(
  "Saisie COMPLÈTE de la fiche (FicheSaisie, mm entiers) : { type, nom, hauteurPlafond:{mm,etat}, notes, murs:[{ref,direction:E|S|O|N,longueur:{mm,etat},nom,note}], " +
    "elements:[{ref,type,nom,murRef,position,largeur,profondeur,hauteur,hauteurSol (Mesures),coin,relation,referenceRef,x,y,rotation,note}] }. etat : CONFIRMEE | ESTIMEE | NON_MESUREE (mm null). " +
    "Relire par fiches.lireFiche et renvoyer tout : ce qui manque est supprimé. " +
    "MUR EN BIAIS : ajouter au mur cap (degrés, 0 = est, 90 = sud, sens horaire vu de dessus ; direction = point cardinal le plus proche) et capFixe:true seulement si l'angle a été RELEVÉ ; sinon l'angle réel est calculé à partir des longueurs et des diagonales. cap:null remet le mur d'équerre ; cap absent = inchangé. " +
    "DIAGONALES (vérifient l'équerre, repèrent une mesure fausse) : controles:[{ref,deMurRef,aMurRef,longueur:{mm,etat}}], le coin d'un mur étant son DÉBUT ; controles absent = inchangées, [] = toutes retirées. " +
    "PROPRIÉTÉS D'UN MUR (toutes facultatives ; absentes = inchangées) : genre : PLEIN | DEMI (demi-mur, muret) | OUVERT (limite sans mur, aire ouverte) | VITRE | NAIN (mur nain sous un rampant, combles : hauteur = hauteur du mur nain, rampantMm = longueur de la pente mesurée le long du rampant jusqu'au plafond plat ou au faîte ; hauteurPlafond = le haut du rampant) ; statut : EXISTANT | A_DEMOLIR | A_CONSTRUIRE ; hauteur:{mm,etat} (si différente du plafond) ; epaisseur:{mm,etat} ; nature : CLOISON | PORTEUR | EXTERIEUR | MITOYEN | FONDATION ; aplombMm (hors d'aplomb relevé) ; flecheMm (MUR COURBE : flèche de l'arc au milieu de la corde, positive = bombé vers l'extérieur, négative = vers la pièce ; longueur reste la CORDE). REDANS (cheminée, gaine, colonne engagée, niche) : ce sont de petits murs de plus dans le contour (retour, face, retour). " +
    "ESCALIER (type ESCALIER, sur un mur) : largeur = longueur de la volée le long du mur, profondeur = largeur de l'escalier, hauteur = hauteur totale à monter, echappee:{mm,etat} = hauteur libre au-dessus des marches, nbMarches = nombre de contremarches ; la validation avertit quand la hauteur de marche, le giron, la largeur ou l'échappée sortent des repères du Code. PLATEFORME = marche ou plateforme (hauteur = dénivelé). PLANCHER HORS NIVEAU : plancherEcartMm = écart en mm entre le point le plus haut et le plus bas (0 = de niveau, null = pas vérifié, absent = inchangé). " +
    "PLAFOND EN PENTE : plafond:{forme: PLAT | PENTE | CATHEDRALE, bas:{mm,etat}} ; hauteurPlafond est alors la hauteur la plus HAUTE et bas la plus basse (absent = inchangé). " +
    "ÉLÉMENTS en plus des armoires et ouvertures : obstacles COLONNE, GAINE, POUTRE, RETOMBEE (hauteurSol = hauteur libre dessous) et services PRISE, PRISE_240, INTERRUPTEUR, PLOMBERIE, DRAIN, GAZ, VENTILATION (position sur le mur + hauteurSol).",
);
const finisTexte = (Object.keys(FINIS) as CategorieFini[]).map((c) => `${c} : ${FINIS[c].map((f) => f.cle).join(", ")}`).join(" ; ");

export const ACTIONS_FICHES: ActionMcp[] = [
  {
    nom: "fiches.creerFiche",
    module: "fiches",
    categorie: "interne",
    description: "Crée une fiche de mesures CUISINE ou SALLE_DE_BAIN (éditeur classique) avec 4 murs non mesurés, rattachée à un lead et/ou un client (au moins un ; lead converti → aussi à son client). Autres types de pièce ou rattachement à un projet : fiches.croquisCreer.",
    schema: { type: "object", properties: { type: S.choix(["CUISINE", "SALLE_DE_BAIN"], "Type de pièce"), leadId: S.id("Lead"), clientId: S.id("Client") }, required: ["type"] },
    appeler: (a) => creerFiche({ type: str(a.type) as TypePiece, leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null }),
  },
  {
    nom: "fiches.croquisCreer",
    module: "fiches",
    categorie: "interne",
    description: "Crée un PLAN vide (fiche sans murs) de n'importe quel type, INTÉRIEUR (cuisine, salle de bain, sous-sol…) ou EXTÉRIEUR (TERRASSE, TERRAIN, STATIONNEMENT, AMENAGEMENT_PAYSAGER : le contour se relève comme les murs d'une pièce), rattaché à un projet (prend son client et son lead), un lead ou un client. Ensuite fiche_enregistrer y met les murs et les éléments : le plan 2D et la vue 3D se dessinent seuls et paraissent sur la fiche du projet (onglet Travaux → Plans).",
    schema: {
      type: "object",
      properties: { type: S.choix(TYPES_PIECE, "Type de pièce"), nom: S.texte("Nom (défaut : type de pièce)"), projectId: S.id("Projet"), leadId: S.id("Lead"), clientId: S.id("Client") },
      required: ["type"],
    },
    appeler: (a) => creerCroquis({ type: str(a.type) as TypePiece, nom: strOu(a.nom) ?? null, projectId: strOu(a.projectId) ?? null, leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null }),
  },
  {
    nom: "fiches.croquisRattacherProjet",
    module: "fiches",
    categorie: "interne",
    description: "Rattache un plan existant (fiche de mesures) à un projet du même client ou du même lead, pour qu'il paraisse dans les plans du projet ; projectId vide = le détacher.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche (plan)"), projectId: S.id("Projet (vide = détacher)") }, required: ["ficheId"] },
    appeler: (a) => rattacherFicheAuProjet(str(a.ficheId), strOu(a.projectId) ?? null),
  },
  {
    nom: "fiches.enregistrerFiche",
    module: "fiches",
    outil: "fiche_enregistrer",
    categorie: "interne",
    description:
      "Enregistre la saisie COMPLÈTE d'une fiche (murs, éléments, hauteur de plafond, notes) : murs et éléments absents de la saisie sont SUPPRIMÉS. Forme invalide = refus ; incohérences (contour pas refermé…) enregistrées quand même et renvoyées dans `erreurs`. Si la fiche a des variantes, la forme (nombre et directions des murs) ne peut pas changer ; seulement mesures, noms, notes et éléments. Renvoie `idsAttribues` (nouvelles refs → ids).",
    schema: { type: "object", properties: { id: S.id("Fiche"), saisie: SAISIE }, required: ["id", "saisie"] },
    appeler: async (a) => {
      const id = str(a.id);
      const saisie = objet<FicheSaisie>(a.saisie);
      const { db } = await prismaOrg();
      const n = await db.variantePiece.count({ where: { ficheId: id } });
      // Fiche à variantes : la règle « même forme » de l'enregistrement par croquis protège les murs retirés des variantes.
      return n > 0 ? enregistrerCroquis(id, saisie) : enregistrerFiche(id, saisie);
    },
  },
  {
    nom: "fiches.supprimerFiche",
    module: "fiches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une fiche de mesures, ses murs, éléments et variantes.",
    schema: { type: "object", properties: { id: S.id("Fiche") }, required: ["id"] },
    appeler: (a) => supprimerFiche(str(a.id)),
  },

  // ── Variantes (choix d'aménagement, jamais de mesures) ─────────────────────
  {
    nom: "fiches.creerVariante",
    module: "fiches",
    categorie: "interne",
    description: "Crée une variante d'aménagement (nom par défaut) sur une fiche ; renvoie son id et la liste des variantes.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche") }, required: ["ficheId"] },
    appeler: (a) => creerVariante(str(a.ficheId)),
  },
  {
    nom: "fiches.renommerVariante",
    module: "fiches",
    categorie: "interne",
    description: "Renomme une variante (80 caractères au plus).",
    schema: { type: "object", properties: { id: S.id("Variante"), nom: S.texte("Nouveau nom") }, required: ["id", "nom"] },
    appeler: (a) => renommerVariante(str(a.id), str(a.nom)),
  },
  {
    nom: "fiches.supprimerVariante",
    module: "fiches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une variante (ses murs retirés et ses éléments propres) ; les mesures de la pièce ne changent pas.",
    schema: { type: "object", properties: { id: S.id("Variante") }, required: ["id"] },
    appeler: (a) => supprimerVariante(str(a.id)),
  },
  {
    nom: "fiches.deplacerVariante",
    module: "fiches",
    categorie: "interne",
    description: "Déplace une variante d'un rang vers la gauche (-1) ou la droite (+1).",
    schema: { type: "object", properties: { id: S.id("Variante"), sens: { type: "number", enum: [-1, 1], description: "-1 gauche, +1 droite" } }, required: ["id", "sens"] },
    appeler: (a) => deplacerVariante(str(a.id), Number(a.sens) < 0 ? -1 : 1),
  },
  {
    nom: "fiches.basculerMurRetire",
    module: "fiches",
    categorie: "interne",
    description: "Marque (retire: true) ou démarque un MUR de la pièce comme retiré dans une variante (ex. mur abattu).",
    schema: { type: "object", properties: { varianteId: S.id("Variante"), murId: S.id("Mur de la pièce"), retire: S.bool("Retiré dans la variante") }, required: ["varianteId", "murId", "retire"] },
    appeler: (a) => basculerMurRetire(str(a.varianteId), str(a.murId), booleen(a.retire)),
  },
  {
    nom: "fiches.basculerElementRetire",
    module: "fiches",
    categorie: "interne",
    description: "Masque (retire: true) ou réaffiche un élément de la PIÈCE dans une variante.",
    schema: { type: "object", properties: { varianteId: S.id("Variante"), elementId: S.id("Élément de la pièce"), retire: S.bool("Masqué dans la variante") }, required: ["varianteId", "elementId", "retire"] },
    appeler: (a) => basculerElementRetire(str(a.varianteId), str(a.elementId), booleen(a.retire)),
  },
  {
    nom: "fiches.majVariante",
    module: "fiches",
    categorie: "interne",
    description: `Modifie une variante : « partir de zéro », finis (clés — ${finisTexte}), notes. Seuls les champs fournis changent.`,
    schema: {
      type: "object",
      properties: { id: S.id("Variante"), partirDeZero: S.bool("Partir de zéro (pièce vidée)"), finis: S.objet("Finis { armoires?, comptoir?, plancher? } (clés ci-dessus)"), notes: S.texte("Notes (vide = aucune)") },
      required: ["id"],
    },
    appeler: (a) =>
      majVariante(str(a.id), {
        ...(a.partirDeZero !== undefined ? { partirDeZero: booleen(a.partirDeZero) } : {}),
        ...(a.finis !== undefined ? { finis: objet<Partial<Record<CategorieFini, string>>>(a.finis) } : {}),
        ...(a.notes !== undefined ? { notes: strOu(a.notes) ?? null } : {}),
      }),
  },
  {
    nom: "fiches.enregistrerElementsVariante",
    module: "fiches",
    categorie: "interne",
    description:
      "Enregistre la liste COMPLÈTE des éléments PROPRES à une variante (même format ElementSaisie que la fiche, mm entiers) : ses éléments absents de la liste sont supprimés ; la pièce et les autres variantes ne sont jamais touchées. Relire par fiches.lireFiche (variantes[].elements).",
    schema: { type: "object", properties: { varianteId: S.id("Variante"), elements: { type: "array", items: { type: "object" }, description: "Éléments (ElementSaisie[])" } }, required: ["varianteId", "elements"] },
    appeler: (a) => enregistrerElementsVariante(str(a.varianteId), objet<ElementSaisie[]>(a.elements) ?? []),
  },

  {
    nom: "fiches.mesuresJournaliser",
    module: "fiches",
    categorie: "interne",
    description: "Ajoute des prises au JOURNAL BRUT des mesures d'une fiche (50 au plus) : ce journal garde chaque mesure prise (ruban Bluetooth, laser, pavé au doigt), jamais modifiée. Il ne change PAS la fiche : la valeur retenue se met par fiche_enregistrer. Chaque entrée : { cle (UUID neuf), cible (« mur:<ref> », « plafond », « element:<ref>:<champ> », « libre »), mm (entier ou null), texteBrut, source : RUBAN | LASER | DOIGT, suite : RETENUE | MOYENNE | REMPLACE | ILLISIBLE | ANNULEE, prisLe (ISO) }. Bluetooth direct : `direct` facultatif = { transport:\"DIRECT\", genre, um (µm signé), angleDeg, reference : AVANT|ARRIERE|LASER_MARQUAGE|AIMANT, source : RUBAN|LASER, outilId, mesureUuid (texte décimal), groupe, lettre, enDirect, trame (hex), detail (objet) }.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche"), entrees: { type: "array", description: "Prises à journaliser", items: { type: "object" } } }, required: ["ficheId", "entrees"] },
    appeler: (a) => journaliserMesures(str(a.ficheId), objet<MesureJournal[]>(a.entrees) ?? []),
  },

  // ── Lectures ───────────────────────────────────────────────────────────────
  {
    nom: "fiches.lireFiche",
    module: "fiches",
    outil: "fiche_lire",
    categorie: "lecture",
    description: "Contenu complet d'une fiche de mesures : saisie (murs, éléments, mesures en mm et leur état), client / lead / projet, date et auteur du relevé, et ses variantes (murs et éléments retirés, éléments propres, finis, notes).",
    schema: { type: "object", properties: { id: S.id("Fiche") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const id = str(a.id);
      const f = await chargerFiche(id);
      if (!f) return { ok: false, error: "Fiche introuvable." };
      const projet = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id }, select: { projectId: true } });
      return { ...f, projectId: projet?.projectId ?? null, lien: `/fiches/${id}`, variantes: await chargerVariantes(id) };
    },
  },
  {
    nom: "fiches.listerFiches",
    module: "fiches",
    categorie: "lecture",
    description: "Liste les fiches de mesures (50 au plus, plus récentes d'abord), filtrées par lead, client ou projet : id, type, nom, nombre de murs / éléments / variantes, date du relevé.",
    schema: { type: "object", properties: { leadId: S.id("Lead"), clientId: S.id("Client"), projectId: S.id("Projet") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const rows = await (await prismaOrg()).db.fichePiece.findMany({
        where: { ...(strOu(a.leadId) ? { leadId: str(a.leadId) } : {}), ...(strOu(a.clientId) ? { clientId: str(a.clientId) } : {}), ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}) },
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: { id: true, type: true, nom: true, leadId: true, clientId: true, projectId: true, mesureLe: true, updatedAt: true, _count: { select: { murs: true, elements: true, variantes: true } } },
      });
      return rows.map((f) => ({ ...f, lien: `/fiches/${f.id}` }));
    },
  },

  {
    nom: "fiches.mesuresJournal",
    module: "fiches",
    categorie: "lecture",
    description: "Journal brut des mesures prises sur une fiche (200 dernières, plus récentes d'abord) : cible, mm, texte tapé par l'appareil, source (RUBAN, LASER, DOIGT), ce qu'on en a fait (retenue, moyenne de deux prises concordantes, remplacée, illisible, annulée), qui et quand ; pour le Bluetooth direct : valeur exacte en µm, genre (longueur, niveau, aplomb…), angle, référence de mesure, outil, numéro de la mesure sur l'outil, groupe, lettre et trame brute. Sans ficheId : les ESSAIS du ruban (écran /fiches/ruban), utiles pour connaître le format exact que l'appareil envoie.",
    schema: { type: "object", properties: { ficheId: S.id("Fiche (vide = essais du ruban)") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const rows = await (await prismaOrg()).db.mesurePrise.findMany({
        where: { ficheId: strOu(a.ficheId) ?? null },
        orderBy: { prisLe: "desc" },
        take: 200,
        select: { cible: true, mm: true, texteBrut: true, source: true, suite: true, appareil: true, prisLe: true, prisPar: { select: { name: true } }, um: true, genre: true, angleDeg: true, reference: true, transport: true, outilId: true, mesureUuid: true, groupe: true, lettre: true, enDirect: true, trame: true, detail: true },
      });
      return rows.map((r) => ({ ...r, prisPar: r.prisPar?.name ?? null }));
    },
  },

  // ── Planches de matériaux (étape ② Matériaux du dossier) ─────────────────
  {
    nom: "fiches.creerPlanche",
    module: "fiches",
    outil: "planche_creer",
    categorie: "interne",
    description: "Crée une planche de matériaux (style, gamme visée et choix par élément d'une pièce) rattachée à un lead et/ou un client, ou à une fiche de mesures (prend son lead / client). Puis fiches.enregistrerPlanche pour la remplir.",
    schema: {
      type: "object",
      properties: { piece: S.choix(TYPES_PIECE, "Type de pièce"), leadId: S.id("Lead"), clientId: S.id("Client"), ficheId: S.id("Fiche de mesures de la pièce"), nom: S.texte("Nom (défaut : type de pièce)") },
      required: ["piece"],
    },
    appeler: (a) => creerPlanche({ piece: str(a.piece) as TypePiece, leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null, ficheId: strOu(a.ficheId) ?? null, nom: strOu(a.nom) ?? null }),
  },
  {
    nom: "fiches.enregistrerPlanche",
    module: "fiches",
    outil: "planche_modifier",
    categorie: "interne",
    description:
      "Modifie une planche de matériaux : seuls les champs fournis changent. `elements` REMPLACE la liste complète (relire par fiches.lirePlanche) : " +
      "[{ cle, description, materialCode? }] — clés permises selon la pièce (voir fiches.lirePlanche → elementsPossibles) ; materialCode = code d'un matériau du catalogue (materiaux_estimateur). " +
      `Ambiances proposées : ${AMBIANCES.map((x) => x.cle).join(", ")}.`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Planche"),
        nom: S.texte("Nom"),
        style: S.texte("Style (moderne, scandinave…)"),
        gamme: S.choix(GAMMES_PLANCHE, "Gamme visée"),
        notes: S.texte("Notes"),
        ficheId: S.texte("Fiche de mesures de la même pièce (vide = aucune)"),
        elements: { type: "array", description: "Liste COMPLÈTE des choix", items: { type: "object", properties: { cle: { type: "string" }, description: { type: "string" }, materialCode: { type: "string" } }, required: ["cle"] } },
      },
      required: ["id"],
    },
    appeler: (a) =>
      enregistrerPlanche(str(a.id), {
        ...(a.nom !== undefined ? { nom: str(a.nom) } : {}),
        ...(a.style !== undefined ? { style: str(a.style) } : {}),
        ...(a.gamme !== undefined ? { gamme: str(a.gamme) } : {}),
        ...(a.notes !== undefined ? { notes: str(a.notes) } : {}),
        ...(a.ficheId !== undefined ? { ficheId: strOu(a.ficheId) ?? null } : {}),
        ...(a.elements !== undefined ? { elements: objet<unknown>(a.elements) } : {}),
      }),
  },
  {
    nom: "fiches.proposerPlanche",
    module: "fiches",
    categorie: "interne",
    description: "Demande à l'IA une proposition de choix (une description par élément) d'après la pièce, le style, la gamme et la demande du client. N'ENREGISTRE RIEN : renvoie `elements`, à passer ensuite à fiches.enregistrerPlanche si on les garde.",
    schema: { type: "object", properties: { id: S.id("Planche"), consigne: S.texte("Précision (ex. le client aime le bois)") }, required: ["id"] },
    appeler: (a) => proposerPlanche(str(a.id), strOu(a.consigne) ?? null),
  },
  {
    nom: "fiches.supprimerPlanche",
    module: "fiches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une planche de matériaux (les rendus IA déjà faits restent dans le dossier).",
    schema: { type: "object", properties: { id: S.id("Planche") }, required: ["id"] },
    appeler: (a) => supprimerPlanche(str(a.id)),
  },
  {
    nom: "fiches.rattacherPlancheProjet",
    module: "fiches",
    categorie: "interne",
    description:
      "Rattache une planche de matériaux à un projet du même client (ou du même lead) : quand un client a plusieurs projets, la barre d'étapes Mesures → Matériaux → Rendu → Soumission est calculée par dossier (projet). projectId vide = la détacher (elle suit alors sa fiche, son estimation ou son lead). Les fiches de mesures : fiches.croquis.rattacherProjet. Les rendus suivent leur planche ou l'estimation qui les joint. Dossiers d'un client : fiches.dossiers.",
    schema: { type: "object", properties: { id: S.id("Planche"), projectId: S.id("Projet (vide = détacher)") }, required: ["id"] },
    appeler: (a) => rattacherPlancheProjet(str(a.id), strOu(a.projectId) ?? null),
  },
  {
    nom: "fiches.dossiers",
    outil: "dossiers_client",
    module: "fiches",
    categorie: "lecture",
    description:
      "Dossiers d'un client (ou d'un lead) quand il en a plusieurs : un par projet, un par demande (lead sans projet) et « à rattacher », avec le nombre de fiches de mesures, planches, rendus et soumissions de chacun (barre d'étapes de la fiche). null = un seul dossier (barre unique).",
    schema: { type: "object", properties: { clientId: S.id("Client"), leadId: S.id("Lead") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const clientId = strOu(a.clientId), leadId = strOu(a.leadId);
      if (!clientId && !leadId) return { ok: false, error: "clientId ou leadId requis." };
      return { ok: true, dossiers: await dossiersFiche(clientId ? { clientId } : { leadId: leadId! }) };
    },
  },
  {
    nom: "fiches.lirePlanche",
    module: "fiches",
    categorie: "lecture",
    description: "Contenu d'une planche de matériaux : pièce, style, gamme, choix par élément, éléments possibles pour la pièce, rendus IA, avis du client.",
    schema: { type: "object", properties: { id: S.id("Planche") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const p = await (await prismaOrg()).db.plancheMateriaux.findUnique({ where: { id: str(a.id) } });
      if (!p) return { ok: false, error: "Planche introuvable." };
      return { ...p, elements: normaliserElements(p.piece, p.elements), elementsPossibles: elementsDePiece(p.piece), lien: `/fiches/planche/${p.id}` };
    },
  },
  {
    nom: "fiches.listerPlanches",
    module: "fiches",
    outil: "planches_lister",
    categorie: "lecture",
    description: "Liste les planches de matériaux d'un lead ou d'un client (le client inclut celles de ses leads) : id, pièce, nom, style, gamme, nombre de choix et de rendus, avis du client.",
    schema: { type: "object", properties: { leadId: S.id("Lead"), clientId: S.id("Client") }, required: [] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const leadId = strOu(a.leadId), clientId = strOu(a.clientId);
      const rows = await (await prismaOrg()).db.plancheMateriaux.findMany({
        where: leadId || clientId ? filtrePlanches(leadId ? { leadId } : { clientId }) : {},
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: { id: true, piece: true, nom: true, style: true, gamme: true, elements: true, renduIds: true, avisStatut: true, leadId: true, clientId: true, updatedAt: true },
      });
      return rows.map(({ elements, ...p }) => ({ ...p, nbChoix: Array.isArray(elements) ? elements.length : 0, lien: `/fiches/planche/${p.id}` }));
    },
  },
  {
    nom: "fiches.apercuAvisPlanche",
    module: "fiches",
    categorie: "lecture",
    description: "Aperçu EXACT du courriel « voici la direction proposée » d'une planche (destinataire, sujet, HTML) : rendus IA de la planche + matériaux en mots, aucun prix. N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Planche"), mot: S.texte("Mot personnel facultatif (aucun prix)") }, required: ["id"] },
    appeler: (a) => apercuAvisPlanche(str(a.id), strOu(a.mot) ?? null),
  },
  {
    nom: "fiches.envoyerAvisPlanche",
    module: "fiches",
    outil: "planche_envoyer_avis",
    categorie: "sortant",
    description: "Envoie au client (courriel du client ou du contact du lead) le lien vers la page où il voit les rendus IA et les matériaux de la planche et répond « J'aime cette direction » / « J'aimerais des changements ». Aucun prix. Exige au moins un rendu attaché à la planche.",
    schema: { type: "object", properties: { id: S.id("Planche"), mot: S.texte("Mot personnel facultatif (aucun prix)") }, required: ["id"] },
    appeler: (a) => envoyerAvisPlanche(str(a.id), strOu(a.mot) ?? null),
  },
  {
    nom: "fiches.retirerRenduPlanche",
    module: "fiches",
    categorie: "interne",
    description: "Retire un rendu IA d'une planche (il reste dans le dossier du client) : il ne sera plus montré sur la page d'avis.",
    schema: { type: "object", properties: { id: S.id("Planche"), documentId: S.id("Document du rendu") }, required: ["id", "documentId"] },
    appeler: (a) => retirerRenduPlanche(str(a.id), str(a.documentId)),
  },
];
