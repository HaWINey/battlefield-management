/**
 * Pont MCP — module sous_traitants (plan 18). Voir modules/leads.ts pour le modèle.
 * Sources : app/(app)/sous-traitants/actions.ts, sous-traitants/[id]/portail-actions.ts.
 *  - les noms d'action() contiennent un tiret (« sous-traitants.creer ») ou deux points (« portail.compte.creer ») :
 *    entrées renommées au format module.verbe ; action() garde son propre nom pour le contrôle et le journal ;
 *  - updateSousTraitant remplace TOUS les champs du formulaire → relecture et fusion ;
 *  - le lien d'activation du portail (jeton) n'est JAMAIS rendu au modèle : il part seulement par courriel.
 */
import {
  couperIaSousTraitant,
  createSousTraitant,
  deleteSousTraitant,
  echangesSousTraitant,
  majPrixSousTraitant,
  marquerContactFait,
  setSousTraitantStatut,
  updateSousTraitant,
} from "@/app/(app)/sous-traitants/actions";
import {
  activerComptePortail,
  ajouterPieceConformite,
  creerComptePortail,
  nouveauLienPortail,
  refuserPieceConformite,
  validerPieceConformite,
} from "@/app/(app)/sous-traitants/[id]/portail-actions";
import {
  apercuPrixSousTraitants,
  envoyerPrixSousTraitants,
  lirePrixSousTraitants,
  noterPrixSousTraitant,
  revoquerLien3dSousTraitants,
  utiliserPrixSousTraitant,
} from "@/app/(app)/estimations/[id]/sous-traitants/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { SPECIALITES, normaliserSpecialite } from "@/lib/sous-traitants/specialites";
import { conformiteDe } from "@/lib/portail/operatrice";
import { S, booleen, exigerRole, fd, liste, nombre, str, strOu, type ActionMcp } from "../types";

const STATUTS = ["NOUVEAU", "RENCONTRE", "ACTIF", "INACTIF"] as const;
type Statut = (typeof STATUTS)[number];

const CHAMPS_ST = {
  nom: S.texte("Nom de la compagnie ou de la personne"),
  contactNom: S.texte("Personne-contact"),
  specialite: S.choix(SPECIALITES, "Spécialité (liste fixe)"),
  phone: S.texte("Téléphone"),
  email: S.texte("Courriel"),
  website: S.texte("Site web"),
  facebook: S.texte("Facebook"),
  instagram: S.texte("Instagram"),
  linkedin: S.texte("LinkedIn"),
  ville: S.texte("Ville"),
  statut: S.choix(STATUTS, "Statut (défaut NOUVEAU)"),
  tarifs: S.texte("Tarifs (texte libre)"),
  notes: S.texte("Notes"),
  rappelContactAt: S.date("Date de rappel (9 h ; vide = aucun)"),
};
const CLES = Object.keys(CHAMPS_ST);

function formulaireSt(v: Record<string, unknown>): FormData {
  const o: Record<string, unknown> = {};
  for (const k of CLES) {
    const x = v[k];
    o[k] = x instanceof Date ? x.toISOString().slice(0, 10) : str(x);
  }
  o.statut = str(v.statut) || "NOUVEAU";
  return fd(o);
}

const sansLien = <T extends { lien?: string }>(r: T) => {
  const { lien: _lien, ...reste } = r;
  return reste;
};

export const ACTIONS_SOUS_TRAITANTS: ActionMcp[] = [
  {
    nom: "sous_traitants.creer",
    module: "sous_traitants",
    categorie: "interne",
    description: "Ajoute un sous-traitant au répertoire. N'envoie rien (la campagne de demande de prix est à part).",
    schema: { type: "object", properties: CHAMPS_ST, required: ["nom", "specialite"] },
    appeler: (a) => createSousTraitant(formulaireSt(a)),
  },
  {
    nom: "sous_traitants.modifier",
    module: "sous_traitants",
    categorie: "interne",
    description: "Modifie la fiche d'un sous-traitant : seuls les champs fournis changent (les autres sont relus et gardés).",
    schema: { type: "object", properties: { id: S.id("Sous-traitant"), ...CHAMPS_ST }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const st = await db.sousTraitant.findUnique({ where: { id } });
      if (!st) return { ok: false, error: "Sous-traitant introuvable." };
      const fusion: Record<string, unknown> = { ...st, specialite: normaliserSpecialite(st.specialite) };
      for (const k of CLES) if (a[k] !== undefined) fusion[k] = a[k];
      return updateSousTraitant(id, formulaireSt(fusion));
    },
  },
  {
    nom: "sous_traitants.supprimer",
    module: "sous_traitants",
    categorie: "suppression",
    description:
      "Supprime DÉFINITIVEMENT un sous-traitant (Loi 25) : ses documents personnels (conformité, son dossier, fichiers compris) et ses comptes du portail partent avec ; ses photos de chantier restent aux projets.",
    schema: { type: "object", properties: { id: S.id("Sous-traitant") }, required: ["id"] },
    appeler: (a) => deleteSousTraitant(str(a.id)),
  },
  {
    nom: "sous_traitants.contactFait",
    module: "sous_traitants",
    categorie: "interne",
    description: "« Contact fait » : horodate le dernier contact et repousse la relance de N jours (vide = aucune relance). N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Sous-traitant"), prochaineRelanceJours: S.nombre("Prochaine relance dans N jours") }, required: ["id"] },
    appeler: (a) => marquerContactFait(str(a.id), nombre(a.prochaineRelanceJours)),
  },
  {
    nom: "sous_traitants.statut",
    module: "sous_traitants",
    categorie: "interne",
    description: "Change le statut d'un sous-traitant (NOUVEAU, RENCONTRE, ACTIF, INACTIF).",
    schema: { type: "object", properties: { id: S.id("Sous-traitant"), statut: S.choix(STATUTS, "Statut") }, required: ["id", "statut"] },
    appeler: (a) => setSousTraitantStatut(str(a.id), str(a.statut) as Statut),
  },
  {
    nom: "sous_traitants.prix",
    module: "sous_traitants",
    categorie: "interne",
    description:
      "Valide / rejette / corrige un prix reçu d'un sous-traitant (catalogue interne). prefere = sous-traitant préféré pour cet article (valide le prix). N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        prixId: S.id("Prix reçu (voir sous_traitants.echanges)"),
        statut: S.choix(["VALIDE", "REJETE", "A_VALIDER"], "Statut"),
        prix: S.nombre("Prix corrigé"),
        unite: S.texte("Unité"),
        prefere: S.bool("Préféré pour cet article"),
      },
      required: ["prixId"],
    },
    appeler: (a) =>
      majPrixSousTraitant(str(a.prixId), {
        ...(strOu(a.statut) ? { statut: str(a.statut) as "VALIDE" | "REJETE" | "A_VALIDER" } : {}),
        ...(a.prix !== undefined ? { prix: nombre(a.prix) ?? null } : {}),
        ...(strOu(a.unite) ? { unite: str(a.unite) } : {}),
        ...(a.prefere !== undefined ? { prefere: booleen(a.prefere) } : {}),
      }),
  },
  {
    nom: "sous_traitants.couperIa",
    module: "sous_traitants",
    categorie: "interne",
    description: "Arrête la demande de prix et les réponses IA pour ce sous-traitant (envois planifiés annulés).",
    schema: { type: "object", properties: { id: S.id("Sous-traitant") }, required: ["id"] },
    appeler: (a) => couperIaSousTraitant(str(a.id), true),
  },
  {
    nom: "sous_traitants.reprendreIa",
    module: "sous_traitants",
    categorie: "sortant",
    description: "Reprend l'IA pour ce sous-traitant : ses réponses par courriel (en tant que l'admin) peuvent de nouveau partir automatiquement.",
    schema: { type: "object", properties: { id: S.id("Sous-traitant") }, required: ["id"] },
    appeler: (a) => couperIaSousTraitant(str(a.id), false),
  },
  // ── Compte du portail et conformité ─────────────────────────────────────────────────────────
  {
    nom: "sous_traitants.creerComptePortail",
    module: "sous_traitants",
    categorie: "sortant",
    description:
      "Crée le compte du portail des sous-traitants (nom + courriel) et émet un lien d'activation. Le lien n'est pas rendu ici : l'envoyer ensuite par sous_traitants.envoyerLienPortail.",
    schema: { type: "object", properties: { sousTraitantId: S.id("Sous-traitant"), nom: S.texte("Nom de la personne"), courriel: S.texte("Courriel de connexion") }, required: ["sousTraitantId", "nom", "courriel"] },
    appeler: async (a) => sansLien(await creerComptePortail(str(a.sousTraitantId), str(a.nom), str(a.courriel))),
  },
  {
    nom: "sous_traitants.envoyerLienPortail",
    module: "sous_traitants",
    categorie: "sortant",
    description: "Émet un NOUVEAU lien d'activation du portail (l'ancien devient invalide) et l'envoie par courriel au sous-traitant.",
    schema: { type: "object", properties: { sousTraitantId: S.id("Sous-traitant"), userId: S.id("Compte du portail (voir sous_traitants.fiche)") }, required: ["sousTraitantId", "userId"] },
    appeler: async (a) => sansLien(await nouveauLienPortail(str(a.sousTraitantId), str(a.userId), true)),
  },
  {
    nom: "sous_traitants.reactiverComptePortail",
    module: "sous_traitants",
    categorie: "sortant",
    description: "Réactive un compte du portail (le sous-traitant peut de nouveau se connecter et voir ses chantiers).",
    schema: { type: "object", properties: { sousTraitantId: S.id("Sous-traitant"), userId: S.id("Compte du portail") }, required: ["sousTraitantId", "userId"] },
    appeler: (a) => activerComptePortail(str(a.sousTraitantId), str(a.userId), true),
  },
  {
    nom: "sous_traitants.desactiverComptePortail",
    module: "sous_traitants",
    categorie: "interne",
    description: "Désactive un compte du portail (plus de connexion possible ; réversible).",
    schema: { type: "object", properties: { sousTraitantId: S.id("Sous-traitant"), userId: S.id("Compte du portail") }, required: ["sousTraitantId", "userId"] },
    appeler: (a) => activerComptePortail(str(a.sousTraitantId), str(a.userId), false),
  },
  {
    nom: "sous_traitants.ajouterPieceConformite",
    module: "sous_traitants",
    categorie: "interne",
    description: "Ajoute (déjà validée) une pièce de conformité RBQ, CNESST ou ASSURANCE avec son échéance, sans fichier.",
    schema: {
      type: "object",
      properties: {
        sousTraitantId: S.id("Sous-traitant"),
        type: S.choix(["RBQ", "CNESST", "ASSURANCE"], "Type de pièce"),
        numero: S.texte("Numéro (licence, dossier, police)"),
        assureur: S.texte("Assureur (assurance)"),
        expireLe: S.date("Échéance"),
      },
      required: ["sousTraitantId", "type", "expireLe"],
    },
    appeler: (a) => ajouterPieceConformite(str(a.sousTraitantId), str(a.type), str(a.numero), str(a.assureur), str(a.expireLe)),
  },
  {
    nom: "sous_traitants.validerPieceConformite",
    module: "sous_traitants",
    categorie: "interne",
    description: "Valide une pièce de conformité reçue ; l'échéance doit être lue sur la pièce elle-même.",
    schema: { type: "object", properties: { id: S.id("Pièce de conformité"), expireLe: S.date("Échéance lue sur la pièce"), numero: S.texte("Numéro") }, required: ["id", "expireLe"] },
    appeler: (a) => validerPieceConformite(str(a.id), str(a.expireLe), str(a.numero)),
  },
  {
    nom: "sous_traitants.refuserPieceConformite",
    module: "sous_traitants",
    categorie: "sortant",
    description: "Refuse une pièce de conformité ; le motif est affiché au sous-traitant dans son portail.",
    schema: { type: "object", properties: { id: S.id("Pièce de conformité"), motif: S.texte("Pourquoi (le sous-traitant le verra)") }, required: ["id", "motif"] },
    appeler: (a) => refuserPieceConformite(str(a.id), str(a.motif)),
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "sous_traitants.liste",
    module: "sous_traitants",
    outil: "sous_traitants_liste",
    categorie: "lecture",
    description: "Cherche dans le répertoire des sous-traitants (nom, contact, ville), filtrable par spécialité et statut (50 max).",
    schema: {
      type: "object",
      properties: { recherche: S.texte("Texte cherché"), specialite: S.choix(SPECIALITES, "Spécialité"), statut: S.choix(STATUTS, "Statut") },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const q = str(a.recherche);
      const rows = await db.sousTraitant.findMany({
        where: {
          ...(strOu(a.specialite) ? { specialite: str(a.specialite) } : {}),
          ...(strOu(a.statut) ? { statut: str(a.statut) as Statut } : {}),
          ...(q
            ? { OR: [{ nom: { contains: q, mode: "insensitive" } }, { contactNom: { contains: q, mode: "insensitive" } }, { ville: { contains: q, mode: "insensitive" } }] }
            : {}),
        },
        orderBy: { nom: "asc" },
        take: 50,
        select: { id: true, nom: true, contactNom: true, specialite: true, phone: true, email: true, ville: true, statut: true, dernierContactAt: true, rappelContactAt: true, derniereReponseAt: true },
      });
      return rows;
    },
  },
  {
    nom: "sous_traitants.fiche",
    module: "sous_traitants",
    categorie: "lecture",
    description: "Fiche complète d'un sous-traitant : coordonnées, notes, conformité (voyant + pièces), comptes du portail, projets attitrés, prix validés.",
    schema: { type: "object", properties: { id: S.id("Sous-traitant") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const id = str(a.id);
      const { db } = await prismaOrg();
      const st = await db.sousTraitant.findUnique({
        where: { id },
        select: {
          id: true, nom: true, contactNom: true, specialite: true, phone: true, email: true, website: true, ville: true, statut: true,
          tarifs: true, notes: true, gamme: true, descriptionService: true, dernierContactAt: true, rappelContactAt: true, demandePrixAt: true,
          derniereReponseAt: true, emailOptOut: true, appelPrevuAt: true,
          comptes: { select: { id: true, name: true, email: true, active: true } },
          conformites: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, numero: true, assureur: true, expireLe: true, statut: true, motifRefus: true } },
          attributions: {
            where: { retireLe: null },
            take: 30,
            select: { id: true, debutAcces: true, finAcces: true, project: { select: { id: true, name: true, status: true } } },
          },
          prix: { where: { statut: "VALIDE" }, take: 50, select: { id: true, libelle: true, unite: true, prix: true, prefere: true } },
        },
      });
      if (!st) return { ok: false, error: "Sous-traitant introuvable." };
      const conformite = await conformiteDe(id);
      return { ...st, conformite, prix: st.prix.map((p) => ({ ...p, prix: p.prix == null ? null : Number(p.prix) })) };
    },
  },
  {
    nom: "sous_traitants.echanges",
    module: "sous_traitants",
    categorie: "lecture",
    description: "Échanges de la demande de prix avec un sous-traitant : messages (courriels reçus / envoyés), prix reçus à valider, relances en attente, IA coupée ou non.",
    schema: { type: "object", properties: { id: S.id("Sous-traitant") }, required: ["id"] },
    appeler: async (a) => {
      const e = await echangesSousTraitant(str(a.id));
      return { ...e, messages: e.messages.slice(-30).map((m) => ({ ...m, corps: (m.corps ?? "").slice(0, 2000) })) };
    },
  },
];

const ENVOI_PRIX_PROJET = {
  estimateId: S.id("Estimation"),
  specialite: S.choix(SPECIALITES, "Spécialité (un groupe de demande_prix_projet_preparer)"),
  sousTraitantIds: S.liste("Sous-traitants à qui écrire (1 à 10, de la liste proposée pour cette spécialité)"),
  devis: S.texte("Devis technique relu (sinon celui proposé). JAMAIS de nom, téléphone, courriel ou adresse du client : refusé sinon"),
  delaiSouhaite: S.texte("Délai souhaité (ex. « d'ici 3 semaines »)"),
  secteur: S.texte("Secteur montré (ville ou quartier, jamais l'adresse) ; défaut = ville du dossier"),
  photoIds: S.liste("Photos « avant » montrées (défaut : toutes celles proposées, 8 au plus)"),
  renduIds: S.liste("Rendus « après visé » montrés (défaut : ceux des planches approuvées et de la soumission, 4 au plus)"),
  sans3d: S.bool("Ne PAS joindre le lien 3D anonyme (défaut : joint quand le lead / client a un configurateur)"),
  configurateurVersion: S.nombre("Version du configurateur montrée en 3D (défaut : la version courante)"),
};
const entreeEnvoi = (a: Record<string, unknown>) => ({
  estimateId: str(a.estimateId), specialite: str(a.specialite), sousTraitantIds: liste(a.sousTraitantIds),
  devis: strOu(a.devis) ?? null, delaiSouhaite: strOu(a.delaiSouhaite) ?? null, secteur: strOu(a.secteur) ?? null,
  photoIds: a.photoIds === undefined ? null : liste(a.photoIds), renduIds: a.renduIds === undefined ? null : liste(a.renduIds),
  sans3d: booleen(a.sans3d), configurateurVersion: nombre(a.configurateurVersion) ?? null,
});

/** Demande de prix d'UN projet (parcours matériaux lot 4) : depuis l'estimation, par spécialité. */
export const ACTIONS_PRIX_PROJET: ActionMcp[] = [
  {
    nom: "estimations.lirePrixSousTraitants",
    module: "sous_traitants",
    categorie: "lecture",
    outil: "demande_prix_projet_preparer",
    description: "Prépare la demande de prix d'UN projet aux sous-traitants depuis une estimation : travaux regroupés par spécialité (quantités, matériaux choisis), devis technique proposé (avec, si le lead / client a un configurateur, un « Détail tiré de la conception 3D » par spécialité : céramique en pi² net / à commander, format, pose, joint, hauteur, découpes ; liste des caissons, portes, tiroirs, poignées, moulures ; évier, lave-vaisselle, frigo et leur mur ; îlot, DEL, suspensions, hotte, plaque ; peinture par couleur et finition — mêmes version et choix que le lien 3D, `conception3d.devis3d` = sections brutes), sous-traitants de chaque spécialité (actifs et ceux qui ont déjà répondu en premier ; « bloque » = non cochable ; « jamaisContacte » = avertir l'admin), photos avant / rendus montrables, `conception3d` = la 3D anonyme qui serait jointe (configurateur, version, titre neutre montré, `fuites` = infos du client trouvées dans la scène : lien refusé tant qu'il y en a), demandes déjà envoyées avec les prix reçus, leur lien 3D (version, coupé ou non) et le lien 3D de chaque sous-traitant (`reponses[].lien3d`). Ne change rien.",
    schema: { type: "object", properties: { estimateId: S.id("Estimation") }, required: ["estimateId"] },
    appeler: (a) => lirePrixSousTraitants(str(a.estimateId)),
  },
  {
    nom: "estimations.apercuPrixSousTraitants",
    module: "sous_traitants",
    categorie: "lecture",
    description: "Aperçu EXACT du courriel de demande de prix d'un projet (destinataires, sujet, HTML, devis) — rien n'est envoyé. Mêmes arguments que l'envoi ; refuse un texte qui contient des infos du client.",
    schema: { type: "object", properties: ENVOI_PRIX_PROJET, required: ["estimateId", "specialite", "sousTraitantIds"] },
    appeler: (a) => apercuPrixSousTraitants(entreeEnvoi(a)),
  },
  {
    nom: "estimations.envoyerPrixSousTraitants",
    module: "sous_traitants",
    categorie: "sortant",
    outil: "demande_prix_projet_envoyer",
    description: "Envoie la demande de prix d'un projet aux sous-traitants cochés (courriel en tant que l'admin, aux heures ouvrables, relance unique à J+3 ouvrables) avec le lien vers la page du projet : secteur, photos sans métadonnées, mesures, devis technique et formulaire de prix ; plus, si le lead / client a un configurateur, un lien 3D PROPRE à chaque sous-traitant (lecture seule : vues, plan coté, armoires qui s'ouvrent ; titre neutre « Cuisine, secteur <ville> », aucune note ni choix du client ; expire avec la demande ; `sans3d` pour ne pas le joindre). JAMAIS d'info du client.",
    schema: { type: "object", properties: ENVOI_PRIX_PROJET, required: ["estimateId", "specialite", "sousTraitantIds"] },
    appeler: (a) => envoyerPrixSousTraitants(entreeEnvoi(a)),
  },
  {
    nom: "estimations.noterPrixSousTraitant",
    module: "sous_traitants",
    categorie: "interne",
    description: "Note à la main la réponse d'un sous-traitant à une demande de prix de projet (prix reçu au téléphone ou lu dans un courriel), ou « pas disponible » (statut REFUSEE). Arrête la relance.",
    schema: {
      type: "object",
      properties: { reponseId: S.id("Réponse (demandes[].reponses[].id)"), montant: S.nombre("Prix total avant taxes ($)"), delai: S.texte("Délai"), conditions: S.texte("Conditions"), statut: S.choix(["REPONDUE", "REFUSEE"], "REFUSEE = pas disponible") },
      required: ["reponseId"],
    },
    appeler: (a) => noterPrixSousTraitant(str(a.reponseId), { montant: nombre(a.montant) ?? null, delai: strOu(a.delai) ?? null, conditions: strOu(a.conditions) ?? null, statut: a.statut === "REFUSEE" ? "REFUSEE" : "REPONDUE" }),
  },
  {
    nom: "estimations.utiliserPrixSousTraitant",
    module: "sous_traitants",
    categorie: "interne",
    outil: "prix_projet_utiliser",
    description: "« Utiliser ce prix » : pose le prix reçu d'un sous-traitant comme coût de sous-traitance (markup appliqué) sur les options de l'estimation qui ont ces travaux (ou celles indiquées), puis recalcule. Si les travaux étaient faits par l'équipe, un avertissement demande de retirer ces lignes. Refusé sur une estimation verrouillée.",
    schema: { type: "object", properties: { reponseId: S.id("Réponse reçue"), optionIds: S.liste("Options visées (défaut : celles qui ont ces travaux)") }, required: ["reponseId"] },
    appeler: (a) => utiliserPrixSousTraitant(str(a.reponseId), a.optionIds === undefined ? null : liste(a.optionIds)),
  },
  {
    nom: "estimations.revoquerLien3dSousTraitants",
    module: "sous_traitants",
    categorie: "interne",
    description: "Coupe le lien 3D anonyme d'une demande de prix de projet pour TOUS ses sous-traitants (demandes[].id de demande_prix_projet_preparer). La page de réponse (prix) reste ouverte. Irréversible : renvoyer une demande pour redonner la 3D.",
    schema: { type: "object", properties: { demandeId: S.id("Demande de prix (demandes[].id)") }, required: ["demandeId"] },
    appeler: (a) => revoquerLien3dSousTraitants(str(a.demandeId)),
  },
];
