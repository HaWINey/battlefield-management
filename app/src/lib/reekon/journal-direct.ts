/**
 * Mesure du Bluetooth direct → champs du journal `MesurePrise` (colonnes ajoutées par le lot J, voir
 * (notes internes)). Module PUR : `entreeDirecte` côté navigateur,
 * `validerDirect` côté serveur (dans `journaliserMesures`) pour ne rien croire de ce qui arrive.
 */

import type { GenreMesure, MesureReekon, ReferenceMesure, SourceMesure } from "./protocole";

export const GENRES_MESURE: readonly GenreMesure[] = [
  "LONGUEUR", "NIVEAU", "NIVEAU_2_AXES", "APLOMB", "AIRE", "VOLUME", "POINT_A_POINT", "INDIRECT_LONGUEUR", "INDIRECT_HAUTEUR", "GABARIT",
];
export const REFERENCES_MESURE: readonly ReferenceMesure[] = ["AVANT", "ARRIERE", "LASER_MARQUAGE", "AIMANT"];
export const TRANSPORTS = ["CLAVIER", "DIRECT"] as const;
export type Transport = (typeof TRANSPORTS)[number];

/** Champs « direct » d'une prise du journal. */
export interface DirectJournal {
  transport: "DIRECT";
  genre: GenreMesure;
  /** Valeur principale en µm (signée) ; null pour un niveau, une aire, un volume. */
  um: number | null;
  /** Angle principal en degrés, ou null. */
  angleDeg: number | null;
  reference: ReferenceMesure;
  source: SourceMesure;
  /** device_id (16 hex) ou identifiant du navigateur. */
  outilId: string;
  /** uuid de la mesure sur l'outil (uint32), en texte décimal (dépasse un Int de la base). */
  mesureUuid: string;
  groupe: number;
  lettre: string;
  /** Faux = venue de la mémoire de l'outil. */
  enDirect: boolean;
  /** Trame reçue, hexadécimal. */
  trame: string;
  /** La mesure décodée complète (sans la trame), pour relecture. */
  detail: Record<string, unknown>;
}

const LIMITE_TRAME = 400;
const LIMITE_DETAIL = 4000;

/** Navigateur : mesure reçue → champs du journal. `mm` du journal : seulement une longueur positive (sinon null). */
export function entreeDirecte(m: MesureReekon, outilId: string, enDirect: boolean): { mm: number | null; direct: DirectJournal } {
  const { brutHex, ...reste } = m;
  const longueur = m.genre === "LONGUEUR" || m.genre === "POINT_A_POINT" || m.genre === "INDIRECT_LONGUEUR" || m.genre === "INDIRECT_HAUTEUR" || m.genre === "GABARIT";
  const mm = longueur && typeof m.mm === "number" && m.mm > 0 && m.mm <= 100_000 ? m.mm : null;
  return {
    mm,
    direct: {
      transport: "DIRECT",
      genre: m.genre,
      um: typeof m.um === "number" ? m.um : null,
      angleDeg: typeof m.angleDeg === "number" ? m.angleDeg : null,
      reference: m.reference,
      source: m.source,
      outilId,
      mesureUuid: String(m.uuid >>> 0),
      groupe: m.groupe,
      lettre: m.lettre,
      enDirect,
      trame: brutHex.slice(0, LIMITE_TRAME),
      detail: reste as unknown as Record<string, unknown>,
    },
  };
}

const entier = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Serveur : contrôle strict d'un objet `direct` venu du navigateur. null = refusé. */
export function validerDirect(x: unknown): DirectJournal | null {
  if (!x || typeof x !== "object") return null;
  const d = x as Record<string, unknown>;
  if (d.transport !== "DIRECT") return null;
  if (!GENRES_MESURE.includes(d.genre as GenreMesure)) return null;
  if (!REFERENCES_MESURE.includes(d.reference as ReferenceMesure)) return null;
  if (d.source !== "RUBAN" && d.source !== "LASER") return null;
  if (d.um !== null && !entier(d.um, -2_147_483_648, 2_147_483_647)) return null;
  if (d.angleDeg !== null && (typeof d.angleDeg !== "number" || !Number.isFinite(d.angleDeg) || Math.abs(d.angleDeg) > 360)) return null;
  if (typeof d.outilId !== "string" || !/^[\w+/=:.-]{1,80}$/.test(d.outilId)) return null;
  if (typeof d.mesureUuid !== "string" || !/^\d{1,10}$/.test(d.mesureUuid) || Number(d.mesureUuid) > 0xffffffff) return null;
  if (!entier(d.groupe, 0, 65_535)) return null;
  if (typeof d.lettre !== "string" || !/^[A-Z]{1,4}$/.test(d.lettre)) return null;
  if (typeof d.enDirect !== "boolean") return null;
  if (typeof d.trame !== "string" || !/^[0-9a-f]*$/.test(d.trame) || d.trame.length > LIMITE_TRAME) return null;
  if (!d.detail || typeof d.detail !== "object" || Array.isArray(d.detail)) return null;
  let detail: Record<string, unknown>;
  try {
    const json = JSON.stringify(d.detail);
    if (json.length > LIMITE_DETAIL) return null;
    detail = JSON.parse(json) as Record<string, unknown>;
  } catch { return null; }
  return {
    transport: "DIRECT", genre: d.genre as GenreMesure, um: d.um as number | null, angleDeg: d.angleDeg as number | null,
    reference: d.reference as ReferenceMesure, source: d.source, outilId: d.outilId, mesureUuid: d.mesureUuid, groupe: d.groupe,
    lettre: d.lettre, enDirect: d.enDirect, trame: d.trame, detail,
  };
}
