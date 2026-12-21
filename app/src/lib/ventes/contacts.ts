/**
 * « Ventes & partenaires » : les 4 sortes de contacts d'affaires réunies dans UNE liste.
 *  - rbq          : entreprise du registre RBQ (LeadEntreprise) — ADMIN
 *  - permis       : permis de la Ville de Québec (PermisSignal), une ADRESSE sans nom — ADMIN
 *  - partenaire   : référenceur (Referrer : courtier, architecte…)
 *  - soustraitant : sous-traitant (SousTraitant)
 * Chaque sorte garde ses statuts propres en base ; l'ÉTAPE commune ci-dessous sert à filtrer,
 * compter et agir en lot sur toute la liste. Module NEUTRE (pas de Prisma) : importé par l'UI.
 */

export type TypeContact = "rbq" | "permis" | "partenaire" | "soustraitant" | "fournisseur";
export type Etape = "nouveau" | "a_contacter" | "contacte" | "discussion" | "actif" | "ecarte";

export const TYPES_CONTACT: { cle: TypeContact; libelle: string; pluriel: string; adminSeulement: boolean }[] = [
  { cle: "partenaire", libelle: "Partenaire", pluriel: "Partenaires", adminSeulement: false },
  { cle: "soustraitant", libelle: "Sous-traitant", pluriel: "Sous-traitants", adminSeulement: false },
  { cle: "fournisseur", libelle: "Fournisseur", pluriel: "Fournisseurs de matériaux", adminSeulement: false },
  { cle: "rbq", libelle: "Entreprise RBQ", pluriel: "Entreprises RBQ", adminSeulement: true },
  { cle: "permis", libelle: "Permis", pluriel: "Permis", adminSeulement: true },
];

export const ETAPES: { cle: Etape; libelle: string }[] = [
  { cle: "nouveau", libelle: "Nouveau" },
  { cle: "a_contacter", libelle: "À contacter" },
  { cle: "contacte", libelle: "Contacté" },
  { cle: "discussion", libelle: "En discussion" },
  { cle: "actif", libelle: "Actif / converti" },
  { cle: "ecarte", libelle: "Écarté" },
];

export const libelleType = (t: TypeContact) => TYPES_CONTACT.find((x) => x.cle === t)!.libelle;
export const libelleEtape = (e: Etape) => ETAPES.find((x) => x.cle === e)!.libelle;

/** Statuts propres à chaque sorte (valeurs des enums Prisma) avec leur libellé. */
export const STATUTS_PAR_TYPE: Record<TypeContact, { valeur: string; libelle: string; etape: Etape }[]> = {
  rbq: [
    { valeur: "NEW", libelle: "Nouveau", etape: "nouveau" },
    { valeur: "ENRICHED", libelle: "Enrichi", etape: "nouveau" },
    { valeur: "QUALIFIED", libelle: "Qualifié", etape: "a_contacter" },
    { valeur: "CONTACTED", libelle: "Contacté", etape: "contacte" },
    { valeur: "REJECTED", libelle: "Rejeté", etape: "ecarte" },
  ],
  permis: [
    { valeur: "NOUVEAU", libelle: "Nouveau", etape: "nouveau" },
    { valeur: "A_VISITER", libelle: "À visiter", etape: "a_contacter" },
    { valeur: "CONTACTE", libelle: "Contacté", etape: "contacte" },
    { valeur: "LEAD", libelle: "Prospect créé", etape: "actif" },
    { valeur: "IGNORE", libelle: "Ignoré", etape: "ecarte" },
  ],
  partenaire: [
    { valeur: "NOUVEAU", libelle: "Nouveau", etape: "nouveau" },
    { valeur: "CONTACTE", libelle: "Contacté", etape: "contacte" },
    { valeur: "INTERESSE", libelle: "Intéressé", etape: "discussion" },
    { valeur: "ACTIF", libelle: "Actif", etape: "actif" },
    { valeur: "INACTIF", libelle: "Pas intéressé", etape: "ecarte" },
  ],
  soustraitant: [
    { valeur: "NOUVEAU", libelle: "Nouveau", etape: "nouveau" },
    { valeur: "RENCONTRE", libelle: "Rencontré", etape: "discussion" },
    { valeur: "ACTIF", libelle: "Actif", etape: "actif" },
    { valeur: "INACTIF", libelle: "Inactif", etape: "ecarte" },
  ],
  // Statut DÉRIVÉ de la fiche Vendor (server/ventes.ts) : pas de colonne statut.
  fournisseur: [
    { valeur: "NOUVEAU", libelle: "Trouvé (pas encore utilisé)", etape: "nouveau" },
    { valeur: "ACTIF", libelle: "Fournisseur actuel", etape: "actif" },
    { valeur: "INACTIF", libelle: "Inactif", etape: "ecarte" },
  ],
};

export function etapeDe(type: TypeContact, statut: string): Etape {
  return STATUTS_PAR_TYPE[type].find((s) => s.valeur === statut)?.etape ?? "nouveau";
}

/**
 * Actions de lot communes → statut propre à chaque sorte. null = sans objet pour cette sorte
 * (ex. un sous-traitant n'a pas de statut « contacté » : on note plutôt le contact fait).
 */
export type ActionLot = "a_contacter" | "contacte" | "ecarte";
export function statutPourAction(type: TypeContact, action: ActionLot): string | null {
  const t: Record<TypeContact, Record<ActionLot, string | null>> = {
    rbq: { a_contacter: "QUALIFIED", contacte: "CONTACTED", ecarte: "REJECTED" },
    permis: { a_contacter: "A_VISITER", contacte: "CONTACTE", ecarte: "IGNORE" },
    partenaire: { a_contacter: "NOUVEAU", contacte: "CONTACTE", ecarte: "INACTIF" },
    soustraitant: { a_contacter: "NOUVEAU", contacte: null, ecarte: "INACTIF" },
    fournisseur: { a_contacter: null, contacte: null, ecarte: null },
  };
  return t[type][action];
}

export interface ContactAffaires {
  /** `${type}:${id}` — unique dans la liste. */
  cle: string;
  type: TypeContact;
  id: string;
  nom: string;
  /** Agence, spécialité, segment, raison du permis… */
  detail: string | null;
  telephone: string | null;
  courriel: string | null;
  ville: string | null;
  statut: string;
  etape: Etape;
  /** Score de priorité 0-100 (IA pour RBQ, signal pour un permis) ; null sinon. */
  score: number | null;
  /** Relance prévue (partenaires, sous-traitants). ISO. */
  relanceAt: string | null;
  dernierContactAt: string | null;
  /** Date d'arrivée dans le CRM (permis : date de délivrance). ISO. */
  depuis: string;
  /** Peut recevoir une campagne courriel (courriel présent, pas désabonné, pas écarté). */
  campagnable: boolean;
  /** Fiche détaillée existante (RBQ) ou prospect créé (permis). */
  href: string | null;
  /** Lien carte (permis). */
  carte: string | null;
  /** Partenaire contacté qui a dit non : « stop » (désabonné) ou « pas_interesse ». Ce n'est pas un partenaire. */
  refus?: "stop" | "pas_interesse" | null;
  /** Entente de référencement (partenaires) : envoyée ou signée, avec la date (ISO). */
  entente?: { statut: "ENVOYEE" | "SIGNEE"; le: string } | null;
  /** Suivi automatique en cours (partenaires) : « 2/4 ». */
  suivi: string | null;
  notes: string | null;
}

/** Recherche plein texte simple (sans accents, minuscules). */
export function normaliser(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export interface FiltresContacts {
  q?: string;
  type?: TypeContact | "";
  etape?: Etape | "";
  /** "relance" : relance due (date passée) ; "campagnable" : courriel utilisable. */
  vue?: "relance" | "campagnable" | "";
}

export function filtrerContacts(liste: ContactAffaires[], f: FiltresContacts, maintenant = new Date()): ContactAffaires[] {
  const q = f.q ? normaliser(f.q.trim()) : "";
  return liste.filter((c) => {
    if (f.type && c.type !== f.type) return false;
    if (f.etape && c.etape !== f.etape) return false;
    if (f.vue === "relance" && !(c.relanceAt && new Date(c.relanceAt) <= maintenant)) return false;
    if (f.vue === "campagnable" && !c.campagnable) return false;
    if (q) {
      const texte = normaliser([c.nom, c.detail, c.ville, c.courriel, c.telephone, c.notes].filter(Boolean).join(" "));
      if (!q.split(/\s+/).every((m) => texte.includes(m))) return false;
    }
    return true;
  });
}

/**
 * Ordre de travail : relances dues d'abord, puis « en discussion », puis à contacter, puis
 * nouveaux par score décroissant puis plus récents ; écartés à la fin.
 */
export function trierContacts(liste: ContactAffaires[], maintenant = new Date()): ContactAffaires[] {
  const rang = (c: ContactAffaires) => {
    if (c.relanceAt && new Date(c.relanceAt) <= maintenant && c.etape !== "ecarte") return 0;
    return { discussion: 1, a_contacter: 2, nouveau: 3, contacte: 4, actif: 5, ecarte: 6 }[c.etape];
  };
  return [...liste].sort(
    (a, b) => rang(a) - rang(b) || (b.score ?? -1) - (a.score ?? -1) || b.depuis.localeCompare(a.depuis) || a.nom.localeCompare(b.nom, "fr"),
  );
}

export interface Resume {
  parType: Record<TypeContact, number>;
  parEtape: Record<Etape, number>;
  relancesDues: number;
  nouveaux7j: number;
  campagnables: number;
}

export function resumer(liste: ContactAffaires[], maintenant = new Date()): Resume {
  const parType = { rbq: 0, permis: 0, partenaire: 0, soustraitant: 0, fournisseur: 0 } as Record<TypeContact, number>;
  const parEtape = { nouveau: 0, a_contacter: 0, contacte: 0, discussion: 0, actif: 0, ecarte: 0 } as Record<Etape, number>;
  let relancesDues = 0, nouveaux7j = 0, campagnables = 0;
  const il7j = maintenant.getTime() - 7 * 86_400_000;
  for (const c of liste) {
    parType[c.type]++;
    parEtape[c.etape]++;
    if (c.relanceAt && new Date(c.relanceAt) <= maintenant && c.etape !== "ecarte") relancesDues++;
    if (new Date(c.depuis).getTime() >= il7j) nouveaux7j++;
    if (c.campagnable) campagnables++;
  }
  return { parType, parEtape, relancesDues, nouveaux7j, campagnables };
}

/** Sélection envoyée à une campagne : seules les sortes qui ont un courriel. */
export type CleCampagne = { type: "rbq" | "partenaire" | "soustraitant"; id: string };
export function selectionPourCampagne(liste: ContactAffaires[]): CleCampagne[] {
  return liste
    .filter((c) => c.campagnable && c.type !== "permis")
    .map((c) => ({ type: c.type as CleCampagne["type"], id: c.id }));
}

/** Clé sessionStorage : sélection passée de /ventes à /campagnes/nouvelle?selection=1. */
export const CLE_SELECTION_CAMPAGNE = "ventes:selection-campagne";

/** Clé d'un contact de la liste filtrée (sélection, campagne). */
export interface CleContact { cle: string; campagnable: boolean; type: TypeContact; id: string }

/**
 * Clés de TOUTE la liste filtrée (« Tout sélectionner », campagne) en une seule chaîne compacte envoyée au navigateur :
 * « type:id » séparées par des virgules, « + » devant celles qui peuvent recevoir une campagne. Vitesse (passe 2) :
 * avant, un objet par contact (~110 o × 4 600 contacts ≈ 500 Ko dans la page).
 */
export function clesCompactes(liste: Pick<ContactAffaires, "cle" | "campagnable">[]): string {
  return liste.map((c) => (c.campagnable ? "+" : "") + c.cle).join(",");
}

/** Inverse de clesCompactes. */
export function lireClesCompactes(s: string): CleContact[] {
  if (!s) return [];
  return s.split(",").map((x) => {
    const campagnable = x.startsWith("+");
    const cle = campagnable ? x.slice(1) : x;
    const i = cle.indexOf(":");
    return { cle, campagnable, type: cle.slice(0, i) as TypeContact, id: cle.slice(i + 1) };
  });
}
