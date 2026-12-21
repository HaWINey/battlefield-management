/**
 * Luminaires et assises fabriqués en code (three.js) pour les styles choisis par le client : suspensions (cloche, cage,
 * linéaire, lanterne, dôme en rotin) au fini du métal choisi, tabourets et chaises (bois, métal industriel, rembourré,
 * rotin, bloc) à la couleur choisie. Les styles d'origine (globe opalin, tabouret et chaise d'origine) restent les
 * modèles GLB de rendu/modeles.ts.
 *
 * Pourquoi en code plutôt qu'en GLB : les modèles CC0 trouvés (Poly Haven) ont leurs couleurs PEINTES dans la texture ;
 * le fini (laiton, chrome…) et la couleur (noyer, gris…) ne pourraient pas changer. Géométries simples (révolution,
 * tubes, boîtes arrondies), matériaux PBR uniformes : lisibles en temps réel et dans l'image réaliste.
 *
 * Repère : pouces, y = hauteur, avant du modèle vers +z. Luminaire : y = 0 au bas de l'abat-jour, le fil monte jusqu'à
 * `dispo` (plafond) ; assise : y = 0 au plancher, dossier du côté −z. Les ampoules portent `userData.ampoule`
 * (allumées le soir par allumerModeles). Matériaux et géométries propres à chaque pose (libérés avec elle).
 *
 * ⚠️ Importe three.js : à charger seulement par import différé.
 */

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** Fini du métal : couleur, métal, rugosité. */
export const RENDU_METAL: Record<string, { couleur: number; metal: number; rugosite: number }> = {
  noir: { couleur: 0x1b1b1b, metal: 0.55, rugosite: 0.55 },
  laiton: { couleur: 0xc6a15b, metal: 1, rugosite: 0.28 },
  chrome: { couleur: 0xdfe2e5, metal: 1, rugosite: 0.07 },
  blanc: { couleur: 0xf0efea, metal: 0, rugosite: 0.45 },
};

/** Couleur des assises selon la matière. */
export const RENDU_ASSISES: Record<string, { bois: number; tissu: number; rotin: number }> = {
  naturel: { bois: 0xc29868, tissu: 0xd6cab4, rotin: 0xc9a26b },
  noyer: { bois: 0x6b4630, tissu: 0x6b5240, rotin: 0x7a5534 },
  noir: { bois: 0x232323, tissu: 0x2b2b2b, rotin: 0x2c2a28 },
  blanc: { bois: 0xebe8e1, tissu: 0xefebe3, rotin: 0xe6e0d2 },
  gris: { bois: 0xb8b7b1, tissu: 0xa7a8a4, rotin: 0xb2aea5 },
  cognac: { bois: 0x8e5129, tissu: 0x9a5a31, rotin: 0xa56a38 },
};

type Mat = THREE.MeshStandardMaterial;

function standard(couleur: number, metal: number, rugosite: number, extra: THREE.MeshStandardMaterialParameters = {}): Mat {
  const m = new THREE.MeshStandardMaterial({ color: couleur, metalness: metal, roughness: rugosite, ...extra });
  m.userData.partage = false;
  return m;
}
const metal = (fini: string | undefined) => { const r = RENDU_METAL[fini ?? "noir"] ?? RENDU_METAL.noir; return standard(r.couleur, r.metal, r.rugosite); };

/** Motif tressé (rotin) dessiné au premier usage : rayures croisées claires et sombres. Null hors navigateur. */
let motifTresse: THREE.Texture | null | undefined;
function tresse(): THREE.Texture | null {
  if (motifTresse !== undefined) return motifTresse;
  if (typeof document === "undefined") return (motifTresse = null);
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (!g) return (motifTresse = null);
  g.fillStyle = "#d9d9d9"; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const v = (i + j) % 2 === 0;
      g.fillStyle = v ? "#ffffff" : "#a8a8a8";
      g.fillRect(i * 8 + (v ? 1 : 0), j * 8 + (v ? 0 : 1), v ? 6 : 8, v ? 8 : 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.partage = true;
  return (motifTresse = t);
}
function rotinMat(couleur: number, repete = 6): Mat {
  const t = tresse();
  const m = standard(couleur, 0, 0.82);
  if (t) { const c = t.clone(); c.repeat.set(repete, repete); c.needsUpdate = true; m.map = c; }
  return m;
}

class Fabrique {
  readonly g = new THREE.Group();
  ajouter(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ombre = true): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = ombre;
    m.receiveShadow = true;
    this.g.add(m);
    return m;
  }
  /** Cylindre entre deux points. */
  tige(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, r2 = r): THREE.Mesh {
    const d = b.clone().sub(a);
    const m = this.ajouter(new THREE.CylinderGeometry(r2, r, d.length(), 12), mat);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ luminaires

/** Ampoule (sphère chaude) : allumée le soir. */
function ampoule(f: Fabrique, y: number, r = 1.5, allongee = 1): void {
  const m = f.ajouter(new THREE.SphereGeometry(r, 20, 14), standard(0xfff4e0, 0, 0.2, { emissive: 0x000000 }), 0, y, 0, false);
  m.scale.y = allongee;
  m.userData.ampoule = "ampoule";
}

/** Fil (ou tige) du haut du luminaire jusqu'au plafond, avec le pavillon. */
function suspente(f: Fabrique, x: number, z: number, yBas: number, dispo: number, fini: string | undefined, r = 0.12): void {
  const haut = Math.max(yBas + 0.5, dispo - 1);
  f.tige(V(x, yBas, z), V(x, haut, z), r, standard(0x1a1a1a, 0.2, 0.6));
  f.ajouter(new THREE.CylinderGeometry(2.4, 2.6, 1, 28), metal(fini), x, dispo - 0.5, z);
}

/**
 * Suspension d'un style donné. `dispo` = du bas de l'abat-jour au plafond (po) ; `longueur` = linéaire (le long de x).
 */
export function fabriquerLuminaire(style: string, fini: string | undefined, dispo = 30, longueur = 36): THREE.Group {
  const f = new Fabrique();
  const met = metal(fini);
  const blancInt = standard(0xf4f2ee, 0, 0.6, { side: THREE.BackSide });
  let haut = 10;
  if (style === "cloche") {
    const prof = [[7, 0], [6.8, 0.7], [5.7, 2.8], [3.9, 6.2], [2.3, 8.4], [1.2, 9.4], [0.5, 9.6]].map(([r, y]) => new THREE.Vector2(r, y));
    f.ajouter(new THREE.LatheGeometry(prof, 48), met);
    const int = f.ajouter(new THREE.LatheGeometry(prof, 48), blancInt);
    int.scale.set(0.97, 0.98, 0.97);
    ampoule(f, 3, 1.6);
    haut = 9.6;
  } else if (style === "dome") {
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) { const a = (i / 14) * (Math.PI / 2); prof.push(new THREE.Vector2(8.5 * Math.cos(a) + 0.4, 7.5 * Math.sin(a))); }
    f.ajouter(new THREE.LatheGeometry(prof, 48), rotinMat(RENDU_ASSISES.naturel.rotin, 5));
    const int = f.ajouter(new THREE.LatheGeometry(prof, 48), standard(0xe9dcc4, 0, 0.8, { side: THREE.BackSide }));
    int.scale.set(0.97, 0.98, 0.97);
    f.ajouter(new THREE.TorusGeometry(8.9, 0.3, 8, 48), rotinMat(RENDU_ASSISES.naturel.rotin, 8)).rotation.x = Math.PI / 2;
    ampoule(f, 3, 1.6);
    haut = 7.5;
  } else if (style === "cage") {
    // globe de fils : 8 méridiens, 3 anneaux ; ampoule de type Edison
    const prof = (t: number) => ({ r: 0.9 + 5.2 * Math.sin(Math.PI * t), y: 10 * t });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const pts = Array.from({ length: 13 }, (_, i) => { const p = prof(i / 12); return V(Math.cos(a) * p.r, p.y, Math.sin(a) * p.r); });
      f.ajouter(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.13, 6, false), met);
    }
    for (const t of [0.04, 0.5, 0.96]) {
      const p = prof(t);
      f.ajouter(new THREE.TorusGeometry(p.r, 0.16, 6, 40), met, 0, p.y, 0).rotation.x = Math.PI / 2;
    }
    f.ajouter(new THREE.CylinderGeometry(0.7, 0.7, 1.6, 16), met, 0, 9.2, 0);
    ampoule(f, 5, 1.9, 1.35);
    haut = 10;
  } else if (style === "lanterne") {
    const c = 4.5, h = 14;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.ajouter(new THREE.BoxGeometry(0.5, h, 0.5), met, sx * c, h / 2, sz * c);
    for (const y of [0.3, h - 0.3]) {
      for (const [w, d, x, z] of [[2 * c + 0.5, 0.5, 0, -c], [2 * c + 0.5, 0.5, 0, c], [0.5, 2 * c, -c, 0], [0.5, 2 * c, c, 0]]) f.ajouter(new THREE.BoxGeometry(w, 0.6, d), met, x, y, z);
    }
    const toit = f.ajouter(new THREE.ConeGeometry(c * 1.5, 3.5, 4), met, 0, h + 1.75, 0);
    toit.rotation.y = Math.PI / 4;
    const verre = standard(0xf4f6f6, 0, 0.05, { transparent: true, opacity: 0.18, side: THREE.DoubleSide });
    verre.userData.verre = true;
    for (const [w, d, x, z] of [[2 * c, 0.1, 0, -c], [2 * c, 0.1, 0, c], [0.1, 2 * c, -c, 0], [0.1, 2 * c, c, 0]]) {
      f.ajouter(new THREE.BoxGeometry(w, h - 0.6, d), verre, x, h / 2, z, false);
    }
    ampoule(f, 6.5, 1.5, 1.3);
    haut = h + 3.5;
  } else if (style === "lineaire") {
    const L = longueur;
    f.ajouter(new RoundedBoxGeometry(L, 3, 3.5, 2, 0.4), met, 0, 1.5, 0);
    const diffuseur = f.ajouter(new THREE.BoxGeometry(L - 1.2, 0.2, 2.6), standard(0xfbf8f1, 0, 0.4), 0, -0.05, 0, false);
    diffuseur.userData.ampoule = "ampoule";
    for (const s of [-0.4, 0.4]) suspente(f, s * L, 0, 3, dispo, fini, 0.06);
    return f.g;
  } else {
    // repli : petite cloche
    return fabriquerLuminaire("cloche", fini, dispo, longueur);
  }
  suspente(f, 0, 0, haut, dispo, fini);
  return f.g;
}

// ------------------------------------------------------------------ assises

/**
 * Tabouret (assise à `hauteur` po) ou chaise (assise à 18 po) d'un style et d'une couleur. Dossier du côté −z.
 */
export function fabriquerAssise(genre: "tabouret" | "chaise", style: string, fini: string | undefined, hauteur?: number): THREE.Group {
  const f = new Fabrique();
  const c = RENDU_ASSISES[fini ?? "naturel"] ?? RENDU_ASSISES.naturel;
  const chaise = genre === "chaise";
  const hs = chaise ? 18 : hauteur ?? 25;
  const W = chaise ? 17 : 15, D = chaise ? 16 : 14;
  const bois = standard(c.bois, 0, 0.55);
  const fer = standard(0x1e1e1e, 0.65, 0.45);
  const dos = chaise ? 15 : 8; // hauteur du dossier au-dessus de l'assise

  if (style === "bloc") {
    f.ajouter(new RoundedBoxGeometry(14, hs, 14, 3, 1.2), bois, 0, hs / 2, 0);
    return f.g;
  }
  if (style === "bois") {
    f.ajouter(new RoundedBoxGeometry(W, 1.3, D, 2, 0.4), bois, 0, hs - 0.65, 0);
    const pieds: [number, number][] = [[-W / 2 + 1.5, -D / 2 + 1.5], [W / 2 - 1.5, -D / 2 + 1.5], [W / 2 - 1.5, D / 2 - 1.5], [-W / 2 + 1.5, D / 2 - 1.5]];
    for (const [x, z] of pieds) f.tige(V(x * 1.08, 0, z * 1.08), V(x, hs - 1.3, z), 0.7, bois, 0.6);
    const yb = chaise ? 6 : 9;
    for (let i = 0; i < 4; i++) { const [a, b] = [pieds[i], pieds[(i + 1) % 4]]; f.tige(V(a[0] * 1.06, yb, a[1] * 1.06), V(b[0] * 1.06, yb, b[1] * 1.06), 0.35, bois); }
    // montants arrière, traverse du haut et barreaux
    for (const x of [-W / 2 + 1.5, W / 2 - 1.5]) f.tige(V(x, hs - 1.3, -D / 2 + 1.5), V(x, hs + dos, -D / 2 + 0.6), 0.55, bois);
    f.ajouter(new RoundedBoxGeometry(W - 1, chaise ? 3 : 3.5, 0.9, 2, 0.3), bois, 0, hs + dos - 1.6, -D / 2 + 0.7);
    if (chaise) for (const x of [-4, -1.3, 1.3, 4]) f.tige(V(x, hs, -D / 2 + 1.3), V(x, hs + dos - 3, -D / 2 + 0.75), 0.3, bois);
    return f.g;
  }
  if (style === "industriel") {
    f.ajouter(new THREE.CylinderGeometry(chaise ? 8.5 : 7.4, chaise ? 8.5 : 7.4, 1.4, 40), bois, 0, hs - 0.7, 0);
    const r0 = chaise ? 7.2 : 6.6, r1 = chaise ? 5.8 : 4.6;
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      f.tige(V(Math.cos(a) * r0, 0, Math.sin(a) * r0), V(Math.cos(a) * r1, hs - 1.4, Math.sin(a) * r1), 0.38, fer);
    }
    if (!chaise) f.ajouter(new THREE.TorusGeometry(r1 + (r0 - r1) * 0.62, 0.3, 8, 40), fer, 0, 9, 0).rotation.x = Math.PI / 2;
    // petit dossier en métal (chaise : plus haut)
    for (const x of [-4.5, 4.5]) f.tige(V(x, hs - 1.4, -r1), V(x * 1.05, hs + dos, -r1 - 1.2), 0.32, fer);
    const panneau = f.ajouter(new THREE.CylinderGeometry(8, 8, chaise ? 5 : 3.2, 32, 1, true, Math.PI * 0.7, Math.PI * 0.6), fer, 0, hs + dos - (chaise ? 2.5 : 1.6), 0);
    panneau.material = standard(0x1e1e1e, 0.65, 0.45, { side: THREE.DoubleSide });
    panneau.position.z = 2;
    return f.g;
  }
  if (style === "rembourre") {
    const tissu = standard(c.tissu, 0, 0.92);
    const pied = standard(0x2c241d, 0, 0.5);
    f.ajouter(new RoundedBoxGeometry(W + 1, 3.2, D + 1, 3, 1.2), tissu, 0, hs - 1.6, 0);
    const dosM = f.ajouter(new RoundedBoxGeometry(W, chaise ? dos : dos + 1, 2.4, 3, 1), tissu, 0, hs + (chaise ? dos : dos + 1) / 2 - 1, -D / 2 - 0.2);
    dosM.rotation.x = -0.12;
    for (const [x, z] of [[-W / 2 + 1.8, -D / 2 + 1.8], [W / 2 - 1.8, -D / 2 + 1.8], [W / 2 - 1.8, D / 2 - 1.8], [-W / 2 + 1.8, D / 2 - 1.8]]) f.tige(V(x * 1.06, 0, z * 1.06), V(x, hs - 3.2, z), 0.6, pied, 0.75);
    if (!chaise) f.ajouter(new THREE.TorusGeometry(7.2, 0.28, 8, 40), standard(0xb89a64, 1, 0.3), 0, 9, 0).rotation.x = Math.PI / 2;
    return f.g;
  }
  if (style === "rotin") {
    const cadre = standard(c.rotin, 0, 0.6);
    const R = chaise ? 8.5 : 7.5;
    f.ajouter(new THREE.CylinderGeometry(R - 0.4, R - 0.4, 1, 40), rotinMat(c.rotin, 4), 0, hs - 0.5, 0);
    f.ajouter(new THREE.TorusGeometry(R, 0.55, 10, 48), cadre, 0, hs - 0.5, 0).rotation.x = Math.PI / 2;
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      f.tige(V(Math.cos(a) * (R + 0.6), 0, Math.sin(a) * (R + 0.6)), V(Math.cos(a) * (R - 1.4), hs - 1, Math.sin(a) * (R - 1.4)), 0.5, cadre);
    }
    f.ajouter(new THREE.TorusGeometry(R - 0.6, 0.4, 8, 40), cadre, 0, chaise ? 6 : 9, 0).rotation.x = Math.PI / 2;
    // dossier : arc courbé et sa toile tressée
    const arc = f.ajouter(new THREE.TorusGeometry(R - 0.5, 0.55, 10, 40, Math.PI), cadre, 0, hs + dos * 0.75, 0);
    arc.rotation.x = -Math.PI / 2;
    const toile = f.ajouter(new THREE.CylinderGeometry(R - 0.6, R - 0.6, dos * 0.6, 32, 1, true, Math.PI / 2, Math.PI), rotinMat(c.rotin, 4), 0, hs + dos * 0.42, 0);
    (toile.material as Mat).side = THREE.DoubleSide;
    for (const x of [-(R - 0.5), R - 0.5]) f.tige(V(x, hs - 0.5, 0), V(x, hs + dos * 0.75, 0), 0.5, cadre);
    return f.g;
  }
  // repli : bloc
  return fabriquerAssise(genre, "bloc", fini, hauteur);
}
