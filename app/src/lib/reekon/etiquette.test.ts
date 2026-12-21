import { describe, expect, it } from "vitest";
import { ENTETE_1, FORMATS_ETIQUETTE, OCTETS_TETE, decouper, imageBlanche, rangeeEnOctets, serieRangee, travailImpression, type Point } from "./etiquette";

const hex = (o: Uint8Array | number[]) => Array.from(o, (b) => b.toString(16).padStart(2, "0")).join(" ");
const rangee = (largeur: number, noirs: number[]): Point[] => {
  const r = new Array<Point>(largeur).fill(0);
  for (const x of noirs) r[x] = 1;
  return r;
};

/** Décodage inverse des données (figure 23) → rangées de 384 points. Sert à vérifier l'aller-retour. */
function decoder(donnees: Uint8Array): Point[][] {
  const out: Point[][] = [];
  let i = 0;
  while (i < donnees.length) {
    expect(donnees[i]).toBe(0x3c);
    const n = donnees[i + 1] | (donnees[i + 2] << 8);
    const g = donnees[i + 3], d = donnees[i + 4];
    expect(g + d).toBeLessThanOrEqual(OCTETS_TETE);
    const k = OCTETS_TETE - g - d;
    const octets = new Uint8Array(OCTETS_TETE);
    octets.set(donnees.subarray(i + 5, i + 5 + k), g);
    i += 5 + k;
    const r: Point[] = [];
    for (let x = 0; x < 384; x++) r.push(((octets[x >> 3] >> (7 - (x & 7))) & 1) as Point);
    for (let c = 0; c < n; c++) out.push([...r]);
  }
  return out;
}
const completer = (r: Point[]): Point[] => { const c = r.slice(0, 384); while (c.length < 384) c.push(0); return c; };

describe("rangées (figure 23)", () => {
  it("bit 7 = point le plus à gauche", () => {
    expect(Array.from(rangeeEnOctets(rangee(16, [0, 15])).subarray(0, 3))).toEqual([0x80, 0x01, 0x00]);
    expect(rangeeEnOctets(rangee(384, [383]))[47]).toBe(0x01);
  });
  it("rangée blanche = 5 octets : 3c, nombre, 30 00", () => {
    expect(hex(serieRangee(new Uint8Array(48), 1))).toBe("3c 01 00 30 00");
    expect(hex(serieRangee(new Uint8Array(48), 300))).toBe("3c 2c 01 30 00");
  });
  it("marges gauche et droite en octets entiers, non envoyées", () => {
    // point noir à x = 200 : octet 25, bit 7 → marge gauche 25, droite 22, une donnée 0x80
    expect(hex(serieRangee(rangeeEnOctets(rangee(384, [200])), 1))).toBe("3c 01 00 19 16 80");
    // points 7 et 8 : octets 0 (0x01) et 1 (0x80)
    expect(hex(serieRangee(rangeeEnOctets(rangee(384, [7, 8])), 2))).toBe("3c 02 00 00 2e 01 80");
  });
  it("rangée étroite imprimée depuis la gauche ; rangée trop large coupée à 384", () => {
    expect(hex(serieRangee(rangeeEnOctets(new Array<Point>(10).fill(1)), 1))).toBe("3c 01 00 00 2e ff c0");
    expect(hex(serieRangee(rangeeEnOctets(rangee(400, [390])), 1))).toBe("3c 01 00 30 00");
  });
  it("refuse un nombre de rangées hors bornes", () => {
    expect(() => serieRangee(new Uint8Array(48), 0)).toThrow();
    expect(() => serieRangee(new Uint8Array(48), 65536)).toThrow();
  });
});

describe("travail d'impression (figure 22)", () => {
  it("2 rangées identiques étroites + 5 blanches : calcul à la main", () => {
    const r = rangee(16, [0, 15]);
    const t = travailImpression([r, r]);
    expect(hex(t.entete1)).toBe(hex(ENTETE_1 as number[]));
    expect(hex(t.donnees)).toBe("3c 02 00 00 2e 80 01 3c 05 00 30 00");
    expect(t.hauteur).toBe(7);
    expect(hex(t.entete2)).toBe("3a 30 07 00 0c 00 00 05");
  });
  it("rangées identiques NON voisines : séries séparées ; les blanches finales se fusionnent avec celle d'avant", () => {
    const r = rangee(384, [200]);
    const t = travailImpression([r, rangee(384, []), r, rangee(384, [])]);
    expect(hex(t.donnees)).toBe("3c 01 00 19 16 80 3c 01 00 30 00 3c 01 00 19 16 80 3c 06 00 30 00");
    expect(t.hauteur).toBe(9);
    expect(hex(t.entete2)).toBe("3a 30 09 00 16 00 00 05");
  });
  it("image vide : seulement les 5 rangées blanches", () => {
    const t = travailImpression([]);
    expect(hex(t.donnees)).toBe("3c 05 00 30 00");
    expect(hex(t.entete2)).toBe("3a 30 05 00 05 00 00 05");
  });
  it("étiquette 50 × 80 toute noire : hauteur et longueur sur 2 octets", () => {
    const { hauteur } = FORMATS_ETIQUETTE["50x80"];
    const img = Array.from({ length: hauteur }, () => new Array<Point>(384).fill(1));
    const t = travailImpression(img);
    // une série noire de 624 rangées (53 octets) + une série blanche de 5 (5 octets)
    expect(t.donnees.length).toBe(58);
    expect(hex(t.donnees.subarray(0, 5))).toBe("3c 70 02 00 00");
    expect(t.hauteur).toBe(629);
    expect(hex(t.entete2)).toBe("3a 30 75 02 3a 00 00 05");
  });
  it("aller-retour : décoder les données redonne l'image (complétée à 384, + 5 blanches)", () => {
    let graine = 12345;
    const hasard = () => { graine = (graine * 1103515245 + 12345) % 2 ** 31; return graine / 2 ** 31; };
    for (const largeur of [8, 13, 200, 384, 400]) {
      const img: Point[][] = [];
      for (let y = 0; y < 60; y++) {
        // quelques rangées répétées, quelques blanches, le reste au hasard
        if (y % 7 === 3 && img.length) { img.push([...img[img.length - 1]]); continue; }
        if (y % 11 === 0) { img.push(new Array<Point>(largeur).fill(0)); continue; }
        img.push(Array.from({ length: largeur }, () => (hasard() < 0.2 ? 1 : 0) as Point));
      }
      const t = travailImpression(img);
      const lu = decoder(t.donnees);
      expect(lu.length).toBe(t.hauteur);
      expect(lu).toEqual([...img.map(completer), ...imageBlanche(384, 5)]);
      expect(t.donnees.length).toBe(t.entete2[4] | (t.entete2[5] << 8));
    }
  });
});

describe("découpage en morceaux", () => {
  it("180 octets, le dernier plus court", () => {
    const d = Uint8Array.from({ length: 400 }, (_, i) => i & 0xff);
    const m = decouper(d, 180);
    expect(m.map((x) => x.length)).toEqual([180, 180, 40]);
    expect(Array.from(m[2])).toEqual(Array.from(d.subarray(360)));
    expect(decouper(new Uint8Array(0), 180)).toEqual([]);
    expect(() => decouper(d, 0)).toThrow();
  });
});
