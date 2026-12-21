/**
 * Robinets fabriqués en code, selon le style choisi par le client (styleRobinet ; le col de cygne d'origine est
 * fabriquerRobinet dans rendu/modeles.ts). Même convention : origine au pied, posé sur le comptoir (y = 0), bec vers
 * +z, en pouces. Navigateur seulement.
 *
 *  - pont : deux montants à croisillons reliés par un pont, bec col de cygne au centre (≈ 13 po) ;
 *  - minimaliste : colonne mince et bec droit à angle net, manette plate (≈ 14 po) ;
 *  - commercial : colonne haute, ressort hélicoïdal, douchette de prélavage et bec pivotant (≈ 24 po).
 */

import * as THREE from "three";

type Ajout = (geo: THREE.BufferGeometry, x?: number, y?: number, z?: number, mat?: THREE.Material) => THREE.Mesh;

function atelier(couleur: THREE.ColorRepresentation, rugosite: number): { g: THREE.Group; metal: THREE.MeshStandardMaterial; add: Ajout } {
  const metal = new THREE.MeshStandardMaterial({ color: couleur, metalness: 1, roughness: rugosite });
  metal.userData.partage = false;
  const g = new THREE.Group();
  const add: Ajout = (geo, x = 0, y = 0, z = 0, mat = metal) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  return { g, metal, add };
}

const tube = (pts: THREE.Vector3[], r: number, n = 64) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), n, r, 16, false);
const aerateur = () => {
  const m = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
  return m;
};

/** Pont à deux poignées : montants à 4 po du centre, croisillons, pont, bec en arc. */
function pont(couleur: THREE.ColorRepresentation, rugosite: number): THREE.Group {
  const { g, metal, add } = atelier(couleur, rugosite);
  const ecart = 4;
  for (const sx of [-1, 1]) {
    const x = sx * ecart;
    add(new THREE.CylinderGeometry(1.05, 1.15, 0.3, 28), x, 0.15, 0);
    add(new THREE.CylinderGeometry(0.5, 0.55, 4.6, 24), x, 0.3 + 2.3, 0);
    // croisillon (4 branches à boule) au-dessus du montant
    const cx = new THREE.Group();
    cx.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1, 20), metal));
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      const bras = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.5, 4, 10), metal);
      bras.rotation.z = Math.PI / 2;
      bras.rotation.y = a;
      bras.position.set(Math.cos(a) * 0.9, 0.35, -Math.sin(a) * 0.9);
      cx.add(bras);
      const boule = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), metal);
      boule.position.set(Math.cos(a) * 1.75, 0.35, -Math.sin(a) * 1.75);
      cx.add(boule);
    }
    cx.position.set(x, 5.4, 0);
    cx.traverse((o) => { o.castShadow = true; });
    g.add(cx);
  }
  // pont horizontal entre les montants, à l'avant
  add(tube([new THREE.Vector3(-ecart, 3.6, 0), new THREE.Vector3(-ecart, 3.6, 0.9), new THREE.Vector3(0, 3.6, 1.1), new THREE.Vector3(ecart, 3.6, 0.9), new THREE.Vector3(ecart, 3.6, 0)], 0.42, 48));
  // bec : monte du centre du pont et retombe vers l'avant
  const rA = 3.3, haut = 9;
  const pts = [new THREE.Vector3(0, 3.6, 1.1), new THREE.Vector3(0, haut, 1.1)];
  for (let i = 1; i <= 12; i++) { const a = (Math.PI * i) / 12; pts.push(new THREE.Vector3(0, haut + Math.sin(a) * rA, 1.1 + rA - Math.cos(a) * rA)); }
  pts.push(new THREE.Vector3(0, haut - 1.2, 1.1 + 2 * rA));
  add(tube(pts, 0.42, 80));
  add(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 20), 0, haut - 1.25, 1.1 + 2 * rA, aerateur());
  g.userData.hauteurNormale = haut + rA;
  return g;
}

/** Minimaliste : colonne mince, bec droit à angle net, manette plate sur le côté. */
function minimaliste(couleur: THREE.ColorRepresentation, rugosite: number): THREE.Group {
  const { g, add } = atelier(couleur, rugosite);
  const h = 13.2, r = 0.5, portee = 8.5;
  add(new THREE.CylinderGeometry(0.95, 0.95, 0.25, 32), 0, 0.125, 0);
  add(new THREE.CylinderGeometry(r, r, h, 28), 0, h / 2, 0);
  // coude net (petite sphère) et bec droit vers l'avant, à peine incliné
  add(new THREE.SphereGeometry(r, 24, 16), 0, h, 0);
  const bec = add(new THREE.CylinderGeometry(r, r, portee, 28), 0, h, portee / 2);
  bec.rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(r * 0.75, r * 0.75, 0.06, 20), 0, h - r - 0.01, portee - 0.6, aerateur());
  // manette : plaque mince sur le côté de la colonne
  const man = add(new THREE.BoxGeometry(0.35, 0.35, 3.2), 0.85, 6.8, 0.9);
  man.rotation.x = -0.12;
  add(new THREE.CylinderGeometry(0.4, 0.4, 0.6, 20), 0.55, 6.8, 0).rotation.z = Math.PI / 2;
  g.userData.hauteurNormale = h + r;
  return g;
}

/** Commercial à ressort : colonne haute, ressort, douchette de prélavage, bec pivotant au milieu. */
function commercial(couleur: THREE.ColorRepresentation, rugosite: number): THREE.Group {
  const { g, metal, add } = atelier(couleur, rugosite);
  const H = 21;
  add(new THREE.CylinderGeometry(1.2, 1.3, 0.35, 32), 0, 0.175, 0);
  add(new THREE.CylinderGeometry(0.62, 0.68, 5, 28), 0, 0.35 + 2.5, 0);
  // manette (levier) sur le côté
  const lev = add(new THREE.CapsuleGeometry(0.2, 3, 6, 12), 1.6, 3.6, 0);
  lev.rotation.z = Math.PI / 2 - 0.25;
  // colonne et ressort hélicoïdal
  add(new THREE.CylinderGeometry(0.4, 0.4, H - 5, 20), 0, 5 + (H - 5) / 2, 0);
  const tours = 13, rH = 1.05, z0 = 10, z1 = H - 0.5;
  const helice: THREE.Vector3[] = [];
  for (let i = 0; i <= tours * 24; i++) {
    const t = i / (tours * 24), a = t * tours * Math.PI * 2;
    helice.push(new THREE.Vector3(Math.cos(a) * rH, z0 + (z1 - z0) * t, Math.sin(a) * rH));
  }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helice), tours * 48, 0.11, 8, false));
  // tête : coude vers l'avant, tuyau souple qui descend vers la douchette
  add(new THREE.SphereGeometry(0.5, 20, 14), 0, H, 0);
  const tuyau = [new THREE.Vector3(0, H, 0), new THREE.Vector3(0, H + 0.8, 1.6), new THREE.Vector3(0, H - 0.3, 3.4), new THREE.Vector3(0, H - 3.2, 4), new THREE.Vector3(0, H - 5.4, 3.6)];
  add(tube(tuyau, 0.28, 48), 0, 0, 0, new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.55 }));
  // douchette de prélavage : corps et gâchette
  add(new THREE.CylinderGeometry(0.75, 0.55, 3, 24), 0, H - 7, 3.6);
  add(new THREE.CylinderGeometry(0.85, 0.85, 0.5, 24), 0, H - 8.6, 3.6);
  const gachette = add(new THREE.BoxGeometry(0.3, 2, 0.4), 0, H - 6.6, 4.5);
  gachette.rotation.x = 0.25;
  // crochet qui tient la douchette contre la colonne
  add(tube([new THREE.Vector3(0, 12.5, 0), new THREE.Vector3(0, 12.5, 1.6), new THREE.Vector3(0, 13.2, 3.0)], 0.14, 16));
  // bec pivotant à mi-hauteur
  const pv = [new THREE.Vector3(0, 7.2, 0), new THREE.Vector3(0, 7.6, 3), new THREE.Vector3(0, 7.6, 7), new THREE.Vector3(0, 6.6, 8.6)];
  add(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 24), 0, 7.2, 0);
  add(tube(pv, 0.4, 40));
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), 0, 6.45, 8.65, aerateur());
  g.traverse((o) => { o.castShadow = true; });
  void metal;
  g.userData.hauteurNormale = H + 1;
  return g;
}

/** Robinet du style choisi : pont, minimaliste ; tout autre style = commercial (le col de cygne est fabriquerRobinet). */
export function fabriquerRobinetStyle(style: string, couleur: THREE.ColorRepresentation = 0xd2d4d6, rugosite = 0.22): THREE.Group {
  if (style === "pont") return pont(couleur, rugosite);
  if (style === "minimaliste") return minimaliste(couleur, rugosite);
  return commercial(couleur, rugosite);
}
