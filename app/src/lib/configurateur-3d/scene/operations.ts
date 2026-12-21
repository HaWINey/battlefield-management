/**
 * Opérations sur une scène (outil `configurateur_modifier`) : appliquées dans l'ordre, TOUT OU RIEN.
 * Claude ne modifie une scène que par ces opérations ; le résultat est ensuite validé (valider.ts).
 * Module PUR.
 */

import { z } from "zod";
import { CLES_STYLES, STYLES, type CleStyle } from "./styles";
import { erreursCeramique, REGLES_DESACTIVABLES } from "./regles";
import { NIVEAUX_COIN, poserCoins, TYPES_COIN } from "./coins";
import { avecAmenagement, CLES_AMENAGEMENTS, DEF_AMENAGEMENT, sansAmenagement, TYPES_AVEC_AMENAGEMENTS } from "./amenagements";
import { poserGadget, TYPES_POSABLES } from "./gadgets";
import { ErreurScene } from "../build/types";
import { ROLES_FINIS, FAMILLES_FINIS, type ConfigScene, type RoleFini } from "./schema";
import { AMBIANCES_CLIENT, idSection, IDS_SECTIONS_REGLABLES, type IdSectionReglable } from "./sections";

const id = z.string().min(1);
const objet = z.record(z.unknown());
const point = z.tuple([z.number(), z.number()]);
/** Section du menu client : un nom (« armoires ») ou { id, ouverte?, masquee? }. */
const sectionEntree = z.union([z.string().min(1), z.object({ id: z.string().min(1), ouverte: z.boolean().optional(), masquee: z.boolean().optional() }).strict()]);
const textesClient = z.object({ titre: z.string().optional(), sousTitre: z.string().optional(), intro: z.string().optional(), contact: z.string().optional() }).strict();

export const operationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("scene.remplacer"), scene: objet }),
  z.object({ op: z.literal("plafond"), valeur: z.number() }),
  z.object({ op: z.literal("piece.ajouter"), piece: objet }),
  z.object({ op: z.literal("piece.modifier"), id, changements: objet }),
  z.object({ op: z.literal("piece.retirer"), id }),
  z.object({ op: z.literal("mur.ajouter"), mur: objet }),
  z.object({ op: z.literal("mur.modifier"), id, changements: objet }),
  z.object({ op: z.literal("mur.retirer"), id }),
  z.object({ op: z.literal("mur.deplacer"), id, de: point.optional(), a: point.optional() }),
  /** Longueur d'un mur (le début reste en place) ; `suivants` (défaut vrai) : le mur qui part du bout suit, celui d'après s'allonge. */
  z.object({ op: z.literal("mur.longueur"), id, longueur: z.number().positive().max(2400), suivants: z.boolean().optional() }),
  z.object({ op: z.literal("ouverture.ajouter"), mur: id, ouverture: objet }),
  z.object({ op: z.literal("ouverture.modifier"), mur: id, index: z.number().int().min(0), changements: objet }),
  z.object({ op: z.literal("ouverture.retirer"), mur: id, index: z.number().int().min(0) }),
  z.object({ op: z.literal("element.ajouter"), element: objet }),
  z.object({ op: z.literal("element.modifier"), id, changements: objet }),
  z.object({ op: z.literal("element.retirer"), id }),
  z.object({ op: z.literal("module.ajouter"), zone: id, variante: id.optional(), module: objet }),
  z.object({ op: z.literal("zone.ajouter"), zone: objet }),
  z.object({ op: z.literal("zone.modifier"), id, changements: objet }),
  z.object({ op: z.literal("zone.retirer"), id }),
  z.object({ op: z.literal("zone.defaut"), zone: id, variante: id }),
  z.object({ op: z.literal("zone.visibiliteClient"), zone: id, visible: z.boolean() }),
  z.object({ op: z.literal("variante.ajouter"), zone: id, variante: objet }),
  z.object({ op: z.literal("variante.modifier"), zone: id, id, changements: objet }),
  z.object({ op: z.literal("variante.retirer"), zone: id, id }),
  z.object({ op: z.literal("variante.dupliquer"), zone: id, id, nouvelId: id, titre: z.string().min(1) }),
  z.object({ op: z.literal("fini.offrir"), role: z.string().optional(), famille: z.string().optional(), cles: z.array(id).max(60) }),
  z.object({ op: z.literal("fini.defaut"), role: z.string(), cle: id }),
  z.object({ op: z.literal("fini.role"), role: z.string(), catalogue: z.enum(FAMILLES_FINIS), defaut: id, titre: z.string().optional() }),
  z.object({ op: z.literal("fini.retirer"), role: z.string() }),
  z.object({ op: z.literal("style.offrir"), style: z.enum(CLES_STYLES as [CleStyle, ...CleStyle[]]), defaut: z.string(), visibleClient: z.boolean().optional(), valeurs: z.array(z.string()).max(40).optional() }),
  z.object({ op: z.literal("style.retirer"), style: z.enum(CLES_STYLES as [CleStyle, ...CleStyle[]]) }),
  // armoires de coin (scene/coins.ts) : pose automatique là où deux rangées se rencontrent
  z.object({ op: z.literal("coin.poser"), mur: id.optional(), murCoin: id.optional(), niveau: z.enum(NIVEAUX_COIN).optional(), coin: z.enum(TYPES_COIN).optional(), id: id.optional() }),
  // aménagements intérieurs (scene/amenagements.ts) : posés dans le plan d'une armoire, offerts au client
  z.object({ op: z.literal("amenagement.poser"), module: id, amenagement: z.enum(CLES_AMENAGEMENTS) }),
  z.object({ op: z.literal("amenagement.retirer"), module: id, amenagement: z.enum(CLES_AMENAGEMENTS).optional() }),
  z.object({ op: z.literal("amenagements.offrir"), offerts: z.array(z.enum(CLES_AMENAGEMENTS)).max(CLES_AMENAGEMENTS.length).optional(), visibleClient: z.boolean().optional() }),
  z.object({ op: z.literal("amenagements.retirer") }),
  // gadgets qu'on pose (scene/gadgets.ts) : une portion d'une armoire existante devient le gadget, le reste est gardé
  z.object({ op: z.literal("gadget.poser"), type: z.enum(TYPES_POSABLES), dans: id, largeur: z.number().positive().max(120).optional(), cote: z.enum(["debut", "fin", "centre"]).optional(), id: id.optional(), genre: z.enum(["vin", "boissons", "microOndes", "rechaud"]).optional(), porte: z.enum(["portes", "relevante", "rideau"]).optional() }),
  // règles « de goût » désactivées pour cette scène (scene/regles.ts)
  z.object({ op: z.literal("regles.desactiver"), regles: z.array(z.string()).max(40) }),
  z.object({ op: z.literal("vue.ajouter"), vue: objet }),
  z.object({ op: z.literal("vue.modifier"), id, changements: objet }),
  z.object({ op: z.literal("vue.retirer"), id }),
  z.object({ op: z.literal("client.texte"), titre: z.string().optional(), sousTitre: z.string().optional(), intro: z.string().optional(), contact: z.string().optional() }),
  // apparence de la page client à l'ouverture (null retire le réglage)
  z.object({ op: z.literal("client.depart"), vue: z.string().min(1).nullable().optional(), ambiance: z.enum(AMBIANCES_CLIENT).nullable().optional() }),
  z.object({ op: z.literal("client.sections"), sections: z.array(sectionEntree).max(IDS_SECTIONS_REGLABLES.length) }),
  z.object({
    op: z.literal("apparence.appliquer"),
    variantes: z.record(z.string()).optional(),
    finis: z.record(z.string()).optional(),
    styles: z.record(z.string()).optional(),
    murs: z.record(z.string()).optional(),
    vue: z.string().min(1).optional(),
    vues: z.array(z.string().min(1)).max(12).optional(),
    ambiance: z.enum(AMBIANCES_CLIENT).optional(),
    sections: z.array(sectionEntree).max(IDS_SECTIONS_REGLABLES.length).optional(),
    textes: textesClient.optional(),
  }).strict(),
]);
export type Operation = z.infer<typeof operationSchema>;
export const operationsSchema = z.array(operationSchema).min(1).max(200);

export class ErreurOperation extends Error {
  constructor(readonly index: number, message: string) {
    super(`Opération ${index + 1} : ${message}`);
    this.name = "ErreurOperation";
  }
}

export interface ResultatOperations {
  scene: unknown;
  resume: string[];
  /** Ce qui a été touché (pour choisir la vue de la capture de contrôle). */
  touche: { murs: string[]; zones: string[]; elements: string[] };
}

type Obj = Record<string, unknown>;

/** Fusion superficielle ; une valeur `null` retire la clé. */
function fusionner<T extends Obj>(cible: T, changements: Obj): T {
  const out: Obj = { ...cible };
  for (const [k, v] of Object.entries(changements)) {
    if (k === "id" && v !== cible.id) continue; // l'identifiant ne change pas par « modifier »
    if (v === null) delete out[k]; else out[k] = v;
  }
  return out as T;
}

/** Rôle visé par fini.offrir : `role`, ou un alias (famille ou nom court : « dosseret », « armoires »…). */
function roleDe(s: { finis: Obj }, role?: string, famille?: string): RoleFini[] {
  const v = role ?? famille ?? "";
  if ((ROLES_FINIS as readonly string[]).includes(v)) return [v as RoleFini];
  const alias: Record<string, RoleFini[]> = {
    armoires: ["armoiresHaut", "armoiresBas", "armoiresIlot"], ilot: ["armoiresIlot"], comptoirs: ["comptoir"], dosserets: ["dosseret"], planchers: ["plancher"],
    quincaillerie: ["poignees"], peinture: ["murs"], accent: ["mursAccent"],
  };
  if (alias[v]) return alias[v].filter((r) => r in s.finis);
  return [];
}

/** Le point est-il sur le segment [p0, p1] (à 0,01 po près) ? */
function surSegment(pt: [number, number], p0: [number, number], p1: [number, number]): boolean {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L2 = dx * dx + dy * dy;
  if (L2 < 1e-9) return Math.hypot(pt[0] - p0[0], pt[1] - p0[1]) < 0.01;
  const t = ((pt[0] - p0[0]) * dx + (pt[1] - p0[1]) * dy) / L2;
  if (t < -1e-6 || t > 1 + 1e-6) return false;
  return Math.hypot(p0[0] + t * dx - pt[0], p0[1] + t * dy - pt[1]) < 0.01;
}

type EntreeSection = string | { id: string; ouverte?: boolean; masquee?: boolean };
/** Sections du menu client lues (noms ou alias) ; problèmes lisibles s'il y en a. */
function lireSections(liste: EntreeSection[]): { sections: { id: IdSectionReglable; ouverte?: boolean; masquee?: boolean }[]; problemes: string[] } {
  const problemes: string[] = [];
  const sections: { id: IdSectionReglable; ouverte?: boolean; masquee?: boolean }[] = [];
  for (const e of liste) {
    const brut = typeof e === "string" ? e : e.id;
    const id = idSection(brut);
    if (!id) { problemes.push(`section inconnue « ${brut} » (sections : ${IDS_SECTIONS_REGLABLES.join(", ")})`); continue; }
    if (sections.some((x) => x.id === id)) { problemes.push(`section « ${id} » en double`); continue; }
    sections.push({ id, ...(typeof e !== "string" && e.ouverte ? { ouverte: true } : {}), ...(typeof e !== "string" && e.masquee ? { masquee: true } : {}) });
  }
  if (sections.some((x) => x.ouverte && x.masquee)) problemes.push("une section ne peut pas être ouverte ET masquée");
  return { sections, problemes };
}

/** Applique les opérations sur une COPIE de la scène. Lève ErreurOperation à la première qui échoue. */
export function appliquerOperations(scene: ConfigScene | Obj, operations: unknown): ResultatOperations {
  const parse = operationsSchema.safeParse(operations);
  if (!parse.success) {
    const i = parse.error.issues[0];
    const idx = typeof i.path[0] === "number" ? i.path[0] : 0;
    throw new ErreurOperation(idx, `${i.path.slice(1).join(".") || "format"} : ${i.message}`);
  }
  let s = JSON.parse(JSON.stringify(scene)) as Obj & {
    murs: Obj[]; pieces: Obj[]; elementsFixes: Obj[]; zones: (Obj & { base?: Obj[]; variantes?: (Obj & { modules: Obj[]; murs?: Obj[] })[] })[];
    finis: Record<string, Obj>; vues: Obj[]; client: Obj;
  };
  const resume: string[] = [];
  const touche = { murs: new Set<string>(), zones: new Set<string>(), elements: new Set<string>() };

  parse.data.forEach((op, i) => {
    const err = (m: string) => { throw new ErreurOperation(i, m); };
    const trouver = <T extends Obj>(liste: T[], ident: string, quoi: string): T => {
      const x = liste.find((e) => e.id === ident);
      if (!x) err(`${quoi} « ${ident} » introuvable.`);
      return x!;
    };
    const zone = (zid: string) => trouver(s.zones, zid, "Zone");
    const mursTous = (): Obj[] => [...s.murs, ...s.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))];
    /** Toutes les listes de modules (fixes, bases, variantes) avec leur zone. */
    const listesModules = (): { liste: Obj[]; zone?: string; ou: string }[] => [
      { liste: s.elementsFixes, ou: "éléments fixes" },
      ...s.zones.flatMap((z) => [
        { liste: z.base ?? [], zone: z.id as string, ou: `base de « ${z.id} »` },
        ...(z.variantes ?? []).map((v) => ({ liste: v.modules, zone: z.id as string, ou: `variante « ${z.id}/${v.id} »` })),
      ]),
    ];

    // armoire sous un évier : jamais de tiroir (plomberie) ; refusé à l'ajout ou à la modification
    const refuserTiroirSousEvier = (id: unknown) => {
      for (const { liste } of listesModules()) {
        for (const m of liste) {
          if (m.id !== id || m.type !== "armoireBas" || typeof m.mur !== "string" || !(m.tiroirs || m.tiroir === true)) continue;
          const evier = listesModules().flatMap(({ liste: l }) => l).find((e) => e.type === "evier" && e.mur === m.mur && Math.min(e.a as number, m.a as number) - Math.max(e.de as number, m.de as number) > 2);
          if (evier) err(`« ${String(id)} » est sous l'évier « ${String(evier.id ?? "evier")} » : pas de tiroir sous un évier (plomberie), portes seulement. Correction : retirer « ${m.tiroirs ? "tiroirs" : "tiroir"} » (ou poser le banc de tiroirs ailleurs).`);
        }
      }
    };
    switch (op.op) {
      case "scene.remplacer":
        s = JSON.parse(JSON.stringify(op.scene));
        resume.push("Scène remplacée au complet");
        break;
      case "plafond":
        s.plafond = op.valeur;
        resume.push(`Plafond à ${op.valeur} po`);
        break;
      case "piece.ajouter":
        if (s.pieces.some((p) => p.id === op.piece.id)) err(`la pièce « ${op.piece.id} » existe déjà.`);
        s.pieces.push(op.piece);
        resume.push(`Pièce « ${op.piece.nom ?? op.piece.id} » ajoutée`);
        break;
      case "piece.modifier": {
        const k = s.pieces.findIndex((p) => p.id === op.id);
        if (k < 0) err(`pièce « ${op.id} » introuvable.`);
        s.pieces[k] = fusionner(s.pieces[k], op.changements);
        resume.push(`Pièce « ${op.id} » modifiée`);
        break;
      }
      case "piece.retirer":
        trouver(s.pieces, op.id, "Pièce");
        s.pieces = s.pieces.filter((p) => p.id !== op.id);
        resume.push(`Pièce « ${op.id} » retirée`);
        break;
      case "mur.ajouter":
        if (mursTous().some((m) => m.id === op.mur.id)) err(`le mur « ${op.mur.id} » existe déjà.`);
        s.murs.push(op.mur);
        touche.murs.add(String(op.mur.id));
        resume.push(`Mur « ${op.mur.id} » ajouté`);
        break;
      case "mur.modifier":
      case "mur.deplacer": {
        let n = 0;
        const ch: Obj = op.op === "mur.modifier" ? op.changements : { ...(op.de ? { de: op.de } : {}), ...(op.a ? { a: op.a } : {}) };
        const maj = (l: Obj[]) => l.forEach((m, k) => { if (m.id === op.id) { l[k] = fusionner(m, ch); n++; } });
        maj(s.murs);
        s.zones.forEach((z) => (z.variantes ?? []).forEach((v) => v.murs && maj(v.murs)));
        if (!n) err(`mur « ${op.id} » introuvable.`);
        touche.murs.add(op.id);
        resume.push(`Mur « ${op.id} » ${op.op === "mur.deplacer" ? "déplacé" : "modifié"}`);
        break;
      }
      case "mur.longueur": {
        const copies = mursTous().filter((m) => m.id === op.id);
        if (!copies.length) err(`mur « ${op.id} » introuvable.`);
        const de = copies[0].de as [number, number], a = copies[0].a as [number, number];
        const L0 = Math.hypot(a[0] - de[0], a[1] - de[1]);
        if (L0 < 1e-6) err(`le mur « ${op.id} » a une longueur nulle.`);
        const r = (v: number) => Math.round(v * 1000) / 1000;
        const nouvA: [number, number] = [r(de[0] + ((a[0] - de[0]) / L0) * op.longueur), r(de[1] + ((a[1] - de[1]) / L0) * op.longueur)];
        const delta: [number, number] = [nouvA[0] - a[0], nouvA[1] - a[1]];
        const pareil = (p: unknown, q: [number, number]) => Array.isArray(p) && Math.abs(Number(p[0]) - q[0]) < 0.01 && Math.abs(Number(p[1]) - q[1]) < 0.01;
        const decale = (p: [number, number]): [number, number] => [r(p[0] + delta[0]), r(p[1] + delta[1])];
        for (const m of copies) m.a = nouvA;
        const suivent: string[] = [];
        /** Murs glissés (anciennes coordonnées) : les coins de pièce posés dessus suivent. */
        const glisses: [[number, number], [number, number]][] = [[a, a]];
        if (op.suivants !== false && Math.hypot(delta[0], delta[1]) > 1e-6) {
          // Le mur qui part du bout glisse en entier (ses modules et ouvertures le suivent : positions relatives) ;
          // celui qui part de son autre bout voit son début bouger : ses objets gardent leur place dans la pièce.
          const suivants = mursTous().filter((w) => w.id !== op.id && pareil(w.de, a));
          const vus = new Set<string>([op.id]);
          for (const w of suivants) {
            const ancienA = w.a as [number, number];
            w.de = nouvA; w.a = decale(ancienA);
            if (!vus.has(String(w.id))) suivent.push(String(w.id));
            vus.add(String(w.id));
            glisses.push([a, ancienA]);
            for (const x of mursTous().filter((x) => !vus.has(String(x.id)) && pareil(x.de, ancienA))) {
              const xa = x.a as [number, number];
              const L1 = Math.hypot(xa[0] - ancienA[0], xa[1] - ancienA[1]) || 1;
              const ux = [(xa[0] - ancienA[0]) / L1, (xa[1] - ancienA[1]) / L1];
              const ds = -(delta[0] * ux[0] + delta[1] * ux[1]); // le début recule de ds le long du mur
              x.de = decale(ancienA);
              if (Math.abs(ds) > 1e-6) {
                x.ouvertures = ((x.ouvertures as Obj[] | undefined) ?? []).map((o) => ({ ...o, debut: r(Number(o.debut) + ds) }));
                if (!(x.ouvertures as Obj[]).length) delete x.ouvertures;
                for (const { liste } of listesModules()) liste.forEach((m, k) => {
                  if (m.mur === x.id && typeof m.de === "number" && typeof m.a === "number") liste[k] = { ...m, de: r(m.de + ds), a: r(m.a + ds) };
                });
              }
              if (!vus.has(String(x.id))) suivent.push(String(x.id));
              vus.add(String(x.id));
              touche.murs.add(String(x.id));
            }
            touche.murs.add(String(w.id));
          }
          // pièces : les coins déplacés suivent
          for (const pc of s.pieces) {
            const poly = pc.polygone as [number, number][] | undefined;
            if (poly) pc.polygone = poly.map((pt) => (glisses.some(([p0, p1]) => surSegment(pt, p0, p1)) ? decale(pt) : pt));
          }
        }
        touche.murs.add(op.id);
        resume.push(`Mur « ${op.id} » : longueur ${r(L0)} → ${r(op.longueur)} po${suivent.length ? ` (suivent : ${suivent.join(", ")})` : ""}`);
        break;
      }
      case "mur.retirer": {
        const avant = mursTous().length;
        s.murs = s.murs.filter((m) => m.id !== op.id);
        s.zones.forEach((z) => (z.variantes ?? []).forEach((v) => { if (v.murs) v.murs = v.murs.filter((m) => m.id !== op.id); }));
        if (mursTous().length === avant) err(`mur « ${op.id} » introuvable.`);
        resume.push(`Mur « ${op.id} » retiré`);
        break;
      }
      case "ouverture.ajouter":
      case "ouverture.modifier":
      case "ouverture.retirer": {
        const murs = mursTous().filter((m) => m.id === op.mur);
        if (!murs.length) err(`mur « ${op.mur} » introuvable.`);
        for (const m of murs) {
          const ouv = ((m.ouvertures as Obj[] | undefined) ?? []).slice();
          if (op.op === "ouverture.ajouter") ouv.push(op.ouverture);
          else {
            if (op.index >= ouv.length) err(`le mur « ${op.mur} » n'a pas d'ouverture n° ${op.index} (il en a ${ouv.length}, numérotées à partir de 0).`);
            if (op.op === "ouverture.modifier") ouv[op.index] = fusionner(ouv[op.index], op.changements);
            else ouv.splice(op.index, 1);
          }
          m.ouvertures = ouv;
        }
        touche.murs.add(op.mur);
        resume.push(`Mur « ${op.mur} » : ouverture ${op.op === "ouverture.ajouter" ? "ajoutée" : op.op === "ouverture.modifier" ? `${op.index} modifiée` : `${op.index} retirée`}`);
        break;
      }
      case "element.ajouter": {
        const ident = op.element.id;
        if (typeof ident !== "string" || !ident) err("un élément ajouté doit avoir un « id ».");
        if (listesModules().some(({ liste }) => liste.some((m) => m.id === ident))) err(`l'id « ${ident} » existe déjà.`);
        s.elementsFixes.push(op.element);
        refuserTiroirSousEvier(ident);
        touche.elements.add(String(ident));
        resume.push(`Élément « ${ident} » (${op.element.type}) ajouté`);
        break;
      }
      case "element.modifier":
      case "element.retirer": {
        // Cherche partout (fixes, bases, variantes) : un même id peut revenir dans plusieurs variantes.
        let n = 0;
        const ou: string[] = [];
        for (const { liste, zone: zid, ou: o } of listesModules()) {
          for (let k = liste.length - 1; k >= 0; k--) {
            if (liste[k].id !== op.id) continue;
            n++; ou.push(o);
            if (zid) touche.zones.add(zid);
            if (op.op === "element.modifier") liste[k] = fusionner(liste[k], op.changements); else liste.splice(k, 1);
          }
        }
        if (!n) err(`élément ou module « ${op.id} » introuvable.`);
        if (op.op === "element.modifier") refuserTiroirSousEvier(op.id);
        touche.elements.add(op.id);
        resume.push(`« ${op.id} » ${op.op === "element.modifier" ? "modifié" : "retiré"}${n > 1 ? ` (${n} endroits : ${ou.join(", ")})` : ""}`);
        break;
      }
      case "module.ajouter": {
        const z = zone(op.zone);
        if (op.module.id && listesModules().some(({ liste, ou }) => !ou.startsWith("variante") && liste.some((m) => m.id === op.module.id))) {
          err(`l'id « ${op.module.id} » existe déjà.`);
        }
        if (op.variante) {
          const v = trouver(z.variantes ?? [], op.variante, `Variante (zone « ${op.zone} »)`);
          v.modules.push(op.module);
        } else (z.base ??= []).push(op.module);
        refuserTiroirSousEvier(op.module.id);
        touche.zones.add(op.zone);
        resume.push(`Module ${op.module.type} ajouté à ${op.variante ? `« ${op.zone}/${op.variante} »` : `la base de « ${op.zone} »`}`);
        break;
      }
      case "zone.ajouter":
        if (s.zones.some((z) => z.id === op.zone.id)) err(`la zone « ${op.zone.id} » existe déjà.`);
        s.zones.push(op.zone as (typeof s.zones)[number]);
        touche.zones.add(String(op.zone.id));
        resume.push(`Zone « ${op.zone.titre ?? op.zone.id} » ajoutée`);
        break;
      case "zone.modifier": {
        const k = s.zones.findIndex((z) => z.id === op.id);
        if (k < 0) err(`zone « ${op.id} » introuvable.`);
        s.zones[k] = fusionner(s.zones[k], op.changements);
        touche.zones.add(op.id);
        resume.push(`Zone « ${op.id} » modifiée`);
        break;
      }
      case "zone.retirer":
        zone(op.id);
        s.zones = s.zones.filter((z) => z.id !== op.id);
        resume.push(`Zone « ${op.id} » retirée`);
        break;
      case "zone.defaut": {
        const z = zone(op.zone);
        trouver(z.variantes ?? [], op.variante, `Variante (zone « ${op.zone} »)`);
        z.defaut = op.variante;
        touche.zones.add(op.zone);
        resume.push(`Zone « ${op.zone} » : « ${op.variante} » par défaut`);
        break;
      }
      case "zone.visibiliteClient":
        zone(op.zone).visibleClient = op.visible;
        resume.push(`Zone « ${op.zone} » ${op.visible ? "montrée" : "cachée"} au client`);
        break;
      case "variante.ajouter": {
        const z = zone(op.zone);
        z.variantes ??= [];
        if (z.variantes.some((v) => v.id === op.variante.id)) err(`la variante « ${op.variante.id} » existe déjà dans « ${op.zone} ».`);
        z.variantes.push({ modules: [], ...op.variante } as (typeof z.variantes)[number]);
        touche.zones.add(op.zone);
        resume.push(`Variante « ${op.variante.titre ?? op.variante.id} » ajoutée à « ${op.zone} »`);
        break;
      }
      case "variante.modifier": {
        const z = zone(op.zone);
        const k = (z.variantes ?? []).findIndex((v) => v.id === op.id);
        if (k < 0) err(`variante « ${op.zone}/${op.id} » introuvable.`);
        z.variantes![k] = fusionner(z.variantes![k], op.changements);
        touche.zones.add(op.zone);
        resume.push(`Variante « ${op.zone}/${op.id} » modifiée`);
        break;
      }
      case "variante.retirer": {
        const z = zone(op.zone);
        trouver(z.variantes ?? [], op.id, `Variante (zone « ${op.zone} »)`);
        z.variantes = z.variantes!.filter((v) => v.id !== op.id);
        if (z.defaut === op.id) delete z.defaut;
        touche.zones.add(op.zone);
        resume.push(`Variante « ${op.zone}/${op.id} » retirée`);
        break;
      }
      case "variante.dupliquer": {
        const z = zone(op.zone);
        const v = trouver(z.variantes ?? [], op.id, `Variante (zone « ${op.zone} »)`);
        if (z.variantes!.some((x) => x.id === op.nouvelId)) err(`la variante « ${op.nouvelId} » existe déjà.`);
        z.variantes!.push({ ...JSON.parse(JSON.stringify(v)), id: op.nouvelId, titre: op.titre });
        touche.zones.add(op.zone);
        resume.push(`Variante « ${op.zone}/${op.id} » copiée en « ${op.nouvelId} »`);
        break;
      }
      case "fini.offrir": {
        const roles = roleDe(s, op.role, op.famille);
        if (!roles.length) err(`rôle de fini inconnu « ${op.role ?? op.famille} » (rôles : ${ROLES_FINIS.join(", ")}).`);
        for (const r of roles) {
          const f = s.finis[r];
          if (!f) err(`le rôle « ${r} » n'est pas dans la scène : l'ajouter avec fini.role.`);
          f.offerts = op.cles;
          if (!op.cles.includes(String(f.defaut))) f.defaut = op.cles[0];
        }
        resume.push(`Finis offerts (${roles.join(", ")}) : ${op.cles.length}`);
        break;
      }
      case "fini.defaut": {
        const [r] = roleDe(s, op.role);
        if (!r || !s.finis[r]) err(`rôle de fini « ${op.role} » introuvable.`);
        s.finis[r].defaut = op.cle;
        resume.push(`Fini par défaut « ${r} » : ${op.cle}`);
        break;
      }
      case "fini.role": {
        if (!(ROLES_FINIS as readonly string[]).includes(op.role)) err(`rôle inconnu « ${op.role} » (rôles : ${ROLES_FINIS.join(", ")}).`);
        s.finis[op.role] = { catalogue: op.catalogue, defaut: op.defaut, ...(op.titre ? { titre: op.titre } : {}) };
        resume.push(`Rôle de fini « ${op.role} » (${op.catalogue})`);
        break;
      }
      case "fini.retirer":
        if (!s.finis[op.role]) err(`rôle « ${op.role} » introuvable.`);
        delete s.finis[op.role];
        resume.push(`Rôle de fini « ${op.role} » retiré`);
        break;
      case "style.offrir": {
        const def = STYLES[op.style];
        if (!def.valeurs.some((x) => x.cle === op.defaut)) err(`valeur inconnue « ${op.defaut} » pour ${op.style} (${def.valeurs.map((x) => x.cle).join(", ")}).`);
        if (op.valeurs) {
          const inconnues = op.valeurs.filter((v) => !def.valeurs.some((x) => x.cle === v));
          if (inconnues.length) err(`valeur(s) inconnue(s) pour ${op.style} : ${inconnues.join(", ")}.`);
          if (!op.valeurs.includes(op.defaut)) err(`la valeur par défaut « ${op.defaut} » doit être parmi les valeurs offertes.`);
        }
        s.styles = { ...((s.styles as Obj | undefined) ?? {}), [op.style]: { defaut: op.defaut, ...(op.visibleClient === false ? { visibleClient: false } : {}), ...(op.valeurs?.length ? { offertes: op.valeurs } : {}) } };
        const combinaison = erreursCeramique(s.styles as Parameters<typeof erreursCeramique>[0]);
        if (combinaison.length) err(combinaison.join(" "));
        resume.push(`${def.titre} offert (défaut : ${op.defaut})`);
        break;
      }
      case "style.retirer": {
        const st = { ...((s.styles as Obj | undefined) ?? {}) };
        delete st[op.style];
        if (Object.keys(st).length) s.styles = st; else delete s.styles;
        resume.push(`${STYLES[op.style].titre} retiré`);
        break;
      }
      case "coin.poser": {
        try {
          for (const r of poserCoins(s as unknown as Parameters<typeof poserCoins>[0], { mur: op.mur, murCoin: op.murCoin, niveau: op.niveau, coin: op.coin, id: op.id })) resume.push(r);
        } catch (e) {
          if (e instanceof ErreurScene) err(e.message); else throw e;
        }
        if (op.mur) touche.murs.add(op.mur);
        break;
      }
      case "amenagement.poser":
      case "amenagement.retirer": {
        // toutes les copies du module (fixes, bases, variantes) ; la compatibilité est vérifiée à la validation
        let n = 0;
        for (const { liste, zone: zid } of listesModules()) {
          for (const m of liste) {
            if (m.id !== op.module) continue;
            if (!(TYPES_AVEC_AMENAGEMENTS as readonly string[]).includes(String(m.type))) err(`« ${op.module} » (${String(m.type)}) ne reçoit pas d'aménagement (${TYPES_AVEC_AMENAGEMENTS.join(", ")} seulement).`);
            const avant = Array.isArray(m.amenagements) ? (m.amenagements as string[]) : [];
            const apres = op.op === "amenagement.poser" ? avecAmenagement(avant, op.amenagement) : sansAmenagement(avant, op.amenagement);
            if (apres.length) m.amenagements = apres; else delete m.amenagements;
            n++;
            if (zid) touche.zones.add(zid);
          }
        }
        if (!n) err(`module « ${op.module} » introuvable.`);
        touche.elements.add(op.module);
        resume.push(op.op === "amenagement.poser"
          ? `« ${op.module} » : ${DEF_AMENAGEMENT[op.amenagement].nom.toLowerCase()}`
          : `« ${op.module} » : ${op.amenagement ? `${DEF_AMENAGEMENT[op.amenagement].nom.toLowerCase()} retiré` : "aménagements retirés"}`);
        break;
      }
      case "amenagements.offrir": {
        s.amenagements = { ...(op.offerts?.length ? { offerts: [...new Set(op.offerts)] } : {}), ...(op.visibleClient === false ? { visibleClient: false } : {}) };
        resume.push(`Aménagements intérieurs offerts au client : ${op.offerts?.length ? op.offerts.map((k) => DEF_AMENAGEMENT[k].court.toLowerCase()).join(", ") : "tous"}${op.visibleClient === false ? " (cachés au client)" : ""}`);
        break;
      }
      case "amenagements.retirer":
        delete s.amenagements;
        resume.push("Aménagements intérieurs : plus offerts au client");
        break;
      case "gadget.poser": {
        const genresOk = op.type === "refroidisseur" ? ["vin", "boissons"] : op.type === "tiroirElectro" ? ["microOndes", "rechaud"] : [];
        if (op.genre && !genresOk.includes(op.genre)) err(`genre « ${op.genre} » impossible pour ${op.type}${genresOk.length ? ` (${genresOk.join(", ")})` : ""}.`);
        if (op.porte && op.type !== "garageElectros") err("« porte » vaut seulement pour garageElectros.");
        try {
          for (const r of poserGadget(s as unknown as Parameters<typeof poserGadget>[0], { type: op.type, dans: op.dans, largeur: op.largeur, cote: op.cote, id: op.id, genre: op.genre, porte: op.porte })) resume.push(r);
        } catch (e) {
          if (e instanceof ErreurScene) err(e.message); else throw e;
        }
        touche.elements.add(op.dans);
        break;
      }
      case "regles.desactiver": {
        const refus = op.regles.filter((r) => !REGLES_DESACTIVABLES.includes(r));
        if (refus.length) err(`seules les règles de goût se désactivent (${REGLES_DESACTIVABLES.join(", ")}) ; refusé : ${refus.join(", ")}.`);
        if (op.regles.length) s.regles = { desactivees: [...new Set(op.regles)] }; else delete s.regles;
        resume.push(op.regles.length ? `Règles désactivées : ${op.regles.join(", ")}` : "Toutes les règles actives");
        break;
      }
      case "vue.ajouter":
        if (s.vues.some((v) => v.id === op.vue.id)) err(`la vue « ${op.vue.id} » existe déjà.`);
        s.vues.push(op.vue);
        resume.push(`Vue « ${op.vue.titre ?? op.vue.id} » ajoutée`);
        break;
      case "vue.modifier": {
        const k = s.vues.findIndex((v) => v.id === op.id);
        if (k < 0) err(`vue « ${op.id} » introuvable.`);
        s.vues[k] = fusionner(s.vues[k], op.changements);
        resume.push(`Vue « ${op.id} » modifiée`);
        break;
      }
      case "vue.retirer":
        trouver(s.vues, op.id, "Vue");
        s.vues = s.vues.filter((v) => v.id !== op.id);
        if (s.client?.vueDepart === op.id) delete s.client.vueDepart;
        resume.push(`Vue « ${op.id} » retirée`);
        break;
      case "client.texte": {
        const reste: Obj = { ...op };
        delete reste.op;
        s.client = fusionner(s.client ?? {}, reste);
        resume.push("Textes de la page client modifiés");
        break;
      }
      case "client.depart": {
        s.client = { ...(s.client ?? {}) };
        if (op.vue !== undefined) {
          if (op.vue === null) delete s.client.vueDepart;
          else {
            const v = trouver(s.vues, op.vue, "Vue");
            if (v.visibleClient === false) err(`la vue « ${op.vue} » est cachée au client (vue.modifier {visibleClient: true} d'abord).`);
            s.client.vueDepart = op.vue;
          }
        }
        if (op.ambiance !== undefined) { if (op.ambiance === null) delete s.client.ambiance; else s.client.ambiance = op.ambiance; }
        resume.push(`Page client à l'ouverture : vue ${s.client.vueDepart ? `« ${s.client.vueDepart} »` : "par défaut"}, ${s.client.ambiance ?? "jour"}`);
        break;
      }
      case "client.sections": {
        const { sections, problemes } = lireSections(op.sections);
        if (problemes.length) err(problemes.join(" ; ") + ".");
        s.client = { ...(s.client ?? {}) };
        if (sections.length) s.client.sections = sections; else delete s.client.sections;
        resume.push(sections.length ? `Menu du client : ${sections.map((x) => x.id + (x.masquee ? " (masquée)" : x.ouverte ? " (ouverte)" : "")).join(", ")}` : "Menu du client : ordre standard");
        break;
      }
      case "apparence.appliquer": {
        // tout est vérifié d'abord ; les problèmes sont rendus ensemble, rien n'est appliqué s'il y en a un
        const pb: string[] = [];
        const fait: string[] = [];
        const ch: (() => void)[] = [];
        for (const [zid, vid] of Object.entries(op.variantes ?? {})) {
          const z = s.zones.find((x) => x.id === zid);
          if (!z) { pb.push(`variantes.${zid} : zone introuvable (zones : ${s.zones.map((x) => x.id).join(", ") || "aucune"})`); continue; }
          if (!(z.variantes ?? []).some((v) => v.id === vid)) { pb.push(`variantes.${zid} : variante « ${vid} » introuvable (${(z.variantes ?? []).map((v) => v.id).join(", ") || "aucune"})`); continue; }
          ch.push(() => { z.defaut = vid; touche.zones.add(zid); });
          fait.push(`${zid} → ${vid}`);
        }
        for (const [cleRole, cle] of Object.entries(op.finis ?? {})) {
          const roles = roleDe(s, cleRole);
          if (!roles.length) { pb.push(`finis.${cleRole} : rôle inconnu ou absent de la scène (rôles de la scène : ${Object.keys(s.finis).join(", ")})`); continue; }
          for (const r of roles) {
            const f = s.finis[r];
            if (!f) { pb.push(`finis.${cleRole} : le rôle « ${r} » n'est pas dans la scène (fini.role d'abord)`); continue; }
            const offerts = f.offerts as string[] | undefined;
            if (offerts && !offerts.includes(cle)) { pb.push(`finis.${cleRole} : « ${cle} » n'est pas offert pour ${r} (offerts : ${offerts.join(", ")} ; fini.offrir pour l'ajouter)`); continue; }
            ch.push(() => { f.defaut = cle; });
            fait.push(`${r} → ${cle}`);
          }
        }
        const stylesAvant = { ...((s.styles as Obj | undefined) ?? {}) } as Record<string, Obj>;
        const stylesApres = { ...stylesAvant };
        for (const [k, v] of Object.entries(op.styles ?? {})) {
          if (!(CLES_STYLES as string[]).includes(k)) { pb.push(`styles.${k} : style inconnu (${CLES_STYLES.join(", ")})`); continue; }
          const def = STYLES[k as CleStyle];
          if (!def.valeurs.some((x) => x.cle === v)) { pb.push(`styles.${k} : valeur « ${v} » inconnue (${def.valeurs.map((x) => x.cle).join(", ")})`); continue; }
          // style pas encore offert : réglé pour l'apparence seulement, sans choix pour le client
          stylesApres[k] = stylesAvant[k] ? { ...stylesAvant[k], defaut: v } : { defaut: v, visibleClient: false };
          fait.push(`${k} → ${v}${stylesAvant[k] ? "" : " (non offert au client)"}`);
        }
        if (op.styles && Object.keys(op.styles).length) {
          const combinaison = erreursCeramique(stylesApres as Parameters<typeof erreursCeramique>[0]);
          if (combinaison.length) pb.push(`styles : ${combinaison.join(" ")}`);
          ch.push(() => { s.styles = stylesApres; });
        }
        for (const [mid, cle] of Object.entries(op.murs ?? {})) {
          const copies = mursTous().filter((m) => m.id === mid);
          if (!copies.length) { pb.push(`murs.${mid} : mur introuvable`); continue; }
          ch.push(() => { for (const m of copies) m.couleur = cle; touche.murs.add(mid); });
          fait.push(`mur ${mid} → ${cle}`);
        }
        if (op.vues) {
          for (const v of op.vues) if (!s.vues.some((x) => x.id === v)) pb.push(`vues : vue « ${v} » introuvable (vues : ${s.vues.map((x) => x.id).join(", ") || "aucune"})`);
          if (new Set(op.vues).size !== op.vues.length) pb.push("vues : une vue est en double");
          ch.push(() => { const rang = (id: unknown) => { const i = op.vues!.indexOf(String(id)); return i < 0 ? op.vues!.length : i; }; s.vues = [...s.vues].sort((a, b) => rang(a.id) - rang(b.id)); });
          fait.push(`ordre des vues : ${op.vues.join(", ")}`);
        }
        if (op.vue) {
          const v = s.vues.find((x) => x.id === op.vue);
          if (!v) pb.push(`vue : « ${op.vue} » introuvable (vues : ${s.vues.map((x) => x.id).join(", ") || "aucune"})`);
          else if (v.visibleClient === false) pb.push(`vue : « ${op.vue} » est cachée au client`);
          ch.push(() => { s.client = { ...(s.client ?? {}), vueDepart: op.vue }; });
          fait.push(`vue de départ ${op.vue}`);
        }
        if (op.ambiance) { ch.push(() => { s.client = { ...(s.client ?? {}), ambiance: op.ambiance }; }); fait.push(`ambiance ${op.ambiance}`); }
        if (op.sections) {
          const r = lireSections(op.sections);
          pb.push(...r.problemes.map((p) => `sections : ${p}`));
          ch.push(() => { const c: Obj = { ...(s.client ?? {}) }; if (r.sections.length) c.sections = r.sections; else delete c.sections; s.client = c; });
          fait.push(`menu : ${r.sections.map((x) => x.id + (x.masquee ? " (masquée)" : x.ouverte ? " (ouverte)" : "")).join(", ") || "ordre standard"}`);
        }
        if (op.textes) { ch.push(() => { s.client = fusionner(s.client ?? {}, op.textes as Obj); }); fait.push("textes"); }
        if (pb.length) err(`apparence.appliquer : ${pb.length} problème${pb.length > 1 ? "s" : ""} : ${pb.join(" ; ")}. Rien n'a été appliqué.`);
        if (!ch.length) err("apparence.appliquer : rien à régler (variantes, finis, styles, murs, vue, vues, ambiance, sections, textes).");
        for (const f of ch) f();
        resume.push(`Apparence de base : ${fait.join(", ")}`);
        break;
      }
    }
  });
  return { scene: s, resume, touche: { murs: [...touche.murs], zones: [...touche.zones], elements: [...touche.elements] } };
}
