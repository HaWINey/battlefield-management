/**
 * Connexion Bluetooth DIRECTE (Web Bluetooth) aux outils de mesure REEKON T1, T1M et T1R — navigateur seulement,
 * sans React. Suit la « Usage Sequence for Measuring Tools » du SDK (rév. 1.5, pages 5-6), pas à pas :
 *   1. chercher (filtre fabricant 0x0DF4, secours sur le nom « REEKON ») ; 2. écarter le mode clavier (« [HID] ») ;
 *   3. brancher ; 4. vérifier le service de synchro ; 5. (MTU : négociée par le navigateur, rien à faire) ;
 *   6. lire la version du protocole ; 7. s'abonner aux NOTIFICATIONS de Comm ; 8. écrire l'opcode 5 ;
 *   9. lame en direct à la demande (interrogée toutes les 200 ms).
 * Fin de synchro = 2 s sans message (le SDK n'envoie aucun signal de fin) : les mesures reçues avant sont « de la
 * mémoire » (enDirect = faux), celles d'après « en direct ».
 *
 * Interdits : opcodes 1, 2, 12 (refusés par `encoderMessage`), numéro de série 0x2A25 (liste bloquée du
 * Bluetooth web), et toute caractéristique absente de la figure 3 (mise à jour, Localiser, HID…).
 */

import type { BtAppareil, BtBluetooth, BtCaracteristique, BtEvenementAnnonce, BtOctets, BtServeurGatt, BtService } from "./bluetooth-web";
import {
  CARAC_COMM, CARAC_LECTURE_DIRECT, CARAC_MICROLOGICIEL, CARAC_MODELE, CARAC_NIVEAU_PILE, CARAC_NOM_OUTIL, CARAC_REVISION_LOGICIEL,
  CARAC_VERSION_PROTOCOLE, Dedoublonneur, ID_FABRICANT_REEKON, SERVICE_ETAT, SERVICE_INFOS, SERVICE_PILE, SERVICE_SYNCHRO,
  decoderDonneesFabricant, decoderLectureDirect, decoderNom, decoderPile, decoderVersionProtocole, encoderNom, estIdentifiantOutil,
  estModeClavier, lireEntete, lireNotification, messageDemanderNonRecues, messageDemanderTout, messageLaser, nomProduit, versOctets,
  type ModeLaser, type MesureReekon,
} from "./protocole";

// ── Accès au Bluetooth du navigateur ────────────────────────────────────────────────────────────

/** `navigator.bluetooth`, ou null (Safari / iPhone / iPad, Firefox, page non HTTPS, rendu serveur). */
export function bluetoothDuNavigateur(): BtBluetooth | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { bluetooth?: BtBluetooth }).bluetooth ?? null;
}

export const MESSAGE_ABSENT =
  "Ce navigateur ne parle pas Bluetooth. Utilisez Chrome ou Edge sur Android, Windows, Mac ou Linux (en HTTPS). Sur iPhone et iPad, Safari et Chrome n'ont pas le Bluetooth web : gardez le mode clavier, ou essayez le navigateur Bluefy.";

// ── Émetteur d'événements typés ─────────────────────────────────────────────────────────────────

export class Emetteur<E extends object> {
  private ecouteurs: { [K in keyof E]?: Set<(v: E[K]) => void> } = {};

  /** Abonne `f` à `type` ; renvoie la fonction de désabonnement. */
  on<K extends keyof E>(type: K, f: (v: E[K]) => void): () => void {
    let s = this.ecouteurs[type];
    if (!s) {
      s = new Set<(v: E[K]) => void>();
      this.ecouteurs[type] = s;
    }
    s.add(f);
    return () => { s.delete(f); };
  }

  protected emettre<K extends keyof E>(type: K, v: E[K]) {
    this.ecouteurs[type]?.forEach((f) => {
      try { f(v); } catch { /* un écouteur fautif ne doit pas couper la connexion */ }
    });
  }
}

// ── Types publics ───────────────────────────────────────────────────────────────────────────────

export type EtatOutil = "absent" | "debranche" | "recherche" | "connexion" | "synchro" | "pret" | "erreur";

export interface EtatConnexion {
  etat: EtatOutil;
  /** Explication en français (erreur, reprise en cours), ou null. */
  message: string | null;
}

export interface InfosOutil {
  /** device_type (figure 2), ou null s'il n'a pas pu être lu. */
  typeAppareil: number | null;
  produit: string;
  nom: string | null;
  micrologiciel: string | null;
  versionProtocole: number | null;
  /** device_id (16 hex) si on l'a obtenu, sinon l'identifiant que le navigateur donne à l'appareil. */
  identifiant: string;
  identifiantSource: "outil" | "navigateur";
}

export interface MesureRecue {
  mesure: MesureReekon;
  /** Faux = arrivée pendant la synchro de la mémoire de l'outil ; vrai = enregistrée pendant qu'on est branché. */
  enDirect: boolean;
  /** Instant de réception (ISO). */
  recueLe: string;
  infos: InfosOutil;
}

export type EvenementsOutil = {
  etat: EtatConnexion;
  mesure: MesureRecue;
  /** Lame en direct, en µm, ou null (pas de lecture valide, ou suivi arrêté). */
  lame: number | null;
  pile: number | null;
  infos: InfosOutil;
};

// ── Réglages ────────────────────────────────────────────────────────────────────────────────────

export const SILENCE_FIN_SYNCHRO_MS = 2000;
export const INTERVALLE_LAME_MS = 200;
/** Délais des essais de rebranchement après une coupure ; ensuite on s'arrête (pas de boucle folle). */
export const DELAIS_REPRISE_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000, 30000];
const ATTENTE_ANNONCE_MS = 800;
const UUID_PILE_COMPLET = "0000180f-0000-1000-8000-00805f9b34fb";
const CLE_IDS = "reekon:identifiants";

/** Message clair pour une erreur Web Bluetooth. */
export function messageErreur(e: unknown): string {
  const nom = e instanceof Error || e instanceof DOMException ? e.name : "";
  const texte = e instanceof Error ? e.message : "";
  if (nom === "SecurityError") return "Le navigateur a refusé le Bluetooth (page non sécurisée, ou bouton non touché). Touchez « Brancher » de nouveau.";
  if (nom === "NotSupportedError") return "L'outil a refusé la commande (non prise en charge par ce modèle ou ce micrologiciel).";
  if (nom === "NetworkError") return "La connexion Bluetooth a échoué. Rapprochez l'outil, appuyez sur une de ses touches, puis réessayez.";
  if (nom === "NotFoundError") return "Aucun outil choisi.";
  return texte || "Erreur Bluetooth inattendue.";
}

// ── Identifiants mémorisés (device.id du navigateur → device_id de l'outil) ─────────────────────

function lireIds(): Record<string, string> {
  try { return JSON.parse(window.localStorage.getItem(CLE_IDS) ?? "{}") as Record<string, string>; } catch { return {}; }
}
function garderId(idNavigateur: string, idOutil: string) {
  try { window.localStorage.setItem(CLE_IDS, JSON.stringify({ ...lireIds(), [idNavigateur]: idOutil })); } catch { /* stockage refusé */ }
}

const texte = (v: DataView) => new TextDecoder().decode(versOctets(v)).replace(/\0/g, "").trim();

// ── L'outil ─────────────────────────────────────────────────────────────────────────────────────

type Extra = { enDirect: boolean; recueLe: string };

export class OutilReekon extends Emetteur<EvenementsOutil> {
  private _etat: EtatConnexion;
  private _infos: InfosOutil | null = null;
  private _pile: number | null = null;
  private _lame: number | null = null;

  private appareil: BtAppareil | null = null;
  private comm: BtCaracteristique | null = null;
  private caracLame: BtCaracteristique | null = null;
  private caracNom: BtCaracteristique | null = null;
  private caracPile: BtCaracteristique | null = null;

  private readonly dedoublonneur = new Dedoublonneur<Extra>();
  private fileGatt: Promise<unknown> = Promise.resolve();
  private manuel = false;
  private connexionEnCours = false;
  private tentative = 0;
  private minuterieReprise: ReturnType<typeof setTimeout> | null = null;
  private minuterieSilence: ReturnType<typeof setTimeout> | null = null;
  private minuterieEcheance: ReturnType<typeof setTimeout> | null = null;
  private minuterieLame: ReturnType<typeof setTimeout> | null = null;
  private demandesLame = 0;
  private lectureEnVol = false;
  private idAnnonce: { type: number; id: string } | null = null;

  constructor() {
    super();
    this._etat = { etat: bluetoothDuNavigateur() ? "debranche" : "absent", message: bluetoothDuNavigateur() ? null : MESSAGE_ABSENT };
  }

  get etat(): EtatConnexion { return this._etat; }
  get infos(): InfosOutil | null { return this._infos; }
  get pile(): number | null { return this._pile; }
  get lame(): number | null { return this._lame; }
  get branche(): boolean { return this._etat.etat === "synchro" || this._etat.etat === "pret"; }

  /** Le Bluetooth de l'appareil est-il allumé ? null = le navigateur ne le dit pas. */
  async bluetoothAllume(): Promise<boolean | null> {
    const bt = bluetoothDuNavigateur();
    if (!bt?.getAvailability) return bt ? null : false;
    try { return await bt.getAvailability(); } catch { return null; }
  }

  // ── File GATT : une opération à la fois ───────────────────────────────────────────────────────
  private gatt<T>(f: () => Promise<T>): Promise<T> {
    const p = this.fileGatt.then(f, f);
    this.fileGatt = p.catch(() => undefined);
    return p;
  }

  private changerEtat(etat: EtatOutil, message: string | null = null) {
    if (this._etat.etat === etat && this._etat.message === message) return;
    this._etat = { etat, message };
    this.emettre("etat", this._etat);
  }

  private majInfos(p: Partial<InfosOutil>) {
    const base: InfosOutil = this._infos ?? {
      typeAppareil: null, produit: nomProduit(null), nom: null, micrologiciel: null, versionProtocole: null,
      identifiant: this.appareil?.id ?? "", identifiantSource: "navigateur",
    };
    const n = { ...base, ...p };
    n.produit = nomProduit(n.typeAppareil);
    this._infos = n;
    this.emettre("infos", n);
  }

  private majPile(p: number | null) {
    if (p === this._pile) return;
    this._pile = p;
    this.emettre("pile", p);
  }

  private majLame(um: number | null) {
    if (um === this._lame) return;
    this._lame = um;
    this.emettre("lame", um);
  }

  // ── Recherche ─────────────────────────────────────────────────────────────────────────────────

  /** Ouvre le choix d'appareil du navigateur, puis branche l'outil choisi. À appeler depuis un toucher (bouton). */
  async brancher(): Promise<void> {
    const bt = bluetoothDuNavigateur();
    if (!bt) { this.changerEtat("absent", MESSAGE_ABSENT); return; }
    if (this.connexionEnCours || this._etat.etat === "recherche" || this.branche) return;
    this.changerEtat("recherche");
    let appareil: BtAppareil;
    try {
      appareil = await this.choisir(bt);
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") { this.changerEtat("debranche"); return; }
      this.changerEtat("erreur", messageErreur(e));
      return;
    }
    await this.adopter(appareil);
  }

  private async choisir(bt: BtBluetooth): Promise<BtAppareil> {
    const optionalServices = [SERVICE_SYNCHRO, SERVICE_ETAT, SERVICE_PILE, SERVICE_INFOS];
    try {
      return await bt.requestDevice({
        filters: [{ manufacturerData: [{ companyIdentifier: ID_FABRICANT_REEKON }] }, { namePrefix: "REEKON" }],
        optionalServices,
        optionalManufacturerData: [ID_FABRICANT_REEKON],
      });
    } catch (e) {
      // Navigateur plus ancien qui ne connaît pas le filtre par fabricant : secours sur le nom seulement.
      if (e instanceof TypeError) return bt.requestDevice({ filters: [{ namePrefix: "REEKON" }], optionalServices });
      throw e;
    }
  }

  /**
   * Rebranche l'outil déjà choisi (après une coupure, ou au retour sur la page). Sans outil connu : essaie les
   * appareils déjà autorisés pour ce site, sinon ouvre le choix (comme « Brancher »).
   */
  async rebrancher(): Promise<void> {
    if (this.connexionEnCours || this.branche) return;
    this.arreterReprise();
    this.tentative = 0;
    if (this.appareil) { this.manuel = false; await this.connecter(); return; }
    const bt = bluetoothDuNavigateur();
    if (!bt) { this.changerEtat("absent", MESSAGE_ABSENT); return; }
    try {
      const connus = (await bt.getDevices?.()) ?? [];
      const ids = lireIds();
      const a = connus.find((d) => ids[d.id]) ?? connus.find((d) => (d.name ?? "").startsWith("REEKON"));
      if (a) { await this.adopter(a); return; }
    } catch { /* getDevices absent ou refusé : on passe au choix */ }
    await this.brancher();
  }

  private async adopter(a: BtAppareil) {
    if (estModeClavier(a.name)) {
      this.changerEtat("erreur", `« ${a.name} » est en mode clavier : il tape ses mesures et n'envoie rien au CRM en direct. Sur l'outil : menu Bluetooth → mode APP, puis rebranchez. (Le mode clavier reste utilisable dans le croquis.)`);
      return;
    }
    if (this.appareil !== a) {
      this.appareil?.removeEventListener("gattserverdisconnected", this.surDeconnexion);
      this.appareil = a;
      this.dedoublonneur.oublier();
      this._infos = null;
      this.idAnnonce = null;
      a.addEventListener("gattserverdisconnected", this.surDeconnexion);
    }
    this.manuel = false;
    this.tentative = 0;
    await this.ecouterAnnonce(a);
    await this.connecter();
  }

  /**
   * Au mieux, sans bloquer plus de 0,8 s : la réponse de balayage donne device_id (identité stable de l'outil)
   * et la pile. Seulement si le navigateur sait « écouter les annonces » et que l'identifiant n'est pas déjà connu.
   */
  private async ecouterAnnonce(a: BtAppareil) {
    const connu = lireIds()[a.id];
    if (estIdentifiantOutil(connu)) return;
    if (!a.watchAdvertisements || a.gatt?.connected) return;
    const ctrl = new AbortController();
    await new Promise<void>((resolve) => {
      let fini = false;
      const fin = () => {
        if (fini) return;
        fini = true;
        clearTimeout(minuterie);
        a.removeEventListener("advertisementreceived", surAnnonce);
        try { ctrl.abort(); } catch { /* déjà arrêté */ }
        resolve();
      };
      const surAnnonce = (ev: Event) => {
        const e = ev as BtEvenementAnnonce;
        const p = e.serviceData?.get(UUID_PILE_COMPLET);
        if (p) this.majPile(decoderPile(p));
        const d = e.manufacturerData?.get(ID_FABRICANT_REEKON);
        const df = d ? decoderDonneesFabricant(d) : null;
        if (df) { this.idAnnonce = { type: df.typeAppareil, id: df.identifiant }; garderId(a.id, df.identifiant); fin(); }
      };
      const minuterie = setTimeout(fin, ATTENTE_ANNONCE_MS);
      a.addEventListener("advertisementreceived", surAnnonce);
      a.watchAdvertisements!({ signal: ctrl.signal }).catch(fin);
    });
  }

  // ── Connexion et synchro ──────────────────────────────────────────────────────────────────────

  private async connecter(): Promise<void> {
    const a = this.appareil;
    if (!a?.gatt || this.connexionEnCours) return;
    this.connexionEnCours = true;
    this.changerEtat("connexion", this.tentative > 0 ? `Rebranchement (essai ${this.tentative} sur ${DELAIS_REPRISE_MS.length})…` : null);
    try {
      const serveur = await this.gatt(() => a.gatt!.connect());
      if (this.manuel) { serveur.disconnect(); return; }

      // 4. Service de synchro : absent = vieux micrologiciel ou mode récupération.
      let synchro: BtService;
      try {
        synchro = await this.gatt(() => serveur.getPrimaryService(SERVICE_SYNCHRO));
      } catch {
        this.manuel = true;
        serveur.disconnect();
        this.changerEtat("erreur", "Cet outil n'a pas le service de synchronisation : mettez-le à jour avec l'application REEKON (micrologiciel récent), puis rebranchez.");
        return;
      }

      // 6. Version du protocole (1 = T1, 3 = T1M / T1R).
      const caracVersion = await this.gatt(() => synchro.getCharacteristic(CARAC_VERSION_PROTOCOLE));
      const version = decoderVersionProtocole(await this.gatt(() => caracVersion.readValue()));
      this.dedoublonneur.anciennesImmediates = version === 1;
      await this.lireInfos(serveur, version);

      // 7. Notifications sur Comm (jamais d'indications : le navigateur choisit les notifications quand elles existent).
      this.comm?.removeEventListener("characteristicvaluechanged", this.surNotification);
      const comm = await this.gatt(() => synchro.getCharacteristic(CARAC_COMM));
      comm.addEventListener("characteristicvaluechanged", this.surNotification);
      await this.gatt(() => comm.startNotifications());
      this.comm = comm;

      // Lame en direct (lue seulement à la demande).
      try {
        const etat = await this.gatt(() => serveur.getPrimaryService(SERVICE_ETAT));
        this.caracLame = await this.gatt(() => etat.getCharacteristic(CARAC_LECTURE_DIRECT));
      } catch { this.caracLame = null; }

      // 8. Demander les mesures non reçues.
      this.tentative = 0;
      await this.demanderSynchro("non-recues");
      this.relancerLame();
    } catch (e) {
      if (this.manuel) return;
      if (!a.gatt.connected) this.planifierReprise(messageErreur(e));
      else this.changerEtat("erreur", messageErreur(e));
    } finally {
      this.connexionEnCours = false;
    }
  }

  /** Pile, modèle, micrologiciel, nom. Chaque lecture au mieux : une absence n'empêche pas de mesurer. */
  private async lireInfos(serveur: BtServeurGatt, version: number | null) {
    const a = this.appareil;
    let type: number | null = this.idAnnonce?.type ?? null;
    let micrologiciel: string | null = null;
    let idOutil: string | null = this.idAnnonce?.id ?? (a ? lireIds()[a.id] ?? null : null);
    let nom: string | null = a?.name ?? null;

    try {
      const infos = await this.gatt(() => serveur.getPrimaryService(SERVICE_INFOS));
      try {
        const m = await this.gatt(() => infos.getCharacteristic(CARAC_MODELE));
        const n = Number.parseInt(texte(await this.gatt(() => m.readValue())), 10);
        if (Number.isInteger(n)) type = n;
      } catch { /* modèle illisible */ }
      try {
        const f = await this.gatt(() => infos.getCharacteristic(CARAC_MICROLOGICIEL));
        micrologiciel = texte(await this.gatt(() => f.readValue())) || null;
      } catch { /* micrologiciel illisible */ }
      // T1 : device_id dans la révision logicielle (sur T1M / T1R, il est dans le numéro de série, bloqué par le navigateur).
      if (!estIdentifiantOutil(idOutil) && (type === 1 || version === 1)) {
        try {
          const r = await this.gatt(() => infos.getCharacteristic(CARAC_REVISION_LOGICIEL));
          const t = texte(await this.gatt(() => r.readValue())).toLowerCase();
          if (estIdentifiantOutil(t)) idOutil = t;
        } catch { /* au mieux */ }
      }
    } catch { /* service d'informations absent */ }

    if (type !== 1) {
      try {
        const etat = await this.gatt(() => serveur.getPrimaryService(SERVICE_ETAT));
        this.caracNom = await this.gatt(() => etat.getCharacteristic(CARAC_NOM_OUTIL));
        const lu = decoderNom(await this.gatt(() => this.caracNom!.readValue()));
        if (lu) nom = lu;
      } catch { this.caracNom = null; }
    } else this.caracNom = null;

    try {
      const pile = await this.gatt(() => serveur.getPrimaryService(SERVICE_PILE));
      this.caracPile?.removeEventListener("characteristicvaluechanged", this.surPile);
      const c = await this.gatt(() => pile.getCharacteristic(CARAC_NIVEAU_PILE));
      this.caracPile = c;
      this.majPile(decoderPile(await this.gatt(() => c.readValue())));
      c.addEventListener("characteristicvaluechanged", this.surPile);
      await this.gatt(() => c.startNotifications()).catch(() => undefined);
    } catch { /* pile illisible */ }

    if (a && estIdentifiantOutil(idOutil)) garderId(a.id, idOutil);
    this.majInfos({
      typeAppareil: type, nom, micrologiciel, versionProtocole: version,
      identifiant: estIdentifiantOutil(idOutil) ? idOutil : a?.id ?? "",
      identifiantSource: estIdentifiantOutil(idOutil) ? "outil" : "navigateur",
    });
  }

  private async demanderSynchro(sorte: "non-recues" | "tout") {
    this.changerEtat("synchro");
    await this.ecrireComm(sorte === "tout" ? messageDemanderTout() : messageDemanderNonRecues());
    this.armerSilence();
  }

  /** Fin de synchro = 2 s sans message. Chaque message reçu pendant la synchro relance l'attente. */
  private armerSilence() {
    if (this.minuterieSilence) clearTimeout(this.minuterieSilence);
    this.minuterieSilence = setTimeout(() => {
      this.minuterieSilence = null;
      if (this._etat.etat === "synchro") this.changerEtat("pret");
    }, SILENCE_FIN_SYNCHRO_MS);
  }

  private async ecrireComm(o: Uint8Array) {
    const c = this.comm;
    if (!c) throw new Error("L'outil n'est pas branché.");
    await this.ecrire(c, o);
  }

  /** Écriture AVEC réponse (le SDK : pour voir l'erreur ATT 0x06 d'une commande refusée). */
  private ecrire(c: BtCaracteristique, o: BtOctets) {
    return this.gatt(() => {
      if (c.writeValueWithResponse) return c.writeValueWithResponse(o);
      if (c.writeValue) return c.writeValue(o);
      throw new Error("Écriture Bluetooth non prise en charge par ce navigateur.");
    });
  }

  private surNotification = (ev: Event) => {
    const v = (ev.target as BtCaracteristique | null)?.value;
    if (!v) return;
    if (this._etat.etat === "synchro") this.armerSilence();
    const m = lireNotification(v);
    if (!m) {
      // Opcode inconnu : ignoré (le SDK le demande). Mesure TRONQUÉE : la taille de message (MTU) négociée par
      // l'appareil est trop petite ; on le dit, sinon les mesures « disparaissent » sans explication.
      const o = versOctets(v);
      const op = o.length >= 4 ? new DataView(o.buffer, o.byteOffset, o.byteLength).getUint32(0, true) : -1;
      if ((op === 4 || (op >= 13 && op <= 24)) && !lireEntete(o)) {
        this.changerEtat(this._etat.etat, "Une mesure est arrivée incomplète : la connexion Bluetooth de cet appareil est trop petite (MTU). Essayez un autre appareil ou navigateur, ou le mode clavier.");
      }
      return;
    }
    const extra: Extra = { enDirect: this._etat.etat === "pret", recueLe: new Date().toISOString() };
    this.sortir(this.dedoublonneur.recevoir(m, Date.now(), extra));
  };

  private sortir(sorties: { mesure: MesureReekon; extra: Extra }[]) {
    for (const s of sorties) {
      this.emettre("mesure", { mesure: s.mesure, enDirect: s.extra.enDirect, recueLe: s.extra.recueLe, infos: this._infos ?? this.infosMinimales() });
    }
    this.planifierEcheance();
  }

  private planifierEcheance() {
    if (this.minuterieEcheance) clearTimeout(this.minuterieEcheance);
    this.minuterieEcheance = null;
    const t = this.dedoublonneur.prochaineEcheance();
    if (t === null) return;
    this.minuterieEcheance = setTimeout(() => {
      this.minuterieEcheance = null;
      this.sortir(this.dedoublonneur.echeance(Date.now()));
    }, Math.max(0, t - Date.now()) + 5);
  }

  private infosMinimales(): InfosOutil {
    return { typeAppareil: null, produit: nomProduit(null), nom: this.appareil?.name ?? null, micrologiciel: null, versionProtocole: null, identifiant: this.appareil?.id ?? "", identifiantSource: "navigateur" };
  }

  private surPile = (ev: Event) => {
    const v = (ev.target as BtCaracteristique | null)?.value;
    if (v) this.majPile(decoderPile(v));
  };

  // ── Coupure et reprise ────────────────────────────────────────────────────────────────────────

  private surDeconnexion = () => {
    this.comm = null;
    this.caracLame = null;
    this.caracNom = null;
    this.caracPile = null;
    this.lectureEnVol = false;
    if (this.minuterieSilence) clearTimeout(this.minuterieSilence);
    this.minuterieSilence = null;
    this.majLame(null);
    // Les mesures anciennes en attente d'un item sont émises tout de suite : ne rien perdre.
    this.sortir(this.dedoublonneur.echeance(Number.POSITIVE_INFINITY));
    if (this.manuel) {
      // Une erreur déjà affichée (service de synchro absent…) reste à l'écran.
      if (this._etat.etat !== "erreur") this.changerEtat("debranche");
      return;
    }
    this.planifierReprise("Connexion perdue.");
  };

  private planifierReprise(cause: string) {
    if (this.minuterieReprise) return;
    if (this.tentative >= DELAIS_REPRISE_MS.length) {
      this.changerEtat("erreur", `${cause} L'outil ne répond plus (hors de portée ou endormi). Appuyez sur une touche de l'outil, puis « Rebrancher ».`);
      return;
    }
    const d = DELAIS_REPRISE_MS[this.tentative++];
    this.changerEtat("connexion", `${cause} Nouvel essai dans ${Math.round(d / 1000)} s (essai ${this.tentative} sur ${DELAIS_REPRISE_MS.length}).`);
    this.minuterieReprise = setTimeout(() => {
      this.minuterieReprise = null;
      if (!this.manuel) void this.connecter();
    }, d);
  }

  private arreterReprise() {
    if (this.minuterieReprise) clearTimeout(this.minuterieReprise);
    this.minuterieReprise = null;
  }

  // ── Lame en direct ────────────────────────────────────────────────────────────────────────────

  /**
   * Demande (true) ou rend (false) le suivi de la lame en direct. Les demandes se COMPTENT : plusieurs écrans
   * peuvent la vouloir ; chaque `true` doit être suivi d'un `false`. Interrogée toutes les 200 ms, jamais deux
   * lectures en même temps, seulement quand quelqu'un la demande.
   */
  suivreLame(oui: boolean) {
    this.demandesLame = Math.max(0, this.demandesLame + (oui ? 1 : -1));
    if (this.demandesLame > 0) this.relancerLame();
    else {
      if (this.minuterieLame) clearTimeout(this.minuterieLame);
      this.minuterieLame = null;
      this.majLame(null);
    }
  }

  private relancerLame() {
    if (this.minuterieLame || this.demandesLame === 0) return;
    const tour = async () => {
      this.minuterieLame = null;
      if (this.demandesLame === 0) return;
      const c = this.caracLame;
      if (c && this.branche && !this.lectureEnVol) {
        this.lectureEnVol = true;
        try {
          this.majLame(decoderLectureDirect(await this.gatt(() => c.readValue())));
        } catch { /* coupure : « gattserverdisconnected » s'en occupe */ } finally {
          this.lectureEnVol = false;
        }
      }
      if (this.demandesLame > 0 && this.comm) this.minuterieLame = setTimeout(() => { void tour(); }, INTERVALLE_LAME_MS);
    };
    this.minuterieLame = setTimeout(() => { void tour(); }, 0);
  }

  // ── Commandes ─────────────────────────────────────────────────────────────────────────────────

  /** Laser de marquage (T1R) ou laser (T1). Sans effet sur le T1M. */
  async laser(mode: ModeLaser = "bascule"): Promise<void> {
    await this.ecrireComm(messageLaser(mode));
  }

  /** Renvoie TOUTE la mémoire de l'outil (opcode 7). Les mesures déjà reçues sont ignorées par le dédoublonneur. */
  async toutRedemander(): Promise<void> {
    if (!this.comm) throw new Error("L'outil n'est pas branché.");
    await this.demanderSynchro("tout");
  }

  /** Renomme l'outil (T1M, T1R) : 1 à 16 octets UTF-8. L'outil l'enregistre et l'annonce aussitôt. */
  async renommer(nom: string): Promise<void> {
    const o = encoderNom(nom);
    if (!o) throw new Error("Le nom doit avoir de 1 à 16 caractères (les lettres accentuées comptent double).");
    if (this._infos?.typeAppareil === 1) throw new Error("Le T1 ne peut pas être renommé.");
    const c = this.caracNom;
    if (!c || !this.branche) throw new Error("Branchez d'abord l'outil (T1M ou T1R).");
    await this.ecrire(c, o);
    this.majInfos({ nom: nom.trim() });
  }

  /** Débranche volontairement : aucune reprise automatique. */
  debrancher() {
    this.manuel = true;
    this.arreterReprise();
    if (this.minuterieSilence) clearTimeout(this.minuterieSilence);
    this.minuterieSilence = null;
    if (this.minuterieLame) clearTimeout(this.minuterieLame);
    this.minuterieLame = null;
    this.changerEtat(bluetoothDuNavigateur() ? "debranche" : "absent", bluetoothDuNavigateur() ? null : MESSAGE_ABSENT);
    if (this.appareil?.gatt?.connected) this.appareil.gatt.disconnect();
  }

  /** Oublie l'outil choisi (le prochain « Brancher » rouvre le choix du navigateur). */
  oublierOutil() {
    this.debrancher();
    this.appareil?.removeEventListener("gattserverdisconnected", this.surDeconnexion);
    this.appareil = null;
    this._infos = null;
    this.dedoublonneur.oublier();
    this.changerEtat(bluetoothDuNavigateur() ? "debranche" : "absent", bluetoothDuNavigateur() ? null : MESSAGE_ABSENT);
  }
}
