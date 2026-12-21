/**
 * Aperçu pour Claude et l'éditeur : plan vu de haut (PNG, toujours disponible), captures 3D de la version
 * courante (envoyées par l'éditeur), rendu IA depuis une capture, renvoi de la coquille vers la fiche.
 */

import sharp from "sharp";
import { imagePourMcp, type ImageMcp } from "@/lib/rendus/voir";
import { lancerRendu, enregistrerRendu } from "@/lib/rendus/ia";
import { prismaOrg } from "@/lib/organisation/db";
import type { SessionUser } from "@/lib/session";
import { planSvg } from "../plan-svg";
import { completerChoix, type Choix } from "../scene/schema";
import { texteChoix } from "../scene/client";
import { apparenceClient } from "../scene/menu-client";
import { geometrieMur } from "../build";
import { capturerVersion, imageRealisteServeur, rendreSurServeur, renduServeurActif, VUE_IMAGE_REALISTE } from "./rendu-gpu";
import { capturesCourantes, catalogueOrg, chargerConfigurateur, choixDeLigne, choixRecus, ErreurConfigurateur, lienClient, lienEditeur, notesOuvertes, partageActif } from "./service";

export async function planPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).png({ compressionLevel: 9 }).toBuffer();
}

export interface Apercu {
  lien: string;
  version: number;
  vuesDisponibles: string[];
  captures3d: string[];
  remarque?: string;
  _images: ImageMcp[];
}

/** Plan vu de haut + captures 3D (vues demandées) de la version courante. */
export async function apercuConfigurateur(id: string, opts: { vues?: string[]; choix?: Partial<Choix> | null; sansPlan?: boolean; realiste?: boolean; /** Soir : vues rendues par le serveur dans l'ambiance du soir (éclairage des armoires, luminaires). */ ambiance?: "jour" | "soir" } = {}): Promise<Apercu> {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const notes = (await notesOuvertes(id)).map((n) => ({ numero: n.numero, x: n.x, y: n.y, statut: n.statut }));
  const choix = completerChoix(c.scene, opts.choix ?? null);
  const images: ImageMcp[] = [];
  if (!opts.sansPlan) images.push(await imagePourMcp(await planPng(planSvg(c.scene, choix, { notes, largeurPx: 1400 })), "Plan vu de haut"));
  const voulues = opts.vues?.length ? new Set(opts.vues) : null;
  const avecChoix = !!(opts.choix && (Object.keys(opts.choix.variantes ?? {}).length || Object.keys(opts.choix.finis ?? {}).length || Object.keys(opts.choix.styles ?? {}).length));
  const gpu = renduServeurActif();
  const soir = opts.ambiance === "soir";
  const notesRendu: string[] = [];
  let captures: { vue: string; png: Buffer }[] = [];
  if ((avecChoix || soir) && gpu) {
    // vues rendues par la carte du serveur AVEC les choix demandés (rien d'enregistré)
    const ids = c.scene.vues.map((v) => v.id).filter((v) => !voulues || voulues.has(v)).slice(0, 4);
    const r = await rendreSurServeur(id, ids.map((vue) => ({ vue })), { choix: avecChoix ? opts.choix : null, ...(soir ? { ambiance: "soir" as const } : {}) });
    if (r) captures = r.images.map((x) => ({ vue: x.vue, png: x.png }));
    else notesRendu.push("Rendu serveur indisponible : vues 3D avec les choix par défaut.");
  }
  if (!captures.length) {
    captures = (await capturesCourantes(id)).filter((x) => x.vue !== VUE_IMAGE_REALISTE && (!voulues || voulues.has(x.vue)));
    const manque = c.scene.vues.some((v) => (!voulues || voulues.has(v.id)) && !captures.some((x) => x.vue === v.id));
    if (manque && gpu && (await capturerVersion(id)).length) captures = (await capturesCourantes(id)).filter((x) => x.vue !== VUE_IMAGE_REALISTE && (!voulues || voulues.has(x.vue)));
  }
  const choixRendus = (avecChoix || soir) && gpu && !notesRendu.length;
  for (const cap of captures.slice(0, 4)) images.push(await imagePourMcp(cap.png, `Vue 3D « ${cap.vue} » (version ${c.version}, ${choixRendus && avecChoix ? "choix demandés" : "choix par défaut"}${choixRendus && soir ? ", le soir" : ""})`));
  if (opts.realiste) {
    const vue = opts.vues?.[0] ?? null;
    const im = gpu ? await imageRealisteServeur(id, { vue, choix: avecChoix ? opts.choix : null, enregistrer: !avecChoix && !soir, ...(soir ? { ambiance: "soir" as const } : {}) }) : null;
    if (im) images.push(await imagePourMcp(im.png, `Image réaliste « ${im.vue} » (lancer de rayons sur la carte du serveur, ${Math.round(im.ms / 1000)} s)`));
    else {
      const jointe = !avecChoix && !soir ? (await capturesCourantes(id)).find((x) => x.vue === VUE_IMAGE_REALISTE) : null;
      if (jointe) images.push(await imagePourMcp(jointe.png, "Image réaliste jointe depuis l'éditeur"));
      else notesRendu.push("Image réaliste impossible pour l'instant (rendu serveur indisponible).");
    }
  }
  return {
    lien: lienEditeur(id),
    version: c.version,
    vuesDisponibles: c.scene.vues.map((v) => v.id),
    captures3d: captures.map((x) => x.vue),
    remarque: [
      !captures.length ? "Aucune capture 3D pour cette version (rendu serveur indisponible) : elles se font aussi quand quelqu'un ouvre l'éditeur (lien). Le plan vu de haut suffit pour vérifier la coquille." : null,
      avecChoix && !choixRendus ? "Le plan montre les variantes demandées ; les captures 3D montrent les choix par défaut." : null,
      ...notesRendu,
    ].filter(Boolean).join(" ") || undefined,
    _images: images,
  };
}

/**
 * Ce que le client verra à l'ouverture de sa page, pour la version COURANTE : textes, vue et ambiance de départ, vues
 * offertes, menu (sections dans l'ordre, ouverte au départ, résumé du choix par défaut), choix par défaut en clair, et
 * images des premières vues du client (vue de départ en premier) rendues par la carte du serveur avec les choix par
 * défaut et l'ambiance de départ. Le lien actif peut montrer une version plus ancienne (signalé).
 */
export async function apercuClient(id: string, opts: { images?: number } = {}) {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const catalogue = await catalogueOrg();
  const apparence = apparenceClient(c.scene, catalogue);
  const choix = completerChoix(c.scene, null);
  const p = partageActif(c.partages);
  const n = Math.max(0, Math.min(4, opts.images ?? 2));
  const ids = apparence.vues.slice(0, n).map((v) => v.id);
  const images: ImageMcp[] = [];
  const remarques: string[] = [];
  if (ids.length) {
    const r = renduServeurActif() ? await rendreSurServeur(id, ids.map((vue) => ({ vue })), { ambiance: apparence.ambiance }) : null;
    let caps: { vue: string; png: Buffer }[] = r ? r.images.map((x) => ({ vue: x.vue, png: x.png })) : [];
    if (!caps.length) {
      caps = (await capturesCourantes(id)).filter((x) => ids.includes(x.vue)).sort((a, b) => ids.indexOf(a.vue) - ids.indexOf(b.vue));
      remarques.push(caps.length ? "Rendu serveur indisponible : captures de l'éditeur (ambiance jour)." : "Aucune image : rendu serveur indisponible et pas de capture pour cette version.");
    }
    for (const cap of caps) images.push(await imagePourMcp(cap.png, `Le client verra « ${cap.vue} »${cap.vue === apparence.vueDepart?.id ? " (vue de départ)" : ""}, ${apparence.ambiance}, choix par défaut`));
  }
  if (p && p.versionFigee !== c.version) remarques.push(`Le lien client actif montre la version ${p.versionFigee} (courante : ${c.version}) : configurateur_partager pour lui donner cette version.`);
  return {
    version: c.version,
    lienClient: p ? lienClient(p.token) : null,
    lienClientVersion: p?.versionFigee ?? null,
    ...apparence,
    choixParDefaut: texteChoix(c.scene, catalogue, choix),
    remarque: remarques.join(" ") || undefined,
    _images: images,
  };
}

/** Rendu IA photoréaliste à partir de la capture 3D d'une vue, avec les finis choisis (derniers choix reçus, sinon défaut). */
export async function versRendu(user: SessionUser, id: string, opts: { vue?: string | null; consigne?: string | null; qualite?: string | null; enregistrer?: boolean }) {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  let captures = await capturesCourantes(id);
  if (!captures.some((x) => x.vue !== VUE_IMAGE_REALISTE) && (await capturerVersion(id)).length) captures = await capturesCourantes(id);
  const cap = captures.find((x) => x.vue === (opts.vue ?? c.scene.vues[0]?.id)) ?? captures.find((x) => x.vue !== VUE_IMAGE_REALISTE) ?? captures[0];
  if (!cap) throw new ErreurConfigurateur("Pas de capture 3D pour la version courante (rendu serveur indisponible) : ouvrir l'éditeur une fois (les captures se font toutes seules), puis recommencer.");
  const recus = await choixRecus(id);
  const choix = recus[0] ? choixDeLigne(c.scene, recus[0]) : completerChoix(c.scene, null);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const finis = texteChoix(c.scene, catalogue, choix);
  const prompt = [
    "Transforme cette maquette 3D d'une pièce rénovée en photo d'intérieur photoréaliste, prise avec un appareil professionnel, lumière naturelle douce.",
    "Garde EXACTEMENT la disposition, les proportions, l'emplacement des armoires, des électroménagers, des fenêtres et le point de vue de la caméra.",
    `Matériaux et couleurs : ${finis.join(" ; ")}.`,
    "Portes d'armoires de style shaker. Pas de personnes, pas de texte.",
    opts.consigne?.trim() ?? "",
  ].filter(Boolean).join(" ");
  const r = await lancerRendu(user, { photo: cap.png, prompt, tache: "", qualite: opts.qualite ?? undefined });
  if (!r.ok) throw new ErreurConfigurateur(r.error);
  const sortie = (r.reponse as { output?: unknown }).output;
  const url = typeof sortie === "string" ? sortie : Array.isArray(sortie) && typeof sortie[0] === "string" ? sortie[0] : null;
  let documentId: string | null = null;
  if (opts.enregistrer !== false && url && (c.leadId || c.clientId || c.projectId)) {
    const e = await enregistrerRendu(user, { url, ...(c.leadId ? { leadId: c.leadId } : c.clientId ? { clientId: c.clientId } : { projectId: c.projectId! }), plancheId: c.plancheId ?? undefined });
    if (e.ok) documentId = e.id;
  }
  return { ok: true, vue: cap.vue, rendu: url, documentId, coutUsd: (r.reponse as { coutUsd?: unknown }).coutUsd ?? null, prompt };
}

/**
 * Renvoie les corrections de la coquille dans la fiche de mesures source : longueur des murs créés depuis la fiche
 * (id « m-<ref> »). Les ouvertures restent dans le configurateur (rapportées dans le résumé). Approuvé par l'admin.
 */
export async function versFiche(id: string): Promise<{ murs: string[]; ignores: string[] }> {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  if (!c.ficheId) throw new ErreurConfigurateur("Ce configurateur ne vient pas d'une fiche de mesures.");
  const { db } = await prismaOrg();
  const fiche = await db.fichePiece.findUnique({ where: { id: c.ficheId }, include: { murs: { orderBy: { ordre: "asc" } } } });
  if (!fiche) throw new ErreurConfigurateur("Fiche de mesures introuvable.");
  const murs: string[] = [], ignores: string[] = [];
  // la saisie donne aux murs des ref « m1, m2… » dans l'ordre (lib/fiches/donnees.ts)
  for (const [i, mp] of fiche.murs.entries()) {
    const m = c.scene.murs.find((x) => x.id === `m-m${i + 1}` || x.id === `m-${mp.id}`);
    if (!m) { ignores.push(`Mur ${i + 1} : absent du configurateur`); continue; }
    const mm = Math.round(geometrieMur(m).L * 25.4);
    if (mp.longueurMm != null && Math.abs(mp.longueurMm - mm) < 3) continue;
    await db.murPiece.update({ where: { id: mp.id }, data: { longueurMm: mm, longueurEtat: "ESTIMEE" } });
    murs.push(`Mur ${i + 1}${mp.nom ? ` (${mp.nom})` : ""} : ${mp.longueurMm ?? "?"} → ${mm} mm`);
  }
  const ouv = c.scene.murs.reduce((n, m) => n + (m.ouvertures?.length ?? 0), 0);
  if (ouv) ignores.push(`${ouv} ouverture(s) gardée(s) dans le configurateur seulement (à reporter à la main dans la fiche au besoin)`);
  return { murs, ignores };
}
