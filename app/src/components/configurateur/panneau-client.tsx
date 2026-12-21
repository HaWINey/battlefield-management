"use client";

/**
 * Panneau de choix du client, en sections déroulantes (accordéon, scene/menu-client.ts) : Disposition, Armoires,
 * Comptoirs, Dosseret, Plancher, Murs et peinture, Éclairage, Évier et robinet, Électroménagers, Poignées, Détails, puis Mes notes / Mes images / Mes combinaisons
 * (page client). En-tête = titre + choix courant résumé ; ordre, ouverture et masquage réglables (client.sections).
 * Un toucher dans la 3D ouvre la section de l'élément touché. Une seule section ouverte à la fois (ouvrir en ferme l'autre).
 * Aucun prix. Réutilisé par l'éditeur interne pour l'aperçu « comme le client ».
 */

import { cleCible, texteEcartCout } from "@/lib/configurateur-3d/couts-options";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fondPastille, type FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { groupesCouleurs } from "@/lib/configurateur-3d/materials/groupes";
import { posesDuFormat } from "@/lib/configurateur-3d/materials/ceramique";
import { armoiresClient, equipementsClient, mobilierClient, mursClient, rolesClient, stylesClient, zonesClient, type StyleClient } from "@/lib/configurateur-3d/scene/client";
import { detailDe, type QuoiDetail } from "@/lib/configurateur-3d/rendu/gros-plan";
import { contenuMenu, menuClient, sectionDuFlash, sectionDuMobilier, sectionsOuvertesAuDepart, SECTIONS_PAGE, type SectionMenu } from "@/lib/configurateur-3d/scene/menu-client";
import { CLES_CERAMIQUE, groupeStyle, type CleStyle, type SurfaceCeramique } from "@/lib/configurateur-3d/scene/styles";
import { styleDuModuleMoulure } from "@/lib/configurateur-3d/scene/moulures";
import type { Choix, ConfigScene, RoleFini } from "@/lib/configurateur-3d/scene/schema";
import { raisonClient, valeursInterdites, type Interdit } from "@/lib/configurateur-3d/scene/regles";
import s from "./configurateur.module.css";

interface Props {
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  choix: Choix;
  onChoix: (partiel: Partial<Choix>) => void;
  /** Section à faire clignoter (zone, rôle ou mur touché dans la 3D). */
  sectionFlash?: string | null;
  /** Images des options : « zone:variante » → URL. */
  vignettes?: Record<string, string>;
  /** Pied du panneau : boutons d'envoi (page client). */
  children?: React.ReactNode;
  className?: string;
  /** Au-dessus du contenu (poignée du tiroir sur cellulaire). */
  entete?: React.ReactNode;
  /** Sections propres à la page client (« Mes notes », « Mes images », « Mes combinaisons »), placées selon le menu réglé. */
  sectionsEnPlus?: SectionEnPlus[];
  /**
   * G4 — ÉDITEUR DE L'ÉQUIPE SEULEMENT (jamais passé par la page client) : écart de coût de chaque option par rapport
   * au défaut de son choix (« fini:comptoir:quartz » → $ ; null = prix inconnu). Absent = rien d'affiché.
   */
  couts?: Record<string, number | null>;
  /** « Voir de près » dans une section ouverte : gros plan sur un exemple du détail (page client). */
  onVoirDePres?: (q: QuoiDetail) => void;
  /** Gros plan en cours : le bouton devient « Revenir ». */
  dePres?: boolean;
  onRevenir?: () => void;
}

export interface SectionEnPlus { id: "notes" | "images" | "combinaisons"; resume?: string; contenu: React.ReactNode }

function Pastilles({ finis, choisi, titre, onChoisir, cout }: { finis: FiniCatalogueEntree[]; choisi?: string; titre: string; onChoisir: (cle: string) => void; cout?: (cle: string) => string | null }) {
  const groupes = groupesCouleurs(finis);
  const coutChoisi = cout && choisi ? cout(choisi) : null;
  return (
    <>
      {groupes.map((g) => (
        <div key={g.titre ?? "tous"} className={s.groupePastilles}>
          {g.titre && <div className={s.titreGroupe}>{g.titre}</div>}
          <div className={s.pastilles} role="radiogroup" aria-label={g.titre ? `${titre} : ${g.titre}` : titre}>
            {g.finis.map((f) => (
              <button key={f.cle} type="button" title={cout ? `${f.nom} · ${cout(f.cle) ?? ""}` : f.nom} aria-label={f.nom} role="radio" aria-checked={f.cle === choisi}
                className={`${s.pastille} ${f.cle === choisi ? s.on : ""}`}
                style={{ background: f.imageUrl ? `center/cover url(${JSON.stringify(f.imageUrl)})` : fondPastille(f) }}
                onClick={() => onChoisir(f.cle)} />
            ))}
          </div>
        </div>
      ))}
      {coutChoisi && <div className={s.note} data-cout-option style={{ marginTop: 4 }}>Coût vs défaut : {coutChoisi} <span style={{ opacity: 0.7 }}>(survol d&apos;une pastille : son écart)</span></div>}
    </>
  );
}

type InfoGrise = { precis: string; groupe: string } | null;

/**
 * Sous un groupe d'options grisées : UNE phrase courte et humaine (celle de la règle, jamais d'identifiant interne) ;
 * la raison précise d'une option apparaît au survol (title) ou quand on la touche.
 */
function Raisons({ cle, infos, explique }: { cle: string; infos: InfoGrise[]; explique: { cle: string; texte: string } | null }) {
  if (explique?.cle === cle) return <p className={s.note} style={{ marginTop: 4 }}>{explique.texte}</p>;
  const phrases = [...new Set(infos.filter((x): x is NonNullable<InfoGrise> => !!x).map((x) => x.groupe))];
  if (!phrases.length) return null;
  return <p className={s.note} style={{ marginTop: 4 }}>{phrases.join(" ")}</p>;
}

const GRISE = { opacity: 0.4 } as const;

export function PanneauClient({ scene, catalogue, choix, onChoix, sectionFlash, vignettes, children, className, entete, sectionsEnPlus, couts, onVoirDePres, dePres, onRevenir }: Props) {
  /** G4 (éditeur seulement) : texte de l'écart de coût d'une option, null sans coûts. */
  const cout = (genre: string, cle: string) => (couts ? (valeur: string) => { const k = cleCible({ genre, cle, valeur }); return k in couts ? texteEcartCout(couts[k]) : null; } : undefined);
  const etiquetteCout = (t: string | null | undefined) => (t ? <small data-cout-option style={{ display: "block", fontSize: 10, opacity: 0.75, fontWeight: 400 }}>{t}</small> : null);
  const panneau = useRef<HTMLElement>(null);
  const zones = zonesClient(scene);
  // armoires réglées par zone : un groupe « Armoires » (Haut / Bas / Îlot) ; sinon l'affichage d'avant
  const variantesCle = JSON.stringify(choix.variantes);
  const armoires = useMemo(() => armoiresClient(scene, catalogue, { variantes: choix.variantes }), [scene, catalogue, variantesCle]); // eslint-disable-line react-hooks/exhaustive-deps
  const contenu = contenuMenu(scene, catalogue, choix);
  const roles = new Map(rolesClient(scene, catalogue).map((r) => [r.role, r]));
  const styles = new Map(stylesClient(scene).map((st) => [st.cle, st]));
  const murs = mursClient(scene, catalogue);
  const valeur = (st: StyleClient) => choix.styles?.[st.cle] ?? st.defaut;
  // luminaires, tabourets et chaises (section à part ; seulement ce qui est dans la scène)
  const mobilier = mobilierClient(scene, choix);
  // règles : valeurs impossibles avec les choix courants (grisées, avec la raison)
  const choixCle = JSON.stringify(choix);
  const interdits: Interdit[] = useMemo(() => { try { return valeursInterdites(scene, choix); } catch { return []; } }, [scene, choixCle]); // eslint-disable-line react-hooks/exhaustive-deps
  const infoStyle = (cle: string, v: string) => raisonClient(interdits, "style", cle, v);
  // option grisée touchée : sa raison précise remplace la phrase du groupe
  const [explique, setExplique] = useState<{ cle: string; texte: string } | null>(null);
  /** Propriétés d'un bouton d'option : grisé (non choisi) = pas de choix, la raison précise au survol ou au toucher. */
  const opt = (groupe: string, info: InfoGrise, actif: boolean, choisir: () => void) => (info && !actif
    ? { "aria-disabled": true as const, title: info.precis, style: GRISE, onClick: () => setExplique({ cle: groupe, texte: info.precis }) }
    : { title: info?.precis, style: info ? GRISE : undefined, onClick: () => { setExplique(null); choisir(); } });

  const blocRole = (role: RoleFini) => {
    const r = roles.get(role);
    if (!r) return null;
    const cur = r.finis.find((f) => f.cle === choix.finis[r.role]);
    // règles : rôle sans objet avec les choix courants (ex. prise encastrée → pas de fini de poignée)
    const raison = raisonClient(interdits, "role", r.role)?.groupe;
    if (raison) {
      return (
        <div key={r.role} className={s.bloc} data-section={`role:${r.role}`} style={GRISE}>
          <div className={s.lab}><span><b>{r.titre}</b></span><span>—</span></div>
          <p className={s.note}>{raison}</p>
        </div>
      );
    }
    return (
      <div key={r.role} className={s.bloc} data-section={`role:${r.role}`}>
        <div className={s.lab}><span><b>{r.titre}</b></span><span>{cur?.nom ?? "—"}</span></div>
        <Pastilles finis={r.finis} choisi={choix.finis[r.role]} titre={r.titre} cout={cout("fini", r.role)}
          onChoisir={(cle) => onChoix({ finis: { [r.role]: cle } as Partial<Record<RoleFini, string>> })} />
      </div>
    );
  };
  const blocStyle = (k: CleStyle) => {
    const st = styles.get(k);
    if (!st) return null;
    const v = valeur(st);
    return (
      <div key={st.cle} className={s.bloc} data-section={`style:${st.cle}`}>
        <div className={s.lab}><span><b>{st.titre}</b></span></div>
        <div className={s.opts} role="radiogroup" aria-label={st.titre}>
          {st.valeurs.map((x) => (
            <button key={x.cle} type="button" className={v === x.cle ? s.on : undefined} aria-pressed={v === x.cle}
              {...opt(`style:${st.cle}`, infoStyle(st.cle, x.cle), v === x.cle, () => onChoix({ styles: { [st.cle]: x.cle } }))}>{x.nom}{etiquetteCout(cout("style", st.cle)?.(x.cle))}</button>
          ))}
        </div>
        <Raisons cle={`style:${st.cle}`} explique={explique} infos={st.valeurs.map((x) => infoStyle(st.cle, x.cle))} />
      </div>
    );
  };
  const blocsDe = (id: SectionMenu) => [...(contenu.roles[id] ?? []).map(blocRole), ...(contenu.styles[id] ?? []).map(blocStyle)];

  const blocCeramique = (surface: SurfaceCeramique) => {
    const liste = contenu.ceramique[surface];
    if (!liste.length) return null;
    const k = CLES_CERAMIQUE[surface];
    const formatSt = liste.find((x) => x.cle === k.format);
    const format = formatSt ? valeur(formatSt) : "origine";
    const permises = posesDuFormat(format);
    return (
      <div key={`ceramique:${surface}`} className={s.bloc} data-section={`ceramique:${surface}`}>
        {liste.map((st) => {
          const v = valeur(st);
          const estPose = st.cle === k.pose;
          // une forme (hexagone, penny…) a sa propre pose
          if (estPose && format !== "origine" && permises.length === 0) return null;
          return (
            <div key={st.cle} data-section={`style:${st.cle}`} style={{ marginBottom: 10 }}>
              <div className={s.lab}><span>{groupeStyle(st.cle)?.court ?? st.titre}</span></div>
              <div className={s.opts} role="radiogroup" aria-label={st.titre}>
                {st.valeurs.map((x) => {
                  const info = infoStyle(st.cle, x.cle) ?? (estPose && x.cle !== "origine" && format !== "origine" && !permises.includes(x.cle as never)
                    ? { precis: "Pas possible avec ce format de carreau.", groupe: "Certaines poses ne vont pas avec ce format de carreau." } : null);
                  return (
                    <button key={x.cle} type="button" className={v === x.cle ? s.on : undefined} aria-pressed={v === x.cle}
                      {...opt(`style:${st.cle}`, info, v === x.cle, () => {
                        if (st.cle !== k.format) return onChoix({ styles: { [st.cle]: x.cle } });
                        // nouveau format : une pose qui ne lui va plus revient à « selon le carreau »
                        const pose = choix.styles?.[k.pose];
                        const ok = !pose || pose === "origine" || x.cle === "origine" || posesDuFormat(x.cle).includes(pose as never);
                        onChoix({ styles: { [st.cle]: x.cle, ...(ok ? {} : { [k.pose]: "origine" }) } });
                      })}>{x.nom}{etiquetteCout(cout("style", st.cle)?.(x.cle))}</button>
                  );
                })}
              </div>
              <Raisons cle={`style:${st.cle}`} explique={explique} infos={st.valeurs.map((x) => infoStyle(st.cle, x.cle))} />
            </div>
          );
        })}
      </div>
    );
  };

  /** Groupe de styles avec un titre (évier, robinet, électros) : options en boutons, raisons des options grisées. */
  const blocGroupe = (section: string, titre: string, liste: StyleClient[]) => (
    <div key={section} className={s.bloc} data-section={section}>
      <div className={s.lab}><span><b>{titre}</b></span></div>
      {liste.map((st) => {
        const v = valeur(st);
        return (
          <div key={st.cle} data-section={`style:${st.cle}`} style={{ marginBottom: 10 }}>
            <div className={s.lab}><span>{groupeStyle(st.cle)?.court ?? st.titre}</span></div>
            <div className={s.opts} role="radiogroup" aria-label={st.titre}>
              {st.valeurs.map((x) => (
                <button key={x.cle} type="button" className={v === x.cle ? s.on : undefined} aria-pressed={v === x.cle}
                  {...opt(`style:${st.cle}`, infoStyle(st.cle, x.cle), v === x.cle, () => onChoix({ styles: { [st.cle]: x.cle } }))}>{x.nom}</button>
              ))}
            </div>
            <Raisons cle={`style:${st.cle}`} explique={explique} infos={st.valeurs.map((x) => infoStyle(st.cle, x.cle))} />
          </div>
        );
      })}
    </div>
  );

  /** Couleur et style de portes d'une zone d'armoires (sections « Armoires du haut », « du bas », « Îlot »). */
  const blocZone = (z: (typeof armoires)[number] | undefined) => {
    if (!z) return null;
    const r = z.couleur;
    const cur = r?.finis.find((f) => f.cle === choix.finis[r.role]);
    const v = z.style ? choix.styles?.[z.style.cle] ?? z.style.defaut : null;
    return (
      <div key={z.zone} className={s.bloc} data-section={r ? `role:${r.role}` : z.style ? `style:${z.style.cle}` : undefined}>
        {r ? (
          <>
            <div className={s.lab}><span><b>Couleur</b></span><span>{cur?.nom ?? "—"}</span></div>
            <Pastilles finis={r.finis} choisi={choix.finis[r.role]} titre={`Armoires, ${z.titre.toLowerCase()}`} cout={cout("fini", r.role)}
              onChoisir={(cle) => onChoix({ finis: { [r.role]: cle } as Partial<Record<RoleFini, string>> })} />
          </>
        ) : z.zone === "ilot" ? <p className={s.note} style={{ margin: "0 0 8px" }}>Même couleur que les armoires du bas.</p> : null}
        {z.style && (
          <div data-section={r ? `style:${z.style.cle}` : undefined} style={{ marginTop: r ? 12 : 0 }}>
            <div className={s.lab}><span><b>Style des portes</b></span></div>
            <div className={s.opts} role="radiogroup" aria-label={`Portes, ${z.titre.toLowerCase()}`}>
              {z.style.valeurs.map((x) => (
                <button key={x.cle} type="button" className={v === x.cle ? s.on : undefined} aria-pressed={v === x.cle}
                  {...opt(`style:${z.style!.cle}`, infoStyle(z.style!.cle, x.cle), v === x.cle, () => onChoix({ styles: { [z.style!.cle]: x.cle } }))}>{x.nom}{etiquetteCout(cout("style", z.style!.cle)?.(x.cle))}</button>
              ))}
            </div>
            <Raisons cle={`style:${z.style.cle}`} explique={explique} infos={z.style.valeurs.map((x) => infoStyle(z.style!.cle, x.cle))} />
          </div>
        )}
      </div>
    );
  };
  /** Groupes « mobilier » d'une section (luminaires, tabourets et chaises, éclairage des armoires). */
  const blocsMobilier = (id: SectionMenu) => mobilier.filter((g) => sectionDuMobilier(g.surface) === id).map((g) => (
    <div key={g.surface} className={s.bloc} data-section={`mobilier:${g.surface}`}>
      <div className={s.lab}><span><b>{g.titre}</b></span></div>
      {g.note && <p className={s.note} style={{ margin: "0 0 8px" }}>{g.note}</p>}
      {g.styles.map((st) => {
        const v = valeur(st);
        return (
          <div key={st.cle} data-section={`style:${st.cle}`} style={{ marginBottom: 10 }}>
            <div className={s.lab}><span>{groupeStyle(st.cle)?.court ?? st.titre}</span></div>
            <div className={s.opts} role="radiogroup" aria-label={st.titre}>
              {st.valeurs.map((x) => (
                <button key={x.cle} type="button" className={v === x.cle ? s.on : undefined} aria-pressed={v === x.cle}
                  {...opt(`style:${st.cle}`, infoStyle(st.cle, x.cle), v === x.cle, () => onChoix({ styles: { [st.cle]: x.cle } }))}>{x.nom}{etiquetteCout(cout("style", st.cle)?.(x.cle))}</button>
              ))}
            </div>
            <Raisons cle={`style:${st.cle}`} explique={explique} infos={st.valeurs.map((x) => infoStyle(st.cle, x.cle))} />
          </div>
        );
      })}
    </div>
  ));

  /** Le détail qu'une section montre de près (style ou rôle principal), null s'il n'y en a pas. */
  const quoiSection = (id: SectionMenu): QuoiDetail | null => {
    const zone = (contenu.armoiresZones as Partial<Record<string, (typeof armoires)[number]>>)[id];
    const mob = mobilier.find((g) => sectionDuMobilier(g.surface) === id)?.styles[0];
    const equip = contenu.equipements.find((g) => (id === "electros") === (g.surface === "electros") && (id === "evier" || id === "electros"))?.styles[0];
    const q: QuoiDetail | null = zone ? (zone.style ? { style: zone.style.cle } : zone.couleur ? { role: zone.couleur.role } : null)
      : mob ? { style: mob.cle } : equip ? { style: equip.cle }
      : contenu.styles[id]?.[0] ? { style: contenu.styles[id]![0] } : contenu.roles[id]?.[0] ? { role: contenu.roles[id]![0] } : null;
    return q && detailDe(q) ? q : null;
  };
  /** En haut d'une section ouverte : « Voir de près » (gros plan) ou « Revenir ». */
  const barreDePres = (id: SectionMenu) => {
    if (!onVoirDePres) return null;
    const q = quoiSection(id);
    if (!q) return null;
    return (
      <div className={s.dePres}>
        {dePres
          ? <button type="button" onClick={onRevenir}><span aria-hidden>↩</span> Revenir</button>
          : <button type="button" onClick={() => onVoirDePres(q)}><span aria-hidden>⌕</span> Voir de près</button>}
      </div>
    );
  };

  const contenus: Partial<Record<SectionMenu, React.ReactNode>> = {
    disposition: zones.map((z) => (
      <div key={z.id} className={s.bloc} data-section={`zone:${z.id}`}>
        <div className={s.lab}><span><b>{z.titre}</b></span></div>
        <div className={s.opts}>
          {(z.variantes ?? []).map((v) => {
            const img = vignettes?.[`${z.id}:${v.id}`];
            const on = choix.variantes[z.id] === v.id;
            const info = on ? null : raisonClient(interdits, "variante", z.id, v.id);
            return (
              <button key={v.id} type="button" className={`${img ? s.optImage : ""} ${on ? s.on : ""}`} aria-pressed={on}
                {...opt(`zone:${z.id}`, info, on, () => onChoix({ variantes: { [z.id]: v.id } }))}>
                {img && (
                  // eslint-disable-next-line @next/next/no-img-element -- vignette 3D générée dans le navigateur (blob:)
                  <img src={img} alt="" className={s.vignette} />
                )}
                <span>{v.titre}{etiquetteCout(cout("variante", z.id)?.(v.id))}</span>
              </button>
            );
          })}
        </div>
        <Raisons cle={`zone:${z.id}`} explique={explique} infos={(z.variantes ?? []).filter((v) => v.id !== choix.variantes[z.id]).map((v) => raisonClient(interdits, "variante", z.id, v.id))} />
        {z.note && <p className={s.note}>{z.note}</p>}
      </div>
    )),
    // armoires réglées zone par zone : une section par zone (couleur, portes, coin) ; sinon « Armoires » seule
    armoiresHaut: <>{blocZone(contenu.armoiresZones.armoiresHaut)}{blocsDe("armoiresHaut")}</>,
    armoiresBas: <>{blocZone(contenu.armoiresZones.armoiresBas)}{blocsDe("armoiresBas")}</>,
    ilot: <>{blocZone(contenu.armoiresZones.ilot)}{blocsDe("ilot")}</>,
    armoires: blocsDe("armoires"),
    comptoirs: blocsDe("comptoirs"),
    dosseret: <>{blocsDe("dosseret")}{blocCeramique("dosseret")}</>,
    plancher: <>{blocsDe("plancher")}{blocCeramique("plancher")}</>,
    murs: (
      <>
        {blocsDe("murs")}
        {murs.length > 0 && <p className={s.note} style={{ margin: "0 0 10px" }}>Touchez un mur dans la maquette ou choisissez ici.</p>}
        {murs.map((m) => {
          const cle = choix.murs?.[m.id] ?? m.defaut;
          const cur = m.finis.find((f) => f.cle === cle);
          return (
            <div key={m.id} className={s.bloc} data-section={`mur:${m.id}`}>
              <div className={s.lab}><span><b>{m.nom}</b></span><span>{cur?.nom ?? "—"}</span></div>
              <Pastilles finis={m.finis} choisi={cle} titre={m.nom} cout={cout("mur", m.id)} onChoisir={(c) => onChoix({ murs: { [m.id]: c } })} />
            </div>
          );
        })}
      </>
    ),
    // luminaires, tabourets et chaises, éclairage des armoires : seulement ce qui est dans la scène
    luminaires: blocsMobilier("luminaires"),
    assises: blocsMobilier("assises"),
    eclairageArmoires: blocsMobilier("eclairageArmoires"),
    moulures: blocsDe("moulures"),
    // évier et robinet, électroménagers : seulement ce qui est dans le plan et offert
    evier: contenu.equipements.filter((g) => g.surface !== "electros").map((g) => blocGroupe(`equipement:${g.surface}`, g.titre, g.styles)),
    electros: contenu.equipements.filter((g) => g.surface === "electros").map((g) => blocGroupe(`equipement:${g.surface}`, g.titre, g.styles)),
    poignees: blocsDe("poignees"),
    // gadgets de cuisine (robinet de remplissage, prises escamotables, cellier… ; scene/gadgets.ts)
    gadgets: blocsDe("gadgets"),
    details: blocsDe("details"),
    // salle de bain (C7) : sections propres (scene/menu-client.ts)
    douche: blocsDe("douche"),
    ceramiqueDouche: (
      <>
        {contenu.roles.ceramiqueDouche?.includes("ceramiqueDouche") && blocRole("ceramiqueDouche")}
        {blocCeramique("ceramiqueDouche")}
        {contenu.roles.ceramiqueDouche?.includes("plancherDouche") && blocRole("plancherDouche")}
        {blocCeramique("plancherDouche")}
      </>
    ),
    bain: blocsDe("bain"),
    vanite: blocsDe("vanite"),
    accessoires: blocsDe("accessoires"),
    mursPlancher: <>{blocsDe("mursPlancher")}{contenu.sdb && blocCeramique("plancher")}</>,
  };
  const enPlus = new Map<SectionMenu, SectionEnPlus>((sectionsEnPlus ?? []).map((x) => [x.id, x]));
  const sections = menuClient(scene, catalogue, choix).filter((x) => !SECTIONS_PAGE.includes(x.id) || enPlus.has(x.id));
  const ids = sections.map((x) => x.id).join(",");

  // accordéon : une seule section ouverte à la fois (ordinateur et cellulaire) ; en ouvrir une ferme l'autre
  const [ouvertes, setOuvertes] = useState<SectionMenu[]>(() => sectionsOuvertesAuDepart(sections).slice(0, 1));
  // une section qui disparaît (zone sans option…) : rien d'ouvert de travers
  useEffect(() => { setOuvertes((o) => { const f = o.filter((x) => sections.some((y) => y.id === x)); return f.length === o.length ? o : f; }); }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const ouvrir = useCallback((id: SectionMenu) => setOuvertes((o) => (o.length === 1 && o[0] === id ? o : [id])), []);
  const basculer = (id: SectionMenu) => setOuvertes((o) => (o.includes(id) ? [] : [id]));
  const surClavier = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = sections.length;
    const cible = e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (cible < 0) return;
    e.preventDefault();
    panneau.current?.querySelector<HTMLButtonElement>(`#menu-btn-${sections[cible].id}`)?.focus();
  };

  // un toucher dans la 3D ouvre SA section, y fait défiler et fait clignoter l'élément
  useEffect(() => {
    if (!sectionFlash || !panneau.current) return;
    // la section qui contient l'élément touché (sinon la règle de scene/menu-client.ts)
    const dansMenu = panneau.current.querySelector(`[data-section="${CSS.escape(sectionFlash)}"]`)?.closest("[data-menu]")?.getAttribute("data-menu") as SectionMenu | null | undefined;
    const id = dansMenu ?? sectionDuFlash(sectionFlash, contenu.sdb, contenu.armoiresGroupees);
    if (!id || !sections.some((x) => x.id === id)) return;
    const dejaOuverte = ouvertes.includes(id);
    ouvrir(id);
    const p = panneau.current;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      const el = p.querySelector<HTMLElement>(`[data-section="${CSS.escape(sectionFlash)}"]`) ?? p.querySelector<HTMLElement>(`[data-menu="${id}"]`);
      const tete = p.querySelector<HTMLElement>(`[data-menu="${id}"]`);
      if (!el || !tete) return;
      const haut = (x: HTMLElement) => x.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop;
      let cible = haut(tete) - 8;
      const bas = haut(el) + el.offsetHeight;
      if (bas > cible + p.clientHeight) cible = haut(el) - p.clientHeight / 3;
      p.scrollTo({ top: cible, behavior: "smooth" });
      el.classList.add(s.flash);
      t2 = setTimeout(() => el.classList.remove(s.flash), 1400);
    }, dejaOuverte ? 0 : 300); // le temps que la section s'ouvre
    return () => { clearTimeout(t1); if (t2) clearTimeout(t2); };
  }, [sectionFlash]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside ref={panneau} className={`${s.panneau} ${className ?? ""}`}>
      {entete}
      {scene.client.intro && <p className={s.intro}>{scene.client.intro}</p>}
      <div className={s.menu}>
        {sections.map((x, i) => {
          const ouverte = ouvertes.includes(x.id);
          const plus = enPlus.get(x.id);
          const resume = plus ? plus.resume ?? "" : x.resume;
          return (
            <section key={x.id} className={`${s.menuSec} ${ouverte ? s.ouverte : ""}`} data-menu={x.id}>
              <h3 className={s.menuTete}>
                <button type="button" id={`menu-btn-${x.id}`} aria-expanded={ouverte} aria-controls={`menu-${x.id}`}
                  onClick={() => basculer(x.id)} onKeyDown={(e) => surClavier(e, i)}>
                  <span className={s.menuNom}>{x.titre}</span>
                  <span className={s.menuResume} title={resume || undefined}>{resume}</span>
                  <svg className={s.chevron} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </h3>
              <div className={s.menuCorps} id={`menu-${x.id}`} role="region" aria-labelledby={`menu-btn-${x.id}`}>
                <div className={s.menuInterieur}>
                  <div className={s.menuContenu}>{!plus && ouverte && barreDePres(x.id)}{plus ? plus.contenu : contenus[x.id]}</div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
      {children}
    </aside>
  );
}

/** Section du panneau à montrer pour un élément touché dans la 3D. */
export function sectionDe(p: { zone?: string; role?: RoleFini; module?: string } | null, scene: ConfigScene, catalogue?: FiniCatalogueEntree[]): string | null {
  if (!p) return null;
  if (p.module?.startsWith("mur:") && catalogue) {
    const id = p.module.slice(4);
    if (mursClient(scene, catalogue).some((m) => m.id === id)) return `mur:${id}`;
  }
  if (p.zone && zonesClient(scene).some((z) => z.id === p.zone)) return `zone:${p.zone}`;
  if (p.module === "encastres") return "mobilier:luminaires";
  // moulure touchée : son option, si elle est offerte au client
  const km = styleDuModuleMoulure(p.module);
  if (km && stylesClient(scene).some((st) => st.cle === km)) return `style:${km}`;
  if (p.module) {
    // suspensions, tabourets, chaises touchés : leur section, si elle est offerte
    const type = [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])].find((m) => m.id === p.module)?.type;
    const surface = type === "luminaires" ? "luminaires" : type === "tabourets" ? "tabourets" : type === "table" ? "chaises" : null;
    if (surface && mobilierClient(scene, null).some((g) => g.surface === surface)) return `mobilier:${surface}`;
    // évier et électros touchés : leur section, si elle est offerte
    const equip = type === "evier" ? "evier" : type === "frigoEncastre" || type === "laveVaisselle" || type === "cuisiniere" ? "electros" : null;
    if (equip && equipementsClient(scene, null).some((g) => g.surface === equip)) return `equipement:${equip}`;
  }
  if (p.role && scene.finis[p.role]) return `role:${p.role}`;
  return null;
}
