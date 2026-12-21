/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.10, T4.1, T4.2, choix T-D) — file d'envoi locale des cognages.
 *
 * - Chaque cognage reçoit un `idClient` (UUID) au moment du toucher : le serveur est IDEMPOTENT par idClient
 *   (lib/pap/cognage.ts), donc un renvoi (réseau coupé au milieu, double vidage) ne crée jamais de doublon.
 * - Un élément n'est RETIRÉ qu'après accusé (`acceptes` de POST /api/pap/cognages). Une erreur réseau garde tout.
 * - Un refus (`refuses`) garde l'élément, marqué avec la raison, pour le montrer au vendeur ; il n'est plus renvoyé
 *   tout seul (le vendeur le réessaie ou l'écarte).
 * - `envoyeLe` = heure du téléphone au moment de l'envoi : le serveur corrige l'horloge du téléphone (T4.2).
 * - Les écritures sont sérialisées (une seule opération à la fois) : pas de perte entre deux onglets du même appel.
 *
 * Module neutre et PUR quant au stockage : le magasin (IndexedDB en vrai, mémoire dans les tests) est injecté.
 */
import type { EntreeCognage } from "@/lib/pap/cognage";

export interface ElementFile {
  idClient: string;
  entree: EntreeCognage;
  ajouteLe: string;
  essais: number;
  /** Raison du refus du serveur (élément gardé pour le vendeur), sinon null. */
  refus: string | null;
}

export interface MagasinFile {
  lire(): Promise<ElementFile[]>;
  ecrire(elements: ElementFile[]): Promise<void>;
}

export type ReponseLot = { acceptes: string[]; refuses: { idClient: string; raison: string }[] };
export type Envoyeur = (entrees: EntreeCognage[]) => Promise<ReponseLot>;

export interface EtatFile {
  enAttente: number;
  refuses: { idClient: string; raison: string; entree: EntreeCognage }[];
  envoiEnCours: boolean;
  dernierEchec: string | null;
}

/** Taille d'un lot (le serveur en accepte 100). */
export const TAILLE_LOT = 50;

export function magasinMemoire(depart: ElementFile[] = []): MagasinFile & { contenu: () => ElementFile[] } {
  let etat = depart.map((e) => ({ ...e }));
  return {
    lire: async () => etat.map((e) => ({ ...e })),
    ecrire: async (elts) => { etat = elts.map((e) => ({ ...e })); },
    contenu: () => etat,
  };
}

export class FileEnvoi {
  private chaine: Promise<unknown> = Promise.resolve();
  private vidage: Promise<ReponseLot | null> | null = null;
  private auditeurs = new Set<(e: EtatFile) => void>();
  private dernierEchec: string | null = null;

  constructor(
    private magasin: MagasinFile,
    private envoyer: Envoyeur,
    private horloge: () => Date = () => new Date(),
  ) {}

  /** Exécute `f` après les opérations en cours (aucune lecture-écriture entremêlée). */
  private enSerie<T>(f: () => Promise<T>): Promise<T> {
    const p = this.chaine.then(f, f);
    this.chaine = p.catch(() => undefined);
    return p;
  }

  abonner(f: (e: EtatFile) => void): () => void {
    this.auditeurs.add(f);
    void this.etat().then(f);
    return () => this.auditeurs.delete(f);
  }

  private async annoncer() {
    if (!this.auditeurs.size) return;
    const e = await this.etat();
    this.auditeurs.forEach((f) => f(e));
  }

  async etat(): Promise<EtatFile> {
    const elts = await this.magasin.lire();
    return {
      enAttente: elts.filter((e) => !e.refus).length,
      refuses: elts.filter((e) => e.refus).map((e) => ({ idClient: e.idClient, raison: e.refus!, entree: e.entree })),
      envoiEnCours: this.vidage !== null,
      dernierEchec: this.dernierEchec,
    };
  }

  /** Ajoute un cognage (idempotent : un idClient déjà présent n'est pas dupliqué). */
  async ajouter(entree: EntreeCognage): Promise<void> {
    await this.enSerie(async () => {
      const elts = await this.magasin.lire();
      if (elts.some((e) => e.idClient === entree.idClient)) return;
      elts.push({ idClient: entree.idClient, entree, ajouteLe: this.horloge().toISOString(), essais: 0, refus: null });
      await this.magasin.ecrire(elts);
    });
    await this.annoncer();
  }

  /** Retire un élément refusé (le vendeur l'écarte) — seulement s'il est refusé. */
  async ecarter(idClient: string): Promise<void> {
    await this.enSerie(async () => {
      const elts = await this.magasin.lire();
      await this.magasin.ecrire(elts.filter((e) => !(e.idClient === idClient && e.refus)));
    });
    await this.annoncer();
  }

  /** Remet un refusé dans la file (il repartira au prochain vidage), avec des corrections facultatives. */
  async reessayer(idClient: string, corrections: Partial<EntreeCognage> = {}): Promise<void> {
    await this.enSerie(async () => {
      const elts = await this.magasin.lire();
      for (const e of elts) if (e.idClient === idClient) { e.refus = null; e.entree = { ...e.entree, ...corrections, idClient: e.idClient }; }
      await this.magasin.ecrire(elts);
    });
    await this.annoncer();
  }

  /**
   * Envoie ce qui attend, par lots. Un seul vidage à la fois (un 2e appel attend le même).
   * Retourne la réponse cumulée, ou null s'il n'y avait rien / si le réseau a échoué.
   */
  vider(): Promise<ReponseLot | null> {
    if (this.vidage) return this.vidage;
    this.vidage = (async () => {
      const cumul: ReponseLot = { acceptes: [], refuses: [] };
      let rien = true;
      try {
        for (let tour = 0; tour < 20; tour++) {
          const lot = (await this.magasin.lire()).filter((e) => !e.refus && !cumul.acceptes.includes(e.idClient)).slice(0, TAILLE_LOT);
          if (!lot.length) break;
          rien = false;
          const envoyeLe = this.horloge().toISOString();
          let r: ReponseLot;
          try {
            r = await this.envoyer(lot.map((e) => ({ ...e.entree, envoyeLe })));
            this.dernierEchec = null;
          } catch (err) {
            this.dernierEchec = err instanceof Error ? err.message : String(err);
            await this.enSerie(async () => {
              const elts = await this.magasin.lire();
              for (const e of elts) if (lot.some((l) => l.idClient === e.idClient)) e.essais += 1;
              await this.magasin.ecrire(elts);
            });
            return rien ? null : cumul.acceptes.length || cumul.refuses.length ? cumul : null;
          }
          const acceptes = new Set(r.acceptes ?? []);
          const refus = new Map((r.refuses ?? []).map((x) => [x.idClient, x.raison] as const));
          await this.enSerie(async () => {
            const elts = await this.magasin.lire();
            const restants = elts.filter((e) => !acceptes.has(e.idClient));
            for (const e of restants) {
              if (refus.has(e.idClient)) e.refus = refus.get(e.idClient) || "Refusé par le serveur.";
              else if (lot.some((l) => l.idClient === e.idClient)) e.essais += 1;
            }
            await this.magasin.ecrire(restants);
          });
          cumul.acceptes.push(...acceptes);
          cumul.refuses.push(...(r.refuses ?? []));
          // Ni accepté ni refusé (réponse partielle) : on s'arrête pour ne pas boucler ; le prochain vidage reprendra.
          if (lot.some((l) => !acceptes.has(l.idClient) && !refus.has(l.idClient))) break;
        }
        return rien ? null : cumul;
      } finally {
        this.vidage = null;
        await this.annoncer();
      }
    })();
    void this.annoncer();
    return this.vidage;
  }
}

/** UUID du téléphone (crypto.randomUUID ; repli pour les vieux navigateurs et les tests). */
export function nouvelIdClient(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const h = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${h(8)}-${h(4)}-4${h(3)}-${"89ab"[Math.floor(Math.random() * 4)]}${h(3)}-${h(12)}`;
}
