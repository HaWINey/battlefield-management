import { describe, expect, it } from "vitest";
import { entreeDirecte, validerDirect } from "./journal-direct";
import { lireNotification, type MesureReekon } from "./protocole";

const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const message = (opcode: number, data: number[]) => Uint8Array.from([...u32(opcode), ...u32(data.length), ...data]);
/** Item ruban (13) de 34 octets, uuid 0xfffffffe, position en µm. */
const ruban = (um: number) => lireNotification(message(13, [1, ...u32(0xfffffffe), 1, 2, 0, ...u32(um >>> 0), ...new Array(22).fill(0)])) as MesureReekon;

describe("journal du Bluetooth direct", () => {
  it("entrée : mm positif, uuid en décimal, trame et détail", () => {
    const { mm, direct } = entreeDirecte(ruban(2_438_400), "0102030405060708", true);
    expect(mm).toBe(2438);
    expect(direct).toMatchObject({ transport: "DIRECT", genre: "LONGUEUR", um: 2_438_400, reference: "AVANT", source: "RUBAN", mesureUuid: "4294967294", groupe: 1, lettre: "C", enDirect: true });
    expect(direct.trame).toMatch(/^0d000000/);
    expect(direct.detail).not.toHaveProperty("brutHex");
    expect(validerDirect(JSON.parse(JSON.stringify(direct)))).toEqual(direct);
  });
  it("valeur négative (mode relatif) : um gardé, mm du journal null", () => {
    const { mm, direct } = entreeDirecte(ruban(-5000), "abc", false);
    expect(mm).toBeNull();
    expect(direct.um).toBe(-5000);
    expect(validerDirect(direct)).not.toBeNull();
  });
  it("refuse ce qui est mal formé", () => {
    const { direct } = entreeDirecte(ruban(1000), "0102030405060708", true);
    expect(validerDirect(null)).toBeNull();
    expect(validerDirect({ ...direct, transport: "CLAVIER" })).toBeNull();
    expect(validerDirect({ ...direct, genre: "AUTRE" })).toBeNull();
    expect(validerDirect({ ...direct, reference: "X" })).toBeNull();
    expect(validerDirect({ ...direct, um: 1.5 })).toBeNull();
    expect(validerDirect({ ...direct, angleDeg: Number.NaN })).toBeNull();
    expect(validerDirect({ ...direct, outilId: "<script>" })).toBeNull();
    expect(validerDirect({ ...direct, mesureUuid: "4294967296" })).toBeNull();
    expect(validerDirect({ ...direct, lettre: "a" })).toBeNull();
    expect(validerDirect({ ...direct, trame: "zz" })).toBeNull();
    expect(validerDirect({ ...direct, detail: { gros: "x".repeat(5000) } })).toBeNull();
    expect(validerDirect({ ...direct, detail: [] })).toBeNull();
  });
});
