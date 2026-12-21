/**
 * Types minimaux du Bluetooth web (https://webbluetoothcg.github.io/web-bluetooth/) dont le lot REEKON a besoin.
 * Le projet n'a pas `@types/web-bluetooth`. Pour ne JAMAIS entrer en conflit avec les types DOM (ni avec ce paquet
 * s'il est ajouté un jour), rien n'est déclaré globalement : ce sont des types de MODULE, préfixés « Bt », et
 * `navigator.bluetooth` se lit par `bluetoothDuNavigateur()` (connexion.ts).
 */

export type BtUuid = string | number;
/** Octets à écrire (sans dépendre de la forme générique de BufferSource selon la version de TypeScript). */
export type BtOctets = ArrayBuffer | ArrayBufferView;

export interface BtFiltreFabricant {
  companyIdentifier: number;
  dataPrefix?: BtOctets;
  mask?: BtOctets;
}

export interface BtFiltre {
  services?: BtUuid[];
  name?: string;
  namePrefix?: string;
  manufacturerData?: BtFiltreFabricant[];
}

export interface BtOptionsRecherche {
  filters?: BtFiltre[];
  acceptAllDevices?: boolean;
  optionalServices?: BtUuid[];
  optionalManufacturerData?: number[];
}

export interface BtCaracteristique extends EventTarget {
  readonly uuid: string;
  readonly value?: DataView;
  readValue(): Promise<DataView>;
  writeValue?(valeur: BtOctets): Promise<void>;
  writeValueWithResponse?(valeur: BtOctets): Promise<void>;
  writeValueWithoutResponse?(valeur: BtOctets): Promise<void>;
  startNotifications(): Promise<BtCaracteristique>;
  stopNotifications(): Promise<BtCaracteristique>;
}

export interface BtService {
  readonly uuid: string;
  getCharacteristic(c: BtUuid): Promise<BtCaracteristique>;
}

export interface BtServeurGatt {
  readonly connected: boolean;
  connect(): Promise<BtServeurGatt>;
  disconnect(): void;
  getPrimaryService(s: BtUuid): Promise<BtService>;
}

export interface BtEvenementAnnonce extends Event {
  readonly name?: string;
  readonly rssi?: number;
  /** Clé = identifiant de fabricant ; la valeur n'inclut PAS cet identifiant. */
  readonly manufacturerData: Map<number, DataView>;
  /** Clé = UUID de service complet (« 0000180f-0000-1000-8000-00805f9b34fb »). */
  readonly serviceData: Map<string, DataView>;
}

export interface BtAppareil extends EventTarget {
  readonly id: string;
  readonly name?: string;
  readonly gatt?: BtServeurGatt;
  readonly watchingAdvertisements?: boolean;
  watchAdvertisements?(options?: { signal?: AbortSignal }): Promise<void>;
  forget?(): Promise<void>;
}

export interface BtBluetooth extends EventTarget {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: BtOptionsRecherche): Promise<BtAppareil>;
  /** Appareils déjà autorisés pour ce site (Chrome, selon la version et les réglages). */
  getDevices?(): Promise<BtAppareil[]>;
}
