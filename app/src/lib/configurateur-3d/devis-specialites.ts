/**
 * Devis technique par spécialité tiré de la 3D (H2, plan « la suite ») — module PUR.
 *
 * Même scène, même version et mêmes choix que la 3D jointe à la demande de prix (sous-traitants/conception-3d.ts), et
 * les quantités du métré (metre.ts). Une section courte par spécialité, ajoutée au devis technique proposé à l'admin
 * (travaux-specialites.ts devisTechnique) ; il la relit avant l'envoi. AUCUNE info du client : les murs sont désignés
 * par leur longueur (comme sur le plan coté), jamais par leur nom ; les zones d'armoires par « haut / bas / îlot » ;
 * le texte passe ensuite par infosClientTrouvees (préparation et envoi).
 *
 * Positions : « à X du coin gauche » = distance du coin de GAUCHE au centre de l'élément, debout dans la pièce face au
 * mur (les murs d'une scène tournent en sens horaire vu de haut : le début `de` est toujours à gauche).
 */
import { construireBoites, carteMurs, geometrieMur, modulesActifs, type Boite } from "./build";
import { completerChoix, type Choix, type ConfigScene, type Module, type Point } from "./scene/schema";
import { FAMILLE_DU_ROLE, type FiniCatalogueEntree } from "./materials/catalogue";
import { FINITIONS_PEINTURE, FORMES_POIGNEES, STYLES, STYLES_ARMOIRES } from "./scene/styles";
import { encastres, formeLuminaires } from "./scene/mobilier";
import { eclairageArmoires, lignesDevisElectricien, quantitesEclairage } from "./scene/eclairage-armoires";
import { evierDe, finiElectrosDe, integresDe, robinetDe } from "./scene/equipements";
import { styleArmoiresDe, type ZoneArmoires } from "./scene/armoires";
import { piPo } from "./plan-svg";
import { devisMoulures } from "./scene/moulures";
import { devisGadgets } from "./scene/gadgets";
import type { Metre, LigneMetre } from "./metre";
import { choixSdb } from "./scene/salle-de-bain";
import { DRAINS_DOUCHE, ENTREES_DOUCHE, FINIS_ROBINETTERIE, LUMINAIRES_VANITE, MIROIRS_VANITE, STYLES_BAIN, TYPES_TOILETTE, VASQUES_VANITE } from "./scene/salle-de-bain-liste";

/** Sections du devis (clés = familles de spécialités, voir SECTION_DE_SPECIALITE). */
export type SectionDevis = "ceramique" | "plancher" | "armoires" | "comptoirs" | "plomberie" | "electricite" | "peinture" | "moulures";

/** Spécialité de sous-traitant (sous-traitants/specialites.ts) → section du devis 3D. */
export const SECTION_DE_SPECIALITE: Record<string, SectionDevis> = {
  "Céramique / carrelage": "ceramique",
  "Fournisseur de céramique / plancher": "ceramique",
  Plancher: "plancher",
  "Ébéniste / fabricant d'armoires": "armoires",
  "Fournisseur d'armoires": "armoires",
  "Installateur d'armoires / meubles": "armoires",
  Comptoirs: "comptoirs",
  Plombier: "plomberie",
  Électricien: "electricite",
  Peintre: "peinture",
  "Menuisier de finition": "moulures",
};

const fr = (n: number, d = 1) => n.toLocaleString("fr-CA", { maximumFractionDigits: d });
const ZONES: Record<ZoneArmoires, string> = { haut: "Haut", bas: "Bas", ilot: "Îlot" };

function dansPolygone(p: Point, poly: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
const centre = (b: Boite): Point => [b.x + b.w / 2, b.y + b.d / 2];
const ligne = (m: Metre, cle: string) => m.lignes.find((l) => l.cle === cle);
const quantite = (l: LigneMetre) => `${fr(l.quantiteNette)} ${l.unite} net${l.perte ? `, ${fr(l.quantiteCommande)} ${l.unite} à commander (+ ${fr(l.perte, 0)} % de perte)` : ""}`;
const nomFini = (l?: LigneMetre | null) => (l?.fini ? `${l.fini.nom}${l.fini.details.length ? ` (${l.fini.details.join(", ")})` : ""}` : null);

/**
 * Sections du devis technique tirées de la 3D. `metre` : calculerMetre(scene, choix, catalogue, pertes) — passé par
 * l'appelant pour garder les pertes de l'entreprise. Une section vide n'est pas rendue.
 */
export function devisParSpecialite(scene: ConfigScene, choixPartiel: Partial<Choix> | null, catalogue: FiniCatalogueEntree[], metre: Metre): Partial<Record<SectionDevis, string[]>> {
  const choix = completerChoix(scene, choixPartiel);
  const contexte = scene.pieces.filter((p) => p.contexte);
  const boites = construireBoites(scene, choix);
  const boitesDe = new Map<string, Boite[]>();
  for (const b of boites) if (b.module) boitesDe.set(b.module, [...(boitesDe.get(b.module) ?? []), b]);
  const horsContexte = (id: string | undefined) => !id || !(boitesDe.get(id) ?? []).some((b) => contexte.some((p) => dansPolygone(centre(b), p.polygone)));
  const modules = modulesActifs(scene, choix).map((a) => a.module).filter((m) => horsContexte(m.id));
  const murs = carteMurs(scene, choix);
  // murs désignés par leur longueur (numéro ajouté si deux murs ont la même) ; jamais par leur nom
  const comptes = new Map<string, number>();
  for (const m of metre.murs) comptes.set(piPo(m.longueur), (comptes.get(piPo(m.longueur)) ?? 0) + 1);
  const designation = (murId: string) => {
    const i = metre.murs.findIndex((m) => m.id === murId);
    const mur = murs.get(murId);
    let L = i >= 0 ? metre.murs[i].longueur : 0;
    if (!L && mur) { try { L = geometrieMur(mur).L; } catch { /* longueur inconnue */ } }
    const lib = `le mur de ${piPo(L)}`;
    return (comptes.get(piPo(L)) ?? 0) > 1 ? `${lib} (n° ${i + 1})` : lib;
  };
  const surMur = (m: Module) => ("mur" in m && typeof m.mur === "string" ? m : null) as (Module & { mur: string; de: number; a: number }) | null;
  const position = (m: Module) => {
    const mm = surMur(m);
    if (mm) return `${designation(mm.mur)}, centré à ${piPo((mm.de + mm.a) / 2)} du coin gauche, ${piPo(Math.abs(mm.a - mm.de))} de large`;
    if ("w" in m && "d" in m) return `élément libre de ${piPo(m.w)} × ${piPo(m.d)}`;
    return "position sur le plan coté";
  };
  const deType = (...t: Module["type"][]) => modules.filter((m) => t.includes(m.type));
  const S: Partial<Record<SectionDevis, string[]>> = {};
  const lin = (cle: string) => ligne(metre, cle)?.quantiteNette ?? 0;
  const linComptoirs = lin("comptoir-lin") + lin("comptoir-ilot-lin");

  // ---------------------------------------------------------------- céramique
  const cer: string[] = [];
  const dos = ligne(metre, "dosseret");
  if (dos) {
    cer.push(`- Dosseret : ${nomFini(dos) ?? "fini à confirmer"} ; ${quantite(dos)}.`);
    for (const m of metre.murs.filter((x) => x.dosseret > 0)) {
      const mur = murs.get(m.id);
      const fen = (mur?.ouvertures ?? []).filter((o) => o.type === "fenetre").length;
      cer.push(`    · ${designation(m.id).replace(/^le /, "Sur le ")} : ${fr(m.dosseret / 144)} pi²${fen ? `, découpe autour de ${fen} fenêtre${fen > 1 ? "s" : ""}` : ""}`);
    }
    const prises = Math.max(1, Math.ceil(linComptoirs / 4));
    cer.push(`    · Prises et interrupteurs à contourner : environ ${prises} (1 par 4 pi de comptoir), à confirmer sur place.`);
  }
  const pla = ligne(metre, "plancher");
  const plancherCeramique = !!pla && pla.clePerte !== "plancher";
  // salle de bain (C7) : murs et plancher de douche, bordure, membrane, niches, banc
  const nomListe = (l: readonly { cle: string; nom: string }[], v: string) => (l.find((x) => x.cle === v)?.nom ?? v).toLowerCase();
  const sdb = choixSdb(scene, choix);
  const dm = ligne(metre, "douche-murs"), dp = ligne(metre, "douche-plancher");
  if (dm) cer.push(`- ${dm.poste} : ${nomFini(dm) ?? "fini à confirmer"} ; ${quantite(dm)} (${dm.note}).`);
  if (dp) cer.push(`- Plancher de douche : ${nomFini(dp) ?? "fini à confirmer"} ; ${quantite(dp)} ; ${nomListe(ENTREES_DOUCHE, sdb.entree)}, ${nomListe(DRAINS_DOUCHE, sdb.drain)}.`);
  for (const cle of ["douche-bordure", "douche-membrane"]) { const l = ligne(metre, cle); if (l) cer.push(`- ${l.poste} : ${quantite(l)}${l.note ? ` (${l.note})` : ""}.`); }
  for (const l of metre.lignes.filter((x) => x.cle.startsWith("douche-niches") || x.cle.startsWith("douche-banc"))) cer.push(`- ${l.poste} : ${l.quantiteNette}${l.note ? ` (${l.note})` : ""}.`);
  if (pla && plancherCeramique) cer.push(`- Plancher en céramique : ${nomFini(pla) ?? "fini à confirmer"} ; ${quantite(pla)}${pla.note ? ` (${pla.note})` : ""}.`);
  if (cer.length) S.ceramique = cer;

  // ---------------------------------------------------------------- plancher
  if (pla && !plancherCeramique) S.plancher = [`- Plancher : ${nomFini(pla) ?? "fini à confirmer"} ; ${quantite(pla)}${pla.note ? ` (${pla.note})` : ""}.`];
  else if (pla) S.plancher = [...(S.ceramique?.filter((l) => l.startsWith("- Plancher")) ?? [])];

  // gadgets de cuisine (robinet de remplissage, prises escamotables, cellier… ; scene/gadgets.ts)
  const gad = devisGadgets(scene, choix, modules, position);

  // ---------------------------------------------------------------- armoires
  const arm: string[] = [];
  if (metre.caissons.length) {
    for (const zone of ["haut", "bas", "ilot"] as ZoneArmoires[]) {
      const cs = metre.caissons.filter((c) => c.zone === zone);
      if (!cs.length) continue;
      const l = ligne(metre, `armoires:${zone}`);
      const style = STYLES_ARMOIRES.find((s) => s.cle === styleArmoiresDe(choix, zone))?.nom.toLowerCase();
      arm.push(`- ${ZONES[zone]} : ${l?.fini?.nom ?? "couleur à confirmer"}${style ? `, portes ${style}` : ""} ; ${l?.note ?? ""}`.replace(/ ; $/, ""));
      for (const c of cs) arm.push(`    · ${c.nombre} × ${c.type.toLowerCase()} ${fr(c.largeur)} × ${fr(c.hauteur)} × ${fr(c.profondeur)} po (L × H × P)${c.vitree ? ", porte vitrée" : ""}${c.amenagements?.length ? `, aménagement : ${c.amenagements.map((n) => n.toLowerCase()).join(", ")}` : ""}`);
    }
    for (const c of metre.coins ?? []) arm.push(`- Armoire de coin, ${c.charAt(0).toLowerCase()}${c.slice(1)}.`);
    // aménagements intérieurs : quoi fournir et poser, par sorte (le détail par caisson est dans la liste ci-dessus)
    for (const a of metre.amenagements ?? []) arm.push(`- Aménagement : ${a.nombre} × ${a.nom.toLowerCase()} (${a.detail}).`);
    const f = metre.facades;
    arm.push(`- Façades : ${f.portes} porte(s)${f.portesVitrees ? ` dont ${f.portesVitrees} vitrée(s)` : ""}, ${f.tiroirs} tiroir(s)${f.panneauxLaveVaisselle ? `, ${f.panneauxLaveVaisselle} panneau(x) de lave-vaisselle` : ""}${f.remplissages ? `, ${f.remplissages} remplissage(s)` : ""}.`);
    const poi = ligne(metre, "poignees");
    const forme = FORMES_POIGNEES.find((x) => x.cle === f.formePoignees)?.nom.toLowerCase() ?? f.formePoignees;
    arm.push(poi ? `- Poignées : ${poi.fini?.nom ?? "fini à confirmer"}, forme ${forme} ; ${poi.quantiteNette} (une par porte et par tiroir).` : `- Poignées : prise encastrée, aucune quincaillerie.`);
    const mou = ligne(metre, "moulures");
    if (mou) arm.push(`- Moulures : ${mou.fini?.nom ?? "fini à confirmer"} ; ${fr(mou.quantiteNette)} pi lin. net, ${fr(mou.quantiteCommande)} pi lin. à commander${mou.note ? ` (${mou.note})` : ""}.`);
    // moulures d'armoires choisies (couronne, cache-lumière, cantonnière, corbeaux, panneaux, pilastres)
    arm.push(...devisMoulures(metre).ebeniste);
    arm.push(...(gad.armoires ?? []).map((l) => l.replace(/^- /, "- Gadget : ")));
    arm.push("- Dimensions du caisson tirées de la 3D (po) ; à confirmer par vos mesures avant la fabrication.");
  }
  if (arm.length) S.armoires = arm;

  // ---------------------------------------------------------------- comptoirs
  const cpt: string[] = [];
  for (const cle of ["comptoir", "comptoir-ilot"]) {
    const l = ligne(metre, cle);
    if (l) cpt.push(`- ${l.poste} : ${l.fini?.nom ?? "fini à confirmer"} ; ${fr(l.quantiteNette)} pi²${l.note ? `, ${l.note}` : ""}.`);
  }
  if (cpt.length) {
    for (const e of deType("evier")) cpt.push(`    · Découpe d'évier : ${position(e)}.`);
    for (const p of deType("plaqueEtFour")) cpt.push(`    · Découpe de plaque de cuisson : ${position(p)}.`);
    for (const l of gad.comptoirs ?? []) cpt.push(`    · ${l.replace(/^- /, "")}`);
    S.comptoirs = cpt;
  }

  // ---------------------------------------------------------------- plomberie
  const plo: string[] = [];
  const robinet = scene.finis.poignees ? catalogue.find((c) => c.famille === FAMILLE_DU_ROLE.poignees && c.cle === choix.finis.poignees)?.nom : undefined;
  // évier et robinet choisis (styles offerts) : type, pose, couleur ; style et fini du robinet
  const ev = evierDe(scene, choix), rob = robinetDe(scene, choix);
  const nomSt = (k: "typeEvier" | "poseEvier" | "couleurEvier" | "styleRobinet" | "finiRobinet", v: string) => (STYLES[k].valeurs.find((x) => x.cle === v)?.nom ?? v).toLowerCase();
  const texteEvier = ev ? ` ; évier ${nomSt("typeEvier", ev.type)}${ev.type === "tablier" ? " (armoire d'évier adaptée au tablier)" : `, ${nomSt("poseEvier", ev.pose)}`}, ${nomSt("couleurEvier", ev.couleur)}` : "";
  const finiRob = rob && rob.fini !== "poignees" ? nomSt("finiRobinet", rob.fini) : robinet ? `${robinet.toLowerCase()} (comme les poignées)` : null;
  const texteRobinet = `robinet${rob ? ` ${nomSt("styleRobinet", rob.style)}` : ""}${finiRob ? ` fini ${finiRob}` : ""}`;
  for (const e of deType("evier")) plo.push(`- Évier : ${position(e)}${texteEvier} ; ${texteRobinet} au centre de l'évier${ev?.type === "double" ? ", drain double" : ""}.`);
  const lvs = [...deType("laveVaisselle"), ...modules.filter((m) => m.type !== "laveVaisselle" && (boitesDe.get(m.id ?? "") ?? []).some((b) => b.k === "lv"))];
  for (const l of lvs) plo.push(`- Lave-vaisselle : ${position(l)} ; alimentation et drain à l'évier.`);
  for (const f of deType("frigoEncastre")) plo.push(`- Réfrigérateur : ${position(f)} ; entrée d'eau seulement si distributeur ou machine à glaçons (à confirmer).`);
  // salle de bain (C7)
  const robSdb = FINIS_ROBINETTERIE.find((f) => f.materiau === sdb.metal)?.nom.toLowerCase();
  for (const d of deType("douche")) {
    const drain = metre.lignes.find((l) => l.cle.startsWith("douche-drain"));
    plo.push(`- Douche : ${position(d)} ; ${nomListe(ENTREES_DOUCHE, sdb.entree)}, ${drain?.note ?? nomListe(DRAINS_DOUCHE, sdb.drain)} ; mitigeur thermostatique et pommeau${robSdb ? ` fini ${robSdb}` : ""}.`);
  }
  for (const b of deType("bain")) plo.push(`- ${STYLES_BAIN.find((x) => x.cle === sdb.bain)?.nom ?? "Bain"} : ${position(b)} ; ${sdb.bain === "autoportant" ? "robinet sur pied (alimentation et drain par le plancher)" : "bec, mitigeur et pommeau au mur"}${robSdb ? `, fini ${robSdb}` : ""}.`);
  for (const v of deType("vanite").filter((m) => m.type === "vanite" && m.meuble)) {
    const n = sdb.typeVanite === "double" ? 2 : 1;
    plo.push(`- Vanité ${n === 2 ? "double" : "simple"} : ${position(v)} ; ${n} vasque${n > 1 ? "s" : ""} (${nomListe(VASQUES_VANITE, sdb.vasque)}), ${n} robinet${n > 1 ? "s" : ""}${robSdb ? ` fini ${robSdb}` : ""}, alimentations et drain${n > 1 ? "s" : ""}.`);
  }
  if (sdb.offert) for (const t of deType("toilette")) plo.push(`- Toilette ${nomListe(TYPES_TOILETTE, sdb.toilette)} : ${position(t)}${sdb.toilette === "suspendue" ? " ; bâti-support et réservoir dans le mur, plaque de chasse" : ""}.`);
  plo.push(...(gad.plomberie ?? []));
  if (plo.length) S.plomberie = plo;

  // ---------------------------------------------------------------- électricité
  const ele: string[] = [];
  for (const i of deType("ilot", "peninsule")) ele.push(`- ${i.type === "ilot" ? "Îlot" : "Péninsule"} : ${position(i)} ; prises sur le côté (code), alimentation par le plancher.`);
  const del = metre.caissons.filter((c) => c.zone === "haut").reduce((s, c) => s + (c.largeur * c.nombre) / 12, 0);
  // éclairage des armoires choisi (lot 3) : remplace la ligne d'origine ; non offert = ligne d'origine
  const ea = eclairageArmoires(scene, choix);
  if (ea.offert) ele.push(...lignesDevisElectricien(ea, quantitesEclairage(ea, boites, scene.plafond, metre.facades.tiroirs)));
  else if (del > 0) ele.push(`- DEL sous les armoires du haut : environ ${fr(del)} pi lin., interrupteur à confirmer.`);
  const eclInt = metre.amenagements?.find((a) => a.cle === "eclairage");
  if (eclInt) ele.push(`- Éclairage intérieur d'armoires : ${eclInt.nombre} armoire(s), alimentation à prévoir (interrupteur de porte).`);
  const lum = deType("luminaires").flatMap((m) => ("positions" in m ? m.positions : []));
  if (lum.length) {
    const ilots = deType("ilot", "peninsule").flatMap((m) => ("w" in m && "d" in m ? [{ x0: m.x, y0: m.y, x1: m.x + m.w, y1: m.y + m.d }] : []));
    const dessus = lum.filter(([x, y]) => ilots.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)).length;
    // style choisi par le client (si offert) : « cloche en métal, fini laiton » ; linéaire = une seule sortie
    const forme = deType("luminaires").map((m) => (m.type === "luminaires" && scene.styles?.styleLuminaires ? formeLuminaires(scene, choix, m, modules) : null)).find(Boolean);
    const style = forme ? `${STYLES.styleLuminaires.valeurs.find((v) => v.cle === forme.style)?.nom.toLowerCase() ?? forme.style}${forme.longueur ? ` de ${forme.longueur} po` : ""}${forme.fini ? `, fini ${STYLES.finiLuminaires.valeurs.find((v) => v.cle === forme.fini)?.nom.toLowerCase() ?? forme.fini}` : ""}` : null;
    const bas = deType("luminaires").map((m) => ("hauteurBas" in m ? m.hauteurBas : undefined)).find((h) => h !== undefined);
    ele.push(`- Suspensions : ${lum.length}${dessus ? `, dont ${dessus} au-dessus de l'îlot` : ""}${style ? ` (${style})` : ""}${bas ? `, bas à ${fr(bas, 0)} po du plancher` : ""} ; sorties au plafond, interrupteur gradateur à confirmer.`);
  }
  const enc = encastres(scene, choix, modules);
  if (enc.length) {
    const parPiece = new Map<string, number>();
    for (const e of enc) parPiece.set(e.piece, (parPiece.get(e.piece) ?? 0) + 1);
    const detail = parPiece.size > 1 ? ` (${[...parPiece.values()].join(" + ")})` : "";
    ele.push(`- Encastrés au plafond : ${enc.length}${detail}, DEL 4 po, environ 5 pi entre eux ; interrupteur gradateur à confirmer.`);
  }
  for (const h of deType("hotteCheminee")) {
    const style = "style" in h && h.style ? ({ inox: "cheminée inox", habillee: "habillée", platre: "en plâtre" } as Record<string, string>)[h.style] : "cheminée";
    ele.push(`- Hotte ${style} : ${position(h)} ; alimentation au-dessus de la hotte, sortie extérieure à confirmer.`);
  }
  for (const h of deType("hotteEncastree")) ele.push(`- Hotte encastrée sous l'armoire : ${position(h)} ; bas à ${"degagement" in h && h.degagement ? h.degagement : 30} po au-dessus de la cuisson, alimentation dans l'armoire au-dessus, sortie extérieure à confirmer.`);
  for (const h of deType("microHotte")) ele.push(`- Micro-ondes à hotte intégrée : ${position(h)} ; prise dans l'armoire au-dessus (circuit dédié), sortie extérieure à confirmer.`);
  for (const c of deType("colonne").filter((m) => "electro" in m && m.electro)) ele.push(`- Colonne « ${c.id ?? "colonne"} » (${"electro" in c && c.electro === "four" ? "four mural" : "electro" in c && c.electro === "fourMicro" ? "four mural et micro-ondes" : "micro-ondes"}) : ${position(c)} ; ${"electro" in c && c.electro !== "microOndes" ? "circuit 240 V" : "prise dédiée"} dans la niche.`);
  for (const p of deType("plaqueEtFour")) ele.push(`- Plaque de cuisson${"four" in p && p.four === false ? "" : " et four encastré"} : ${position(p)} ; circuit 240 V.`);
  for (const c of deType("cuisiniere")) ele.push(`- Cuisinière : ${position(c)} ; prise 240 V.`);
  for (const l of lvs) ele.push(`- Lave-vaisselle : ${position(l)} ; circuit dédié.`);
  for (const f of deType("frigoEncastre")) ele.push(`- Réfrigérateur : ${position(f)} ; prise dédiée.`);
  for (const v of deType("vanite").filter((m) => m.type === "vanite" && m.meuble)) {
    ele.push(`- Vanité : ${position(v)} ; ${nomListe(LUMINAIRES_VANITE, sdb.luminaire)} au-dessus du ${nomListe(MIROIRS_VANITE, sdb.miroir)}, prise DDFT près du comptoir.`);
  }
  if (deType("douche", "bain").length || deType("vanite").some((m) => m.type === "vanite" && m.meuble)) ele.push("- Ventilateur de salle de bain : sortie extérieure, interrupteur ou minuterie à confirmer.");
  // panneau intégré : le frigo et le lave-vaisselle reçoivent des panneaux d'armoire (ébéniste)
  const offertStyle = (k: "laveVaisselleIntegre") => !!scene.styles?.[k];
  // frigo et lave-vaisselle intégrés, chacun à part (scene/equipements.ts : integresDe)
  const integ = integresDe(scene, choix);
  const fInt = integ.frigo && deType("frigoEncastre").length, lInt = integ.laveVaisselle && lvs.length && (offertStyle("laveVaisselleIntegre") || finiElectrosDe(scene, choix) === "panneauIntegre");
  if ((fInt || lInt) && S.armoires) {
    S.armoires.splice(S.armoires.length - 1, 0, `- Panneaux intégrés : ${[fInt ? "frigo (2 portes + tiroir congélateur)" : "", lInt ? `lave-vaisselle (${lvs.length})` : ""].filter(Boolean).join(", ")}, même style et couleur que les portes, poignées assorties ; appareils prêts à recevoir un panneau.`);
  }
  if (fInt) ele.push("- Frigo intégré : appareil encastrable (prêt pour panneaux) ; prise dédiée derrière l'appareil.");
  ele.push(...(gad.electricite ?? []));
  if (ele.length) S.electricite = ele;

  // ---------------------------------------------------------------- peinture
  const pei: string[] = [];
  const finition = scene.styles?.finitionPeinture ? FINITIONS_PEINTURE.find((x) => x.cle === (choix.styles?.finitionPeinture ?? scene.styles!.finitionPeinture!.defaut))?.nom.toLowerCase() : undefined;
  for (const l of metre.lignes.filter((x) => x.cle.startsWith("peinture:"))) pei.push(`- ${l.poste.replace(/ \(.*\)$/, "")} : ${l.fini?.nom ?? "couleur à confirmer"}${finition ? `, fini ${finition}` : ""} ; ${quantite(l)} (une couche, plafond non compris).`);
  if (pei.length) {
    for (const m of metre.murs.filter((x) => x.peinture > 0)) pei.push(`    · ${designation(m.id).replace(/^le /, "")} : ${fr(m.peinture / 144)} pi²`);
    S.peinture = pei;
  }
  // ---------------------------------------------------------------- moulures (menuisier de finition)
  const fin = devisMoulures(metre).menuisier;
  if (fin.length) S.moulures = fin;
  return S;
}

/** Lignes ajoutées au devis d'une spécialité (vide = rien de la 3D pour cette spécialité). */
export function detail3dPour(sections: Partial<Record<SectionDevis, string[]>>, specialite: string, version: number): string[] {
  const s = SECTION_DE_SPECIALITE[specialite];
  const lignes = s ? sections[s] : undefined;
  if (!lignes?.length) return [];
  return [`Détail tiré de la conception 3D (version ${version}, mesures à confirmer sur place) :`, ...lignes];
}
