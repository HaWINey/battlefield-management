/**
 * « Salle » du direct d'UNE fiche, côté serveur : tampon des dernières opérations (pour qui se reconnecte) et présence
 * (qui est sur le relevé, sur quelle cible). Module PUR (aucune entrée-sortie) : le bus (bus.ts) l'enveloppe.
 *
 * Le tampon n'est PAS la mémoire du relevé : la fiche enregistrée par chaque appareil (enregistrerCroquis) l'est.
 * Il sert seulement à rattraper les opérations manquées pendant une courte coupure. Trop vieux, ou serveur redémarré
 * (`epoque` différente) : `trou` → l'appareil relit la fiche enregistrée et repart du numéro actuel.
 */
import type { Operation } from "./fusion";

export const TAILLE_TAMPON = 1000;
/** Une présence sans nouvelles depuis ce délai disparaît (l'écran en envoie une toutes les 20 s). */
export const PRESENCE_EXPIRE_MS = 50_000;

export type RolePresence = "terrain" | "bureau";
export interface Presence {
  /** Identifiant de l'appareil (même que `h.app` des opérations). */
  appareil: string;
  userId: string;
  nom: string;
  /** Libellé de la cible en cours (« Mur 3 », « Plafond ») ; null = rien de visé. */
  cible: string | null;
  role: RolePresence;
  vuLe: number;
}
export type PresencePublique = Omit<Presence, "vuLe" | "userId"> & { depuisSec: number };

export interface OpNumerotee { seq: number; op: Operation }

export class Salle {
  readonly epoque: string;
  private seq = 0;
  private tampon: OpNumerotee[] = [];
  private ids = new Set<string>();
  private presences = new Map<string, Presence>();
  derniereActivite: number;

  constructor(epoque: string, maintenant: number) {
    this.epoque = epoque;
    this.derniereActivite = maintenant;
  }

  get numero(): number { return this.seq; }

  /** Ajoute des opérations ; celles déjà reçues (même id) sont ignorées. Renvoie les NOUVELLES, numérotées. */
  ajouter(ops: readonly Operation[], maintenant: number): OpNumerotee[] {
    this.derniereActivite = maintenant;
    const nouvelles: OpNumerotee[] = [];
    for (const op of ops) {
      if (this.ids.has(op.id)) continue;
      this.seq += 1;
      const n = { seq: this.seq, op };
      this.tampon.push(n);
      this.ids.add(op.id);
      nouvelles.push(n);
    }
    while (this.tampon.length > TAILLE_TAMPON) this.ids.delete(this.tampon.shift()!.op.id);
    return nouvelles;
  }

  /**
   * Opérations après `seq`, pour un appareil qui revient. `trou` = impossible de tout rendre (autre époque,
   * tampon dépassé, numéro inconnu) : relire la fiche enregistrée.
   */
  depuis(epoque: string | null, seq: number): { ops: OpNumerotee[] } | { trou: true } {
    if (epoque !== this.epoque || !Number.isInteger(seq) || seq < 0 || seq > this.seq) return { trou: true };
    if (seq === this.seq) return { ops: [] };
    const premier = this.tampon[0]?.seq ?? this.seq + 1;
    if (seq < premier - 1) return { trou: true };
    return { ops: this.tampon.filter((x) => x.seq > seq) };
  }

  /** Présence reçue (ou rafraîchie). Renvoie vrai si ce qu'on montre aux autres a changé. */
  marquer(p: Omit<Presence, "vuLe">, maintenant: number): boolean {
    this.derniereActivite = maintenant;
    const avant = this.presences.get(p.appareil);
    this.presences.set(p.appareil, { ...p, vuLe: maintenant });
    return !avant || avant.cible !== p.cible || avant.nom !== p.nom || avant.role !== p.role;
  }

  quitter(appareil: string, maintenant: number): boolean {
    this.derniereActivite = maintenant;
    return this.presences.delete(appareil);
  }

  /** Retire les présences expirées. Vrai si quelqu'un est parti. */
  expirer(maintenant: number): boolean {
    let change = false;
    for (const [k, p] of this.presences) if (maintenant - p.vuLe > PRESENCE_EXPIRE_MS) { this.presences.delete(k); change = true; }
    return change;
  }

  /** Présences à montrer (sans identifiant d'utilisateur), triées : terrain d'abord, puis par nom. */
  presents(maintenant: number): PresencePublique[] {
    this.expirer(maintenant);
    return [...this.presences.values()]
      .sort((a, b) => (a.role === b.role ? a.nom.localeCompare(b.nom, "fr") || a.appareil.localeCompare(b.appareil) : a.role === "terrain" ? -1 : 1))
      .map((p) => ({ appareil: p.appareil, nom: p.nom, cible: p.cible, role: p.role, depuisSec: Math.round((maintenant - p.vuLe) / 1000) }));
  }

  /** Salle à oublier : personne de présent, rien depuis longtemps. */
  inactive(maintenant: number, delaiMs: number): boolean {
    this.expirer(maintenant);
    return this.presences.size === 0 && maintenant - this.derniereActivite > delaiMs;
  }
}

/** Phrase lisible : « Jean mesure le mur 3 », « L'admin regarde depuis le bureau ». */
export function phrasePresence(p: Pick<PresencePublique, "nom" | "cible" | "role">): string {
  const nom = p.nom.trim() || "Quelqu'un";
  if (p.role === "bureau") return `${nom} regarde depuis le bureau`;
  if (!p.cible) return `${nom} est sur le relevé`;
  const c = p.cible.trim();
  const article = /^(mur|plafond|plancher)/i.test(c) ? "le " : /^(diagonale|hauteur|épaisseur|fenêtre|porte|prise)/i.test(c) ? "la " : "";
  return `${nom} mesure ${article}${article ? c.charAt(0).toLowerCase() + c.slice(1) : c}`;
}
