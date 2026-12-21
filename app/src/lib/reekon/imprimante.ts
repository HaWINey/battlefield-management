/**
 * Imprimante d'étiquettes REEKON P1L par Bluetooth web — navigateur seulement, sans React.
 * SDK REEKON rév. 1.5, section II. NON ESSAYÉ avec une vraie imprimante.
 *
 * Recherche : service d'impression 0xAE30 (iOS) OU 0xAF30 (Android), nom contenant « P1 » (le Bluetooth web ne
 * filtre que par début de nom : le « contient » est vérifié après le choix). Pas de données de fabricant.
 * Impression : écriture SANS réponse sur Print (0xAE01) de l'entête 1, de l'entête 2, puis des données en morceaux
 * de 180 octets espacés de 12 ms ; attendre 1,5 s (30 mm) ou 2,5 s (plus grandes) avant l'étiquette suivante.
 * Aucune annulation, et l'imprimante ne dit pas quand l'étiquette est sortie.
 */

import type { BtAppareil, BtCaracteristique, BtService } from "./bluetooth-web";
import { bluetoothDuNavigateur, Emetteur, MESSAGE_ABSENT, messageErreur } from "./connexion";
import { FORMATS_ETIQUETTE, decouper, travailImpression, type FormatEtiquette, type ImageEtiquette } from "./etiquette";

export const SERVICE_IMPRESSION = 0xae30;
export const SERVICE_IMPRESSION_ANDROID = 0xaf30;
export const CARAC_IMPRESSION = 0xae01;
export const TAILLE_MORCEAU = 180;
/** Secours si l'appareil refuse 180 octets d'un coup (MTU par défaut : 23 − 3). */
export const TAILLE_MORCEAU_MIN = 20;
export const PAUSE_MORCEAU_MS = 12;

export type EtatImprimante = "absent" | "debranche" | "recherche" | "connexion" | "prete" | "impression" | "erreur";

export type EvenementsImprimante = {
  etat: { etat: EtatImprimante; message: string | null };
  /** Avancement de la file : étiquettes restantes (celle en cours comprise). */
  file: number;
};

interface Travail {
  image: ImageEtiquette;
  format: FormatEtiquette;
  resoudre: () => void;
  rejeter: (e: Error) => void;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class ImprimanteP1L extends Emetteur<EvenementsImprimante> {
  private _etat: EvenementsImprimante["etat"];
  private appareil: BtAppareil | null = null;
  private carac: BtCaracteristique | null = null;
  private file: Travail[] = [];
  private enMarche = false;
  private tailleMorceau = TAILLE_MORCEAU;
  /** Fin de la dernière étiquette + attente : la suivante ne part pas avant. */
  private libreA = 0;

  constructor() {
    super();
    const bt = bluetoothDuNavigateur();
    this._etat = { etat: bt ? "debranche" : "absent", message: bt ? null : MESSAGE_ABSENT };
  }

  get etat() { return this._etat; }
  get nom(): string | null { return this.appareil?.name ?? null; }
  get enFile(): number { return this.file.length; }

  private changerEtat(etat: EtatImprimante, message: string | null = null) {
    this._etat = { etat, message };
    this.emettre("etat", this._etat);
  }

  /** Choix de l'imprimante par le navigateur, puis connexion. À appeler depuis un toucher. */
  async brancher(): Promise<void> {
    const bt = bluetoothDuNavigateur();
    if (!bt) { this.changerEtat("absent", MESSAGE_ABSENT); return; }
    this.changerEtat("recherche");
    try {
      const a = await bt.requestDevice({
        filters: [{ services: [SERVICE_IMPRESSION] }, { services: [SERVICE_IMPRESSION_ANDROID] }],
        optionalServices: [SERVICE_IMPRESSION, SERVICE_IMPRESSION_ANDROID],
      });
      if (!(a.name ?? "").toUpperCase().includes("P1")) {
        this.changerEtat("erreur", `« ${a.name ?? "appareil sans nom"} » n'est pas une imprimante P1L (son nom devrait contenir « P1 »).`);
        return;
      }
      if (this.appareil !== a) {
        this.appareil?.removeEventListener("gattserverdisconnected", this.surDeconnexion);
        this.appareil = a;
        a.addEventListener("gattserverdisconnected", this.surDeconnexion);
      }
      await this.connecter();
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") { this.changerEtat("debranche"); return; }
      this.changerEtat("erreur", messageErreur(e));
    }
  }

  private async connecter(): Promise<void> {
    const a = this.appareil;
    if (!a?.gatt) throw new Error("Aucune imprimante choisie.");
    this.changerEtat("connexion");
    const serveur = await a.gatt.connect();
    let service: BtService;
    try {
      service = await serveur.getPrimaryService(SERVICE_IMPRESSION);
    } catch {
      service = await serveur.getPrimaryService(SERVICE_IMPRESSION_ANDROID);
    }
    this.carac = await service.getCharacteristic(CARAC_IMPRESSION);
    this.tailleMorceau = TAILLE_MORCEAU;
    this.changerEtat("prete");
  }

  private surDeconnexion = () => {
    this.carac = null;
    if (this._etat.etat !== "erreur") this.changerEtat("debranche", this.file.length ? "Imprimante débranchée pendant l'impression." : null);
  };

  debrancher() {
    for (const t of this.file.splice(0)) t.rejeter(new Error("Impression annulée : imprimante débranchée."));
    this.emettre("file", 0);
    if (this.appareil?.gatt?.connected) this.appareil.gatt.disconnect();
    this.carac = null;
    this.changerEtat("debranche");
  }

  /**
   * Met `copies` étiquettes en file (1 à 50). La promesse se résout quand la DERNIÈRE est envoyée
   * (l'imprimante ne dit pas quand elle a fini de l'imprimer).
   */
  imprimer(image: ImageEtiquette, format: FormatEtiquette, copies = 1): Promise<void> {
    const n = Math.max(1, Math.min(50, Math.floor(copies)));
    // Contrôle tout de suite : une image impossible ne doit pas entrer en file.
    travailImpression(image);
    const promesses: Promise<void>[] = [];
    for (let i = 0; i < n; i++) promesses.push(new Promise<void>((resoudre, rejeter) => this.file.push({ image, format, resoudre, rejeter })));
    this.emettre("file", this.file.length);
    void this.traiter();
    return Promise.all(promesses).then(() => undefined);
  }

  private async traiter() {
    if (this.enMarche) return;
    this.enMarche = true;
    try {
      while (this.file.length) {
        const t = this.file[0];
        try {
          if (!this.carac) {
            if (this.appareil?.gatt) await this.connecter();
            else throw new Error("Branchez d'abord l'imprimante.");
          }
          const attente = this.libreA - Date.now();
          if (attente > 0) await dormir(attente);
          this.changerEtat("impression", this.file.length > 1 ? `${this.file.length} étiquettes à imprimer` : null);
          await this.envoyer(t.image);
          this.libreA = Date.now() + FORMATS_ETIQUETTE[t.format].attenteMs;
          this.file.shift();
          t.resoudre();
        } catch (e) {
          // Erreur : on vide la file (sans annulation possible côté imprimante, mieux vaut ne rien pousser à l'aveugle).
          const msg = messageErreur(e);
          for (const x of this.file.splice(0)) x.rejeter(new Error(msg));
          this.changerEtat("erreur", msg);
        }
        this.emettre("file", this.file.length);
      }
      if (this._etat.etat === "impression") this.changerEtat("prete");
    } finally {
      this.enMarche = false;
    }
  }

  private async ecrireSansReponse(o: Uint8Array) {
    const c = this.carac;
    if (!c) throw new Error("Imprimante débranchée.");
    if (c.writeValueWithoutResponse) await c.writeValueWithoutResponse(o);
    else if (c.writeValue) await c.writeValue(o);
    else throw new Error("Écriture Bluetooth non prise en charge par ce navigateur.");
  }

  /** Les 3 écritures d'une étiquette (figure 22). */
  private async envoyer(image: ImageEtiquette) {
    const t = travailImpression(image);
    // Le premier morceau éprouve la taille : refusé à 180 octets → on passe à 20, avant d'avoir envoyé les entêtes.
    const morceaux0 = decouper(t.donnees, this.tailleMorceau);
    if (this.tailleMorceau > TAILLE_MORCEAU_MIN && morceaux0.length > 0) {
      try {
        await this.ecrireSansReponse(t.entete1);
        await this.ecrireSansReponse(t.entete2);
        await this.ecrireSansReponse(morceaux0[0]);
      } catch (e) {
        if (!this.carac) throw e;
        this.tailleMorceau = TAILLE_MORCEAU_MIN;
        // L'entête est peut-être passé : on laisse l'imprimante l'oublier avant de recommencer.
        await dormir(FORMATS_ETIQUETTE["50x80"].attenteMs);
        return this.envoyerMorceaux(t.entete1, t.entete2, decouper(t.donnees, this.tailleMorceau), 0);
      }
      return this.envoyerMorceaux(null, null, morceaux0, 1);
    }
    return this.envoyerMorceaux(t.entete1, t.entete2, morceaux0, 0);
  }

  private async envoyerMorceaux(e1: Uint8Array | null, e2: Uint8Array | null, morceaux: Uint8Array[], depuis: number) {
    if (e1) await this.ecrireSansReponse(e1);
    if (e2) await this.ecrireSansReponse(e2);
    for (let i = depuis; i < morceaux.length; i++) {
      await dormir(PAUSE_MORCEAU_MS);
      await this.ecrireSansReponse(morceaux[i]);
    }
  }
}
