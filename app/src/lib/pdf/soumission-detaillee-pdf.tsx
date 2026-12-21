import * as React from "react";
import path from "node:path";
import { Document, Font, Image, Link, Page, Path, Polygon, StyleSheet, Svg, Text as TextePdf, View } from "@react-pdf/renderer";
import type { Identite } from "@/lib/organisation/identite";
import { paletteSoumission } from "@/lib/marque/marque";
import type { ModeleDetaille, OptionModele, BlocModele, RangeePrix } from "@/lib/soumissions/modele-detaille";

/**
 * Plan 25 : PDF de soumission DÉTAILLÉ (format « détaillé », SOU-2026-0121). Mise en page seulement : tout le contenu vient
 * de lib/soumissions/modele-detaille.ts. Format lettre, fond chaud, Montserrat, en-tête et pied fixes (rien ne passe
 * dessous : le contenu trop long continue à la page suivante), bandeaux de prix et rangées de tableaux jamais coupés.
 * Couleurs : accent = palette de la marque (Exemple : #b23a58).
 */

const POLICES = path.join(process.cwd(), "src/lib/pdf/polices");
Font.register({
  family: "Montserrat",
  fonts: [
    { src: path.join(POLICES, "Montserrat-Regular.ttf"), fontWeight: 400 },
    { src: path.join(POLICES, "Montserrat-Medium.ttf"), fontWeight: 500 },
    { src: path.join(POLICES, "Montserrat-SemiBold.ttf"), fontWeight: 600 },
    { src: path.join(POLICES, "Montserrat-Bold.ttf"), fontWeight: 700 },
  ],
});
const sansCesure = (mot: string) => [mot];
function Text(props: React.ComponentProps<typeof TextePdf>) {
  return <TextePdf hyphenationCallback={sansCesure} {...props} />;
}

const MARGE = 46;
const LARGEUR = 612 - 2 * MARGE;
const FOND = "#faf8f6";
const ENCRE = "#1a1718";
const GRIS = "#6b6466";
const FILET = "#e7e1df";
const NOIR = "#1c191a";

const creerStyles = (accent: string, pale: string) => StyleSheet.create({
  page: { backgroundColor: FOND, fontFamily: "Montserrat", fontSize: 9.5, color: ENCRE, paddingTop: 86, paddingBottom: 58, paddingHorizontal: MARGE, lineHeight: 1.45 },
  entete: { position: "absolute", top: 40, left: MARGE, right: MARGE, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingBottom: 9, borderBottomWidth: 0.75, borderBottomColor: FILET },
  marque: { fontSize: 13, fontWeight: 500, lineHeight: 1, color: ENCRE },
  enteteDroite: { fontSize: 7.5, color: GRIS, lineHeight: 1 },
  pied: { position: "absolute", bottom: 26, left: MARGE, right: MARGE, borderTopWidth: 0.75, borderTopColor: FILET, paddingTop: 6, flexDirection: "row", justifyContent: "space-between" },
  piedTexte: { fontSize: 7, color: GRIS, lineHeight: 1.2 },
  surtitre: { fontSize: 7.5, fontWeight: 700, color: accent, letterSpacing: 1.6, marginBottom: 6 },
  h1: { fontSize: 21, fontWeight: 600, lineHeight: 1.2, marginBottom: 6 },
  h1Grand: { fontSize: 26, fontWeight: 600, lineHeight: 1.18, marginBottom: 8 },
  intro: { fontSize: 10, lineHeight: 1.45, marginBottom: 8 },
  h3: { fontSize: 10.5, fontWeight: 600, marginTop: 6, marginBottom: 2 },
  puce: { flexDirection: "row", marginBottom: 1.5 },
  puceRond: { width: 10, fontSize: 9.5 },
  puceTexte: { flex: 1, fontSize: 9.3 },
  legende: { fontSize: 6.8, color: GRIS, marginTop: 3 },
  image: { width: "100%", objectFit: "cover", borderRadius: 4 },
  encadreOption: { width: (LARGEUR - 12) / 2, borderWidth: 0.75, borderColor: FILET, borderRadius: 4, backgroundColor: "#ffffff", paddingVertical: 8, paddingHorizontal: 10, marginBottom: 10 },
  bandeau: { backgroundColor: NOIR, borderRadius: 4, paddingVertical: 10, paddingHorizontal: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 10 },
  bandeauNom: { color: "#ffffff", fontSize: 9.5 },
  bandeauDuree: { color: "#cfc8c9", fontSize: 7.5, marginTop: 2 },
  bandeauPrix: { color: "#ffffff", fontSize: 17, fontWeight: 700, textAlign: "right", lineHeight: 1.1 },
  bandeauDetail: { color: "#cfc8c9", fontSize: 7.5, textAlign: "right", marginTop: 3 },
  th: { fontSize: 6.6, fontWeight: 600, color: GRIS },
  tr: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: FILET, paddingVertical: 4.2 },
  trEntete: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: FILET, paddingBottom: 4.5, paddingTop: 2 },
  trAccent: { backgroundColor: pale },
  td: { fontSize: 8.5, paddingHorizontal: 4 },
  tdGris: { fontSize: 6.9, color: GRIS, marginTop: 1.5, lineHeight: 1.35 },
  num: { textAlign: "right" },
  pastille: { fontSize: 6.5, fontWeight: 700, color: "#ffffff", backgroundColor: accent, borderRadius: 6, paddingTop: 2.2, paddingBottom: 1.6, paddingHorizontal: 6, marginLeft: 6, lineHeight: 1 },
  carte: { width: (LARGEUR - 24) / 3, borderWidth: 0.75, borderColor: FILET, borderRadius: 4, backgroundColor: "#ffffff", padding: 8 },
  rond: { width: 15, height: 15, borderRadius: 7.5, backgroundColor: accent, color: "#ffffff", fontSize: 7.5, fontWeight: 700, textAlign: "center", paddingTop: 3.3, lineHeight: 1, marginBottom: 6 },
  pourquoi: { marginTop: 8, backgroundColor: pale, borderLeftWidth: 3, borderLeftColor: accent, borderRadius: 3, paddingVertical: 10, paddingHorizontal: 14 },
  pourquoiTitre: { fontSize: 16, fontWeight: 600, color: accent, marginBottom: 6 },
  avis: { flexDirection: "row", alignItems: "center", backgroundColor: "#ffffff", borderRadius: 4, paddingVertical: 8, paddingHorizontal: 14, marginBottom: 8 },
  avisNote: { fontSize: 28, fontWeight: 700, color: accent, lineHeight: 1, marginRight: 14 },
  lien: { color: accent, fontSize: 7.5 },
  gris: { fontSize: 7.5, color: GRIS },
});
type S = ReturnType<typeof creerStyles>;
type H = { s: S; accent: string; pale: string; images: Record<string, Buffer> };

function Puces({ h, items, coche = false }: { h: H; items: string[]; coche?: boolean }) {
  return (
    <View>
      {items.map((p, i) => (
        <View key={i} style={h.s.puce} wrap={false}>
          {coche ? <View style={{ width: 12, paddingTop: 2 }}><Coche h={h} /></View> : <Text style={h.s.puceRond}>•</Text>}
          <Text style={h.s.puceTexte}>{p}</Text>
        </View>
      ))}
    </View>
  );
}
function Coche({ h }: { h: H }) {
  return <Svg width={7} height={7} viewBox="0 0 10 10"><Path d="M1 5.2 L4 8.2 L9 1.8" stroke={h.accent} strokeWidth={1.6} fill="none" /></Svg>;
}
function Etoile({ h }: { h: H }) {
  return <Svg width={13} height={13} viewBox="0 0 24 24" style={{ marginRight: 2 }}><Polygon points="12,2 15,9 22,9.3 16.5,14 18.5,21 12,17 5.5,21 7.5,14 2,9.3 9,9" fill={h.accent} /></Svg>;
}

/**
 * Page du document. APPELÉE comme une fonction (cadre({…})), jamais <Cadre> : une Page renvoyée par un composant perd
 * ses éléments fixes statiques (en-tête, pied) au rendu (constaté le 2026-12-10).
 */
function cadre({ h, m, dernier = false, cle, children }: { h: H; m: ModeleDetaille; dernier?: boolean; cle?: string | number; children: React.ReactNode }) {
  return (
    <Page key={cle} size="LETTER" style={h.s.page}>
      {/* En-tête et pied dessinés en DYNAMIQUE (render) : les éléments fixes statiques disparaissaient du rendu. */}
      <View fixed style={h.s.entete} render={({ pageNumber }) => (
        <>
          <View style={{ width: 160 }}><Text style={h.s.marque}>{m.marque}</Text></View>
          <View style={{ flex: 1 }}><Text style={[h.s.enteteDroite, { textAlign: "right" }]}>{pageNumber === 1 ? m.couverture.date : m.enteteDroite}</Text></View>
        </>
      )} />
      <View fixed style={h.s.pied} render={({ pageNumber }) => (
        <>
          <View style={{ flex: 1 }}><Text style={h.s.piedTexte}>{dernier ? m.piedDernier : m.pied}</Text></View>
          <View style={{ width: 30 }}><Text style={[h.s.piedTexte, { textAlign: "right" }]}>{String(pageNumber)}</Text></View>
        </>
      )} />
      {children}
    </Page>
  );
}

function Img({ h, cle, legende, hauteur }: { h: H; cle: string; legende: string | null; hauteur: number }) {
  const src = h.images[cle];
  if (!src) return null;
  return (
    <View wrap={false}>
      <Image src={src} style={[h.s.image, { height: hauteur }]} />
      {legende ? <Text style={h.s.legende}>{legende}</Text> : null}
    </View>
  );
}

function Sections({ h, sections }: { h: H; sections: { titre: string; puces: string[] }[] }) {
  return (
    <View>
      {sections.map((x, i) => (
        <View key={i}>
          <View wrap={false}><Text style={[h.s.h3, i === 0 ? { marginTop: 0 } : {}]}>{x.titre}</Text>{x.puces[0] ? <Puces h={h} items={[x.puces[0]]} /> : null}</View>
          <Puces h={h} items={x.puces.slice(1)} />
        </View>
      ))}
    </View>
  );
}

function Surfaces({ h, o }: { h: H; o: OptionModele }) {
  if (!o.surfaces) return null;
  return (
    <View wrap={false}>
      <View style={h.s.trEntete}><Text style={[h.s.th, { flex: 1, paddingLeft: 4 }]}>PIÈCE</Text><Text style={[h.s.th, h.s.num, { paddingRight: 4 }]}>SURFACE</Text></View>
      {o.surfaces.lignes.map((l, i) => (
        <View key={i} style={h.s.tr}><Text style={[h.s.td, { flex: 1 }]}>{l.piece}</Text><Text style={[h.s.td, h.s.num]}>{l.pi2}</Text></View>
      ))}
      <View style={[h.s.tr, h.s.trAccent]}><Text style={[h.s.td, { flex: 1, fontWeight: 700 }]}>Total</Text><Text style={[h.s.td, h.s.num, { fontWeight: 700 }]}>{o.surfaces.total}</Text></View>
    </View>
  );
}

function Bandeau({ h, o }: { h: H; o: OptionModele }) {
  return (
    <View style={h.s.bandeau} wrap={false}>
      <View style={{ flex: 1 }}>
        <Text style={h.s.bandeauNom}>{o.bandeau.libelle}</Text>
        {o.bandeau.duree ? <Text style={h.s.bandeauDuree}>{o.bandeau.duree}</Text> : null}
      </View>
      <View><Text style={h.s.bandeauPrix}>{o.bandeau.prix}</Text><Text style={h.s.bandeauDetail}>{o.bandeau.detail}</Text></View>
    </View>
  );
}

const avecFaitParVous = (o: OptionModele) => (o.faitParClient.length ? [{ titre: "Fait par vous", puces: o.faitParClient }] : []);

/** Option sur une page entière : 2 images côte à côte, sections en 2 colonnes, bandeau de prix. */
function OptionPleine({ h, o }: { h: H; o: OptionModele }) {
  const larg = (LARGEUR - 12) / 2;
  return (
    <View>
      <View wrap={false}>
        <Text style={h.s.surtitre}>{o.surtitre.toLocaleUpperCase("fr-CA")}</Text>
        <Text style={h.s.h1}>{o.titre}</Text>
        {o.intro ? <Text style={h.s.intro}>{o.intro}</Text> : null}
      </View>
      {o.images.length ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }} wrap={false}>
          {o.images.map((im) => <View key={im.cle} style={{ width: o.images.length > 1 ? larg : LARGEUR }}><Img h={h} cle={im.cle} legende={im.legende} hauteur={o.images.length > 1 ? 152 : 230} /></View>)}
        </View>
      ) : null}
      {o.surfaces ? <View style={{ marginBottom: 10 }}><Surfaces h={h} o={o} /></View> : null}
      {o.note ? <Text style={[h.s.gris, { marginBottom: 8 }]}>{o.note}</Text> : null}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <View style={{ width: larg }}><Sections h={h} sections={o.colonnes[0]} /></View>
        <View style={{ width: larg }}><Sections h={h} sections={[...o.colonnes[1], ...avecFaitParVous(o)]} /></View>
      </View>
      <Bandeau h={h} o={o} />
    </View>
  );
}

/** Petite option (demi-page) : images ou surfaces à gauche, ce qui est inclus à droite. */
function OptionCompacte({ h, o, premiere }: { h: H; o: OptionModele; premiere: boolean }) {
  const sections = [...o.colonnes[0], ...o.colonnes[1], ...avecFaitParVous(o)];
  const gauche = o.surfaces ? (LARGEUR - 12) / 2 : o.images.length ? LARGEUR * 0.64 : 0;
  const larg2 = o.images.length > 1 ? (gauche - 10) / 2 : gauche;
  return (
    <View style={premiere ? {} : { marginTop: 12 }} wrap={false}>
      <Text style={h.s.surtitre}>{o.surtitre.toLocaleUpperCase("fr-CA")}</Text>
      <Text style={[h.s.h1, { fontSize: 18, marginBottom: 4 }]}>{o.titre}</Text>
      {o.intro ? <Text style={h.s.intro}>{o.intro}</Text> : null}
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {gauche ? (
          <View style={{ width: gauche }}>
            {o.surfaces ? <Surfaces h={h} o={o} /> : (
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                {o.images.map((im) => <View key={im.cle} style={{ width: larg2 }}><Img h={h} cle={im.cle} legende={im.legende} hauteur={110} /></View>)}
              </View>
            )}
            {o.note ? <Text style={[h.s.gris, { marginTop: 6 }]}>{o.note}</Text> : null}
          </View>
        ) : null}
        <View style={{ width: gauche ? LARGEUR - gauche - 12 : LARGEUR }}>
          {/* Petite option avec images (détaillé p. 4) : une seule liste, « fait par vous » en simple puce. */}
          {!o.surfaces && o.images.length && o.colonnes.flat().length <= 1 ? <Puces h={h} items={[...o.colonnes.flat().flatMap((x) => x.puces), ...o.faitParClient]} /> : <Sections h={h} sections={sections} />}
        </View>
      </View>
      <Bandeau h={h} o={o} />
    </View>
  );
}

function Materiaux({ h, b }: { h: H; b: BlocModele }) {
  const W = [0.21, 0.33, 0.33, 0.13];
  return (
    <View>
      <View wrap={false}>
        <Text style={h.s.surtitre}>MATÉRIAUX</Text>
        <Text style={h.s.h1}>{b.titre}</Text>
        {b.intro ? <Text style={h.s.intro}>{b.intro}</Text> : null}
      </View>
      {b.tableaux.map((t, i) => (
        <View key={i} style={{ marginBottom: 12 }}>
          <View style={h.s.trEntete} wrap={false}>
            {[t.entete.toLocaleUpperCase("fr-CA"), "AVANTAGES", "DÉSAVANTAGES", "PRIX"].map((x, k) => <Text key={k} style={[h.s.th, { width: `${W[k] * 100}%`, paddingHorizontal: 4 }, k === 3 ? h.s.num : {}]}>{x}</Text>)}
          </View>
          {t.lignes.map((l, j) => (
            <View key={j} style={[h.s.tr, l.inclus ? h.s.trAccent : {}]} wrap={false}>
              <View style={{ width: `${W[0] * 100}%`, paddingHorizontal: 4 }}><Text style={{ fontSize: 8.8, fontWeight: 700 }}>{l.nom}</Text>{l.sousTitre ? <Text style={h.s.tdGris}>{l.sousTitre}</Text> : null}</View>
              <Text style={[h.s.td, { width: `${W[1] * 100}%` }]}>{l.avantages}</Text>
              <Text style={[h.s.td, { width: `${W[2] * 100}%` }]}>{l.desavantages}</Text>
              <Text style={[h.s.td, h.s.num, { width: `${W[3] * 100}%`, fontWeight: l.inclus ? 700 : 400 }]}>{l.prix}</Text>
            </View>
          ))}
        </View>
      ))}
      {b.conseils.length ? <View wrap={false}><Text style={h.s.h3}>Notre conseil</Text><Puces h={h} items={b.conseils} /></View> : null}
    </View>
  );
}

const COLS = [0.5, 0.16, 0.11, 0.11, 0.12];
function TableauPrix({ h, entete, rangees, pastille = false }: { h: H; entete: string; rangees: (RangeePrix | (RangeePrix & { pastille?: boolean }))[]; pastille?: boolean }) {
  return (
    <View>
      <View style={h.s.trEntete} wrap={false}>
        {[entete, "AVANT TAXES", "TPS", "TVQ", "TOTAL"].map((x, k) => <Text key={k} style={[h.s.th, { width: `${COLS[k] * 100}%`, paddingHorizontal: 4 }, k ? h.s.num : {}]}>{x}</Text>)}
      </View>
      {rangees.map((r, i) => (
        <View key={i} style={[h.s.tr, r.accent ? h.s.trAccent : {}]} wrap={false}>
          <View style={{ width: `${COLS[0] * 100}%`, paddingHorizontal: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ fontSize: 8.8 }}>
                {r.numero != null ? <Text style={{ fontWeight: 700 }}>{`Option ${r.numero}`}</Text> : null}
                {r.numero != null ? " · " : ""}
                <Text style={{ fontWeight: r.accent || (pastille && r.gras) ? 700 : 400 }}>{r.libelle}</Text>
              </Text>
              {pastille ? <Text style={h.s.pastille}>Option</Text> : null}
            </View>
            {r.desc ? <Text style={h.s.tdGris}>{r.desc}</Text> : null}
          </View>
          {[r.ht, r.tps, r.tvq, r.ttc].map((x, k) => <Text key={k} style={[h.s.td, h.s.num, { width: `${COLS[k + 1] * 100}%`, fontWeight: (r.accent || r.gras) && (k === 0 || k === 3) && !pastille ? 700 : 400 }]}>{x}</Text>)}
        </View>
      ))}
    </View>
  );
}

function Liste({ h, titre, items }: { h: H; titre: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <View>
      <View wrap={false}><Text style={h.s.h3}>{titre}</Text><Puces h={h} items={items.slice(0, 1)} /></View>
      <Puces h={h} items={items.slice(1)} />
    </View>
  );
}

function DocumentDetaille({ m, h }: { m: ModeleDetaille; h: H }) {
  const cv = m.couverture;
  const p = m.pourquoi;
  return (
    <Document title={`${cv.titre} — ${cv.client}`} author={m.marque.replace(/ /g, "")} language="fr-CA">
      {/* 1. Couverture : aucun prix */}
      {cadre({ h: h, m: m, children: (<>
        {cv.surtitre ? <Text style={h.s.surtitre}>{cv.surtitre.toLocaleUpperCase("fr-CA")}</Text> : null}
        <Text style={h.s.h1Grand}>{cv.titre}{"\n"}{cv.client}</Text>
        {cv.intro ? <Text style={h.s.intro}>{cv.intro}</Text> : null}
        {cv.image ? <View style={{ marginBottom: 12 }}><Img h={h} cle={cv.image.cle} legende={cv.image.legende} hauteur={cv.encadres.length > 2 ? 330 : 370} /></View> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
          {cv.encadres.map((e, i) => (
            <View key={i} style={h.s.encadreOption} wrap={false}>
              <Text style={{ fontSize: 9.5 }}><Text style={{ fontWeight: 700 }}>{e.libelle}</Text> · {e.nom}</Text>
              {e.duree ? <Text style={{ fontSize: 8.5, marginTop: 2 }}>{e.duree}</Text> : null}
            </View>
          ))}
        </View>
      </>) })}

      {/* 2. Une page par partie (petites options deux par page), bloc Matériaux après son option */}
      {m.pages.map((pg, i) => (
        cadre({ cle: i, h: h, m: m, children: (<>
          {pg.type === "materiaux" ? <Materiaux h={h} b={pg.bloc} /> : pg.options.length > 1 || pg.options[0].compact
            ? pg.options.map((o, k) => <OptionCompacte key={o.numero} h={h} o={o} premiere={k === 0} />)
            : <OptionPleine h={h} o={pg.options[0]} />}
        </>) })
      ))}

      {/* 3. Prix */}
      {cadre({ h: h, m: m, children: (<>
        <View wrap={false}><Text style={h.s.surtitre}>PRIX</Text><Text style={h.s.h1}>{m.prix.titre}</Text><Text style={h.s.intro}>{m.prix.intro}</Text></View>
        <TableauPrix h={h} entete={m.couverture.encadres.length > 1 ? "PARTIE" : "TRAVAUX"} rangees={m.prix.rangees} />
        {m.prix.noteChoix ? <Text style={[h.s.gris, { marginTop: 6 }]}>{m.prix.noteChoix}</Text> : null}
        <View style={{ marginTop: 6 }}>
          <Liste h={h} titre="Comment lire ces prix" items={m.prix.lireCesPrix} />
          <Liste h={h} titre="Non inclus" items={m.prix.nonInclus} />
          <Liste h={h} titre="Conditions" items={m.prix.conditions} />
        </View>
      </>) })}

      {/* 4. Ajouts, groupés par partie */}
      {m.ajouts ? (
        cadre({ h: h, m: m, children: (<>
          <View wrap={false}><Text style={h.s.surtitre}>AJOUTS</Text><Text style={h.s.h1}>Pour aller plus loin</Text><Text style={h.s.intro}>{m.ajouts.intro}</Text></View>
          {m.ajouts.groupes.map((g, i) => (
            <View key={i} style={{ marginBottom: 12 }}>
              <TableauPrix h={h} entete={g.titre} pastille rangees={g.lignes.map((l) => ({ libelle: l.nom, numero: null, desc: l.desc, ht: l.ht, tps: l.tps, tvq: l.tvq, ttc: l.ttc, accent: false, gras: true }))} />
            </View>
          ))}
        </>) })
      ) : null}

      {/* 5. Annexe : photos des pièces actuelles */}
      {m.photosAvant.length ? (
        cadre({ h: h, m: m, children: (<>
          <View wrap={false}><Text style={h.s.surtitre}>ANNEXE</Text><Text style={[h.s.h1, { marginBottom: 10 }]}>Photos des pièces actuelles</Text></View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
            {m.photosAvant.map((ph) => <View key={ph.cle} style={{ width: (LARGEUR - 12) / 2, marginBottom: 10 }}><Img h={h} cle={ph.cle} legende={ph.legende} hauteur={m.photosAvant.length > 4 ? 172 : 230} /></View>)}
          </View>
        </>) })
      ) : null}

      {/* 6. Prochaines étapes, versements, Pourquoi choisir */}
      {cadre({ h: h, m: m, dernier: true, children: (<>
        <View wrap={false}><Text style={h.s.surtitre}>POUR ALLER DE L'AVANT</Text><Text style={h.s.h1}>Prochaines étapes</Text><Text style={h.s.intro}>{m.etapes.intro}</Text></View>
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }} wrap={false}>
          {m.etapes.cartes.map((c, i) => (
            <View key={i} style={h.s.carte}>
              <Text style={h.s.rond}>{i + 1}</Text>
              <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 3 }}>{c.titre}</Text>
              <Text style={{ fontSize: 7.8, color: GRIS, lineHeight: 1.45 }}>{c.texte}</Text>
            </View>
          ))}
        </View>
        <View wrap={false}>
          <View style={h.s.trEntete}>
            <Text style={[h.s.th, { flex: 1, paddingHorizontal: 4 }]}>PAIEMENT (TAXES INCLUSES)</Text>
            {m.etapes.colonnes.map((x, k) => <Text key={k} style={[h.s.th, h.s.num, { width: 92, paddingHorizontal: 4 }]}>{x.toLocaleUpperCase("fr-CA")}</Text>)}
          </View>
          {m.etapes.lignes.map((l, i) => (
            <View key={i} style={[h.s.tr, l.accent ? h.s.trAccent : {}]}>
              <Text style={[h.s.td, { flex: 1, fontWeight: l.accent ? 700 : 400 }]}>{l.libelle}</Text>
              {l.montants.map((x, k) => <Text key={k} style={[h.s.td, h.s.num, { width: 92, fontWeight: l.accent ? 700 : 400 }]}>{x}</Text>)}
            </View>
          ))}
        </View>
        {m.etapes.contact ? <Text style={{ fontSize: 9, fontWeight: 700, marginTop: 6 }}>{m.etapes.contact}</Text> : null}
        <View style={h.s.pourquoi} wrap={false}>
          <Text style={h.s.pourquoiTitre}>{p.titre}</Text>
          {p.avis ? (
            <View style={h.s.avis}>
              <Text style={h.s.avisNote}>{p.avis.note}</Text>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row" }}>{[0, 1, 2, 3, 4].map((k) => <Etoile key={k} h={h} />)}</View>
                <Text style={{ fontSize: 11.5, fontWeight: 700, marginTop: 3 }}>{p.avis.titre}</Text>
                <Text style={{ fontSize: 7.8, color: GRIS, marginTop: 2 }}>{p.avis.sousTitre} <Link src={p.avis.lien} style={h.s.lien}><Text>{p.avis.lien.replace(/^https?:\/\/(www\.)?/, "")}</Text></Link></Text>
              </View>
            </View>
          ) : null}
          <Text style={{ fontSize: 9.3, marginBottom: 4 }}>{p.intro}</Text>
          <Puces h={h} coche items={p.points} />
          {m.etapes.garantie ? <Text style={{ fontSize: 9.3, fontWeight: 700, marginTop: 6 }}>{m.etapes.garantie}</Text> : null}
        </View>
      </>) })}
    </Document>
  );
}

export function SoumissionDetailleePdf({ identite, m, images }: { identite: Identite; m: ModeleDetaille; images: Record<string, Buffer> }) {
  const P = paletteSoumission(identite.marque);
  return <DocumentDetaille m={m} h={{ s: creerStyles(P.roseFonce, P.rosePale), accent: P.roseFonce, pale: P.rosePale, images }} />;
}

