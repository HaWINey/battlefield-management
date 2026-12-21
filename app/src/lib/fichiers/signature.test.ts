import { describe, expect, it } from "vitest";
import { boiteSuivante, estMimePermis, moovEnTete, typeReel, typeVerifie } from "./signature";

const boite = (taille: number, type: string, suite = "") => {
  const b = Buffer.alloc(8 + suite.length);
  b.writeUInt32BE(taille, 0);
  b.write(type, 4, "latin1");
  b.write(suite, 8, "latin1");
  return b;
};

const MP4 = boite(24, "ftyp", "isom\0\0\0\0");
const MOV = boite(20, "ftyp", "qt  \0\0\0\0");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

describe("typeReel", () => {
  it("reconnaît les quatre types permis", () => {
    expect(typeReel(MP4)).toBe("video/mp4");
    expect(typeReel(MOV)).toBe("video/quicktime");
    expect(typeReel(JPEG)).toBe("image/jpeg");
    expect(typeReel(PNG)).toBe("image/png");
  });
  it("vieux .mov sans ftyp (moov, mdat, wide, free en tête)", () => {
    for (const t of ["moov", "mdat", "wide", "free"]) expect(typeReel(boite(8, t, "abcd"))).toBe("video/quicktime");
  });
  it("refuse le reste (HTML, PDF, exécutable, fichier vide ou trop court)", () => {
    expect(typeReel(Buffer.from("<!doctype html><html>"))).toBeNull();
    expect(typeReel(Buffer.from("%PDF-1.7 abcdefghij"))).toBeNull();
    expect(typeReel(Buffer.from("MZ\x90\0\x03\0\0\0\x04\0\0\0"))).toBeNull();
    expect(typeReel(Buffer.alloc(0))).toBeNull();
    expect(typeReel(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});

describe("typeVerifie", () => {
  it("accepte le type annoncé quand il est vrai", () => {
    expect(typeVerifie("video/mp4", MP4)).toEqual({ ok: true, type: "video/mp4" });
    expect(typeVerifie("image/png", PNG)).toEqual({ ok: true, type: "image/png" });
  });
  it("vidéo : garde le type RÉEL entre mp4 et QuickTime", () => {
    expect(typeVerifie("video/mp4", MOV)).toEqual({ ok: true, type: "video/quicktime" });
    expect(typeVerifie("video/quicktime", MP4)).toEqual({ ok: true, type: "video/mp4" });
  });
  it("refuse une image annoncée comme vidéo, une vidéo annoncée comme image, et un JPEG annoncé PNG", () => {
    expect(typeVerifie("video/mp4", JPEG).ok).toBe(false);
    expect(typeVerifie("image/jpeg", MP4).ok).toBe(false);
    expect(typeVerifie("image/png", JPEG).ok).toBe(false);
  });
  it("refuse un contenu inconnu, quel que soit le type annoncé", () => {
    expect(typeVerifie("video/mp4", Buffer.from("<script>alert(1)</script>")).ok).toBe(false);
  });
});

describe("estMimePermis", () => {
  it("quatre types, rien d'autre", () => {
    expect(estMimePermis("video/mp4")).toBe(true);
    expect(estMimePermis("video/webm")).toBe(false);
    expect(estMimePermis("text/html")).toBe(false);
    expect(estMimePermis(null)).toBe(false);
  });
});

describe("moovEnTete", () => {
  it("moov avant mdat = prêt pour la lecture immédiate", () => expect(moovEnTete(["ftyp", "moov", "mdat"])).toBe(true));
  it("moov après mdat = à réécrire", () => expect(moovEnTete(["ftyp", "free", "mdat", "moov"])).toBe(false));
  it("indéterminable sans les deux boîtes", () => {
    expect(moovEnTete(["ftyp", "mdat"])).toBeNull();
    expect(moovEnTete([])).toBeNull();
  });
});

describe("boiteSuivante", () => {
  it("boîte ordinaire", () => expect(boiteSuivante(boite(24, "ftyp"), 0, 1000)).toEqual({ type: "ftyp", suivante: 24 }));
  it("taille 0 = jusqu'à la fin du fichier", () => expect(boiteSuivante(boite(0, "mdat"), 100, 1000)).toEqual({ type: "mdat", suivante: 1000 }));
  it("taille sur 64 bits", () => {
    const b = Buffer.alloc(16);
    b.writeUInt32BE(1, 0);
    b.write("mdat", 4, "latin1");
    b.writeBigUInt64BE(5_000_000_000n, 8);
    expect(boiteSuivante(b, 32, 6_000_000_000)).toEqual({ type: "mdat", suivante: 5_000_000_032 });
  });
  it("boîte invalide (taille trop petite, type non imprimable, en-tête tronqué)", () => {
    expect(boiteSuivante(boite(4, "moov"), 0, 1000)).toBeNull();
    expect(boiteSuivante(Buffer.from([0, 0, 0, 16, 0, 1, 2, 3]), 0, 1000)).toBeNull();
    expect(boiteSuivante(Buffer.alloc(4), 0, 1000)).toBeNull();
  });
});
