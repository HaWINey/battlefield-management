/**
 * Moteur three.js de la vue 3D d'une fiche — sorti TEL QUEL de vue-3d.tsx (aucun changement de
 * comportement à l'écran). Réutilisé hors écran par vues-3d-hors-ecran.ts (dossier de plans).
 *
 * Aucune géométrie ici : on dessine les boîtes de `construireScene3d` (lib/fiches/scene-3d.ts).
 * Rendu à la demande (pas de boucle d'animation).
 *
 * ⚠️ Ce module importe three.js : il ne doit être atteint QUE par des imports différés
 * (vue-3d.tsx via next/dynamic, vues-3d-hors-ecran.ts via import()).
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { EtatDessin } from "@/lib/fiches/geometrie";
import type { Materiau, Scene3d } from "@/lib/fiches/scene-3d";
import { COULEUR_PROPOSE } from "@/lib/fiches/plan-svg";
import { trouverFini, type CategorieFini, type ChoixFinis, type Fini } from "@/lib/fiches/finis";

export type Mode = "ensemble" | "interieur";
const MM = 1 / 1000; // three.js en mètres
const HAUTEUR_YEUX = 1.6;

/** Texture dessinée (lattes, carreaux, veinage) : aucune image téléchargée. */
function texture(fini: Fini): THREE.Texture | null {
  if (!fini.motif || fini.motif === "uni") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = fini.couleur;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(0,0,0,0.18)";
  g.lineWidth = 2;
  if (fini.motif === "carreaux") {
    for (let i = 0; i <= 256; i += 128) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  } else if (fini.motif === "lattes") {
    for (let y = 0; y <= 256; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
    for (let y = 0; y < 256; y += 32) { const x = ((y * 37) % 200) + 20; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); }
  } else {
    g.strokeStyle = "rgba(0,0,0,0.08)";
    for (let y = 6; y < 256; y += 11) { g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + 4, 170, y - 4, 256, y + 2); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function materiauStandard(m: Materiau, finis: ChoixFinis): THREE.MeshStandardMaterial {
  const fini = (cat: CategorieFini) => trouverFini(cat, finis[cat]);
  const depuisFini = (f: Fini) => new THREE.MeshStandardMaterial({ color: f.couleur, roughness: f.rugosite, metalness: f.metal ?? 0, map: texture(f) });
  switch (m) {
    case "armoire": return depuisFini(fini("armoires"));
    case "comptoir": return depuisFini(fini("comptoir"));
    case "mur": return new THREE.MeshStandardMaterial({ color: "#f1efe9", roughness: 0.9 });
    case "electro": return new THREE.MeshStandardMaterial({ color: "#c9ccd0", roughness: 0.35, metalness: 0.6 });
    case "cuve": return new THREE.MeshStandardMaterial({ color: "#4b5563", roughness: 0.3, metalness: 0.5 });
    case "sanitaire": return new THREE.MeshStandardMaterial({ color: "#fbfbfb", roughness: 0.2 });
    case "radiateur": return new THREE.MeshStandardMaterial({ color: "#e5e7eb", roughness: 0.5 });
    case "vitre": return new THREE.MeshStandardMaterial({ color: "#9fd3ff", roughness: 0.05, transparent: true, opacity: 0.35 });
    case "porte": return new THREE.MeshStandardMaterial({ color: "#8b5a2b", roughness: 0.6, transparent: true, opacity: 0.45 });
    default: return new THREE.MeshStandardMaterial({ color: "#a3a3a3", roughness: 0.6 });
  }
}

/** Arêtes : même code que le plan 2D — trait (confirmé), pointillé ambre (estimé), pointillé gris (supposé). */
function materiauAretes(etat: EtatDessin, propose = false): THREE.LineBasicMaterial {
  // Proposé (variante) : 3e style, fuchsia en trait long — comme sur le plan 2D.
  if (propose) return new THREE.LineDashedMaterial({ color: COULEUR_PROPOSE, dashSize: 0.12, gapSize: 0.03 });
  if (etat === "CONFIRMEE") return new THREE.LineBasicMaterial({ color: "#1f2937", transparent: true, opacity: 0.55 });
  if (etat === "ESTIMEE") return new THREE.LineDashedMaterial({ color: "#b45309", dashSize: 0.06, gapSize: 0.04 });
  return new THREE.LineDashedMaterial({ color: "#9ca3af", dashSize: 0.03, gapSize: 0.04 });
}

export class Moteur {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  controls: OrbitControls;
  groupe = new THREE.Group();
  murs: { mesh: THREE.Mesh; aretes: THREE.LineSegments; n: [number, number] }[] = [];
  plafond: THREE.Mesh | null = null;
  mode: Mode = "ensemble";
  sc: Scene3d | null = null;
  private observateur: ResizeObserver;
  private sansPlafond: boolean;

  constructor(
    private hote: HTMLDivElement,
    /**
     * captureActivee (inactive par défaut) : le tampon de dessin est conservé (preserveDrawingBuffer)
     * pour pouvoir lire l'image, et la densité est fixée à 1 — l'image fait exactement la taille de
     * l'hôte, quel que soit l'écran. Sert au rendu HORS ÉCRAN du dossier de plans.
     * sansPlafond (inactive par défaut) : aucun plafond, même en vue intérieure. Réservé aux vues
     * capturées pour le PDF (décision d'Jean) ; l'écran garde son plafond.
     */
    options: { captureActivee?: boolean; sansPlafond?: boolean } = {},
  ) {
    this.sansPlafond = options.sansPlafond === true;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: options.captureActivee === true });
    this.renderer.setPixelRatio(options.captureActivee ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.setAttribute("aria-label", "Vue 3D de la pièce — glisser pour pivoter");
    this.renderer.domElement.style.touchAction = "none";
    hote.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color("#eef0f3");
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 2.6));
    const soleil = new THREE.DirectionalLight(0xffffff, 1.4);
    soleil.position.set(4, 8, 6);
    this.scene.add(soleil);
    this.scene.add(this.groupe);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.rendre());
    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(hote);
    this.redimensionner();
  }

  redimensionner() {
    const w = this.hote.clientWidth, h = this.hote.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.rendre();
  }

  private vider() {
    this.groupe.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((x) => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); });
    });
    this.groupe.clear();
    this.murs = [];
    this.plafond = null;
  }

  reconstruire(sc: Scene3d, finis: ChoixFinis) {
    this.vider();
    this.sc = sc;
    // Sol (contour du plan) avec le fini choisi.
    const forme = new THREE.Shape(sc.sol.map(([x, z]) => new THREE.Vector2(x * MM, z * MM)));
    const solGeo = new THREE.ShapeGeometry(forme);
    solGeo.rotateX(Math.PI / 2);
    const plancher = trouverFini("plancher", finis.plancher);
    const solMat = new THREE.MeshStandardMaterial({ color: plancher.couleur, roughness: plancher.rugosite, map: texture(plancher), side: THREE.DoubleSide });
    if (solMat.map) solMat.map.repeat.set(1.2, 1.2);
    this.groupe.add(new THREE.Mesh(solGeo, solMat));
    // Plafond : seulement en vue intérieure (sinon la pièce serait fermée) — jamais avec sansPlafond.
    if (!this.sansPlafond) {
      const plafond = new THREE.Mesh(solGeo.clone(), new THREE.MeshStandardMaterial({ color: "#fafafa", roughness: 1, side: THREE.DoubleSide }));
      plafond.position.y = sc.plafond.mm * MM;
      plafond.visible = this.mode === "interieur";
      this.plafond = plafond;
      this.groupe.add(plafond);
    }

    for (const b of sc.boites) {
      const geo = new THREE.BoxGeometry(b.taille[0] * MM, b.taille[1] * MM, b.taille[2] * MM);
      const mesh = new THREE.Mesh(geo, materiauStandard(b.materiau, finis));
      mesh.position.set(b.centre[0] * MM, b.centre[1] * MM, b.centre[2] * MM);
      mesh.rotation.y = b.angle;
      const aretes = new THREE.LineSegments(new THREE.EdgesGeometry(geo), materiauAretes(b.etat, b.propose));
      aretes.computeLineDistances();
      mesh.add(aretes);
      this.groupe.add(mesh);
      if (b.materiau === "mur" && b.normaleExterieure) {
        (mesh.material as THREE.MeshStandardMaterial).transparent = true;
        this.murs.push({ mesh, aretes, n: b.normaleExterieure });
      }
    }
    this.rendre();
  }

  /**
   * sens (vue intérieure seulement) : 1 = la vue de l'écran (debout vers l'avant, regard vers le fond) ;
   * -1 = son MIROIR exact par rapport au centre de la pièce (même œil 1,6 m, même champ 70°, même
   * hauteur de regard 1,25 m), qui montre le mur resté derrière la caméra. L'écran n'utilise que 1.
   */
  cadrer(mode: Mode, sens: 1 | -1 = 1) {
    this.mode = mode;
    const sc = this.sc;
    if (!sc) return;
    const [cx, , cz] = sc.centre.map((v) => v * MM);
    const t = sc.taille * MM;
    if (this.plafond) this.plafond.visible = mode === "interieur";
    if (mode === "ensemble") {
      // Écran en portrait (téléphone) : on recule pour que toute la pièce tienne dans la largeur.
      const recul = Math.max(1, 1 / this.camera.aspect);
      this.camera.fov = 50;
      this.controls.enableZoom = this.controls.enablePan = true;
      this.controls.minDistance = 1;
      this.controls.maxDistance = t * 4;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.05; // jamais sous le plancher
      this.controls.rotateSpeed = 1;
      this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; // pincer = zoomer
      this.controls.target.set(cx, 0.9, cz);
      this.camera.position.set(cx + t * 0.75 * recul, t * 0.95 * recul, cz + t * 1.05 * recul);
    } else {
      // Debout vers l'avant de la pièce, à hauteur des yeux, regard vers le fond :
      // on embrasse la pièce, puis on regarde autour de soi.
      const profondeur = sc.etendue[1] * MM;
      const oeil = new THREE.Vector3(cx, HAUTEUR_YEUX, cz + sens * profondeur * 0.32);
      const regard = new THREE.Vector3(cx, 1.25, cz - sens * profondeur * 0.25).sub(oeil).normalize().multiplyScalar(0.05);
      this.camera.fov = 70;
      this.controls.enableZoom = this.controls.enablePan = false;
      this.controls.minDistance = this.controls.maxDistance = 0.05;
      this.controls.maxPolarAngle = Math.PI - 0.1;
      this.controls.rotateSpeed = -0.45; // glisser = tourner la tête
      // Deux doigts : DOLLY_ROTATE (zoom désactivé ici) → la rotation suit le POINT MILIEU des doigts,
      // immobile pendant un pincement. Avec DOLLY_PAN, le 1er doigt posé lançait une rotation que le
      // 2e doigt n'interrompait pas (zoom et déplacement désactivés) : pincer faisait tourner la vue.
      this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
      this.camera.position.copy(oeil);
      this.controls.target.copy(oeil).add(regard);
    }
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.rendre();
  }

  rendre() {
    // Vue d'ensemble : les murs entre la caméra et la pièce deviennent transparents (maison de poupée).
    if (this.sc) {
      const c = this.sc.centre;
      const dx = this.camera.position.x - c[0] * MM, dz = this.camera.position.z - c[2] * MM;
      const d = Math.hypot(dx, dz) || 1;
      for (const w of this.murs) {
        const devant = this.mode === "ensemble" && (w.n[0] * dx + w.n[1] * dz) / d > 0.25;
        (w.mesh.material as THREE.MeshStandardMaterial).opacity = devant ? 0.1 : 1;
        (w.mesh.material as THREE.MeshStandardMaterial).depthWrite = !devant;
        w.aretes.visible = !devant;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Dessine la vue courante puis renvoie l'image du canevas (data URL PNG). Exige captureActivee. */
  capturerPng(): string {
    this.rendre();
    return this.renderer.domElement.toDataURL("image/png");
  }

  detruire() {
    this.observateur.disconnect();
    this.controls.dispose();
    this.vider();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
