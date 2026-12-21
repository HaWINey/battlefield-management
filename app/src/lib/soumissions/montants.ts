/**
 * Plan 24 : montants d'une soumission selon les options que le client peut vraiment prendre.
 *
 * Chaque option (ligne « Option N — … » du devis) a un rôle :
 *  - BASE  : toujours incluse ;
 *  - CHOIX : une seule par `groupe` (dispositions, gammes) ;
 *  - AJOUT : au choix, 0 à n, avec `requiert` = numéros d'options dont AU MOINS UNE doit être retenue.
 * Rôles absents (soumissions d'avant le plan 24) : déduits des descriptions (`proposerRoles`), et signalés « à confirmer ».
 * Forfait (ligne négative « Forfait (options …) ») : les choix exclusifs d'avant (lib/soumission-choix.ts), inchangés.
 *
 * UNE seule fonction pour tout le monde (PDF, page de signature, contrat, get_quote, listes, pipeline) :
 * `calculerMontants`. Module NEUTRE (aucun accès à la base), taxes et arrondis = ceux de la signature (`taxesSur` :
 * TPS et TVQ une fois sur le total avant taxes, au cent) ; versements par `montantsVersements` (le dernier absorbe
 * l'arrondi).
 * Rabais « si on fait tout dans le même chantier » (`rabais`, plan 25) : déduit AVANT taxes quand toutes les parties
 * (options sans parent) sont retenues, peu importe les ajouts ; `Totaux.rabais` dit s'il a été appliqué.
 */
import { lignesDevis, modeSignature, taxesSur, type ChoixSignature, type RoleOptionDevis } from "@/lib/soumission-choix";
import { montantsVersements, versementsDe } from "@/lib/soumission-versements";
import { lireContenu, rabaisDuContenu, rolesDepuisContenu, type ContenuPdf, type RabaisEnsemble } from "./contenu-pdf";

export type { RoleOptionDevis } from "@/lib/soumission-choix";

/** Ligne du devis telle que lue en base (montant avant taxes). */
export interface LigneOption {
  id: string;
  description: string;
  montant: number;
  role?: RoleOptionDevis | null;
  groupe?: string | null;
  requiert?: number[] | null;
  parDefaut?: boolean | null;
}

export interface RegleOption {
  id: string;
  /** « Option N » de la description (null si la ligne n'en a pas). */
  numero: number | null;
  description: string;
  montant: number;
  role: RoleOptionDevis;
  groupe: string | null;
  requiert: number[];
  parDefaut: boolean;
}

/**
 * D'où viennent les règles :
 * configure = rôles posés par l'admin ; deduit = proposés d'après les descriptions (à confirmer) ;
 * unique = une seule ligne (BASE) ; simple = lignes de travaux sans « Option N » (toutes BASE : le client signe le tout,
 * comme avant) ; forfait = choix exclusifs d'un forfait (ancien modèle, inchangé).
 */
export type SourceRegles = "configure" | "deduit" | "unique" | "simple" | "forfait";

export interface Regles {
  source: SourceRegles;
  options: RegleOption[];
  /** source « forfait » : les choix offerts (le forfait, ou une option seule). */
  choixForfait?: ChoixSignature[];
}

export interface Totaux {
  /** Lignes retenues. */
  ids: string[];
  ht: number;
  tps: number;
  tvq: number;
  ttc: number;
  /** Rabais « ensemble » déduit (avant taxes), 0 si les parties ne sont pas toutes retenues ou s'il n'y en a pas. */
  rabais: number;
  /** Montant de chaque versement (taxes incluses), même ordre que les pourcentages ; le 1er = acompte. */
  versements: number[];
  acompte: number;
}

const RX_OPTION = /^option\s*(\d+)\b/i;
const RX_FORFAIT = /^forfait\s*\(/i;
/** « Option 3 — Ajout : … », « En extra : … », « Extra · … », « Option : comptoir… », « … (option) », « … en option ». */
const RX_AJOUT = /\b(ajout|extra|en option)\b|\(option\)|^option\s*:/i;
/** « Option 3 — Variante : … » : une autre façon de faire l'option principale (une des deux). */
const RX_VARIANTE = /^variante\b/i;
/** « … (projet de base) » : toujours inclus. */
const RX_BASE = /\(projet de base\)/i;

const numeroDe = (description: string): number | null => {
  const m = RX_OPTION.exec(description);
  return m ? Number(m[1]) : null;
};

/** Texte après « Option N — » (ce que le client lit). */
const titreDe = (description: string) => description.replace(/^option\s*\d+\s*[—–-]\s*/i, "");

/**
 * Proposition de rôles d'après les descriptions (migration et soumissions pas encore configurées) :
 * gammes → CHOIX « gamme » ; « (projet de base) » → BASE et le reste AJOUT ; « Ajout / Extra / Option : / (option) » → AJOUT ;
 * les autres : une seule à côté d'ajouts → BASE ; deux ou plus avec un signal (structure EXCLUSIVES, « Variante », ajouts
 * nommés) → CHOIX « disposition » ; sans signal → AJOUT (à la carte, comme avant).
 */
export function proposerRoles(lignes: LigneOption[], o: { structure?: string | null } = {}): RegleOption[] {
  const base = (l: LigneOption): Omit<RegleOption, "role" | "groupe"> => ({
    id: l.id, numero: numeroDe(l.description), description: l.description, montant: l.montant, requiert: [], parDefaut: false,
  });
  if (lignes.length === 1 || !estDevisAOptions(lignes)) return lignes.map((l) => ({ ...base(l), role: "BASE" as const, groupe: null }));
  const m = modeSignature(lignes);
  if (m.mode === "exclusif") return lignes.map((l) => ({ ...base(l), role: "CHOIX" as const, groupe: "gamme" }));
  const bases = new Set(lignes.filter((l) => RX_BASE.test(l.description)).map((l) => l.id));
  const ajouts = new Set(lignes.filter((l) => !bases.has(l.id) && RX_AJOUT.test(titreDe(l.description))).map((l) => l.id));
  const autres = lignes.filter((l) => !ajouts.has(l.id) && !bases.has(l.id));
  const variante = autres.some((l) => RX_VARIANTE.test(titreDe(l.description)));
  // Signal d'options qui s'excluent : structure EXCLUSIVES, une « Variante », ou des ajouts nommés à côté de 2 options principales ou plus.
  const exclusives = autres.length >= 2 && (o.structure === "EXCLUSIVES" || variante || ajouts.size > 0);
  return lignes.map((l) => {
    if (bases.has(l.id)) return { ...base(l), role: "BASE" as const, groupe: null };
    if (ajouts.has(l.id)) return { ...base(l), role: "AJOUT" as const, groupe: null };
    // « Projet de base » nommé : le reste s'y ajoute.
    if (bases.size) return { ...base(l), role: "AJOUT" as const, groupe: null };
    if (autres.length === 1 && ajouts.size) return { ...base(l), role: "BASE" as const, groupe: null };
    if (exclusives) return { ...base(l), role: "CHOIX" as const, groupe: "disposition" };
    // Aucun signal : à la carte, comme la page de signature le fait depuis toujours (au moins une option).
    return { ...base(l), role: "AJOUT" as const, groupe: null };
  });
}

/** Devis à options : TOUTES les lignes sont des « Option N — … » (sinon : lignes de travaux, signées en bloc). */
export function estDevisAOptions(lignes: { description: string }[]): boolean {
  return lignes.length > 1 && lignes.every((l) => RX_OPTION.test(l.description));
}

/** Règles en vigueur pour une soumission (voir `SourceRegles`). */
export function reglesOptions(lignes: LigneOption[], o: { structure?: string | null } = {}): Regles {
  if (lignes.some((l) => RX_FORFAIT.test(l.description))) {
    const m = modeSignature(lignes);
    if (m.mode === "exclusif") return { source: "forfait", options: proposerRoles(lignes), choixForfait: m.choix };
  }
  if (lignes.length <= 1) return { source: "unique", options: proposerRoles(lignes) };
  if (!estDevisAOptions(lignes) && !lignes.some((l) => l.role)) return { source: "simple", options: proposerRoles(lignes) };
  if (lignes.some((l) => l.role)) {
    return {
      source: "configure",
      options: lignes.map((l) => {
        const role: RoleOptionDevis = l.role ?? "AJOUT";
        const numero = numeroDe(l.description);
        return {
          id: l.id, numero, description: l.description, montant: l.montant, role,
          groupe: role === "CHOIX" ? (l.groupe?.trim() || "choix") : null,
          requiert: role === "AJOUT" ? (l.requiert ?? []).filter((n) => n !== numero) : [],
          parDefaut: !!l.parDefaut,
        };
      }),
    };
  }
  return { source: "deduit", options: proposerRoles(lignes, o) };
}

/** Groupes CHOIX, dans l'ordre des lignes. */
function groupes(options: RegleOption[]): Map<string, RegleOption[]> {
  const g = new Map<string, RegleOption[]>();
  for (const o of options) if (o.role === "CHOIX") g.set(o.groupe!, [...(g.get(o.groupe!) ?? []), o]);
  return g;
}

const libelle = (o: RegleOption) => (o.numero != null ? `l'option ${o.numero}` : `« ${o.description} »`);

/**
 * Valide une sélection (ids des lignes) : toutes les BASE, exactement une option par groupe CHOIX, chaque AJOUT avec
 * au moins une de ses options requises ; forfait = exactement un des choix offerts. Renvoie les ids retenus (ordre des
 * lignes) ou un message en français pour le client.
 */
export function validerSelection(regles: Regles, ids: string[]): { ids: string[] } | { erreur: string } {
  const demandes = new Set(ids);
  const connus = new Set(regles.options.map((o) => o.id));
  if ([...demandes].some((id) => !connus.has(id))) return { erreur: "Une des options choisies n'existe plus : rechargez la page." };
  if (regles.source === "forfait") {
    const c = regles.choixForfait!.find((x) => x.ids.length === demandes.size && x.ids.every((id) => demandes.has(id)));
    return c ? { ids: regles.options.filter((o) => c.ids.includes(o.id)).map((o) => o.id) } : { erreur: "Choisissez une seule des possibilités offertes." };
  }
  if (demandes.size === 0) return { erreur: "Choisissez au moins une option." };
  for (const o of regles.options) {
    if (o.role === "BASE" && !demandes.has(o.id)) return { erreur: `${libelle(o).replace(/^l'/, "L'")} est incluse dans tous les cas : elle ne peut pas être retirée.` };
  }
  for (const [, opts] of groupes(regles.options)) {
    const n = opts.filter((o) => demandes.has(o.id)).length;
    if (n === 0) return { erreur: `Choisissez une option parmi ${opts.map((o) => o.numero ?? "?").join(" ou ")}.` };
    if (n > 1) return { erreur: `Une seule option parmi ${opts.map((o) => o.numero ?? "?").join(" ou ")} peut être retenue.` };
  }
  const numeros = new Set(regles.options.filter((o) => demandes.has(o.id)).map((o) => o.numero));
  for (const o of regles.options) {
    if (o.role === "AJOUT" && demandes.has(o.id) && o.requiert.length && !o.requiert.some((n) => numeros.has(n))) {
      return { erreur: `${libelle(o).replace(/^l'/, "L'")} demande aussi l'option ${o.requiert.join(" ou ")}.` };
    }
  }
  return { ids: regles.options.filter((o) => demandes.has(o.id)).map((o) => o.id) };
}

/** Le rabais « ensemble » s'applique-t-il à ces lignes ? Toutes les parties présentes dans le devis ET retenues. */
export function rabaisApplicable(regles: Regles, ids: string[], rabais: RabaisEnsemble | null | undefined): number {
  if (!rabais || !(rabais.ht > 0) || rabais.parties.length < 2) return 0;
  const parNumero = new Map(regles.options.filter((o) => o.numero != null).map((o) => [o.numero!, o]));
  // Une partie absente des lignes (devis modifié à la main) : aucun rabais, par prudence.
  if (!rabais.parties.every((n) => parNumero.has(n))) return 0;
  return rabais.parties.every((n) => ids.includes(parNumero.get(n)!.id)) ? rabais.ht : 0;
}

function totaux(regles: Regles, ids: string[], versements: number[], rabais?: RabaisEnsemble | null): Totaux {
  const somme = regles.options.filter((o) => ids.includes(o.id)).reduce((s, o) => s + o.montant, 0);
  const r = rabaisApplicable(regles, ids, rabais);
  const t = taxesSur(somme - r);
  const v = montantsVersements(t.ttc, versements);
  return { ids, ht: t.ht, tps: t.tps, tvq: t.tvq, ttc: t.ttc, rabais: r, versements: v, acompte: v[0] ?? 0 };
}

/**
 * Ajouts dont les options requises sont présentes dans `ids` — en chaîne : un ajout qui requiert un autre ajout retenu
 * (parties « au choix » + leurs ajouts, plan 25) est aussi possible.
 */
function ajoutsPossibles(regles: Regles, ids: string[], filtre: (o: RegleOption) => boolean): RegleOption[] {
  const pris = new Set<string>();
  for (let change = true; change; ) {
    change = false;
    const numeros = new Set(regles.options.filter((o) => ids.includes(o.id) || pris.has(o.id)).map((o) => o.numero));
    for (const o of regles.options) {
      if (pris.has(o.id) || o.role !== "AJOUT" || !filtre(o)) continue;
      if (!o.requiert.length || o.requiert.some((n) => numeros.has(n))) { pris.add(o.id); change = true; }
    }
  }
  return regles.options.filter((o) => pris.has(o.id));
}

export interface PlageMontants {
  source: SourceRegles;
  /** Rôles déduits, pas encore confirmés par l'admin (plus d'une option). */
  aConfirmer: boolean;
  /** Moins cher possible : BASE + l'option la moins chère de chaque groupe (sans ajout). */
  min: Totaux;
  /** Configuration mise de l'avant : options `parDefaut` (ou `recommandee`), sinon la 1re de chaque groupe. */
  recommande: Totaux;
  /** Plus cher possible : BASE + la plus chère de chaque groupe + tous les ajouts. */
  max: Totaux;
  /** Une seule configuration possible (min = max). */
  exact: boolean;
}

export type ResultatSelection = ({ ok: true; options: RegleOption[] } & Totaux) | { ok: false; erreur: string };

export interface OptionsCalcul {
  /** Modalités de paiement en % (défaut 20/80). */
  versements?: number[];
  /** Numéro de l'option « Notre recommandation » (brouillon), utilisé si aucune option n'est `parDefaut`. */
  recommandee?: number | null;
  /** Structure du brouillon (aiDraft.draft.structure) : EXCLUSIVES aide à déduire les rôles pas encore configurés. */
  structure?: string | null;
  /** Plan 25 : rabais quand toutes les parties sont retenues (contenu du PDF détaillé, `rabaisDuContenu`). */
  rabais?: RabaisEnsemble | null;
}

/** Montants SANS sélection : la plage (min, recommandé, max). */
export function calculerMontants(lignes: LigneOption[], o?: OptionsCalcul): PlageMontants;
/** Montants d'une SÉLECTION (ids des lignes) : validée selon les règles, sinon refusée. */
export function calculerMontants(lignes: LigneOption[], o: OptionsCalcul & { selection: string[] }): ResultatSelection;
export function calculerMontants(lignes: LigneOption[], o: OptionsCalcul & { selection?: string[] } = {}): PlageMontants | ResultatSelection {
  const versements = o.versements?.length ? o.versements : [20, 80];
  const regles = reglesOptions(lignes, { structure: o.structure });
  if (o.selection) {
    const v = validerSelection(regles, o.selection);
    if ("erreur" in v) return { ok: false, erreur: v.erreur };
    return { ok: true, options: regles.options.filter((x) => v.ids.includes(x.id)), ...totaux(regles, v.ids, versements, o.rabais) };
  }
  const aConfirmer = regles.source === "deduit";
  if (regles.source === "forfait") {
    const parTtc = [...regles.choixForfait!].sort((a, b) => a.montants.ttc - b.montants.ttc);
    const forfait = regles.choixForfait!.find((c) => c.cle === "forfait") ?? parTtc[0];
    const t = (c: ChoixSignature) => totaux(regles, regles.options.filter((x) => c.ids.includes(x.id)).map((x) => x.id), versements);
    return { source: regles.source, aConfirmer: false, min: t(parTtc[0]), recommande: t(forfait), max: t(parTtc[parTtc.length - 1]), exact: parTtc.length === 1 };
  }
  const bases = regles.options.filter((x) => x.role === "BASE").map((x) => x.id);
  const gs = [...groupes(regles.options).values()];
  const moinsCher = gs.map((g) => [...g].sort((a, b) => a.montant - b.montant)[0].id);
  const plusCher = gs.map((g) => [...g].sort((a, b) => b.montant - a.montant)[0].id);
  // Sans option pré-cochée ni recommandée : celle du milieu par prix (Standard parmi 3 gammes, comme avant le plan 24).
  const milieu = (g: RegleOption[]) => [...g].sort((a, b) => a.montant - b.montant)[Math.floor((g.length - 1) / 2)];
  const recoGroupe = gs.map((g) => (g.find((x) => x.parDefaut) ?? g.find((x) => o.recommandee != null && x.numero === o.recommandee) ?? milieu(g)).id);
  const seulementAjouts = !bases.length && !gs.length;

  // Que des ajouts : le moins cher qu'on peut prendre SEUL (sans option requise).
  const minIds = seulementAjouts ? [[...regles.options].filter((o) => !o.requiert.length).sort((a, b) => a.montant - b.montant)[0]?.id].filter(Boolean) as string[] : [...bases, ...moinsCher];
  const maxSansAjouts = [...bases, ...plusCher];
  const maxIds = [...maxSansAjouts, ...ajoutsPossibles(regles, maxSansAjouts, () => true).map((x) => x.id)];
  const recoSans = [...bases, ...recoGroupe];
  let recoIds = [...recoSans, ...ajoutsPossibles(regles, recoSans, (x) => x.parDefaut || (o.recommandee != null && x.numero === o.recommandee)).map((x) => x.id)];
  // Que des ajouts, aucun pré-coché : tout est coché (comportement d'avant de la page de signature).
  if (seulementAjouts && !recoIds.length) recoIds = regles.options.map((x) => x.id);
  const ordre = (ids: string[]) => regles.options.filter((x) => ids.includes(x.id)).map((x) => x.id);
  const min = totaux(regles, ordre(minIds), versements, o.rabais);
  const max = totaux(regles, ordre(maxIds), versements, o.rabais);
  return { source: regles.source, aConfirmer, min, recommande: totaux(regles, ordre(recoIds), versements, o.rabais), max, exact: min.ht === max.ht };
}

/** Brouillon de soumission (aiDraft.draft) : ce que `plageDuBrouillon` en lit. */
export interface BrouillonOptions {
  options: { numero: number; titre: string; ht: number; role?: RoleOptionDevis | null; groupe?: string | null; requiert?: number[] | null; parDefaut?: boolean | null }[];
  forfait?: { titre: string; options: number[]; ht: number } | null;
  structure?: string | null;
  recommandee?: number | null;
  acomptePct: number;
  versements?: number[] | null;
  /** Plan 25 : contenu du PDF détaillé (parents des ajouts, rabais « ensemble »). */
  contenu?: ContenuPdf | null;
}

const lignesDuBrouillon = (d: BrouillonOptions): LigneOption[] => lignesDevis({ ...d, options: rolesDepuisContenu(d.options, lireContenu(d.contenu ?? null)) } as never).map((l, i) => ({ id: `ligne-${i}`, ...l }));

/** Rabais « ensemble » d'un brouillon (null = aucun). */
export const rabaisDuBrouillon = (d: Pick<BrouillonOptions, "options" | "contenu">): RabaisEnsemble | null => rabaisDuContenu(d.options, lireContenu(d.contenu ?? null));

/** Plage de montants d'un brouillon (avant que les lignes du devis existent) : mêmes règles que les lignes. */
export function plageDuBrouillon(d: BrouillonOptions): PlageMontants {
  return calculerMontants(lignesDuBrouillon(d), { structure: d.structure ?? null, recommandee: d.recommandee ?? null, versements: versementsDe({ acomptePct: d.acomptePct, versements: d.versements ?? null }), rabais: rabaisDuBrouillon(d) });
}

/** Règles d'un brouillon : le client prend-il librement ce qu'il veut (que des AJOUT) ? */
export function reglesDuBrouillon(d: BrouillonOptions): Regles {
  return reglesOptions(lignesDuBrouillon(d), { structure: d.structure ?? null });
}
