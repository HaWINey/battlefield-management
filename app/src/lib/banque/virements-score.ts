/**
 * Virements clients — règles PURES (aucun accès à la base, testées) : à qui appartient un virement entrant ?
 *
 * Signaux, du plus fort au plus faible :
 *  - le numéro de la soumission / facture (SOU-… / FAC-…) écrit dans la description du virement ;
 *  - le montant exact au cent d'une somme attendue (dépôt, versement, solde de facture) ;
 *  - le montant = la somme de DEUX attendus du même client ;
 *  - le nom de l'expéditeur (Interac : « …from /Prénom Nom/ ») ≈ nom du client, d'un contact, du signataire ou de la
 *    raison sociale (accents, casse, ordre prénom / nom, initiales, « inc. » ignorés) ; nom de famille seul = indice faible ;
 *  - un virement daté d'AVANT la signature (ou la facture) n'est jamais pour cet attendu.
 * Niveaux : SÛR = montant exact ET (nom complet OU numéro), un seul attendu possible des deux côtés ; PROBABLE ;
 * INCERTAIN. Jamais deux transactions pour le même attendu, ni deux propositions pour une transaction.
 */

export type TypeAttendu = "DEPOT" | "VERSEMENT" | "FACTURE";
export type Niveau = "SUR" | "PROBABLE" | "INCERTAIN";
export type Concordance = "complet" | "famille" | "non";

export interface Attendu {
  /** Clé stable : « DEPOT:<projet> », « VERSEMENT:<projet>:<n> », « FACTURE:<facture> ». */
  id: string;
  type: TypeAttendu;
  clientId: string;
  clientNom: string;
  /** Client, contacts, signataire de la soumission, raison sociale… (comparés au nom de l'expéditeur). */
  noms: string[];
  projectId: string | null;
  projectNom: string | null;
  invoiceId: string | null;
  /** TTC exact, au cent. */
  montant: number;
  /** « dépôt », « versement 2 de 3 », « facture FAC-000031 ». */
  libelle: string;
  /** Numéros SOU- / FAC- qui désignent cet attendu (soumission du projet, facture). */
  numeros: string[];
  /** Signature de la soumission / date de la facture : un virement plus ancien n'est pas pour cet attendu. */
  depuis: Date | null;
  /** Versement qui suit le prochain : seulement en paire avec le précédent (client qui paie deux versements d'un coup). */
  seulementEnPaire?: boolean;
}

export interface TxCandidat {
  id: string;
  date: Date;
  montant: number;
  description: string;
  /** Contrepartie extraite par le catalogue (« Prénom Nom » d'un Interac), ou null. */
  contrepartie: string | null;
  /** Attendus déjà écartés par l'humain pour cette transaction (« Ce n'est pas ça ») : jamais reproposés. */
  ecartes: string[];
}

export interface Proposition {
  txId: string;
  /** Un attendu, ou deux (somme de deux attendus du même client). */
  attenduIds: string[];
  niveau: Niveau;
  score: number;
  raison: string;
  nom: Concordance;
  montant: "exact" | "somme" | "autre";
  numero: boolean;
  /** Le nom ne concorde pas par règles : l'IA peut départager parmi `plausibles`. */
  aiderIa: boolean;
  /** Attendus plausibles (montant exact ou somme) pour cette transaction, libres : liste courte pour l'IA. */
  plausibles: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const egal = (a: number, b: number) => Math.abs(a - b) < 0.005;
const JOUR_MS = 86_400_000;
/** Tolérance sur la date de signature (virement fait la veille de la signature électronique, fuseaux). */
const TOLERANCE_DATE_JOURS = 2;

// ── Noms ─────────────────────────────────────────────────────────────────────

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const VIDES = new Set([
  "inc", "ltee", "ltd", "llc", "enr", "senc", "cie", "corp", "co", "the", "les", "des", "du", "de", "la", "le", "et", "and",
  "mr", "mme", "mrs", "ms", "m", "dr",
]);
/** Mots du libellé bancaire (jamais un nom de personne). */
const MOTS_BANQUE = new Set([
  "interac", "e", "transfer", "etransfer", "virement", "from", "de", "internet", "payment", "paiement", "money", "received", "recu",
  "mobile", "deposit", "depot", "autodeposit", "auto", "direct", "edi", "transfert", "envoye", "par", "electronique", "online",
]);

/** « Tremblay, Jean-Philippe inc. » → ["tremblay", "jean", "philippe"]. Initiales gardées (« J. » → « j »). */
export function motsDuNom(s: string | null | undefined): string[] {
  if (!s) return [];
  return sansAccents(s)
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((m) => m && !VIDES.has(m) && !/^\d+$/.test(m));
}

/** Nom de l'expéditeur d'un virement : la contrepartie du catalogue, sinon la description sans les mots de la banque. */
export function nomExpediteur(description: string, contrepartie: string | null): string | null {
  if (contrepartie?.trim()) return contrepartie.trim();
  const mots = motsDuNom(description).filter((m) => !MOTS_BANQUE.has(m) && !/^(sou|fac)$/.test(m));
  return mots.length ? mots.join(" ") : null;
}

const correspond = (a: string, b: string) => a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));

/**
 * Concordance de deux noms, quel que soit l'ordre :
 *  - « complet » : chaque mot du nom le plus court se retrouve dans l'autre (initiale permise), dont au moins un mot
 *    entier de 3 lettres et plus, et le plus court a au moins deux mots (ou les deux n'en ont qu'un) ;
 *  - « famille » : au moins un mot entier de 3 lettres et plus en commun (ex. le conjoint : même nom de famille) ;
 *  - « non » sinon.
 */
export function concordanceNoms(a: string | null | undefined, b: string | null | undefined): Concordance {
  const A = [...new Set(motsDuNom(a))];
  const B = [...new Set(motsDuNom(b))];
  if (!A.length || !B.length) return "non";
  const [court, long] = A.length <= B.length ? [A, B] : [B, A];
  const entiers = court.filter((m) => m.length >= 3 && long.includes(m)).length;
  if (!entiers) return "non";
  const tous = court.every((m) => long.some((x) => correspond(m, x)));
  if (tous && (court.length >= 2 || long.length === 1)) return "complet";
  return "famille";
}

/** Meilleure concordance entre l'expéditeur et un des noms d'un attendu. */
export function concordanceAttendu(expediteur: string | null, noms: string[]): Concordance {
  if (!expediteur) return "non";
  let meilleure: Concordance = "non";
  for (const n of noms) {
    const c = concordanceNoms(expediteur, n);
    if (c === "complet") return c;
    if (c === "famille") meilleure = c;
  }
  return meilleure;
}

// ── Numéros SOU- / FAC- ──────────────────────────────────────────────────────

/** « SOU-2026-0069 » → « SOU:2026:69 » ; « FAC-000031 » → « FAC::31 » ; « fac 31 » → « FAC::31 ». */
export function cleNumero(s: string): string | null {
  const m = /^(sou|fac)\W*(?:(20\d\d)\W*)?0*(\d{1,6})$/i.exec(s.trim());
  if (!m) return null;
  return `${m[1].toUpperCase()}:${m[2] ?? ""}:${Number(m[3])}`;
}

/** Numéros SOU- / FAC- écrits dans une description de virement. */
export function numerosDans(description: string): string[] {
  const out: string[] = [];
  for (const m of description.matchAll(/\b(sou|fac)\W{0,2}(?:20\d\d\W{0,2})?\d{1,6}\b/gi)) {
    const c = cleNumero(m[0]);
    if (c) out.push(c);
  }
  return out;
}

/** Même pièce : même préfixe, même numéro, et même année si les deux en ont une. */
export function memeNumero(a: string, b: string): boolean {
  const [pa, aa, na] = a.split(":");
  const [pb, ab, nb] = b.split(":");
  return pa === pb && na === nb && (!aa || !ab || aa === ab);
}

// ── Score ────────────────────────────────────────────────────────────────────

export const POIDS = { numero: 60, montantExact: 50, somme: 30, nomComplet: 35, nomFamille: 15 } as const;

interface Option {
  tx: TxCandidat;
  attendus: Attendu[];
  score: number;
  nom: Concordance;
  montant: "exact" | "somme" | "autre";
  numero: boolean;
}

const avantSignature = (tx: TxCandidat, a: Attendu) => !!a.depuis && tx.date.getTime() < a.depuis.getTime() - TOLERANCE_DATE_JOURS * JOUR_MS;

/** Options (attendu seul ou paire) d'une transaction, avec leur score. Exportée pour les tests. */
export function optionsPour(tx: TxCandidat, attendus: Attendu[]): Option[] {
  const exp = nomExpediteur(tx.description, tx.contrepartie);
  const numeros = numerosDans(tx.description);
  const ecartes = new Set(tx.ecartes);
  const possibles = attendus.filter((a) => !ecartes.has(a.id) && !avantSignature(tx, a));
  const out: Option[] = [];
  const nomDe = (a: Attendu) => concordanceAttendu(exp, [a.clientNom, ...a.noms]);
  const numeroDe = (a: Attendu) => numeros.some((n) => a.numeros.some((x) => { const c = cleNumero(x); return !!c && memeNumero(n, c); }));

  for (const a of possibles) {
    if (a.seulementEnPaire) continue;
    const exact = egal(tx.montant, a.montant);
    const nom = nomDe(a);
    const numero = numeroDe(a);
    // Sans montant exact ni numéro, seul un nom COMPLET (paiement partiel ?) mérite d'être montré.
    if (!exact && !numero && nom !== "complet") continue;
    const score = (exact ? POIDS.montantExact : 0) + (numero ? POIDS.numero : 0) + (nom === "complet" ? POIDS.nomComplet : nom === "famille" ? POIDS.nomFamille : 0);
    out.push({ tx, attendus: [a], score, nom, montant: exact ? "exact" : "autre", numero });
  }

  // Paires du même client dont la somme égale le virement (ex. deux factures, dépôt + versement d'un autre projet).
  for (let i = 0; i < possibles.length; i++) {
    for (let j = i + 1; j < possibles.length; j++) {
      const a = possibles[i], b = possibles[j];
      if (a.clientId !== b.clientId) continue;
      // Un versement « suivant » ne va qu'avec le versement qui le précède, du même projet.
      if ((a.seulementEnPaire || b.seulementEnPaire) && a.projectId !== b.projectId) continue;
      if (a.seulementEnPaire && b.seulementEnPaire) continue;
      if (!egal(tx.montant, r2(a.montant + b.montant))) continue;
      const nom = nomDe(a);
      const numero = numeroDe(a) || numeroDe(b);
      const score = POIDS.somme + (numero ? POIDS.numero : 0) + (nom === "complet" ? POIDS.nomComplet : nom === "famille" ? POIDS.nomFamille : 0);
      out.push({ tx, attendus: [a, b], score, nom, montant: "somme", numero });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

const fort = (o: Option) => o.montant === "exact" && (o.nom === "complet" || o.numero);

interface Unicite {
  /** Une seule option forte pour la transaction, et aucun autre attendu du même client au même montant. */
  fortUnique: boolean;
  /** Un seul attendu (ou paire) au montant du virement. */
  montantUnique: boolean;
  /** Aucune autre transaction n'a une option forte sur ces attendus. */
  attenduUnique: boolean;
}

function niveauDe(o: Option, u: Unicite): Niveau {
  if (fort(o) && u.fortUnique && u.attenduUnique) return "SUR";
  if (o.montant === "exact" && o.numero) return "PROBABLE";
  if (o.montant === "exact" && o.nom === "complet") return "PROBABLE"; // pas unique : deux attendus du client au même montant
  if (o.montant === "exact" && (o.nom === "famille" || u.montantUnique)) return "PROBABLE";
  if (o.montant === "somme" && (o.nom === "complet" || o.numero)) return "PROBABLE";
  if (o.montant === "autre" && o.numero && o.nom === "complet") return "PROBABLE";
  return "INCERTAIN";
}

function raisonDe(o: Option, niveau: Niveau): string {
  const r: string[] = [];
  if (o.numero) r.push("numéro de la soumission ou de la facture écrit dans le virement");
  if (o.montant === "exact") r.push("montant exact au cent");
  else if (o.montant === "somme") r.push(`montant = ${o.attendus.map((a) => a.libelle).join(" + ")}`);
  else r.push("montant différent (paiement partiel ?)");
  if (o.nom === "complet") r.push("nom de l'expéditeur = nom du client ou d'un contact");
  else if (o.nom === "famille") r.push("même nom de famille seulement");
  else r.push("nom de l'expéditeur inconnu chez ce client");
  if (niveau !== "SUR" && fort(o)) r.push("plusieurs correspondances possibles : à confirmer");
  return r.join(" ; ");
}

/**
 * Propositions pour toutes les transactions, attribuées une à une par score décroissant (puis par date) : chaque
 * transaction reçoit au plus UNE proposition, chaque attendu sert au plus UNE fois.
 */
export function proposerRapprochements(txs: TxCandidat[], attendus: Attendu[]): Proposition[] {
  const parTx = new Map(txs.map((t) => [t.id, optionsPour(t, attendus)]));

  // Unicité « un seul attendu possible » : options fortes par transaction et par attendu.
  const fortesParAttendu = new Map<string, Set<string>>();
  for (const [txId, opts] of parTx) {
    for (const o of opts.filter(fort)) for (const a of o.attendus) {
      const s = fortesParAttendu.get(a.id) ?? new Set<string>();
      s.add(txId);
      fortesParAttendu.set(a.id, s);
    }
  }

  const toutes = [...parTx.values()].flat().sort((x, y) => y.score - x.score || x.tx.date.getTime() - y.tx.date.getTime() || x.tx.id.localeCompare(y.tx.id));
  const txPris = new Set<string>();
  const attendusPris = new Set<string>();
  const choisies: Option[] = [];
  for (const o of toutes) {
    if (txPris.has(o.tx.id) || o.attendus.some((a) => attendusPris.has(a.id))) continue;
    txPris.add(o.tx.id);
    o.attendus.forEach((a) => attendusPris.add(a.id));
    choisies.push(o);
  }

  return choisies.map((o) => {
    const opts = parTx.get(o.tx.id) ?? [];
    // Montant exact ou somme : autres attendus de même montant pour cette transaction ?
    const memeMontant = opts.filter((x) => x.montant !== "autre");
    const clients = new Set(o.attendus.map((a) => a.clientId));
    const u: Unicite = {
      fortUnique: opts.filter(fort).length === 1 && memeMontant.filter((x) => x !== o && x.attendus.some((a) => clients.has(a.clientId))).length === 0,
      montantUnique: memeMontant.length === 1,
      attenduUnique: o.attendus.every((a) => (fortesParAttendu.get(a.id)?.size ?? 0) <= 1),
    };
    const niveau = niveauDe(o, u);
    const plausibles = memeMontant
      .filter((x) => x === o || !x.attendus.some((a) => attendusPris.has(a.id)))
      .map((x) => x.attendus.map((a) => a.id).join("+"));
    return {
      txId: o.tx.id,
      attenduIds: o.attendus.map((a) => a.id),
      niveau,
      score: o.score,
      raison: raisonDe(o, niveau),
      nom: o.nom,
      montant: o.montant,
      numero: o.numero,
      aiderIa: niveau !== "SUR" && o.nom !== "complet" && !o.numero && plausibles.length > 0,
      plausibles: [...new Set(plausibles)],
    };
  });
}

// ── Réponse de l'IA (validation stricte) ─────────────────────────────────────

export interface AvisIa { attenduId: string | null; confiance: number; raison: string }

/** Valide la réponse JSON de l'IA : attenduId parmi `permis` (ou null), confiance 0..1, raison courte. Invalide → null. */
export function validerAvisIa(brut: unknown, permis: string[]): AvisIa | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  const id = o.attenduId === null || o.attenduId === undefined ? null : typeof o.attenduId === "string" ? o.attenduId : undefined;
  if (id === undefined || (id !== null && !permis.includes(id))) return null;
  const c = typeof o.confiance === "number" ? o.confiance : typeof o.confiance === "string" ? Number(o.confiance) : NaN;
  if (!Number.isFinite(c) || c < 0 || c > 1) return null;
  const raison = typeof o.raison === "string" ? o.raison.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return { attenduId: id, confiance: c, raison };
}

/** Seuil de confiance de l'IA pour retenir son choix (jamais au-delà de PROBABLE). */
export const SEUIL_IA = 0.75;
