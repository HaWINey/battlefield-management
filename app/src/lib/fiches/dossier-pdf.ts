/**
 * Dossier de plans → PDF (Buffer), SERVEUR seulement. Rien n'est écrit sur disque.
 */

import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { DossierPlansPdf } from "@/lib/pdf/dossier-plans-pdf";
import { preparerDossier, type CibleDossier, type DonneesDossier } from "./dossier";
import type { UniteAffichage } from "./unites";
import type { Scene3d } from "./scene-3d";
import type { ChoixFinis } from "./finis";
import { validerVues } from "./dossier-vues";
import type { Identite } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";

export async function rendreDossierPdf(d: DonneesDossier, identite: Identite): Promise<Buffer> {
  const b = await renderToBuffer(createElement(DossierPlansPdf, { d, identite }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return Buffer.from(b);
}

/**
 * Étape « scènes » : pour chaque page de plan qui existera, sa clé, son titre et sa scène 3D
 * (construite ICI, par la même fonction que l'écran). Le navigateur ne fait que dessiner.
 */
export async function scenesDossierPlans(
  cible: CibleDossier,
  unite: UniteAffichage,
): Promise<null | { cle: string; titre: string; scene: Scene3d; finis: ChoixFinis }[]> {
  const d = await preparerDossier(cible, unite, { imagesDesPlans: false }); // les images des plans ne servent pas ici
  if (!d) return null;
  return d.plans.map((p) => ({ cle: p.cle, titre: p.titre, scene: p.scene, finis: p.finis }));
}

/**
 * null : lead / client introuvable. `{ vide: true }` : aucune fiche de mesures.
 * `vues` (facultatif) : vues 3D envoyées par le navigateur — validées et RE-ENCODÉES par
 * validerVues ; seules les clés produites ici sont retenues. Lève RefusVues (400 / 413).
 */
export async function genererDossierPlans(
  cible: CibleDossier,
  unite: UniteAffichage,
  vues?: unknown,
): Promise<null | { vide: true } | { vide: false; pdf: Buffer; nomFichier: string; pages: number }> {
  const d = await preparerDossier(cible, unite);
  if (!d) return null;
  if (!d.pieces.length) return { vide: true };
  const parCle = await validerVues(vues, new Set(d.plans.map((p) => p.cle)));
  for (const p of d.plans) {
    const v = parCle.get(p.cle);
    if (v?.length) p.vues3d = v;
  }
  const pdf = await rendreDossierPdf(d, await getIdentite());
  const nom = d.client.nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "_") || "client";
  return { vide: false, pdf, nomFichier: `Dossier_de_plans_${nom}.pdf`, pages: 2 + d.plans.length + d.plans.filter((p) => p.vues3d?.length).length };
}
