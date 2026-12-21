/**
 * Textures procédurales (canvas), générées au besoin et gardées en cache. Grises : la couleur du fini les teinte.
 * Navigateur seulement (document.createElement("canvas")). Repris du configurateur de référence (pilote Démo).
 */

import * as THREE from "three";

const cache = new Map<string, THREE.Texture>();

function rnd(a: number): number {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}
const cl = (v: number) => Math.max(0, Math.min(255, v | 0));

/** Texture d'un canvas, répétée tous les `pouces` (les UV des boîtes sont en pouces). */
function canvasTex(nom: string, px: number, dessiner: (g: CanvasRenderingContext2D, p: number) => void, pouces: number): THREE.Texture {
  const deja = cache.get(nom);
  if (deja) return deja;
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d")!;
  dessiner(g, px);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / pouces, 1 / pouces);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(nom, t);
  return t;
}

function grain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, dense: number) {
  for (let i = 0; i < dense; i++) {
    const yy = y + rnd(seed + i) * h, a = 0.04 + rnd(seed + i * 3) * 0.08, amp = 1 + rnd(seed + i * 7) * 3, f = 0.01 + rnd(seed + i * 5) * 0.03;
    g.strokeStyle = `rgba(60,40,20,${a})`;
    g.lineWidth = 0.6 + rnd(seed + i * 11) * 1.2;
    g.beginPath();
    for (let xx = x; xx <= x + w; xx += 6) {
      const yv = yy + Math.sin(xx * f + seed) * amp;
      if (xx === x) g.moveTo(xx, yv); else g.lineTo(xx, yv);
    }
    g.stroke();
  }
}

function pixels(nom: string, px: number, pouces: number, fn: (x: number, y: number, p: number) => [number, number, number]): THREE.Texture {
  return canvasTex(nom, px, (g, p) => {
    const im = g.createImageData(p, p), d = im.data;
    for (let y = 0; y < p; y++) for (let x = 0; x < p; x++) {
      const c = fn(x, y, p), i = (y * p + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, pouces);
}

const GENERATEURS: Record<string, () => THREE.Texture> = {
  planks: () => canvasTex("planks", 1024, (g, p) => {
    const pw = p / 8;
    for (let r = 0; r < 8; r++) {
      let x = -rnd(r) * p * 0.6, k = 0;
      while (x < p) {
        const L = p * (0.45 + rnd(r * 31 + k) * 0.5), v = 225 + Math.floor(rnd(r * 17 + k) * 30) - 12;
        g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        g.save(); g.beginPath(); g.rect(x, r * pw, L, pw); g.clip(); g.fillRect(x, r * pw, L, pw); grain(g, x, r * pw, L, pw, r * 100 + k, 26); g.restore();
        g.fillStyle = "rgba(70,50,30,0.35)"; g.fillRect(x, r * pw, 1.5, pw);
        x += L; k++;
      }
      g.fillStyle = "rgba(70,50,30,0.3)"; g.fillRect(0, r * pw, p, 1.5);
    }
  }, 48),
  grain: () => canvasTex("grain", 512, (g, p) => { g.fillStyle = "rgb(235,232,226)"; g.fillRect(0, 0, p, p); grain(g, 0, 0, p, p, 7, 90); }, 36),
  quartz: () => canvasTex("quartz", 1024, (g, p) => {
    g.fillStyle = "rgb(250,250,249)"; g.fillRect(0, 0, p, p);
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(150,150,150,${rnd(i) * 0.06})`; g.fillRect(rnd(i * 3) * p, rnd(i * 7) * p, 1.5, 1.5); }
    g.filter = "blur(3px)";
    for (let v = 0; v < 7; v++) {
      g.strokeStyle = `rgba(140,140,145,${0.12 + rnd(v) * 0.18})`; g.lineWidth = 2 + rnd(v * 5) * 6; g.beginPath();
      let x = rnd(v * 9) * p, y = 0; g.moveTo(x, y);
      for (let s2 = 0; s2 < 6; s2++) { const nx = x + (rnd(v * 13 + s2) - 0.4) * p * 0.5, ny = y + p / 5; g.quadraticCurveTo((x + nx) / 2 + (rnd(v + s2) - 0.5) * 120, (y + ny) / 2, nx, ny); x = nx; y = ny; }
      g.stroke();
    }
    g.filter = "none";
    for (let v = 0; v < 6; v++) {
      g.strokeStyle = "rgba(120,120,125,0.25)"; g.lineWidth = 0.8; g.beginPath();
      let x = rnd(v * 19) * p, y = 0; g.moveTo(x, y);
      for (let s2 = 0; s2 < 8; s2++) { x += (rnd(v * 23 + s2) - 0.45) * 90; y += p / 8; g.lineTo(x, y); }
      g.stroke();
    }
  }, 60),
  zellige: () => canvasTex("zellige", 1024, (g, p) => {
    const tw = (p / 24) * 2.5, th = (p / 24) * 8;
    g.fillStyle = "rgb(205,200,192)"; g.fillRect(0, 0, p, p);
    let i = 0;
    for (let x = 0; x < p; x += tw) for (let y = 0; y < p; y += th) {
      i++;
      const v = 228 + Math.floor(rnd(i) * 27) - 10;
      const gr = g.createLinearGradient(x, y, x + tw, y + th);
      gr.addColorStop(0, `rgb(${v + 6},${v + 4},${v})`); gr.addColorStop(0.5, `rgb(${v - 6},${v - 8},${v - 12})`); gr.addColorStop(1, `rgb(${v + 3},${v + 1},${v - 3})`);
      g.fillStyle = gr; g.fillRect(x + 1.5, y + 1.5, tw - 3, th - 3);
      g.fillStyle = `rgba(255,255,255,${0.15 + rnd(i * 3) * 0.25})`;
      g.beginPath(); g.ellipse(x + tw * (0.3 + rnd(i * 5) * 0.4), y + th * (0.2 + rnd(i * 7) * 0.6), tw * 0.25, th * 0.12, 0, 0, 7); g.fill();
    }
  }, 24),
  carrelage: () => canvasTex("carrelage", 512, (g, p) => {
    g.fillStyle = "rgb(200,198,195)"; g.fillRect(0, 0, p, p);
    const t = p / 2;
    for (let x = 0; x < 2; x++) for (let y = 0; y < 4; y++) { const v = 232 + Math.floor(rnd(x * 4 + y) * 12); g.fillStyle = `rgb(${v},${v},${v - 2})`; g.fillRect(x * t + 1.5, (y * t) / 2 + 1.5, t - 3, t / 2 - 3); }
  }, 48),
  peinture: () => canvasTex("peinture", 256, (g, p) => {
    g.fillStyle = "rgb(244,244,244)"; g.fillRect(0, 0, p, p);
    for (let i = 0; i < 3000; i++) { const c = rnd(i) > 0.5 ? 255 : 0; g.fillStyle = `rgba(${c},${c},${c},0.025)`; g.fillRect(rnd(i * 3) * p, rnd(i * 7) * p, 2, 2); }
  }, 24),
  platre: () => canvasTex("platre", 256, (g, p) => {
    g.fillStyle = "rgb(246,245,243)"; g.fillRect(0, 0, p, p);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${rnd(i) * 0.03})`; g.fillRect(rnd(i * 3) * p, rnd(i * 7) * p, 3, 3); }
  }, 48),
  butcher: () => canvasTex("butcher", 512, (g, p) => {
    const n = 12, w = p / n;
    for (let i = 0; i < n; i++) {
      const v = 222 + rnd(i) * 30 - 12;
      g.fillStyle = `rgb(${v},${v - 3},${v - 8})`; g.fillRect(i * w, 0, w, p);
      g.save(); g.beginPath(); g.rect(i * w, 0, w, p); g.clip(); g.translate(i * w + w / 2, p / 2); g.rotate(Math.PI / 2); grain(g, -p / 2, -w / 2, p, w, i * 9, 14); g.restore();
      g.fillStyle = "rgba(60,40,20,.25)"; g.fillRect(i * w, 0, 1, p);
    }
  }, 36),
  quartzBold: () => canvasTex("quartzBold", 1024, (g, p) => {
    g.fillStyle = "rgb(251,251,250)"; g.fillRect(0, 0, p, p); g.filter = "blur(4px)";
    for (let v = 0; v < 5; v++) {
      g.strokeStyle = `rgba(120,118,115,${0.3 + rnd(v) * 0.25})`; g.lineWidth = 6 + rnd(v * 5) * 14; g.beginPath();
      let x = rnd(v * 9) * p, y = -20; g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { const nx = x + (rnd(v * 13 + k) - 0.45) * p * 0.6, ny = y + p / 4; g.bezierCurveTo(x + 80, y + 60, nx - 80, ny - 60, nx, ny); x = nx; y = ny; }
      g.stroke();
    }
    g.filter = "none";
    for (let v = 0; v < 10; v++) {
      g.strokeStyle = "rgba(110,108,105,.45)"; g.lineWidth = 1; g.beginPath();
      let x = rnd(v * 29) * p, y = 0; g.moveTo(x, y);
      for (let k = 0; k < 10; k++) { x += (rnd(v * 31 + k) - 0.45) * 80; y += p / 10; g.lineTo(x, y); }
      g.stroke();
    }
  }, 60),
  concrete: () => pixels("concrete", 256, 48, (x, y) => {
    const n = Math.sin(x * 0.05) * Math.cos(y * 0.043) * 6 + Math.sin((x + y) * 0.11) * 4 + (rnd(x * 7.1 + y * 3.3) - 0.5) * 14;
    const v = cl(232 + n); return [v, v, v - 2];
  }),
  subway: () => pixels("subway", 512, 24, (x, y, p) => {
    const h = p / 8, w = 2 * h, r = Math.floor(y / h), off = (r % 2) * h, u = (x + off) % w, vv = y % h, gr = u < 2 || vv < 2;
    const k = Math.floor((x + off) / w) + r * 31; const v = cl(244 + rnd(k) * 10 - 5 - (vv / h) * 4);
    return gr ? [205, 203, 199] : [v, v, v - 1];
  }),
  herring: () => pixels("herring", 512, 24, (x, y, p) => {
    const W = p / 4, band = Math.floor(x / W), lx = x - band * W, dd = y + (band % 2 ? W - lx : lx), P = W * 0.55, idx = Math.floor(dd / P), gr = dd % P < 2 || lx < 1.5;
    const v = cl(240 + rnd(band * 97 + idx) * 14 - 7); return gr ? [205, 202, 197] : [v, v, v - 2];
  }),
  herringWood: () => pixels("herringWood", 1024, 48, (x, y, p) => {
    const W = p / 8, band = Math.floor(x / W), lx = x - band * W, dd = y + (band % 2 ? W - lx : lx), P = W * 2.2, idx = Math.floor(dd / P), gr = dd % P < 2 || lx < 1.5;
    const base = 225 + rnd(band * 97 + idx) * 28 - 14, gn = Math.sin((dd + lx * 0.3) * 0.35 + rnd(idx) * 9) * 5; const v = base + gn;
    return gr ? [150, 125, 95] : [cl(v), cl(v - 5), cl(v - 14)];
  }),
  square: () => pixels("square", 512, 24, (x, y, p) => {
    const t = p / 6, u = x % t, vv = y % t, gr = u < 2 || vv < 2;
    const v = cl(244 + rnd(Math.floor(x / t) * 7 + Math.floor(y / t) * 13) * 8 - 4); return gr ? [208, 206, 202] : [v, v, v - 1];
  }),
  largetile: () => pixels("largetile", 512, 48, (x, y, p) => {
    const t = p / 2, u = x % t, vv = y % t, gr = u < 2 || vv < 2;
    const n = Math.sin(x * 0.04) * Math.cos(y * 0.037) * 5 + (rnd(x * 3.7 + y * 1.9) - 0.5) * 8; const v = cl(234 + n);
    return gr ? [200, 198, 194] : [v, v, v - 1];
  }),
};

export function texture(nom: string | null): THREE.Texture | null {
  if (!nom) return null;
  const g = GENERATEURS[nom];
  return g ? g() : null;
}
