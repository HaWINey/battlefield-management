/**
 * Protocole Bluetooth des outils de mesure REEKON (T1, T1M, T1R) — module PUR (ni React, ni navigateur).
 *
 * Source : « REEKON BLE Connection Guide and SDK », rév. 1.5, octobre 2026
 * ((notes internes)). Les numéros de « figure » renvoient à ce document.
 * Tous les nombres sont en petit-boutiste (little-endian).
 *
 * Interdits : les opcodes 1 et 2 (mise à jour du micrologiciel ; le 1 EFFACE la mémoire de l'outil) et 12 (usine).
 * `encoderMessage` les refuse ; seuls les opcodes qu'une application a le droit d'envoyer passent.
 */

// ── Services et caractéristiques (figure 3) ─────────────────────────────────────────────────────

export const SERVICE_SYNCHRO = "43744f76-de4d-4b05-a14a-0c133a785d8e";
/** Comm : écriture + notification, messages à opcode (figure 4). */
export const CARAC_COMM = "6f0b2d1e-99e2-4ef4-bfab-70a5f3890f32";
/** Version du protocole : uint32, 1 (T1) ou 3 (T1M, T1R). */
export const CARAC_VERSION_PROTOCOLE = "2731f0a6-c56c-4da8-85bd-a586145ad952";
/** Service d'état (« Position Service » dans les anciennes révisions). */
export const SERVICE_ETAT = "7ad09b02-1f68-4c68-922f-a063dfdb7912";
/** Lecture de la lame en direct : int32 en µm, vide quand il n'y a pas de lecture. Jamais notifiée : à interroger. */
export const CARAC_LECTURE_DIRECT = "0d689f63-fdf9-4f0f-8522-736d4723ad2f";
/** Nom de l'outil (T1M, T1R) : 1 à 16 octets UTF-8, une seule écriture. */
export const CARAC_NOM_OUTIL = "0d689f65-fdf9-4f0f-8522-736d4723ad2f";

export const SERVICE_PILE = 0x180f;
export const CARAC_NIVEAU_PILE = 0x2a19;
export const SERVICE_INFOS = 0x180a;
export const CARAC_FABRICANT = 0x2a29;
/** device_type en texte (« 5 » sur un T1R). */
export const CARAC_MODELE = 0x2a24;
/** Numéro de série : SUR LA LISTE BLOQUÉE du Bluetooth web. Ne jamais le lire. Gardé pour mémoire. */
export const CARAC_NUMERO_SERIE_BLOQUE = 0x2a25;
/** T1 : device_id en 16 chiffres hexadécimaux. */
export const CARAC_REVISION_LOGICIEL = 0x2a28;
export const CARAC_MICROLOGICIEL = 0x2a26;
/** Service HID : présent seulement en mode clavier. */
export const SERVICE_HID = 0x1812;

/** Identifiant de fabricant REEKON (Bluetooth SIG), en tête des données de fabricant de la réponse de balayage. */
export const ID_FABRICANT_REEKON = 0x0df4;

// ── Opcodes (figure 5) ──────────────────────────────────────────────────────────────────────────

export const OPCODE = {
  NOP: 0,
  MESURE_ANCIENNE: 4,
  DEMANDER_NON_RECUES: 5,
  DEMANDER_TOUT: 7,
  LASER: 11,
  ITEM_PREMIER: 13,
  ITEM_DERNIER: 24,
} as const;

/** Opcodes internes : JAMAIS envoyés (1 = début de mise à jour, efface la mémoire ; 2 = annulation ; 12 = tare d'usine). */
export const OPCODES_INTERDITS: readonly number[] = [1, 2, 12];
/** Seuls opcodes qu'une application peut écrire sur Comm. 3 et 9 ne sont pas pris en charge par les outils. */
export const OPCODES_PERMIS: readonly number[] = [OPCODE.NOP, OPCODE.DEMANDER_NON_RECUES, OPCODE.DEMANDER_TOUT, OPCODE.LASER];

// ── Appareils (figure 2) ────────────────────────────────────────────────────────────────────────

export const TYPES_APPAREIL: Record<number, string> = {
  0: "Inconnu",
  1: "T1 Tomahawk",
  2: "T1M Utility (16 pi)",
  3: "T1M Utility (25 pi)",
  4: "Réservé",
  5: "T1R Range (16 pi)",
};

export function nomProduit(type: number | null | undefined): string {
  if (type === null || type === undefined) return "Outil REEKON";
  return TYPES_APPAREIL[type] ?? `Outil REEKON (type ${type})`;
}

/** Taille minimale de message (MTU) pour qu'une mesure arrive (figure 8). */
export const MTU_MINIMALE: Record<number, number> = { 1: 35, 2: 45, 3: 45, 5: 85 };

// ── Outils d'octets ─────────────────────────────────────────────────────────────────────────────

export type Octets = Uint8Array | ArrayBuffer | DataView | readonly number[];

/** Copie indépendante des octets (une notification Web Bluetooth réutilise parfois son tampon). */
export function versOctets(v: Octets): Uint8Array {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  if (v instanceof ArrayBuffer) return new Uint8Array(v.slice(0));
  if (v instanceof DataView) return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  return Uint8Array.from(v, (b) => b & 0xff);
}

/** Octets → « 0d0000002200… » (minuscules, sans espace). */
export function versHex(v: Octets): string {
  return Array.from(versOctets(v), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hexadécimal compact → groupé par octet, 8 octets par ligne (affichage). */
export function hexLisible(hex: string): string {
  const paires = hex.match(/.{1,2}/g) ?? [];
  const lignes: string[] = [];
  for (let i = 0; i < paires.length; i += 8) lignes.push(paires.slice(i, i + 8).join(" "));
  return lignes.join("\n");
}

/** « 0d 00 00 00 » → octets (pour les tests et le débogage). */
export function depuisHex(hex: string): Uint8Array {
  const propre = hex.replace(/[^0-9a-f]/gi, "");
  const out = new Uint8Array(Math.floor(propre.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(propre.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const vue = (o: Uint8Array) => new DataView(o.buffer, o.byteOffset, o.byteLength);

// ── Encodage (figure 4) ─────────────────────────────────────────────────────────────────────────

/**
 * Un message Comm : opcode (uint32), data_len (uint32), data. REFUSE (lève une erreur) tout opcode qui n'est pas
 * permis à une application, en particulier 1, 2 et 12.
 */
export function encoderMessage(opcode: number, data: readonly number[] | Uint8Array = []): Uint8Array {
  if (!Number.isInteger(opcode) || OPCODES_INTERDITS.includes(opcode) || !OPCODES_PERMIS.includes(opcode)) {
    throw new Error(`Opcode ${opcode} refusé : seuls ${OPCODES_PERMIS.join(", ")} peuvent être envoyés à l'outil.`);
  }
  const corps = Uint8Array.from(data, (b) => b & 0xff);
  if (opcode === OPCODE.LASER && (corps.length !== 1 || corps[0] > 2)) throw new Error("Laser : un octet, 0, 1 ou 2.");
  if (opcode !== OPCODE.LASER && corps.length !== 0) throw new Error(`L'opcode ${opcode} ne prend pas de données.`);
  const out = new Uint8Array(8 + corps.length);
  const d = vue(out);
  d.setUint32(0, opcode, true);
  d.setUint32(4, corps.length, true);
  out.set(corps, 8);
  return out;
}

export type ModeLaser = "eteint" | "allume" | "bascule";
const CODE_LASER: Record<ModeLaser, number> = { eteint: 0, allume: 1, bascule: 2 };
/** Laser de marquage (T1R) ou laser (T1). Sans effet sur le T1M. */
export const messageLaser = (mode: ModeLaser) => encoderMessage(OPCODE.LASER, [CODE_LASER[mode]]);
export const messageDemanderNonRecues = () => encoderMessage(OPCODE.DEMANDER_NON_RECUES);
export const messageDemanderTout = () => encoderMessage(OPCODE.DEMANDER_TOUT);

/** Nouveau nom de l'outil → octets UTF-8 (1 à 16), ou null si vide ou trop long. */
export function encoderNom(nom: string): Uint8Array | null {
  const t = nom.trim();
  if (!t) return null;
  const o = new TextEncoder().encode(t);
  return o.length >= 1 && o.length <= 16 ? o : null;
}

/** Nom reçu (16 octets UTF-8 complétés de 0x00) → texte propre. */
export function decoderNom(v: Octets): string {
  return new TextDecoder().decode(versOctets(v)).replace(/\0+$/g, "").replace(/\0/g, "").trim();
}

// ── Indicateurs ─────────────────────────────────────────────────────────────────────────────────

/** Mesure ancienne (figure 7). */
export interface IndicateursAnciens {
  synchro: boolean;
  relatif: boolean;
  arriere: boolean;
  centre: boolean;
  laserMarquage: boolean;
}
export function indicateursAnciens(f: number): IndicateursAnciens {
  return { synchro: !!(f & 0x0001), relatif: !!(f & 0x0002), arriere: !!(f & 0x0004), centre: !!(f & 0x0008), laserMarquage: !!(f & 0x0080) };
}

/** Items de longueur (figure 18). */
export interface IndicateursMesure {
  relatif: boolean;
  centre: boolean;
  arriere: boolean;
  laserMarquage: boolean;
  /** Mesuré depuis l'aimant en saillie (« stick-out », T1R). */
  aimant: boolean;
  /** Mesuré au laser (LDM), pas à la lame. */
  laser: boolean;
  /** Point à point : roulis, tangage et cap enregistrés. */
  imu: boolean;
}
export function indicateursMesure(f: number): IndicateursMesure {
  return {
    relatif: !!(f & 0x0001), centre: !!(f & 0x0002), arriere: !!(f & 0x0004), laserMarquage: !!(f & 0x0008),
    aimant: !!(f & 0x0010), laser: !!(f & 0x0040), imu: !!(f & 0x0080),
  };
}

/** Niveaux (figure 19). */
export interface IndicateursNiveau {
  /** Pris sur un écran TARGET : la valeur est l'écart avec la pose cible. */
  cible: boolean;
  /** TARGET 1 axe : la valeur est entre le niveau et la cible, ou au-delà du niveau. */
  sous: boolean;
  laserMarquage: boolean;
}
export function indicateursNiveau(f: number): IndicateursNiveau {
  return { cible: !!(f & 0x0001), sous: !!(f & 0x0004), laserMarquage: !!(f & 0x0008) };
}

// ── Trames décodées ─────────────────────────────────────────────────────────────────────────────

/** Mesure ancienne, opcode 4 (figure 6). */
export interface TrameAncienne {
  sorte: "ANCIENNE";
  opcode: 4;
  uuid: number;
  flags: number;
  indicateurs: IndicateursAnciens;
  positionUm: number;
  zeroDeltaUm: number;
  decalageActifUm: number;
  groupe: number;
  numero: number;
}

interface EnteteItem {
  opcode: number;
  /** Type d'item = opcode − 12. */
  type: number;
  uuid: number;
  groupe: number;
  numero: number;
}

/** Ruban (13) ou laser (14), figure 11. */
export interface ItemLongueur extends EnteteItem {
  sorte: "RUBAN" | "LASER";
  positionUm: number;
  relZeroUm: number;
  flags: number;
  indicateurs: IndicateursMesure;
  decalageUm: number;
}

/** Niveau 1 axe (15), ou niveau laser (18, jamais envoyé), figure 12. */
export interface ItemNiveau extends EnteteItem {
  sorte: "NIVEAU";
  /** Sans signe. Avec TARGET : écart avec la cible. */
  angleUdeg: number;
  /** Avec TARGET : pose cible, sans signe. Sinon 0. */
  relZeroUdeg: number;
  flags: number;
  indicateurs: IndicateursNiveau;
}

/** Niveau 2 axes (16) ou de poteau (17), figure 13. Valeurs signées. */
export interface ItemNiveau2Axes extends EnteteItem {
  sorte: "NIVEAU_2_AXES" | "APLOMB";
  /** Roulis : bulle à droite du centre = positif. */
  rouleUdeg: number;
  rouleRelZeroUdeg: number;
  /** Tangage : bulle au-dessus du centre = positif. */
  tangageUdeg: number;
  /** ATTENTION : en millièmes de degré (mdeg), pas en µdeg (figure 13). */
  tangageRelZeroMdeg: number;
  flags: number;
  indicateurs: IndicateursNiveau;
}

/** Côté d'une aire ou d'un volume, ou point d'un point à point (figure 15). */
export interface CoteItem {
  positionUm: number;
  flags: number;
  indicateurs: IndicateursMesure;
  decalageUm: number;
  rouleCdeg: number;
  tangageCdeg: number;
  capCdeg: number;
}

/** Aire (20), volume (19), point à point (21), figure 14. */
export interface ItemCalcul extends EnteteItem {
  sorte: "AIRE" | "VOLUME" | "POINT_A_POINT";
  /** µm² (aire), µm³ (volume), µm (point à point). Nombre à virgule (float32). */
  resultat: number;
  x: CoteItem;
  y: CoteItem;
  /** Volume seulement. */
  z: CoteItem | null;
}

/** Longueur (22) ou hauteur (23) indirecte, figure 16. */
export interface ItemIndirect extends EnteteItem {
  sorte: "INDIRECT_LONGUEUR" | "INDIRECT_HAUTEUR";
  resultatUm: number;
  /** d : distance mesurée en pente. */
  distanceUm: number;
  decalageUm: number;
  tangageUdeg: number;
  flags: number;
  indicateurs: IndicateursMesure;
}

/** Point de gabarit (24), figure 17. */
export interface ItemGabarit extends EnteteItem {
  sorte: "GABARIT";
  positionUm: number;
  angleUdeg: number;
}

export type ItemReekon = ItemLongueur | ItemNiveau | ItemNiveau2Axes | ItemCalcul | ItemIndirect | ItemGabarit;
export type TrameReekon = TrameAncienne | ItemReekon;

/** Octets nécessaires par type d'item (entête de 8 + champs du type), index = type. Exemple 5 du SDK. */
export const TAILLE_ITEM: readonly number[] = [0, 34, 34, 24, 32, 40, 24, 74, 54, 54, 44, 44, 18];

function cote(d: DataView, a: number): CoteItem {
  const flags = d.getUint16(a + 8, true);
  return {
    positionUm: d.getInt32(a, true), flags, indicateurs: indicateursMesure(flags), decalageUm: d.getInt32(a + 10, true),
    rouleCdeg: d.getInt16(a + 14, true), tangageCdeg: d.getInt16(a + 16, true), capCdeg: d.getInt16(a + 18, true),
  };
}

/** Données (après data_len) d'une mesure ancienne. */
export function decoderAncienne(d: DataView): TrameAncienne | null {
  if (d.byteLength < 24) return null;
  const flags = d.getUint32(4, true);
  return {
    sorte: "ANCIENNE", opcode: 4, uuid: d.getUint32(0, true), flags, indicateurs: indicateursAnciens(flags),
    positionUm: d.getInt32(8, true), zeroDeltaUm: d.getInt32(12, true), decalageActifUm: d.getInt32(16, true),
    groupe: d.getUint16(20, true), numero: d.getUint16(22, true),
  };
}

/** Données (après data_len) d'un item 13 à 24. Type inconnu, incohérent avec l'opcode ou trop court → null. */
export function decoderItem(opcode: number, d: DataView): ItemReekon | null {
  if (d.byteLength < 1) return null;
  const type = d.getUint8(0);
  if (type !== opcode - 12) return null;
  const taille = TAILLE_ITEM[type];
  if (!taille || d.byteLength < taille) return null;
  const e: EnteteItem = { opcode, type, uuid: d.getUint32(1, true), groupe: d.getUint8(5), numero: d.getUint16(6, true) };
  switch (type) {
    case 1:
    case 2: {
      const flags = d.getUint16(16, true);
      return { ...e, sorte: type === 1 ? "RUBAN" : "LASER", positionUm: d.getInt32(8, true), relZeroUm: d.getInt32(12, true), flags, indicateurs: indicateursMesure(flags), decalageUm: d.getInt32(18, true) };
    }
    case 3:
    case 6: {
      const flags = d.getUint16(22, true);
      return { ...e, sorte: "NIVEAU", angleUdeg: d.getInt32(8, true), relZeroUdeg: d.getInt32(12, true), flags, indicateurs: indicateursNiveau(flags) };
    }
    case 4:
    case 5: {
      const flags = d.getUint16(type === 4 ? 30 : 38, true);
      return {
        ...e, sorte: type === 4 ? "NIVEAU_2_AXES" : "APLOMB", rouleUdeg: d.getInt32(8, true), rouleRelZeroUdeg: d.getInt32(12, true),
        tangageUdeg: d.getInt32(16, true), tangageRelZeroMdeg: d.getInt32(20, true), flags, indicateurs: indicateursNiveau(flags),
      };
    }
    case 7:
      return { ...e, sorte: "VOLUME", resultat: d.getFloat32(8, true), x: cote(d, 12), y: cote(d, 32), z: cote(d, 52) };
    case 8:
      return { ...e, sorte: "AIRE", resultat: d.getFloat32(8, true), x: cote(d, 12), y: cote(d, 32), z: null };
    case 9:
      return { ...e, sorte: "POINT_A_POINT", resultat: d.getFloat32(8, true), x: cote(d, 12), y: cote(d, 32), z: null };
    case 10:
    case 11: {
      const flags = d.getUint16(40, true);
      return {
        ...e, sorte: type === 10 ? "INDIRECT_LONGUEUR" : "INDIRECT_HAUTEUR", resultatUm: d.getInt32(8, true), distanceUm: d.getInt32(12, true),
        decalageUm: d.getInt32(20, true), tangageUdeg: d.getInt32(24, true), flags, indicateurs: indicateursMesure(flags),
      };
    }
    case 12:
      return { ...e, sorte: "GABARIT", positionUm: d.getInt32(8, true), angleUdeg: d.getInt32(12, true) };
    default:
      return null;
  }
}

/** Entête d'un message Comm, ou null s'il est trop court ou tronqué. */
export function lireEntete(v: Octets): { opcode: number; data: DataView } | null {
  const o = versOctets(v);
  if (o.length < 8) return null;
  const d = vue(o);
  const opcode = d.getUint32(0, true);
  const longueur = d.getUint32(4, true);
  if (o.length < 8 + longueur) return null;
  return { opcode, data: new DataView(o.buffer, o.byteOffset + 8, longueur) };
}

/** Une notification de Comm → trame décodée, ou null (opcode inconnu, message trop court : on l'ignore). */
export function decoderNotification(v: Octets): TrameReekon | null {
  const m = lireEntete(v);
  if (!m) return null;
  if (m.opcode === OPCODE.MESURE_ANCIENNE) return decoderAncienne(m.data);
  if (m.opcode >= OPCODE.ITEM_PREMIER && m.opcode <= OPCODE.ITEM_DERNIER) return decoderItem(m.opcode, m.data);
  return null;
}

// ── Autres lectures ─────────────────────────────────────────────────────────────────────────────

/** Lecture de la lame en direct : int32 µm, ou null (vide = pas de lecture valide). */
export function decoderLectureDirect(v: Octets): number | null {
  const o = versOctets(v);
  return o.length < 4 ? null : vue(o).getInt32(0, true);
}

/** Version du protocole : uint32 (1 ou 3), ou null. */
export function decoderVersionProtocole(v: Octets): number | null {
  const o = versOctets(v);
  return o.length < 4 ? null : vue(o).getUint32(0, true);
}

/** Niveau de pile en pour cent, ou null. */
export function decoderPile(v: Octets): number | null {
  const o = versOctets(v);
  return o.length < 1 ? null : Math.min(100, o[0]);
}

export interface DonneesFabricant {
  typeAppareil: number;
  /** device_id en 16 chiffres hexadécimaux minuscules, octet le plus fort d'abord. */
  identifiant: string;
}

/**
 * Données de fabricant de la réponse de balayage (figure 1). Accepte les deux formes : sans l'identifiant de
 * fabricant (Web Bluetooth : `manufacturerData.get(0x0DF4)` donne 9 octets) ou avec (11 octets, F4 0D en tête).
 */
export function decoderDonneesFabricant(v: Octets): DonneesFabricant | null {
  let o = versOctets(v);
  if (o.length >= 11 && o[0] === 0xf4 && o[1] === 0x0d) o = o.subarray(2);
  if (o.length < 9) return null;
  const id = Array.from(o.subarray(1, 9)).reverse().map((b) => b.toString(16).padStart(2, "0")).join("");
  return { typeAppareil: o[0], identifiant: id };
}

/** Données de service de la pile (0x180F) dans la réponse de balayage : le pourcentage. */
export const decoderPileAnnonce = decoderPile;

/** Outil en mode clavier : son nom finit par « [HID] ». Il n'envoie alors rien aux applications. */
export function estModeClavier(nom: string | null | undefined): boolean {
  return !!nom && /\[HID\]\s*$/i.test(nom.replace(/\0/g, "").trim());
}

/** device_id valide (16 chiffres hexadécimaux) ? */
export const estIdentifiantOutil = (s: string | null | undefined): s is string => !!s && /^[0-9a-f]{16}$/.test(s.trim().toLowerCase());

// ── Conversions (figure 20) ─────────────────────────────────────────────────────────────────────

/** µm → mm entier, arrondi au plus proche (moitiés éloignées de zéro, symétrique pour les négatifs). */
export function umVersMm(um: number): number {
  const r = Math.round(Math.abs(um) / 1000);
  return um < 0 && r !== 0 ? -r : r;
}
export const umVersPouces = (um: number) => um / 25_400;
export const umVersPieds = (um: number) => um / 304_800;
export const udegVersDeg = (v: number) => v / 1_000_000;
export const mdegVersDeg = (v: number) => v / 1_000;
export const cdegVersDeg = (v: number) => v / 100;
export const um2VersM2 = (v: number) => v / 1e12;
export const um2VersPi2 = (v: number) => v / 9.290304e10;
export const um3VersM3 = (v: number) => v / 1e18;
export const um3VersPi3 = (v: number) => v / 2.8316846592e16;

const RAD = Math.PI / 180;

export interface Pente {
  /** 100 × tan(angle). */
  pourcent: number;
  /** 1000 × tan(angle). */
  mmParM: number;
  /** 12 × tan(angle) : pouces par pied. */
  poParPi: number;
}
const penteK = (t: number): Pente => ({ pourcent: 100 * t, mmParM: 1000 * t, poParPi: 12 * t });

/** Pente d'un angle (degrés). */
export const penteDepuisAngle = (deg: number): Pente => penteK(Math.tan(deg * RAD));

/** TARGET : pente montrée par l'outil = k × (tan(cible + valeur) − tan(cible)) (page 13). */
export const penteCible = (cibleDeg: number, valeurDeg: number): Pente => penteK(Math.tan((cibleDeg + valeurDeg) * RAD) - Math.tan(cibleDeg * RAD));

/** Valeur (degrés) d'un niveau 1 axe à utiliser dans le calcul de pente : −angle quand TARGET + UNDER (page 13). */
export function valeurNiveau1Axe(item: Pick<ItemNiveau, "angleUdeg" | "indicateurs">): number {
  const v = udegVersDeg(item.angleUdeg);
  return item.indicateurs.cible && item.indicateurs.sous ? -v : v;
}

/** Pente d'un niveau 1 axe telle que l'outil la montre : SANS signe. */
export function penteNiveau1Axe(item: Pick<ItemNiveau, "angleUdeg" | "relZeroUdeg" | "indicateurs">): Pente {
  const p = item.indicateurs.cible ? penteCible(udegVersDeg(item.relZeroUdeg), valeurNiveau1Axe(item)) : penteDepuisAngle(udegVersDeg(item.angleUdeg));
  return { pourcent: Math.abs(p.pourcent), mmParM: Math.abs(p.mmParM), poParPi: Math.abs(p.poParPi) };
}

/** Écart (mm) sur une longueur donnée (mm) pour un angle (degrés) : hors d'aplomb d'un mur, hors niveau d'un plancher. */
export const ecartSurLongueurMm = (deg: number, longueurMm: number) => Math.round(Math.abs(Math.tan(deg * RAD) * longueurMm));

/** Numéro dans le groupe → lettre : 0 = A, 25 = Z, 26 = AA, 27 = AB… */
export function lettreMesure(n: number): string {
  let k = Math.max(0, Math.floor(n)) + 1;
  let s = "";
  while (k > 0) {
    const r = (k - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    k = Math.floor((k - 1) / 26);
  }
  return s;
}

/** Groupe : 0 = groupe par défaut, n = « Groupe n+1 » (figure 6, figure 10). */
export const libelleGroupe = (g: number) => (g === 0 ? "Défaut" : `Groupe ${g + 1}`);

// ── Mesure normalisée pour le CRM ───────────────────────────────────────────────────────────────

export type GenreMesure =
  | "LONGUEUR" | "NIVEAU" | "NIVEAU_2_AXES" | "APLOMB" | "AIRE" | "VOLUME" | "POINT_A_POINT"
  | "INDIRECT_LONGUEUR" | "INDIRECT_HAUTEUR" | "GABARIT";
export type SourceMesure = "RUBAN" | "LASER";
export type ReferenceMesure = "AVANT" | "ARRIERE" | "LASER_MARQUAGE" | "AIMANT";

interface BaseMesure {
  /** Numéro de la mesure sur l'outil (avec l'identifiant de l'outil : clé unique). */
  uuid: number;
  groupe: number;
  lettre: string;
  /** LASER = mesurée au laser (LDM). Les niveaux et le gabarit sont « RUBAN » (l'outil lui-même, pas le laser). */
  source: SourceMesure;
  reference: ReferenceMesure;
  /** Opcode reçu : 4 = mesure ancienne, 13 à 24 = item. */
  opcode: number;
  /** Mode relatif (valeur mesurée depuis un zéro posé). */
  relatif: boolean;
  /** Mode centre (la valeur est la moitié de la distance). */
  centre: boolean;
  /** Valeur principale en µm (longueurs). */
  um?: number;
  /** Valeur principale en mm entiers (longueurs). */
  mm?: number;
  /** Angle principal en degrés. */
  angleDeg?: number;
  /** Trame reçue, en hexadécimal. */
  brutHex: string;
}

export interface MesureLongueur extends BaseMesure {
  genre: "LONGUEUR";
  um: number;
  mm: number;
  /** Décalage de la référence déjà inclus (corps de l'outil quand on mesure de l'arrière). */
  decalageUm: number;
  /** Zéro relatif (si `relatif`). */
  zeroRelatifUm: number;
}
export interface MesureNiveau extends BaseMesure {
  genre: "NIVEAU";
  /** Sans signe, comme à l'écran. Avec `cible` : écart avec la pose cible. */
  angleDeg: number;
  cible: boolean;
  sous: boolean;
  /** Pose cible (degrés), si `cible`. */
  cibleDeg: number | null;
  laserMarquage: boolean;
  pente: Pente;
}
export interface MesureNiveau2Axes extends BaseMesure {
  genre: "NIVEAU_2_AXES" | "APLOMB";
  /** = roulis (axe principal). */
  angleDeg: number;
  rouleDeg: number;
  tangageDeg: number;
  cible: boolean;
  cibleRouleDeg: number | null;
  cibleTangageDeg: number | null;
  laserMarquage: boolean;
}
export interface CoteMesure {
  um: number;
  mm: number;
  source: SourceMesure;
  reference: ReferenceMesure;
  /** Orientation (degrés), seulement quand l'outil l'a notée (point à point avec IMU). */
  rouleDeg: number | null;
  tangageDeg: number | null;
  capDeg: number | null;
}
export interface MesureAire extends BaseMesure {
  genre: "AIRE";
  m2: number;
  pi2: number;
  cotes: CoteMesure[];
}
export interface MesureVolume extends BaseMesure {
  genre: "VOLUME";
  m3: number;
  pi3: number;
  cotes: CoteMesure[];
}
export interface MesurePointAPoint extends BaseMesure {
  genre: "POINT_A_POINT";
  um: number;
  mm: number;
  a: CoteMesure;
  b: CoteMesure;
  /** Écart de cap entre A et B (degrés, −180 à 180), si les deux points ont l'IMU. Seule la différence a un sens. */
  ecartCapDeg: number | null;
}
export interface MesureIndirecte extends BaseMesure {
  genre: "INDIRECT_LONGUEUR" | "INDIRECT_HAUTEUR";
  um: number;
  mm: number;
  /** Distance mesurée en pente. */
  distanceUm: number;
  /** Inclinaison du tir. */
  angleDeg: number;
}
export interface MesureGabarit extends BaseMesure {
  genre: "GABARIT";
  um: number;
  mm: number;
  /** Angle du gabarit, signé. */
  angleDeg: number;
}

export type MesureReekon = MesureLongueur | MesureNiveau | MesureNiveau2Axes | MesureAire | MesureVolume | MesurePointAPoint | MesureIndirecte | MesureGabarit;

const referenceMesure = (i: IndicateursMesure): ReferenceMesure =>
  i.laserMarquage ? "LASER_MARQUAGE" : i.aimant ? "AIMANT" : i.arriere ? "ARRIERE" : "AVANT";

function coteMesure(c: CoteItem): CoteMesure {
  return {
    um: c.positionUm, mm: umVersMm(c.positionUm), source: c.indicateurs.laser ? "LASER" : "RUBAN", reference: referenceMesure(c.indicateurs),
    rouleDeg: c.indicateurs.imu ? cdegVersDeg(c.rouleCdeg) : null,
    tangageDeg: c.indicateurs.imu ? cdegVersDeg(c.tangageCdeg) : null,
    capDeg: c.indicateurs.imu ? cdegVersDeg(c.capCdeg) : null,
  };
}

/** Trame décodée → mesure normalisée pour le CRM. `brut` = les octets reçus (gardés en hexadécimal). */
export function normaliser(t: TrameReekon, brut: Octets): MesureReekon {
  const brutHex = versHex(brut);
  const base = { uuid: t.uuid, groupe: t.groupe, lettre: lettreMesure(t.numero), opcode: t.opcode, brutHex };
  switch (t.sorte) {
    case "ANCIENNE": {
      const i = t.indicateurs;
      return {
        ...base, genre: "LONGUEUR", source: "RUBAN", reference: i.laserMarquage ? "LASER_MARQUAGE" : i.arriere ? "ARRIERE" : "AVANT",
        relatif: i.relatif, centre: i.centre, um: t.positionUm, mm: umVersMm(t.positionUm), decalageUm: t.decalageActifUm, zeroRelatifUm: t.zeroDeltaUm,
      };
    }
    case "RUBAN":
    case "LASER": {
      const i = t.indicateurs;
      return {
        ...base, genre: "LONGUEUR", source: t.sorte === "LASER" || i.laser ? "LASER" : "RUBAN", reference: referenceMesure(i),
        relatif: i.relatif, centre: i.centre, um: t.positionUm, mm: umVersMm(t.positionUm), decalageUm: t.decalageUm, zeroRelatifUm: t.relZeroUm,
      };
    }
    case "NIVEAU": {
      const i = t.indicateurs;
      return {
        ...base, genre: "NIVEAU", source: "RUBAN", reference: i.laserMarquage ? "LASER_MARQUAGE" : "AVANT", relatif: false, centre: false,
        angleDeg: udegVersDeg(t.angleUdeg), cible: i.cible, sous: i.sous, cibleDeg: i.cible ? udegVersDeg(t.relZeroUdeg) : null,
        laserMarquage: i.laserMarquage, pente: penteNiveau1Axe(t),
      };
    }
    case "NIVEAU_2_AXES":
    case "APLOMB": {
      const i = t.indicateurs;
      const roule = udegVersDeg(t.rouleUdeg);
      return {
        ...base, genre: t.sorte, source: "RUBAN", reference: i.laserMarquage ? "LASER_MARQUAGE" : "AVANT", relatif: false, centre: false,
        angleDeg: roule, rouleDeg: roule, tangageDeg: udegVersDeg(t.tangageUdeg), cible: i.cible,
        cibleRouleDeg: i.cible ? udegVersDeg(t.rouleRelZeroUdeg) : null,
        cibleTangageDeg: i.cible ? mdegVersDeg(t.tangageRelZeroMdeg) : null,
        laserMarquage: i.laserMarquage,
      };
    }
    case "AIRE":
    case "VOLUME":
    case "POINT_A_POINT": {
      const cotes = [t.x, t.y, ...(t.z ? [t.z] : [])];
      const laser = cotes.some((c) => c.indicateurs.laser);
      const commun = { ...base, source: (laser ? "LASER" : "RUBAN") as SourceMesure, reference: referenceMesure(t.x.indicateurs), relatif: false, centre: false };
      if (t.sorte === "AIRE") return { ...commun, genre: "AIRE", m2: um2VersM2(t.resultat), pi2: um2VersPi2(t.resultat), cotes: cotes.map(coteMesure) };
      if (t.sorte === "VOLUME") return { ...commun, genre: "VOLUME", m3: um3VersM3(t.resultat), pi3: um3VersPi3(t.resultat), cotes: cotes.map(coteMesure) };
      const a = coteMesure(t.x), b = coteMesure(t.y);
      let ecartCapDeg: number | null = null;
      if (a.capDeg !== null && b.capDeg !== null) {
        ecartCapDeg = ((((b.capDeg - a.capDeg) % 360) + 540) % 360) - 180;
      }
      const um = Math.round(t.resultat);
      return { ...commun, genre: "POINT_A_POINT", um, mm: umVersMm(um), a, b, ecartCapDeg };
    }
    case "INDIRECT_LONGUEUR":
    case "INDIRECT_HAUTEUR": {
      const i = t.indicateurs;
      return {
        ...base, genre: t.sorte, source: i.laser ? "LASER" : "RUBAN", reference: referenceMesure(i), relatif: i.relatif, centre: i.centre,
        um: t.resultatUm, mm: umVersMm(t.resultatUm), distanceUm: t.distanceUm, angleDeg: udegVersDeg(t.tangageUdeg),
      };
    }
    case "GABARIT":
      return {
        ...base, genre: "GABARIT", source: "RUBAN", reference: "AVANT", relatif: false, centre: false,
        um: t.positionUm, mm: umVersMm(t.positionUm), angleDeg: udegVersDeg(t.angleUdeg),
      };
  }
}

/** Notification brute → mesure normalisée, ou null (à ignorer). */
export function lireNotification(v: Octets): MesureReekon | null {
  const o = versOctets(v);
  const t = decoderNotification(o);
  return t ? normaliser(t, o) : null;
}

// ── Dédoublonnage (« Measurement Sync », page 9) ────────────────────────────────────────────────

/** Délai d'attente d'un item après une mesure ancienne de même uuid (l'item suit à un intervalle de connexion). */
export const DELAI_ANCIENNE_MS = 700;

export interface Sortie<X> { mesure: MesureReekon; extra: X }

/**
 * Règles du SDK : un T1M / T1R envoie une mesure ancienne (4) PUIS l'item de même uuid → on garde l'item ;
 * une mesure ancienne seule (T1, vieux T1M) est émise après `delaiMs` ; une même mesure peut arriver plusieurs
 * fois (resynchro, T1 qui renvoie les mesures envoyées en direct) → on l'ignore.
 * Une instance par outil (l'uuid n'est unique qu'avec l'identifiant de l'outil) : `oublier()` en changeant d'outil.
 * `extra` voyage avec la mesure (ex. : reçue en direct ou pendant la synchro).
 */
export class Dedoublonneur<X = undefined> {
  private vus = new Set<number>();
  private ordreVus: number[] = [];
  private attente = new Map<number, { mesure: MesureReekon; extra: X; t: number }>();

  constructor(private readonly delaiMs = DELAI_ANCIENNE_MS, private readonly capacite = 5000, public anciennesImmediates = false) {}

  private marquer(uuid: number) {
    this.vus.add(uuid);
    this.ordreVus.push(uuid);
    if (this.ordreVus.length > this.capacite) this.vus.delete(this.ordreVus.shift() as number);
  }

  /** Une mesure arrive à l'instant `t` (ms) : renvoie ce qui est à émettre TOUT DE SUITE. */
  recevoir(mesure: MesureReekon, t: number, extra: X): Sortie<X>[] {
    const sorties = this.echeance(t);
    if (this.vus.has(mesure.uuid)) return sorties;
    if (mesure.opcode === OPCODE.MESURE_ANCIENNE) {
      if (this.anciennesImmediates) {
        this.marquer(mesure.uuid);
        return [...sorties, { mesure, extra }];
      }
      if (!this.attente.has(mesure.uuid)) this.attente.set(mesure.uuid, { mesure, extra, t });
      return sorties;
    }
    const enAttente = this.attente.get(mesure.uuid);
    this.attente.delete(mesure.uuid);
    this.marquer(mesure.uuid);
    // L'item garde le moment de la mesure ancienne qui l'annonçait (même enregistrement sur l'outil).
    return [...sorties, { mesure, extra: enAttente ? enAttente.extra : extra }];
  }

  /** Émet les mesures anciennes restées seules plus de `delaiMs`. À appeler sur une minuterie. */
  echeance(t: number): Sortie<X>[] {
    const sorties: Sortie<X>[] = [];
    for (const [uuid, a] of this.attente) {
      if (t - a.t >= this.delaiMs) {
        this.attente.delete(uuid);
        this.marquer(uuid);
        sorties.push({ mesure: a.mesure, extra: a.extra });
      }
    }
    return sorties;
  }

  /** Instant (ms) où appeler `echeance`, ou null si rien n'attend. */
  prochaineEcheance(): number | null {
    let min: number | null = null;
    for (const a of this.attente.values()) min = min === null ? a.t + this.delaiMs : Math.min(min, a.t + this.delaiMs);
    return min;
  }

  /** Vide tout l'état (changement d'outil). */
  oublier() { this.vus.clear(); this.ordreVus = []; this.attente.clear(); }
}

// ── Affichage ───────────────────────────────────────────────────────────────────────────────────

export const LIBELLES_GENRE: Record<GenreMesure, string> = {
  LONGUEUR: "Longueur", NIVEAU: "Niveau", NIVEAU_2_AXES: "Niveau 2 axes", APLOMB: "Aplomb (poteau)", AIRE: "Aire",
  VOLUME: "Volume", POINT_A_POINT: "Point à point", INDIRECT_LONGUEUR: "Longueur indirecte", INDIRECT_HAUTEUR: "Hauteur indirecte", GABARIT: "Gabarit",
};
export const LIBELLES_REFERENCE: Record<ReferenceMesure, string> = {
  AVANT: "avant du boîtier", ARRIERE: "arrière du boîtier", LASER_MARQUAGE: "laser de marquage", AIMANT: "aimant",
};

/** Degrés en texte français (« 1,25° »). */
export const texteDegres = (deg: number, decimales = 2) =>
  `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: decimales, minimumFractionDigits: 0 }).format(deg)}°`;
