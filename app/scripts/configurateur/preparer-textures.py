#!/usr/bin/env python3
"""
Prépare les textures PBR du configurateur 3D (volet « matériaux PBR ») à partir de jeux CC0 1K
d'ambientCG et de Poly Haven : albédo désaturé et normalisé (luminance moyenne réglée sur celle des
textures procédurales de textures.ts, pour que la couleur du fini reste fidèle), carte normale au format
OpenGL (celui de three.js), carte de rugosité RELATIVE (moyenne notée dans le manifeste : le moteur
divise la rugosité du fini par cette moyenne). Tout est sans couture (calculs en enroulement).

Pourquoi Python et pas sharp : sharp exige Node ≥ 20, le serveur a Node 18. PIL + numpy suffisent.

Usage :
  python3 scripts/configurateur/preparer-textures.py <dossier-sources> [<dossier-sortie>]
    <dossier-sources> : téléchargements (créé au besoin ; les jeux manquants sont téléchargés)
    <dossier-sortie>  : défaut app/public/3d/textures
Écrit <sortie>/<nom>/{albedo,normal,rugosite}.jpg et <sortie>/manifeste.json (copie des réglages
à reporter dans src/lib/configurateur-3d/materials/pbr.ts).
"""

import io
import json
import os
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__))
SOURCES = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else None
SORTIE = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(ICI, "..", "..", "public", "3d", "textures")
if not SOURCES:
    sys.exit(__doc__)
UA = {"User-Agent": "configurateur-textures"}

# --- Téléchargement -----------------------------------------------------------------------------------

def ambientcg(ident: str) -> dict:
    """Jeu ambientCG 1K-JPG : {couleur, normal, rugosite, hauteur} (chemins)."""
    dossier = os.path.join(SOURCES, ident)
    if not os.path.isdir(dossier) or not os.listdir(dossier):
        os.makedirs(dossier, exist_ok=True)
        url = f"https://ambientcg.com/get?file={ident}_1K-JPG.zip"
        donnees = urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()
        with zipfile.ZipFile(io.BytesIO(donnees)) as zf:
            for m in zf.namelist():
                if m.endswith(".jpg") and "/" not in m:
                    zf.extract(m, dossier)
    f = lambda k: os.path.join(dossier, f"{ident}_1K-JPG_{k}.jpg")
    return {"couleur": f("Color"), "normal": f("NormalGL"), "rugosite": f("Roughness"), "hauteur": f("Displacement")}


def polyhaven(ident: str) -> dict:
    """Jeu Poly Haven 1k jpg : {couleur, normal, rugosite, hauteur}."""
    dossier = os.path.join(SOURCES, "ph_" + ident)
    cles = {"Diffuse": "couleur", "nor_gl": "normal", "Rough": "rugosite", "Displacement": "hauteur"}
    if not os.path.isdir(dossier) or len(os.listdir(dossier)) < 4:
        os.makedirs(dossier, exist_ok=True)
        info = json.load(urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{ident}", headers=UA)))
        for k in cles:
            url = info[k]["1k"]["jpg"]["url"]
            with open(os.path.join(dossier, k + ".jpg"), "wb") as fh:
                fh.write(urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read())
    return {v: os.path.join(dossier, k + ".jpg") for k, v in cles.items()}

# --- Outils d'image -----------------------------------------------------------------------------------

def lire_gris(chemin: str) -> np.ndarray:
    return np.asarray(Image.open(chemin).convert("L"), dtype=np.float64) / 255.0


def lire_rgb(chemin: str) -> np.ndarray:
    return np.asarray(Image.open(chemin).convert("RGB"), dtype=np.float64) / 255.0


def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722


def redim(a: np.ndarray, l: int, h: int) -> np.ndarray:
    """Redimensionne un tableau (gris ou RGB, 0-1)."""
    if a.shape[1] == l and a.shape[0] == h:
        return a
    if a.ndim == 2:
        im = Image.fromarray(np.clip(a * 65535, 0, 65535).astype(np.uint16))
        return np.asarray(im.resize((l, h), Image.LANCZOS), dtype=np.float64) / 65535.0
    return np.stack([redim(a[..., c], l, h) for c in range(3)], axis=-1)


def flou(a: np.ndarray, r: int) -> np.ndarray:
    """Flou boîte enroulé (sans couture), r passes de 3x3."""
    for _ in range(r):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0)) / 3
        a = (a + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 3
    return a


def albedo(gris: np.ndarray, moyenne: float, ecart: float, teinte=(1.0, 1.0, 1.0)) -> np.ndarray:
    """Albédo désaturé : luminance recentrée (moyenne cible) et contraste borné (écart type cible)."""
    g = moyenne + (gris - gris.mean()) * (ecart / max(gris.std(), 1e-4))
    rgb = np.clip(np.stack([g * teinte[0], g * teinte[1], g * teinte[2]], axis=-1), 0, 1)
    # recalage après teinte et écrêtage
    for _ in range(3):
        rgb = np.clip(rgb * (moyenne / luminance(rgb).mean()), 0, 1)
    return rgb


def rugosite_relative(r: np.ndarray, ecart: float, plancher=0.08) -> np.ndarray:
    """Rugosité relative centrée sur 0,5 (le moteur divise la rugosité du fini par la moyenne réelle)."""
    return np.clip(0.5 + (r - r.mean()) * (ecart / max(r.std(), 1e-4)), plancher, 1.0)


def normale_de_hauteur(h: np.ndarray, force: float) -> np.ndarray:
    """Carte normale OpenGL (vert = +v, haut de l'image) d'un champ de hauteur, Sobel enroulé."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2 + (np.roll(np.roll(h, -1, 1), 1, 0) - np.roll(np.roll(h, 1, 1), 1, 0)) \
        + (np.roll(np.roll(h, -1, 1), -1, 0) - np.roll(np.roll(h, 1, 1), -1, 0))
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2 + (np.roll(np.roll(h, -1, 0), 1, 1) - np.roll(np.roll(h, 1, 0), 1, 1)) \
        + (np.roll(np.roll(h, -1, 0), -1, 1) - np.roll(np.roll(h, 1, 0), -1, 1))
    gx /= 8
    gy /= 8
    # rangée qui descend = v qui diminue : dH/dv = -gy  →  n = (-dH/du, -dH/dv, 1) = (-gx, gy, 1)
    n = np.stack([-gx * force, gy * force, np.ones_like(h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def normale_fichier(chemin: str, l: int, h: int) -> np.ndarray:
    n = lire_rgb(chemin) * 2 - 1
    n = redim(n * 0.5 + 0.5, l, h) * 2 - 1
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    return n * 0.5 + 0.5


def ecrire(nom: str, fichier: str, a: np.ndarray, qualite: int) -> int:
    dossier = os.path.join(SORTIE, nom)
    os.makedirs(dossier, exist_ok=True)
    chemin = os.path.join(dossier, fichier)
    im = Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8), "L" if a.ndim == 2 else "RGB")
    im.save(chemin, "JPEG", quality=qualite, optimize=True, progressive=True, subsampling=0 if fichier == "normal.jpg" else 2)
    return os.path.getsize(chemin)

# --- Assemblages (planches, bloc de boucher) -----------------------------------------------------------

def rnd(a: float) -> float:
    """Même pseudo-hasard que textures.ts (à l'arrondi près)."""
    x = np.sin(a * 12.9898) * 43758.5453
    return float(x - np.floor(x))


def planches(src: dict, p=1024):
    """Lattes de plancher : 8 rangées sur 48 po (6 po), longueurs 0,45 à 0,95 de la tuile, comme textures.ts."""
    # bois source à fil horizontal, redimensionné pour 21,3 px/po (1024 px = 48 po ; oak_veneer_01 = 72 po en 1024)
    k = int(round(1024 * (1024 / 48) / (1024 / 72)))  # 1536
    coul = luminance(redim(np.rot90(lire_rgb(src["couleur"])), k, k))
    haut = redim(np.rot90(lire_gris(src["hauteur"])), k, k)
    rug = redim(np.rot90(lire_gris(src["rugosite"])), k, k)
    C = np.zeros((p, p)); H = np.zeros((p, p)); R = np.zeros((p, p)); J = np.ones((p, p))
    pw = p // 8
    yy, xx = np.mgrid[0:pw, 0:p]
    for r in range(8):
        x = -rnd(r) * p * 0.6
        k_ = 0
        bornes = []
        while x < p:
            L = p * (0.45 + rnd(r * 31 + k_) * 0.5)
            bornes.append((x, L, k_))
            x += L
            k_ += 1
        # la dernière latte finit pile au bord (enroulement) : on l'étire jusqu'à p + début
        x0 = bornes[0][0]
        dernier = bornes[-1]
        bornes[-1] = (dernier[0], p + x0 - dernier[0], dernier[2])
        for (bx, L, kk) in bornes:
            sx = int(rnd(r * 53 + kk * 7) * k)
            sy = int(rnd(r * 71 + kk * 13) * k)
            ton = (rnd(r * 17 + kk) - 0.5) * 0.10  # ± 5 % comme textures.ts (±12/225)
            idx_x = np.arange(int(np.floor(bx)), int(np.ceil(bx + L)))
            dans = idx_x[(idx_x >= bx) & (idx_x < bx + L)]
            cx = dans % p
            lx = (dans - bx)
            sxs = (sx + dans) % k
            for ry in range(pw):
                syy = (sy + ry) % k
                C[r * pw + ry, cx] = coul[syy, sxs] + ton
                H[r * pw + ry, cx] = haut[syy, sxs]
                R[r * pw + ry, cx] = rug[syy, sxs]
            # profil du joint de bout (micro-chanfrein 2 px)
            d_bout = np.minimum(lx, L - lx)
            J[r * pw:(r + 1) * pw, cx] = np.minimum(J[r * pw:(r + 1) * pw, cx], np.clip(d_bout / 2.5, 0, 1)[None, :])
        # joint de rive (entre rangées)
        d_rive = np.minimum(np.arange(pw) + 0.5, pw - np.arange(pw) - 0.5)
        J[r * pw:(r + 1) * pw, :] = np.minimum(J[r * pw:(r + 1) * pw, :], np.clip(d_rive / 2.5, 0, 1)[:, None])
    prof = np.sqrt(J)  # bord arrondi
    alb = albedo(C * (0.72 + 0.28 * prof), 0.87, 0.075, (1.0, 0.982, 0.955))
    hauteur = (H - H.mean()) * 0.6 + prof * 1.0
    nrm = normale_de_hauteur(hauteur, 3.0)
    rg = rugosite_relative(R, 0.07)
    rg = rg * prof + 1.0 * (1 - prof)  # joints mats
    return alb, nrm, rg


def boucher(src: dict, p=1024):
    """Bloc de boucher : 12 lattes verticales sur 36 po (3 po), fil vertical, comme textures.ts."""
    k = 1024  # Wood049 = 80 cm ≈ 31,5 po en 1024 px ; 1024 px = 36 po ici → échelle ~0,9 (on garde 1:1)
    coul = luminance(np.rot90(lire_rgb(src["couleur"])))
    haut = np.rot90(lire_gris(src["hauteur"]))
    rug = np.rot90(lire_gris(src["rugosite"]))
    C = np.zeros((p, p)); H = np.zeros((p, p)); R = np.zeros((p, p)); J = np.ones((p, p))
    n = 12
    w = p / n
    lignes = np.arange(p)
    for i in range(n):
        x0, x1 = i * w, (i + 1) * w
        cols = np.arange(int(np.ceil(x0)), int(np.ceil(x1)))
        sx = int(rnd(i * 37) * k)
        sy = int(rnd(i * 59) * k)
        ton = (rnd(i) - 0.5) * 0.22
        sxs = (sx + cols - cols[0]) % k
        sys_ = (sy + lignes) % k
        C[:, cols] = coul[np.ix_(sys_, sxs)] + ton
        H[:, cols] = haut[np.ix_(sys_, sxs)]
        R[:, cols] = rug[np.ix_(sys_, sxs)]
        d = np.minimum(cols + 0.5 - x0, x1 - cols - 0.5)
        J[:, cols] = np.clip(d / 1.5, 0, 1)[None, :]
    prof = np.sqrt(J)
    alb = albedo(C * (0.7 + 0.3 * prof), 0.87, 0.075, (1.0, 0.982, 0.955))
    hauteur = (H - H.mean()) * 0.5 + prof * 0.8
    nrm = normale_de_hauteur(hauteur, 2.0)
    rg = rugosite_relative(R, 0.06)
    return alb, nrm, rg

# --- Jeux ------------------------------------------------------------------------------------------------

def main():
    os.makedirs(SOURCES, exist_ok=True)
    manifeste = {}
    poids = 0

    def sortir(nom, alb, nrm, rg, pouces, normalScale, tailles, q=(84, 88, 82)):
        nonlocal poids
        la, ha = tailles["albedo"]
        a = redim(alb, la, ha)
        poids += ecrire(nom, "albedo.jpg", a, q[0])
        entree = {"pouces": pouces, "moyenneAlbedo": round(float(luminance(a).mean()), 4)}
        if nrm is not None:
            ln, hn = tailles["normal"]
            n = redim(nrm, ln, hn)
            n = (n * 2 - 1); n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6); n = n * 0.5 + 0.5
            poids += ecrire(nom, "normal.jpg", n, q[1])
            entree["normalScale"] = normalScale
        lr, hr = tailles["rugosite"]
        r = redim(rg, lr, hr)
        poids += ecrire(nom, "rugosite.jpg", r, q[2])
        entree["moyenneRugosite"] = round(float(r.mean()), 4)
        manifeste[nom] = entree
        print(f"{nom:12s} albédo {entree['moyenneAlbedo']:.3f}  rugosité moy. {entree['moyenneRugosite']:.3f}")

    # Quartz blanc fin : Marble021 (ambientCG). Poli : pas de relief, seulement la brillance variable.
    s = ambientcg("Marble021")
    sortir("quartz", albedo(flou(lire_gris(s["couleur"]), 1), 0.96, 0.022, (1.0, 1.0, 0.997)), None,
           rugosite_relative(flou(lire_gris(s["rugosite"]), 2), 0.07), 60, 0,
           {"albedo": (1024, 1024), "rugosite": (512, 512)})

    # Quartz veiné (quartzBold) : PAS de fichier (décision du 2026-12-03) ; ses grosses veines restent dessinées
    # (textures.ts) et il reprend la brillance du quartz (pbr.ts, JEUX_PBR.quartzBold).

    # Béton lisse : Concrete034 (ambientCG, 110 x 55 cm, image 2:1).
    s = ambientcg("Concrete034")
    sortir("concrete", albedo(lire_gris(s["couleur"]), 0.90, 0.035, (1.0, 1.0, 0.99)),
           normale_fichier(s["normal"], 1024, 512), rugosite_relative(lire_gris(s["rugosite"]), 0.08),
           [43.3, 21.65], 0.3, {"albedo": (1024, 512), "normal": (1024, 512), "rugosite": (512, 256)})

    # Plâtre peint (murs) : white_plaster_02 (Poly Haven, 1 m). Sert aussi à la peinture des armoires (pbr.ts).
    s = polyhaven("white_plaster_02")
    sortir("platre", albedo(lire_gris(s["couleur"]), 0.95, 0.012, (1.0, 0.997, 0.99)),
           normale_fichier(s["normal"], 1024, 1024), rugosite_relative(lire_gris(s["rugosite"]), 0.05),
           39.4, 0.6, {"albedo": (512, 512), "normal": (1024, 1024), "rugosite": (256, 256)})

    # Grain de bois (armoires, bois) : oak_veneer_01 (Poly Haven, 1,83 m), fil horizontal comme textures.ts.
    s = polyhaven("oak_veneer_01")
    coul = np.rot90(lire_gris(s["couleur"]))
    sortir("grain", albedo(coul, 0.90, 0.06, (1.0, 0.982, 0.955)),
           np.rot90(normale_fichier(s["normal"], 1024, 1024)).copy(), rugosite_relative(np.rot90(lire_gris(s["rugosite"])), 0.06),
           72, 0.8, {"albedo": (1024, 1024), "normal": (1024, 1024), "rugosite": (512, 512)})

    # Plancher en lattes : assemblé depuis oak_veneer_01 (même disposition que textures.ts).
    alb, nrm, rg = planches(s)
    sortir("planks", alb, nrm, rg, 48, 1.0, {"albedo": (1024, 1024), "normal": (1024, 1024), "rugosite": (512, 512)})

    # Bloc de boucher : assemblé depuis Wood049 (ambientCG).
    alb, nrm, rg = boucher(ambientcg("Wood049"))
    sortir("butcher", alb, nrm, rg, 36, 1.0, {"albedo": (1024, 1024), "normal": (1024, 1024), "rugosite": (512, 512)})

    with open(os.path.join(SORTIE, "manifeste.json"), "w") as fh:
        json.dump(manifeste, fh, indent=1, ensure_ascii=False)
    print(f"poids total : {poids / 1e6:.2f} Mo")


main()
