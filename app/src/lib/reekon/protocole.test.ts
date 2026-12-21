import { describe, expect, it } from "vitest";
import {
  Dedoublonneur, OPCODE, decoderDonneesFabricant, decoderLectureDirect, decoderNom, decoderNotification, decoderPile,
  decoderVersionProtocole, depuisHex, encoderMessage, encoderNom, estModeClavier, hexLisible, lettreMesure, lireNotification,
  messageDemanderNonRecues, messageDemanderTout, messageLaser, normaliser, penteCible, penteDepuisAngle, penteNiveau1Axe,
  udegVersDeg, um2VersM2, um3VersM3, umVersMm, umVersPieds, umVersPouces, valeurNiveau1Axe, versHex, libelleGroupe,
  type MesureReekon,
} from "./protocole";

// ── Fabrique de trames, octet par octet, d'après les figures du SDK ──────────────────────────────
class Octets {
  o: number[] = [];
  u8(v: number) { this.o.push(v & 0xff); return this; }
  u16(v: number) { return this.u8(v).u8(v >> 8); }
  i16(v: number) { return this.u16(v & 0xffff); }
  u32(v: number) { return this.u8(v).u8(v >>> 8).u8(v >>> 16).u8(v >>> 24); }
  i32(v: number) { return this.u32(v >>> 0); }
  f32(v: number) { const b = new Uint8Array(new Float32Array([v]).buffer); b.forEach((x) => this.u8(x)); return this; }
  zero(n: number) { for (let i = 0; i < n; i++) this.u8(0); return this; }
  /** Complète par des zéros jusqu'à `n` octets (octets non listés par une figure = 0). */
  jusqua(n: number) { return this.zero(Math.max(0, n - this.o.length)); }
}
/** Message Comm (figure 4) : opcode, data_len, data. */
const message = (opcode: number, data: number[]) => Uint8Array.from(new Octets().u32(opcode).u32(data.length).o.concat(data));
/** Entête d'item (figure 10). */
const entete = (type: number, uuid: number, groupe: number, numero: number) => new Octets().u8(type).u32(uuid).u8(groupe).u16(numero);
/** Côté ou point (figure 15), 20 octets. */
const cote = (b: Octets, c: { um: number; flags: number; dec?: number; r?: number; p?: number; y?: number }) =>
  b.i32(c.um).zero(4).u16(c.flags).i32(c.dec ?? 0).i16(c.r ?? 0).i16(c.p ?? 0).i16(c.y ?? 0);

describe("encodage des messages Comm", () => {
  it("demander les mesures non reçues : opcode 5, sans données", () => {
    expect(versHex(messageDemanderNonRecues())).toBe("0500000000000000");
    expect(versHex(messageDemanderTout())).toBe("0700000000000000");
    expect(versHex(encoderMessage(OPCODE.NOP))).toBe("0000000000000000");
  });
  it("laser : opcode 11, un octet (0 éteint, 1 allumé, 2 bascule)", () => {
    expect(versHex(messageLaser("allume"))).toBe("0b0000000100000001");
    expect(versHex(messageLaser("eteint"))).toBe("0b0000000100000000");
    expect(versHex(messageLaser("bascule"))).toBe("0b0000000100000002");
  });
  it("REFUSE les opcodes interdits 1, 2 et 12 (le 1 efface la mémoire de l'outil)", () => {
    for (const op of [1, 2, 12]) {
      expect(() => encoderMessage(op)).toThrow(/refusé/);
      expect(() => encoderMessage(op, [0])).toThrow(/refusé/);
    }
  });
  it("refuse aussi tout opcode qu'une application n'envoie pas (3, 4, 6, 9, 13, 24, 99, -1, 1.5)", () => {
    for (const op of [3, 4, 6, 8, 9, 10, 13, 24, 99, -1, 1.5, 2 ** 32 + 1]) expect(() => encoderMessage(op)).toThrow();
  });
  it("refuse des données mal formées", () => {
    expect(() => encoderMessage(OPCODE.LASER, [])).toThrow();
    expect(() => encoderMessage(OPCODE.LASER, [3])).toThrow();
    expect(() => encoderMessage(OPCODE.LASER, [1, 1])).toThrow();
    expect(() => encoderMessage(OPCODE.DEMANDER_NON_RECUES, [1])).toThrow();
  });
  it("nom de l'outil : 1 à 16 octets UTF-8", () => {
    expect(encoderNom("Ruban Exemple")).toEqual(new TextEncoder().encode("Ruban Exemple"));
    expect(encoderNom("  ")).toBeNull();
    expect(encoderNom("1234567890123456")?.length).toBe(16);
    expect(encoderNom("12345678901234567")).toBeNull();
    expect(encoderNom("éééééééé")?.length).toBe(16); // 2 octets chacun
    expect(encoderNom("ééééééééé")).toBeNull();
    expect(decoderNom(Uint8Array.from([0x52, 0x45, 0x45, 0x4b, 0x4f, 0x4e, 0x20, 0x54, 0x31, 0x52, 0, 0, 0, 0, 0, 0]))).toBe("REEKON T1R");
  });
});

describe("mesure ancienne (opcode 4, figures 6-7)", () => {
  it("trame littérale d'un T1 : 10 pi depuis l'arrière, groupe 2, lettre C", () => {
    // 04000000 18000000 | uuid 0xdeadbeef | flags 0x05 (SYNC + MEASURE BACK) | 3 048 000 µm | 0 | 152 400 µm | groupe 1 | n° 2
    const hex = "04000000" + "18000000" + "efbeadde" + "05000000" + "40822e00" + "00000000" + "50530200" + "0100" + "0200";
    const t = decoderNotification(depuisHex(hex));
    expect(t).toEqual({
      sorte: "ANCIENNE", opcode: 4, uuid: 0xdeadbeef, flags: 5,
      indicateurs: { synchro: true, relatif: false, arriere: true, centre: false, laserMarquage: false },
      positionUm: 3_048_000, zeroDeltaUm: 0, decalageActifUm: 152_400, groupe: 1, numero: 2,
    });
    const m = lireNotification(depuisHex(hex));
    expect(m).toMatchObject({ genre: "LONGUEUR", uuid: 0xdeadbeef, groupe: 1, lettre: "C", source: "RUBAN", reference: "ARRIERE", um: 3_048_000, mm: 3048, opcode: 4, brutHex: hex });
  });
  it("valeurs négatives (mode relatif) et laser de marquage", () => {
    const data = new Octets().u32(7).u32(0x0002 | 0x0008 | 0x0080).i32(-1500).i32(-2_000_000).i32(-1).u16(65535).u16(25).o;
    const m = lireNotification(message(4, data));
    expect(m).toMatchObject({ um: -1500, mm: -2, relatif: true, centre: true, reference: "LASER_MARQUAGE", groupe: 65535, lettre: "Z" });
    expect(m && m.genre === "LONGUEUR" && m.zeroRelatifUm).toBe(-2_000_000);
  });
  it("trop courte → null", () => {
    expect(decoderNotification(message(4, new Array(23).fill(0)))).toBeNull();
  });
});

describe("items (opcodes 13 à 24, figures 9 à 19)", () => {
  it("ruban (13), trame littérale d'un T1M (34 octets)", () => {
    // 0d000000 22000000 | type 01 | uuid 78563412 | groupe 02 | n° 1b00 (AB) | 40822e00 | 00000000 | flags 0400 | 50530200 | 12 zéros
    const hex = "0d000000" + "22000000" + "01" + "78563412" + "02" + "1b00" + "40822e00" + "00000000" + "0400" + "50530200" + "00".repeat(12);
    expect(depuisHex(hex).length).toBe(8 + 34);
    const t = decoderNotification(depuisHex(hex));
    expect(t).toMatchObject({ sorte: "RUBAN", opcode: 13, type: 1, uuid: 0x12345678, groupe: 2, numero: 27, positionUm: 3_048_000, relZeroUm: 0, flags: 4, decalageUm: 152_400 });
    expect(t && t.sorte === "RUBAN" && t.indicateurs).toEqual({ relatif: false, centre: false, arriere: true, laserMarquage: false, aimant: false, laser: false, imu: false });
    expect(lireNotification(depuisHex(hex))).toMatchObject({ genre: "LONGUEUR", lettre: "AB", source: "RUBAN", reference: "ARRIERE", mm: 3048 });
  });
  it("laser (14), item T1R de 74 octets, indicateur LDM, relatif négatif", () => {
    const d = entete(2, 0xffffffff, 0, 0).i32(-12_345).i32(-500_000).u16(0x0040 | 0x0001).i32(0).jusqua(74).o;
    const m = lireNotification(message(14, d));
    expect(m).toMatchObject({ genre: "LONGUEUR", uuid: 0xffffffff, source: "LASER", reference: "AVANT", um: -12_345, mm: -12, relatif: true, lettre: "A" });
  });
  it("ruban : référence aimant (stick-out) et laser de marquage", () => {
    const aimant = lireNotification(message(13, entete(1, 1, 0, 0).i32(1000).i32(0).u16(0x0010).i32(0).jusqua(74).o));
    expect(aimant?.reference).toBe("AIMANT");
    const marq = lireNotification(message(13, entete(1, 2, 0, 0).i32(1000).i32(0).u16(0x0008).i32(0).jusqua(74).o));
    expect(marq?.reference).toBe("LASER_MARQUAGE");
  });
  it("niveau 1 axe (15) : angle sans signe, TARGET + UNDER", () => {
    const d = entete(3, 9, 1, 3).i32(1_500_000).i32(2_000_000).zero(6).u16(0x0001 | 0x0004 | 0x0008).jusqua(74).o;
    expect(d.slice(22, 24)).toEqual([0x0d, 0x00]); // flags à l'offset 22
    const t = decoderNotification(message(15, d));
    expect(t).toMatchObject({ sorte: "NIVEAU", angleUdeg: 1_500_000, relZeroUdeg: 2_000_000, indicateurs: { cible: true, sous: true, laserMarquage: true } });
    const m = lireNotification(message(15, d));
    expect(m).toMatchObject({ genre: "NIVEAU", angleDeg: 1.5, cible: true, sous: true, cibleDeg: 2, reference: "LASER_MARQUAGE", lettre: "D" });
    // Pente avec TARGET + UNDER : k × (tan(2° − 1,5°) − tan(2°)), sans signe.
    const attendu = Math.abs(100 * (Math.tan((0.5 * Math.PI) / 180) - Math.tan((2 * Math.PI) / 180)));
    expect(m && m.genre === "NIVEAU" && m.pente.pourcent).toBeCloseTo(attendu, 9);
  });
  it("niveau 1 axe simple : pente = k × tan(angle)", () => {
    const m = lireNotification(message(15, entete(3, 1, 0, 0).i32(45_000_000).i32(0).jusqua(74).o));
    expect(m && m.genre === "NIVEAU" && m.pente.pourcent).toBeCloseTo(100, 9);
    expect(m && m.genre === "NIVEAU" && m.pente.poParPi).toBeCloseTo(12, 9);
    expect(m && m.genre === "NIVEAU" && m.cibleDeg).toBeNull();
  });
  it("niveau laser (18) se lit comme un niveau 1 axe", () => {
    expect(decoderNotification(message(18, entete(6, 1, 0, 0).i32(10).jusqua(24).o))).toMatchObject({ sorte: "NIVEAU", type: 6, angleUdeg: 10 });
  });
  it("niveau 2 axes (16) : valeurs signées, flags à l'offset 30, tangage cible en mdeg", () => {
    const d = entete(4, 77, 0, 1).i32(-250_000).i32(1_000_000).i32(330_000).i32(-1_500).zero(6).u16(0x0001).jusqua(74).o;
    const m = lireNotification(message(16, d));
    expect(m).toMatchObject({ genre: "NIVEAU_2_AXES", rouleDeg: -0.25, angleDeg: -0.25, tangageDeg: 0.33, cible: true, cibleRouleDeg: 1, cibleTangageDeg: -1.5, lettre: "B" });
  });
  it("niveau de poteau (17) = APLOMB, flags à l'offset 38", () => {
    const d = entete(5, 78, 0, 0).i32(100_000).i32(0).i32(-200_000).i32(0).zero(14).u16(0x0008).jusqua(74).o;
    expect(d.slice(38, 40)).toEqual([0x08, 0x00]);
    const m = lireNotification(message(17, d));
    expect(m).toMatchObject({ genre: "APLOMB", rouleDeg: 0.1, tangageDeg: -0.2, cible: false, cibleRouleDeg: null, laserMarquage: true, reference: "LASER_MARQUAGE" });
  });
  it("aire (20) : float32 µm², deux côtés", () => {
    const b = entete(8, 5, 0, 0).f32(3e12);
    cote(b, { um: 2_000_000, flags: 0x0040 });
    cote(b, { um: 1_500_000, flags: 0 });
    const m = lireNotification(message(20, b.jusqua(74).o));
    expect(m?.genre).toBe("AIRE");
    if (m?.genre !== "AIRE") return;
    expect(m.m2).toBeCloseTo(3, 5);
    expect(m.pi2).toBeCloseTo(32.2917, 3);
    expect(m.source).toBe("LASER");
    expect(m.cotes.map((c) => [c.mm, c.source])).toEqual([[2000, "LASER"], [1500, "RUBAN"]]);
  });
  it("volume (19) : trois côtés, float32 µm³", () => {
    const b = entete(7, 6, 0, 0).f32(6e18);
    cote(b, { um: 1_000_000, flags: 0 });
    cote(b, { um: 2_000_000, flags: 0 });
    cote(b, { um: 3_000_000, flags: 0x0004, dec: 152_400 });
    const m = lireNotification(message(19, b.jusqua(74).o));
    expect(m?.genre).toBe("VOLUME");
    if (m?.genre !== "VOLUME") return;
    expect(m.m3).toBeCloseTo(6, 4);
    expect(m.cotes).toHaveLength(3);
    expect(m.cotes[2]).toMatchObject({ mm: 3000, reference: "ARRIERE", rouleDeg: null });
  });
  it("point à point (21) : IMU, orientation en cdeg signée, écart de cap", () => {
    const b = entete(9, 8, 0, 0).f32(2_500_000);
    cote(b, { um: 4_000_000, flags: 0x0040 | 0x0080, r: -150, p: 1200, y: 17_900 });
    cote(b, { um: 3_000_000, flags: 0x0040 | 0x0080, r: 50, p: -300, y: -17_900 });
    const m = lireNotification(message(21, b.jusqua(74).o));
    expect(m?.genre).toBe("POINT_A_POINT");
    if (m?.genre !== "POINT_A_POINT") return;
    expect(m.mm).toBe(2500);
    expect(m.a).toMatchObject({ mm: 4000, source: "LASER", rouleDeg: -1.5, tangageDeg: 12, capDeg: 179 });
    expect(m.b).toMatchObject({ rouleDeg: 0.5, tangageDeg: -3, capDeg: -179 });
    expect(m.ecartCapDeg).toBeCloseTo(2, 9); // de 179° à −179° = +2°, pas −358°
  });
  it("point à point sans IMU : orientation absente", () => {
    const b = entete(9, 8, 0, 0).f32(1000);
    cote(b, { um: 1, flags: 0x0040 });
    cote(b, { um: 1, flags: 0x0040 });
    const m = lireNotification(message(21, b.jusqua(54).o));
    expect(m && m.genre === "POINT_A_POINT" && m.ecartCapDeg).toBeNull();
    expect(m && m.genre === "POINT_A_POINT" && m.a.capDeg).toBeNull();
  });
  it("indirects (22, 23) : résultat, distance, inclinaison, flags à l'offset 40", () => {
    const d = entete(11, 10, 0, 0).i32(1_250_000).i32(2_500_000).zero(4).i32(0).i32(30_000_000).jusqua(40).u16(0x0040).jusqua(74).o;
    expect(d.slice(40, 42)).toEqual([0x40, 0x00]);
    const m = lireNotification(message(23, d));
    expect(m).toMatchObject({ genre: "INDIRECT_HAUTEUR", um: 1_250_000, mm: 1250, distanceUm: 2_500_000, angleDeg: 30, source: "LASER" });
    const l = lireNotification(message(22, entete(10, 11, 0, 0).i32(-5).i32(10).zero(4).i32(0).i32(-45_000_000).jusqua(44).o));
    expect(l).toMatchObject({ genre: "INDIRECT_LONGUEUR", um: -5, mm: 0, angleDeg: -45, source: "RUBAN" });
  });
  it("gabarit (24) : 18 octets, angle signé", () => {
    const d = entete(12, 12, 3, 0).i32(812_800).i32(-90_000_000).o;
    expect(d.length).toBe(16);
    expect(decoderNotification(message(24, d))).toBeNull(); // 16 < 18 octets requis
    const m = lireNotification(message(24, [...d, 0, 0]));
    expect(m).toMatchObject({ genre: "GABARIT", mm: 813, angleDeg: -90, groupe: 3 });
  });
  it("normaliser garde la trame brute", () => {
    const o = message(13, entete(1, 1, 0, 0).i32(1000).jusqua(34).o);
    const t = decoderNotification(o);
    expect(t && normaliser(t, o).brutHex).toBe(versHex(o));
  });
});

describe("cas limites du décodage", () => {
  it("opcodes inconnus → null sans erreur", () => {
    for (const op of [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 25, 99, 0xffffffff]) expect(decoderNotification(message(op, new Array(74).fill(0)))).toBeNull();
  });
  it("message trop court → null", () => {
    expect(decoderNotification(new Uint8Array(0))).toBeNull();
    expect(decoderNotification(Uint8Array.from([13, 0, 0, 0, 34, 0, 0]))).toBeNull();
  });
  it("data_len plus grand que ce qui est arrivé (MTU trop petite) → null", () => {
    const o = message(13, entete(1, 1, 0, 0).i32(1000).jusqua(34).o);
    expect(decoderNotification(o.subarray(0, 30))).toBeNull();
  });
  it("item trop court pour son type → null", () => {
    expect(decoderNotification(message(13, entete(1, 1, 0, 0).jusqua(33).o))).toBeNull();
    expect(decoderNotification(message(19, entete(7, 1, 0, 0).jusqua(73).o))).toBeNull();
    expect(decoderNotification(message(13, []))).toBeNull();
  });
  it("type d'item qui ne correspond pas à l'opcode → null", () => {
    expect(decoderNotification(message(13, entete(2, 1, 0, 0).jusqua(74).o))).toBeNull();
    expect(decoderNotification(message(13, entete(0, 1, 0, 0).jusqua(74).o))).toBeNull();
  });
  it("octets en trop après data_len : ignorés", () => {
    const o = message(13, entete(1, 1, 0, 0).i32(1000).jusqua(34).o);
    expect(decoderNotification(Uint8Array.from([...o, 0xaa, 0xbb]))).toMatchObject({ positionUm: 1000 });
  });
  it("accepte ArrayBuffer, DataView et tableau", () => {
    const o = message(13, entete(1, 1, 0, 0).i32(1000).jusqua(34).o);
    expect(decoderNotification(o.buffer)).not.toBeNull();
    expect(decoderNotification(new DataView(o.buffer))).not.toBeNull();
    expect(decoderNotification(Array.from(o))).not.toBeNull();
    // DataView décalée dans un plus grand tampon
    const grand = new Uint8Array(o.length + 5); grand.set(o, 5);
    expect(decoderNotification(new DataView(grand.buffer, 5, o.length))).toMatchObject({ positionUm: 1000 });
  });
});

describe("autres lectures", () => {
  it("lame en direct : int32 µm ou null si vide", () => {
    expect(decoderLectureDirect(new Uint8Array(0))).toBeNull();
    expect(decoderLectureDirect(new Octets().i32(-2540).o)).toBe(-2540);
    expect(decoderLectureDirect(new Octets().i32(1_234_567).o)).toBe(1_234_567);
  });
  it("version du protocole, pile", () => {
    expect(decoderVersionProtocole([3, 0, 0, 0])).toBe(3);
    expect(decoderVersionProtocole([1, 0])).toBeNull();
    expect(decoderPile([87])).toBe(87);
    expect(decoderPile([])).toBeNull();
  });
  it("données de fabricant : sans et avec l'identifiant 0x0DF4", () => {
    const sans = [5, 0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01];
    expect(decoderDonneesFabricant(sans)).toEqual({ typeAppareil: 5, identifiant: "0102030405060708" });
    expect(decoderDonneesFabricant([0xf4, 0x0d, ...sans])).toEqual({ typeAppareil: 5, identifiant: "0102030405060708" });
    expect(decoderDonneesFabricant([5, 1, 2])).toBeNull();
    expect(decoderDonneesFabricant([1, 0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0x01])?.identifiant).toBe("0123456789abcdef");
  });
  it("mode clavier : nom finissant par [HID]", () => {
    expect(estModeClavier("REEKON T1R [HID]")).toBe(true);
    expect(estModeClavier("REEKON T1R [HID]\0\0")).toBe(true);
    expect(estModeClavier("REEKON T1R")).toBe(false);
    expect(estModeClavier(undefined)).toBe(false);
  });
  it("hexadécimal lisible", () => {
    expect(hexLisible("0d000000220000000178")).toBe("0d 00 00 00 22 00 00 00\n01 78");
  });
});

describe("conversions (figure 20)", () => {
  it("µm → mm entier arrondi, symétrique", () => {
    expect(umVersMm(1499)).toBe(1);
    expect(umVersMm(1500)).toBe(2);
    expect(umVersMm(-1500)).toBe(-2);
    expect(umVersMm(-1499)).toBe(-1);
    expect(umVersMm(0)).toBe(0);
    expect(umVersPouces(25_400)).toBe(1);
    expect(umVersPieds(304_800)).toBe(1);
  });
  it("angles et surfaces", () => {
    expect(udegVersDeg(-1_234_567)).toBeCloseTo(-1.234567, 9);
    expect(um2VersM2(1e12)).toBe(1);
    expect(um3VersM3(1e18)).toBe(1);
  });
  it("pentes", () => {
    const p = penteDepuisAngle(1);
    expect(p.mmParM).toBeCloseTo(17.455, 3);
    expect(penteCible(0, 1).pourcent).toBeCloseTo(penteDepuisAngle(1).pourcent, 9);
    expect(penteCible(10, 0).pourcent).toBeCloseTo(0, 12);
  });
  it("règle UNDER : −angle seulement avec TARGET", () => {
    const i = { cible: true, sous: true, laserMarquage: false };
    expect(valeurNiveau1Axe({ angleUdeg: 1_000_000, indicateurs: i })).toBe(-1);
    expect(valeurNiveau1Axe({ angleUdeg: 1_000_000, indicateurs: { ...i, cible: false } })).toBe(1);
    expect(penteNiveau1Axe({ angleUdeg: 1_000_000, relZeroUdeg: 3_000_000, indicateurs: { ...i, sous: false } }).pourcent)
      .toBeCloseTo(100 * (Math.tan((4 * Math.PI) / 180) - Math.tan((3 * Math.PI) / 180)), 9);
  });
  it("lettres et groupes", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(lettreMesure)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
    expect(libelleGroupe(0)).toBe("Défaut");
    expect(libelleGroupe(1)).toBe("Groupe 2");
  });
});

describe("dédoublonneur", () => {
  const ancienne = (uuid: number, um = 1000) => lireNotification(message(4, new Octets().u32(uuid).u32(0).i32(um).i32(0).i32(0).u16(0).u16(0).o)) as MesureReekon;
  const item = (uuid: number, um = 1000) => lireNotification(message(13, entete(1, uuid, 0, 0).i32(um).jusqua(34).o)) as MesureReekon;

  it("mesure ancienne suivie de l'item de même uuid : on garde l'item seul", () => {
    const d = new Dedoublonneur<string>(700);
    expect(d.recevoir(ancienne(1), 0, "a")).toEqual([]);
    expect(d.prochaineEcheance()).toBe(700);
    const s = d.recevoir(item(1, 1001), 20, "b");
    expect(s).toHaveLength(1);
    expect(s[0].mesure.opcode).toBe(13);
    expect(s[0].extra).toBe("a"); // garde le contexte de la première réception
    expect(d.echeance(5000)).toEqual([]);
    expect(d.prochaineEcheance()).toBeNull();
  });
  it("mesure ancienne seule (T1) : émise après le délai", () => {
    const d = new Dedoublonneur<null>(700);
    expect(d.recevoir(ancienne(2), 0, null)).toEqual([]);
    expect(d.echeance(699)).toEqual([]);
    const s = d.echeance(700);
    expect(s.map((x) => x.mesure.uuid)).toEqual([2]);
    // L'item qui arrive trop tard est un doublon
    expect(d.recevoir(item(2), 800, null)).toEqual([]);
  });
  it("une ancienne échue sort aussi à la réception suivante", () => {
    const d = new Dedoublonneur<null>(700);
    d.recevoir(ancienne(3), 0, null);
    const s = d.recevoir(item(4), 1000, null);
    expect(s.map((x) => x.mesure.uuid)).toEqual([3, 4]);
  });
  it("répétitions ignorées (resynchro, T1 qui renvoie)", () => {
    const d = new Dedoublonneur<null>(700);
    expect(d.recevoir(item(5), 0, null)).toHaveLength(1);
    expect(d.recevoir(ancienne(5), 10, null)).toEqual([]);
    expect(d.recevoir(item(5), 20, null)).toEqual([]);
    expect(d.echeance(10_000)).toEqual([]);
    d.recevoir(ancienne(6), 0, null);
    d.recevoir(ancienne(6), 100, null);
    expect(d.echeance(10_000)).toHaveLength(1);
  });
  it("T1 (protocole 1) : anciennes immédiates", () => {
    const d = new Dedoublonneur<null>(700, 5000, true);
    expect(d.recevoir(ancienne(7), 0, null)).toHaveLength(1);
    expect(d.recevoir(ancienne(7), 1, null)).toEqual([]);
  });
  it("capacité bornée : les plus vieux uuid sont oubliés", () => {
    const d = new Dedoublonneur<null>(700, 2);
    d.recevoir(item(1), 0, null); d.recevoir(item(2), 0, null); d.recevoir(item(3), 0, null);
    expect(d.recevoir(item(1), 0, null)).toHaveLength(1);
    expect(d.recevoir(item(3), 0, null)).toEqual([]);
  });
  it("oublier : changement d'outil", () => {
    const d = new Dedoublonneur<null>(700);
    d.recevoir(item(1), 0, null);
    d.oublier();
    expect(d.recevoir(item(1), 0, null)).toHaveLength(1);
  });
});
