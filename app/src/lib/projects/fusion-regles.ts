/**
 * Fusion de deux projets d'un même client (projets.fusionner, lib/projects/fusion.ts) : règles PURES, testées
 * (fusion-regles.test.ts). Aucune lecture ni écriture en base ici.
 *
 * - refus (même projet, clients différents, projet archivé, comptabilité : décision de l'admin du 2026-12-17) ;
 * - à-faire en double (génériques de démarrage, demande d'avis) ;
 * - dates du projet gardé ;
 * - préfixe `ajout:<quoteId>:` des éléments du plan de l'absorbé (même règle que projet_ajouter_soumission) ;
 * - fusion des postes du budget interne et des codes de coût ;
 * - texte de la ligne de chronologie.
 */
import { PREFIXE_AJOUT, estAjout, prefixeAjout } from "./ajout-soumission";

// ── Refus ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface EntreeRefus {
  garderId: string;
  absorberId: string;
  garde: { name: string; clientId: string; archivedAt: Date | null } | null;
  absorbe: { name: string; clientId: string; archivedAt: Date | null } | null;
  /** Comptabilité de chaque projet (« 2 dépenses », « facture FAC-0012 »…) ; vide = aucune. */
  comptaGarde: string[];
  comptaAbsorbe: string[];
}

/** Message de refus, ou null si la fusion est permise. PURE. */
export function refusFusion(e: EntreeRefus): string | null {
  if (!e.garderId || !e.absorberId) return "Choisis les deux projets (garderId et absorberId).";
  if (e.garderId === e.absorberId) return "Choisis deux projets différents : un projet ne peut pas être fusionné dans lui-même.";
  if (!e.garde || !e.absorbe) return `Projet introuvable : ${!e.garde ? e.garderId : e.absorberId}.`;
  if (e.garde.clientId !== e.absorbe.clientId) return `Fusion refusée : « ${e.garde.name} » et « ${e.absorbe.name} » n'appartiennent pas au même client.`;
  if (e.absorbe.archivedAt) return `Fusion refusée : le projet « ${e.absorbe.name} » est archivé. Le restaurer d'abord s'il faut vraiment le fusionner.`;
  if (e.garde.archivedAt) return `Fusion refusée : le projet gardé « ${e.garde.name} » est archivé. Le restaurer d'abord.`;
  if (e.comptaGarde.length && e.comptaAbsorbe.length) {
    return `Fusion impossible sans intervention comptable : les deux projets ont de la comptabilité (« ${e.garde.name} » : ${e.comptaGarde.join(", ")} ; « ${e.absorbe.name} » : ${e.comptaAbsorbe.join(", ")}). Une écriture comptabilisée ne change jamais de projet.`;
  }
  if (e.comptaAbsorbe.length) {
    return `Fusion refusée : le projet absorbé « ${e.absorbe.name} » a de la comptabilité (${e.comptaAbsorbe.join(", ")}), qui ne peut pas changer de projet. Inverser le sens : garder « ${e.absorbe.name} » (garderId ${e.absorberId}) et y fusionner « ${e.garde.name} » (absorberId ${e.garderId}).`;
  }
  return null;
}

// ── À-faire en double ─────────────────────────────────────────────────────────────────────────────────────────────

export interface TodoFusion {
  id: string;
  titre: string;
  sourceRef: string | null;
  origine: string | null;
  statut: string;
  echeance: Date | null;
  /** G = projet gardé, A = projet absorbé. */
  cote: "G" | "A";
}

/** Texte normalisé : minuscules, sans accents, mots séparés par « - ». PURE. */
export const normaliser = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** sourceRef sans le préfixe `ajout:<quoteId>:` éventuel. */
export function refSansAjout(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (!ref.startsWith(PREFIXE_AJOUT)) return ref;
  const reste = ref.slice(PREFIXE_AJOUT.length);
  const i = reste.indexOf(":");
  return i >= 0 ? reste.slice(i + 1) : reste;
}

/** À-faire génériques du démarrage (gabarits de lib/projects/gabarits.ts) : clé normalisée → libellé. */
export const TODOS_GENERIQUES: { cle: string; libelle: string }[] = [
  { cle: "rappel-au-client-la-veille", libelle: "Rappel au client la veille du début" },
  { cle: "photos-avant-travaux", libelle: "Photos avant travaux" },
  { cle: "protection-des-lieux", libelle: "Protection des lieux" },
  { cle: "coupure-d-eau", libelle: "Coupure d'eau / d'électricité" },
  { cle: "conteneur", libelle: "Conteneur ou disposition des débris" },
  { cle: "permis-municipal", libelle: "Permis municipal" },
];

/** Texte qui identifie l'à-faire : le slug du gabarit dans son sourceRef s'il y en a un, sinon le titre. */
function texteIdentite(t: Pick<TodoFusion, "titre" | "sourceRef">): string {
  const ref = refSansAjout(t.sourceRef);
  const m = ref ? /^gabarit:\d+:(.+)$/.exec(ref) : null;
  return normaliser(m ? m[1] : t.titre);
}

export type CategorieTodo = "GENERIQUE" | "ARGENT" | "FIN" | "AVIS" | "AUTRE";

/** Catégorie d'un à-faire pour la fusion. PURE. */
export function categorieTodo(t: Pick<TodoFusion, "titre" | "sourceRef">): { categorie: CategorieTodo; cle: string | null } {
  const ref = refSansAjout(t.sourceRef);
  const id = texteIdentite(t);
  const titre = normaliser(t.titre);
  // Argent : dépôt, versements, paiements — TOUJOURS gardés.
  if (ref === "todo:depot" || ref === "todo:depot-relance" || /(^|-)(depot|versement|versements|paiement|paiements)(-|$)/.test(titre)) return { categorie: "ARGENT", cle: null };
  // Demande d'avis : gabarit « Demande d'avis au client » ou tâche de la fiche (todo:avis-client, « Demander un avis à … »).
  if (ref === "todo:avis-client" || id.startsWith("demande-d-avis") || titre.startsWith("demande-d-avis") || titre.startsWith("demander-un-avis")) return { categorie: "AVIS", cle: "avis" };
  // Fin des travaux : inspection finale, photos après — TOUJOURS gardés.
  if (id.includes("inspection-finale") || id.includes("photos-apres")) return { categorie: "FIN", cle: null };
  for (const g of TODOS_GENERIQUES) if (id.includes(g.cle)) return { categorie: "GENERIQUE", cle: g.cle };
  return { categorie: "AUTRE", cle: null };
}

export interface DedoublementTodos {
  /** À-faire de l'absorbé retirés (ou demandes d'avis en trop), avec la raison. */
  retirer: { id: string; titre: string; raison: string }[];
  /** Demande d'avis gardée (une seule ouverte au final) et sa nouvelle échéance (la plus tardive), si elle change. */
  avis: { id: string; echeance: Date } | null;
}

/**
 * À-faire en double après la fusion. PURE.
 * - générique de démarrage de l'absorbé : retiré si le même est déjà FAIT dans le projet gardé ;
 * - argent (dépôt, versements), inspection finale, photos après : TOUJOURS gardés ;
 * - demande d'avis : celle de l'absorbé est retirée si une demande est déjà FAITE dans le gardé ; parmi les demandes
 *   encore ouvertes, une seule reste (celle du gardé d'abord), à la date la plus tardive.
 */
export function dedoublerTodos(todos: TodoFusion[]): DedoublementTodos {
  const retirer: DedoublementTodos["retirer"] = [];
  const cat = new Map(todos.map((t) => [t.id, categorieTodo(t)]));
  const faitsGarde = new Set(todos.filter((t) => t.cote === "G" && t.statut === "FAIT").map((t) => cat.get(t.id)!.cle).filter((c): c is string => !!c));
  for (const t of todos) {
    if (t.cote !== "A" || t.statut === "FAIT") continue;
    const c = cat.get(t.id)!;
    if ((c.categorie === "GENERIQUE" || c.categorie === "AVIS") && c.cle && faitsGarde.has(c.cle)) {
      retirer.push({ id: t.id, titre: t.titre, raison: "déjà fait dans le projet gardé" });
    }
  }
  const retires = new Set(retirer.map((r) => r.id));
  const avisOuverts = todos.filter((t) => cat.get(t.id)!.categorie === "AVIS" && t.statut !== "FAIT" && !retires.has(t.id));
  let avis: DedoublementTodos["avis"] = null;
  if (avisOuverts.length) {
    const garde = avisOuverts.find((t) => t.cote === "G") ?? avisOuverts[0];
    const dates = avisOuverts.map((t) => t.echeance?.getTime()).filter((x): x is number => typeof x === "number");
    const max = dates.length ? Math.max(...dates) : null;
    for (const t of avisOuverts) if (t.id !== garde.id) retirer.push({ id: t.id, titre: t.titre, raison: "une seule demande d'avis au client" });
    if (max != null && garde.echeance?.getTime() !== max) avis = { id: garde.id, echeance: new Date(max) };
  }
  return { retirer, avis };
}

// ── Dates ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Début = le plus tôt, fin = le plus tard (une date absente ne compte pas). PURE. */
export function datesFusion(g: { dateDebut: Date | null; dateFin: Date | null }, a: { dateDebut: Date | null; dateFin: Date | null }): { dateDebut: Date | null; dateFin: Date | null } {
  const min = (x: Date | null, y: Date | null) => (!x ? y : !y ? x : x <= y ? x : y);
  const max = (x: Date | null, y: Date | null) => (!x ? y : !y ? x : x >= y ? x : y);
  return { dateDebut: min(g.dateDebut, a.dateDebut), dateFin: max(g.dateFin, a.dateFin) };
}

// ── Préfixe des éléments du plan de l'absorbé ─────────────────────────────────────────────────────────────────────

/** Origines des éléments générés par le plan (ceux que la régénération du plan, regenerer.ts, compare et retire). */
export const ORIGINES_PLAN = ["AUTO_ESTIMATION", "GABARIT"];

/**
 * Nouveau sourceRef d'un élément du plan de l'absorbé, ou null s'il ne change pas. PURE.
 * Préfixé `ajout:<quoteId>:` seulement s'il vient du générateur du plan (origine AUTO_ESTIMATION / GABARIT) et n'a pas
 * déjà un préfixe `ajout:` : sans ce préfixe, une régénération du plan gardé le retirerait. Les autres sourceRef
 * (3D, service, vidéothèque, demande d'avis…) servent de clé à leur module : jamais touchés.
 */
export function refPrefixee(ref: string | null, origine: string | null, quoteId: string): string | null {
  if (!ref || !origine || !ORIGINES_PLAN.includes(origine) || estAjout(ref)) return null;
  return `${prefixeAjout(quoteId)}${ref}`;
}

/** Nom d'un jalon de début / fin repris comme dans planAjout (« Début — ajout SOU-… »), sinon null. PURE. */
export function nomJalonAjout(ref: string | null, numero: string): string | null {
  if (ref === "jalon:debut") return `Début — ajout ${numero}`;
  if (ref === "jalon:fin") return `Fin — ajout ${numero}`;
  return null;
}

// ── Budget interne et codes de coût ───────────────────────────────────────────────────────────────────────────────

export interface PosteFusion {
  id: string;
  poste: string;
  costCodeId: string | null;
  montantBudgete: number;
  quantite: number | null;
  depuisListeAchat: boolean;
  ajustement: number | null;
  note: string | null;
}

export interface FusionPostes {
  /** Postes du gardé mis à jour (somme poste par poste). */
  majGarde: { id: string; poste: string; montantBudgete: number; quantite: number | null; depuisListeAchat: boolean; ajustement: number | null; note: string | null; costCodeId: string | null }[];
  /** Postes de l'absorbé additionnés à ceux du gardé, puis supprimés. */
  supprimer: string[];
  /** Postes de l'absorbé absents du gardé : déplacés tels quels (code de coût rebranché par l'appelant). */
  deplacer: string[];
  alertes: string[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Postes du budget interne additionnés poste par poste (même `poste`). PURE.
 * Matériaux « = liste d'achat » des deux côtés : reste lié (ajustements additionnés ; la liste d'achat de l'absorbé est
 * déplacée, le total suit à la synchro). Un seul côté lié : le poste devient un montant FIXE = somme des montants
 * connus (montant synchronisé du poste lié), avec une alerte. `codeDe` : code de coût de l'absorbé → celui du gardé.
 */
export function fusionnerPostes(g: PosteFusion[], a: PosteFusion[], codeDe: (costCodeId: string | null) => string | null = (x) => x): FusionPostes {
  const out: FusionPostes = { majGarde: [], supprimer: [], deplacer: [], alertes: [] };
  const parPoste = new Map(g.map((x) => [x.poste, x]));
  for (const x of a) {
    const y = parPoste.get(x.poste);
    if (!y) { out.deplacer.push(x.id); continue; }
    const lies = x.depuisListeAchat && y.depuisListeAchat;
    const unSeul = x.depuisListeAchat !== y.depuisListeAchat;
    if (unSeul) out.alertes.push(`Poste ${x.poste} : lié à la liste d'achat d'un seul côté ; il devient un montant fixe de ${r2(x.montantBudgete + y.montantBudgete).toFixed(2)} $ (somme des deux).`);
    const note = [y.note?.trim(), x.note?.trim()].filter((n): n is string => !!n && n.length > 0);
    out.majGarde.push({
      id: y.id,
      poste: y.poste,
      montantBudgete: r2(y.montantBudgete + x.montantBudgete),
      quantite: y.quantite == null && x.quantite == null ? null : r2((y.quantite ?? 0) + (x.quantite ?? 0)),
      depuisListeAchat: lies,
      ajustement: lies ? r2((y.ajustement ?? 0) + (x.ajustement ?? 0)) : unSeul ? null : y.ajustement,
      note: note.length ? [...new Set(note)].join(" | ").slice(0, 500) : null,
      costCodeId: y.costCodeId ?? codeDe(x.costCodeId),
    });
    out.supprimer.push(x.id);
  }
  return out;
}

/** Codes de coût : même `code` des deux côtés = celui du gardé est gardé (id de l'absorbé → id du gardé). PURE. */
export function fusionnerCodes(g: { id: string; code: string }[], a: { id: string; code: string }[]): { remplacer: Map<string, string>; deplacer: string[] } {
  const parCode = new Map(g.map((x) => [x.code, x.id]));
  const remplacer = new Map<string, string>();
  const deplacer: string[] = [];
  for (const x of a) {
    const y = parCode.get(x.code);
    if (y) remplacer.set(x.id, y);
    else deplacer.push(x.id);
  }
  return { remplacer, deplacer };
}

// ── « À retenir » ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Notes « À retenir » des deux projets mises bout à bout (doublons d'id retirés). PURE. */
export function aRetenirFusion(g: unknown, a: unknown): unknown[] | null {
  const liste = (v: unknown) => (Array.isArray(v) ? v : []);
  const vus = new Set<string>();
  const out: unknown[] = [];
  for (const x of [...liste(g), ...liste(a)]) {
    const id = x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? (x as { id: string }).id : null;
    if (id && vus.has(id)) continue;
    if (id) vus.add(id);
    out.push(x);
  }
  return out.length ? out : null;
}

// ── Ligne de chronologie ──────────────────────────────────────────────────────────────────────────────────────────

export interface EntreeChronologie {
  nomAbsorbe: string;
  idAbsorbe: string;
  /** Date lisible (heure de Québec). */
  date: string;
  utilisateur: string;
  /** Lignes déplacées par table (« Quote » → 1). */
  deplaces: Record<string, number>;
  /** Autres faits à noter (dépôt reçu, à-faire retirés, canal archivé…). */
  notes: string[];
}

/** « Fusion du projet <nom> (<id>) le <date> par <utilisateur> » + le détail déplacé par table. PURE. */
export function texteChronologie(e: EntreeChronologie): string {
  const tables = Object.entries(e.deplaces).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)).map(([t, n]) => `${t} ${n}`);
  const morceaux = [`Fusion du projet ${e.nomAbsorbe} (${e.idAbsorbe}) le ${e.date} par ${e.utilisateur}.`, tables.length ? `Déplacé : ${tables.join(", ")}.` : "Rien à déplacer.", ...e.notes];
  return morceaux.join(" ");
}

// ── Références hors colonnes ──────────────────────────────────────────────────────────────────────────────────────

/** Clé de job « <projectId>:<jour> » (PROGRAMME_CHANTIER, NOTIF_CHANTIER) réécrite pour le gardé, sinon null. PURE. */
export function cleJobReecrite(cle: unknown, absorberId: string, garderId: string): string | null {
  return typeof cle === "string" && cle.startsWith(`${absorberId}:`) ? `${garderId}:${cle.slice(absorberId.length + 1)}` : null;
}

/** Clé automatique d'une vidéo `projet:<id>:<moment>` réécrite pour le gardé, sinon null. PURE. */
export function cleVideoReecrite(cle: string | null, absorberId: string, garderId: string): string | null {
  const p = `projet:${absorberId}:`;
  return cle && cle.startsWith(p) ? `projet:${garderId}:${cle.slice(p.length)}` : null;
}

/** Réglage de santé `projets:sante:<id>[:code]` réécrit pour le gardé, sinon null. PURE. */
export function cleSanteReecrite(cle: string, absorberId: string, garderId: string): string | null {
  const p = `projets:sante:${absorberId}`;
  return cle === p || cle.startsWith(`${p}:`) ? `projets:sante:${garderId}${cle.slice(p.length)}` : null;
}
