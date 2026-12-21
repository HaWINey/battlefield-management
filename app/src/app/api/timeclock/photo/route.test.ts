import { describe, expect, it, vi, beforeEach } from "vitest";

/** L2B-35 : la photo de pointage est contrôlée au contenu et réencodée en JPEG sans métadonnées. */
const etat = vi.hoisted(() => ({ session: { user: { id: "u1" } } as unknown, ecrits: [] as { cle: string; contenu: Buffer; type: string }[] }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => etat.session) }));
vi.mock("@/lib/acces/garde", () => ({ refusFonction: vi.fn(async () => null) }));
vi.mock("@/lib/storage", () => ({
  nouvelleCle: vi.fn(async (c: string) => c),
  stockage: () => ({ put: vi.fn(async (cle: string, contenu: Buffer, type: string) => { etat.ecrits.push({ cle, contenu, type }); }) }),
}));

import { POST } from "./route";

const envoi = (contenu: Buffer, nom: string, type: string, idClient?: string) => {
  const fd = new FormData();
  fd.append("file", new File([new Uint8Array(contenu)], nom, { type }));
  if (idClient !== undefined) fd.append("idClient", idClient);
  return POST(new Request("http://x/api/timeclock/photo", { method: "POST", body: fd }));
};

// sharp exige Node ≥ 20 (celui du conteneur de build).
describe.skipIf(Number(process.versions.node.split(".")[0]) < 20)("photo de pointage", () => {
  beforeEach(() => { etat.ecrits = []; etat.session = { user: { id: "u1" } }; });

  it("refuse un PDF même nommé .jpg, sans rien écrire", async () => {
    const r = await envoi(Buffer.from("%PDF-1.7 faux"), "photo.jpg", "image/jpeg");
    expect(r.status).toBe(415);
    expect(etat.ecrits).toHaveLength(0);
  });

  it("réencode une image en JPEG sans EXIF, extension .jpg imposée", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#336699" } })
      .png()
      .withExif({ IFD0: { ImageDescription: "position 46.8,-71.2" } })
      .toBuffer();
    const r = await envoi(png, "selfie.exe", "image/png");
    expect(r.status).toBe(200);
    const corps = (await r.json()) as { name: string };
    expect(corps.name).toMatch(/^punch-.+\.jpg$/);
    expect(etat.ecrits).toHaveLength(1);
    expect(etat.ecrits[0].type).toBe("image/jpeg");
    const meta = await sharp(etat.ecrits[0].contenu).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
  });

  it("refuse une photo de plus de 10 Mo", async () => {
    const r = await envoi(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(10 * 1024 * 1024)]), "grosse.jpg", "image/jpeg");
    expect(r.status).toBe(413);
    expect(etat.ecrits).toHaveLength(0);
  });

  it("L5-03 : même idClient = même nom (un renvoi réécrit la même photo), nom propre à l'employé", async () => {
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#123456" } }).jpeg().toBuffer();
    const id = "0f8e4c2a-1b2c-4d5e-8f90-a1b2c3d4e5f6";
    const r1 = await envoi(jpeg, "a.jpg", "image/jpeg", id);
    const r2 = await envoi(jpeg, "a.jpg", "image/jpeg", id);
    const n1 = ((await r1.json()) as { name: string }).name;
    const n2 = ((await r2.json()) as { name: string }).name;
    expect(n1).toBe(`punch-u1-${id}.jpg`);
    expect(n2).toBe(n1);
    expect(new Set(etat.ecrits.map((e) => e.cle)).size).toBe(1);
  });

  it("L5-03 : idClient mal formé refusé, rien d'écrit", async () => {
    const r = await envoi(Buffer.from([0xff, 0xd8, 0xff]), "a.jpg", "image/jpeg", "../../x");
    expect(r.status).toBe(400);
    expect(etat.ecrits).toHaveLength(0);
  });

  it("sans session : 401", async () => {
    etat.session = null;
    const r = await envoi(Buffer.from("x"), "a.jpg", "image/jpeg");
    expect(r.status).toBe(401);
  });
});
