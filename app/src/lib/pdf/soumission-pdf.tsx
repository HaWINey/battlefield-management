import * as React from "react";
import path from "node:path";
import { Document, Font, Image, Link, Page, Path, Polygon, StyleSheet, Svg, Text as TextePdf, View } from "@react-pdf/renderer";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { TypeSoumissionValeur } from "@/lib/soumission-types";
import { modeleSoumission, type ColonneEncadre, type GroupePuces, type ModeleSoumission } from "@/lib/soumission-document";
import type { Identite } from "@/lib/organisation/identite";
import { paletteSoumission, type PaletteSoumission } from "@/lib/marque/marque";
import type { AvisGoogle } from "@/lib/avis-google-format";
import { mentionRendus } from "@/lib/soumission-rendus-texte";
import { mentionConception } from "@/lib/configurateur-3d/conception-soumission";
import type { ConceptionPdf } from "@/lib/configurateur-3d/serveur/conception-soumission";

/**
 * PDF de soumission — gabarit du 2026-11-04 (modèle : soumission « Sainte-Croix »).
 * Même identité pour la rénovation intérieure et les travaux extérieurs ; le CONTENU vient
 * de lib/soumission-document.ts, partagé avec le DOCX. Depuis le 2026-11-10 : identité OFFICIELLE OPERATRICE — logo
 * (PNG tirés des SVG officiels) et police Montserrat (OFL, graisses fixes tirées de la police variable), dans
 * src/lib/pdf/polices — l'image garde src/ à l'exécution.
 * Les PDF déjà enregistrés ne changent pas : seul « Régénérer » ou une nouvelle soumission
 * utilise ce gabarit.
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
/**
 * Logos livrés avec le code (organisation opératrice sans logo déposé, module 13) : mot « OPERATRICE » blanc (bandeau) et
 * logo complet en couleur (en-tête de la première page). Autre organisation : logos déposés (lib/marque/serveur.ts
 * → logosPdf), sinon le nom.
 */
const LOGO_BLANC = path.join(POLICES, "logo-blanc.png");
const LOGO_COULEUR = path.join(POLICES, "logo-couleur.png");
type SourceLogo = Buffer | string | null;

const MARGE = 50.4;

/**
 * Aucune césure : la césure de react-pdf suit les règles ANGLAISES (« affais-sé ») quelle que soit
 * la langue déclarée (fr-CA, ci-dessous, ne sert qu'aux lecteurs d'écran et aux métadonnées).
 * Réglée par texte (et non par Font.registerHyphenationCallback, qui changerait TOUS les PDF).
 */
const sansCesure = (mot: string) => [mot];
function Text(props: React.ComponentProps<typeof TextePdf>) {
  return <TextePdf hyphenationCallback={sansCesure} {...props} />;
}

/** Styles du gabarit pour une palette (module 13 T13.9 : palette de la marque ; Exemple = palette d'origine). */
const creerStyles = (P: PaletteSoumission) => StyleSheet.create({
  page: { fontFamily: "Montserrat", fontSize: 9, color: P.encre, paddingTop: 53, paddingBottom: 62, paddingHorizontal: MARGE, lineHeight: 1.45 },
  bandeau: { position: "absolute", top: 0, left: 0, right: 0, height: 30, backgroundColor: P.rose, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: MARGE },
  marque: { height: 14, width: 76.8 },
  marqueTexte: { color: "#ffffff", fontSize: 10, fontWeight: 700, lineHeight: 1 },
  logoTete: { position: "absolute", top: 44, right: MARGE, width: 78, height: 64.8 },
  sousSection: { marginTop: 8 },
  sousTitre: { fontSize: 7.5, color: P.gris, letterSpacing: 0.3, marginBottom: 3 },
  phase: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 0.5, borderBottomColor: P.filet, paddingVertical: 2.5 },
  phaseQuand: { color: P.gris, fontSize: 8.5 },
  materiaux: { flexDirection: "row", flexWrap: "wrap" },
  materiau: { fontSize: 8.5, backgroundColor: P.rosePale, borderRadius: 3, paddingVertical: 2, paddingHorizontal: 6, marginRight: 4, marginBottom: 4 },
  pourquoi: { marginTop: 18, backgroundColor: P.rosePale, borderLeftWidth: 3, borderLeftColor: P.rose, paddingVertical: 14, paddingHorizontal: 16, fontSize: 10 },
  pourquoiTitre: { fontSize: 16, fontWeight: 700, color: P.roseFonce, marginBottom: 6, lineHeight: 1.3 },
  bandeauDroite: { color: "#ffffff", fontSize: 8.5, lineHeight: 1 },
  surtitre: { fontSize: 7.5, color: P.gris, letterSpacing: 0.3, marginBottom: 1 },
  titre: { fontSize: 20, fontWeight: 700, lineHeight: 1.2 },
  numero: { fontSize: 7.5, color: P.gris, marginTop: 1 },
  entete: { flexDirection: "row", marginTop: 6 },
  enteteCol: { paddingRight: 8 },
  etiquette: { fontSize: 7.5, color: P.gris, letterSpacing: 0.3, marginBottom: 3 },
  valeur: { fontSize: 9 },
  petitGris: { fontSize: 8, color: P.gris },
  encadre: { marginTop: 14, backgroundColor: P.rosePale, borderLeftWidth: 3, borderLeftColor: P.rose, paddingTop: 9, paddingBottom: 9, paddingLeft: 10, paddingRight: 10 },
  encadreTitre: { fontSize: 7.5, color: P.gris, letterSpacing: 0.3, marginBottom: 6 },
  colonnes: { flexDirection: "row", flexWrap: "wrap" },
  colonne: { width: "33.33%", paddingTop: 4, paddingBottom: 4, paddingHorizontal: 4 },
  colonneForfait: { borderWidth: 1, borderColor: P.rose, backgroundColor: "#ffffff" },
  colEtiquette: { fontSize: 7.5, marginBottom: 5 },
  colPrix: { fontSize: 11, fontWeight: 700 },
  colTaxes: { fontSize: 8, fontWeight: 600, color: P.gris },
  colLigne: { fontSize: 8, color: P.gris, marginTop: 3, lineHeight: 1.25 },
  encadreBas: { fontSize: 8, color: P.gris, marginTop: 6 },
  h2: { fontSize: 13, fontWeight: 700, color: P.roseFonce, marginTop: 16, marginBottom: 4, lineHeight: 1.3 },
  h3: { fontSize: 10, fontWeight: 500, marginTop: 6, marginBottom: 2 },
  para: { marginBottom: 2 },
  puce: { flexDirection: "row", paddingLeft: 3 },
  puceRond: { width: 9 },
  prixLigne: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderTopWidth: 0.75, borderTopColor: P.filet, marginTop: 6, paddingTop: 5 },
  prixLibelle: { fontSize: 10 },
  prixValeur: { fontSize: 10, fontWeight: 500 },
  tableEntete: { flexDirection: "row", paddingBottom: 6, paddingTop: 4 },
  th: { fontSize: 7.5, color: P.gris },
  tr: { flexDirection: "row", borderTopWidth: 0.75, borderTopColor: P.filet, paddingVertical: 6 },
  trAccent: { backgroundColor: P.rosePale, borderTopWidth: 1, borderTopColor: P.encre },
  td: { fontSize: 9, paddingHorizontal: 4 },
  num: { textAlign: "right" },
  noteGrise: { fontSize: 7.5, color: P.gris, marginTop: 6, lineHeight: 1.4 },
  pied: { position: "absolute", top: 740, left: MARGE, right: MARGE, borderTopWidth: 0.75, borderTopColor: P.filet, paddingTop: 7, flexDirection: "row", justifyContent: "space-between" },
  piedTexte: { fontSize: 7.5, color: P.gris, lineHeight: 1.2 },
  accueil: { marginTop: 10, fontSize: 9, lineHeight: 1.5 },
  encadreHaut: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 },
  garanti: { fontSize: 8, fontWeight: 700, color: P.roseFonce },
  colonneRecommandee: { borderWidth: 1, borderColor: P.rose, backgroundColor: "#ffffff" },
  ruban: { alignSelf: "flex-start", backgroundColor: P.rose, color: "#ffffff", fontSize: 6.5, fontWeight: 700, letterSpacing: 0.4, paddingVertical: 1.5, paddingHorizontal: 4, borderRadius: 2, marginBottom: 4 },
  atouts: { flexDirection: "row", flexWrap: "wrap", marginTop: 5 },
  atout: { flexDirection: "row", alignItems: "center", marginRight: 12, fontSize: 8, color: P.encre },
  lien: { color: P.roseFonce, textDecoration: "none", fontSize: 8 },
  badgeReco: { fontSize: 7, fontWeight: 700, color: "#ffffff", backgroundColor: P.rose, borderRadius: 2, paddingVertical: 1.5, paddingHorizontal: 4, marginTop: 18, marginLeft: 6 },
  signer: { marginTop: 14, borderWidth: 1, borderColor: P.rose, borderRadius: 4, paddingVertical: 10, paddingHorizontal: 12 },
  signerTitre: { fontSize: 13, fontWeight: 700, color: P.roseFonce, marginBottom: 3, lineHeight: 1.25 },
  etapes: { flexDirection: "row", marginTop: 8 },
  etape: { width: "33.33%", paddingRight: 10 },
  rond: { width: 16, height: 16, borderRadius: 8, backgroundColor: P.rose, color: "#ffffff", fontSize: 8, fontWeight: 700, textAlign: "center", paddingTop: 3.5, marginBottom: 4, lineHeight: 1 },
  etapeTitre: { fontSize: 9, fontWeight: 600, marginBottom: 2 },
  contact: { marginTop: 8, fontSize: 9, fontWeight: 600 },
  avisVedette: { flexDirection: "row", alignItems: "center", backgroundColor: "#ffffff", borderRadius: 4, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 10 },
  avisNote: { fontSize: 30, fontWeight: 700, color: P.roseFonce, lineHeight: 1, marginRight: 12 },
  avisTitre: { fontSize: 12.5, fontWeight: 700, color: P.encre, marginTop: 3 },
  avisSous: { fontSize: 8.5, color: P.gris, marginTop: 2 },

});

type Styles = ReturnType<typeof creerStyles>;
/**
 * Habillage du document (palette de la marque + styles + logos), passé en prop `h` à chaque composant (pas de
 * contexte React : ce fichier est aussi compilé pour les actions serveur, dont le React n'a pas createContext).
 */
type Habillage = { s: Styles; P: PaletteSoumission; logos: { bandeau: SourceLogo; entete: SourceLogo }; rendus?: RenduPdf[]; conception?: ConceptionPdf | null };

/** Rendu IA joint à la soumission (image déjà réduite en JPEG par lib/soumission-rendus.ts). */
export interface RenduPdf { src: Buffer; legende: string }


/** « Votre projet en images » : 1 image pleine largeur, 2 côte à côte, 3-4 en grille. */
function RendusProjet({ h, rendus, entreprise }: { h: Habillage; rendus: RenduPdf[]; entreprise: string }) {
  const { s } = h;
  const largeur = rendus.length === 1 ? "100%" : "49%";
  const hauteur = rendus.length === 1 ? 300 : rendus.length === 2 ? 190 : 160;
  return (
    <View wrap={false}>
      <Text style={s.h2}>Votre projet en images</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
        {rendus.map((r, i) => (
          <View key={i} style={{ width: largeur, marginBottom: 6 }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
            <Image src={r.src} style={{ width: "100%", height: hauteur, objectFit: "cover", borderRadius: 3 }} />
            {r.legende ? <Text style={[s.petitGris, { marginTop: 2 }]}>{r.legende}</Text> : null}
          </View>
        ))}
      </View>
      <Text style={s.noteGrise}>{mentionRendus(entreprise)}</Text>
    </View>
  );
}

/**
 * « Votre conception » (G3, soumission liée à un configurateur 3D) : image réaliste pleine largeur, vues 3D côte à côte,
 * récapitulatif des choix, correspondance options ↔ combinaisons du client. Rendu SEULEMENT quand la conception existe :
 * une soumission sans configurateur garde exactement son gabarit.
 */
function ConceptionProjet({ h, c, entreprise }: { h: Habillage; c: ConceptionPdf; entreprise: string }) {
  const { s } = h;
  const n = c.vues.length;
  const largeur = n === 1 ? "100%" : n === 2 ? "49%" : "32%";
  const hauteur = n === 1 ? 280 : n === 2 ? 170 : 115;
  const moitie = Math.ceil(c.recap.length / 2);
  return (
    <View break>
      <View wrap={false}>
        <Text style={s.h2}>Votre conception{c.titre ? ` · ${c.titre}` : ""}</Text>
        {c.realiste ? (
          <View style={{ marginBottom: 6 }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
            <Image src={c.realiste.src} style={{ width: "100%", height: 260, objectFit: "cover", borderRadius: 3 }} />
            <Text style={[s.petitGris, { marginTop: 2 }]}>{c.realiste.legende}</Text>
          </View>
        ) : null}
        {n ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
            {c.vues.map((v, i) => (
              <View key={i} style={{ width: largeur, marginBottom: 6 }}>
                {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
                <Image src={v.src} style={{ width: "100%", height: hauteur, objectFit: "cover", borderRadius: 3 }} />
                {v.legende ? <Text style={[s.petitGris, { marginTop: 2 }]}>{v.legende}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
        <Text style={s.noteGrise}>{mentionConception(entreprise)}</Text>
      </View>
      {c.recap.length ? (
        <View style={s.sousSection} wrap={false}>
          <Text style={s.sousTitre}>VOS CHOIX</Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <View style={{ width: "49%" }}><Puces h={h} items={c.recap.slice(0, moitie)} /></View>
            <View style={{ width: "49%" }}><Puces h={h} items={c.recap.slice(moitie)} /></View>
          </View>
        </View>
      ) : null}
      {c.correspondances.map((x, i) => (
        <View key={i} style={s.sousSection} wrap={false}>
          <Text style={s.sousTitre}>{`OPTION ${x.option} · ${x.combinaison.toLocaleUpperCase("fr-CA")}`}</Text>
          <Puces h={h} items={x.lignes} />
        </View>
      ))}
    </View>
  );
}

const colW = { libelle: "40%", ht: "16%", tps: "14%", tvq: "15%", ttc: "15%" } as const;

/** Crochet dessiné (la police n'a pas le caractère ✓). */
function Coche({ h, taille = 7 }: { h: Habillage; taille?: number }) {
  return (
    <Svg width={taille} height={taille} viewBox="0 0 10 10">
      <Path d="M1.4 5.3 L4 7.8 L8.8 2.3" stroke={h.P.rose} strokeWidth={1.7} fill="none" />
    </Svg>
  );
}

/** Étoile dessinée (avis Google). */
function Etoile({ h, taille = 8 }: { h: Habillage; taille?: number }) {
  return (
    <Svg width={taille} height={taille} viewBox="0 0 10 10" style={{ marginRight: taille > 10 ? 2 : 1 }}>
      <Polygon points="5,0.4 6.4,3.5 9.8,3.8 7.2,6 8,9.4 5,7.6 2,9.4 2.8,6 0.2,3.8 3.6,3.5" fill={h.P.rose} />
    </Svg>
  );
}

function Puces({ items, h, coche = false }: { items: string[]; h: Habillage; coche?: boolean }) {
  const { s } = h;
  return (
    <>
      {items.map((t, i) => (
        <View key={i} style={s.puce} wrap={false}>
          {coche ? <View style={[s.puceRond, { paddingTop: 2.6 }]}><Coche h={h} /></View> : <Text style={s.puceRond}>•</Text>}
          <Text style={{ flex: 1 }}>{t}</Text>
        </View>
      ))}
    </>
  );
}

function Groupes({ groupes, h }: { groupes: GroupePuces[]; h: Habillage }) {
  const { s } = h;
  return (
    <>
      {groupes.map((g, i) => (
        <View key={i}>
          {/* Le sous-titre reste collé à sa première puce. */}
          <View wrap={false}>
            {g.sousTitre ? <Text style={s.h3}>{g.sousTitre}</Text> : null}
            <Puces h={h} coche items={g.puces.slice(0, 1)} />
          </View>
          <Puces h={h} coche items={g.puces.slice(1)} />
        </View>
      ))}
    </>
  );
}

function Colonne({ c, h }: { c: ColonneEncadre; h: Habillage }) {
  const { s, P } = h;
  const style = c.forfait ? [s.colonne, s.colonneForfait] : c.recommande ? [s.colonne, s.colonneRecommandee] : s.colonne;
  return (
    <View style={style}>
      {c.recommande ? <Text style={s.ruban}>NOTRE RECOMMANDATION</Text> : null}
      <Text style={[s.colEtiquette, c.forfait ? { color: P.roseFonce } : {}]}>{c.etiquette}</Text>
      <Text>
        <Text style={s.colPrix}>{c.prix}</Text>
        <Text style={s.colTaxes}> taxes incluses</Text>
      </Text>
      {c.economie || c.ligne ? (
        <Text style={s.colLigne}>
          {c.economie ? <Text style={{ color: P.roseFonce }}>{c.economie} </Text> : null}
          {c.ligne ?? ""}
        </Text>
      ) : null}
    </View>
  );
}

/** Titre de section collé à son premier contenu. */
function Section({ titre, children, premier, h }: { titre: string; children?: React.ReactNode; premier?: React.ReactNode; h: Habillage }) {
  const { s } = h;
  return (
    <View>
      <View wrap={false}>
        <Text style={s.h2}>{titre}</Text>
        {premier}
      </View>
      {children}
    </View>
  );
}

/** Un groupe de « Vos choix de matériaux » : la pièce (et son style), puis un choix par puce. */
function GroupeChoix({ h, g }: { h: Habillage; g: { titre: string; puces: string[] } }) {
  return (
    <View style={h.s.sousSection} wrap={false}>
      <Text style={h.s.sousTitre}>{g.titre.toLocaleUpperCase("fr-CA")}</Text>
      <Puces h={h} items={g.puces} />
    </View>
  );
}

/** Lien affiché sans « https:// » (plus court, toujours cliquable). */
const lienCourt = (u: string) => u.replace(/^https?:\/\//, "");

function DocumentSoumission({ m, h }: { m: ModeleSoumission; h: Habillage }) {
  const { s, logos } = h;
  return (
    <Document title={`Soumission${m.numero ? ` ${m.numero}` : ""} — ${m.client}`} author={m.entreprise.nom} language="fr-CA">
      <Page size="LETTER" style={s.page}>
        <View style={s.bandeau} fixed>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf), pas une balise HTML */}
          {logos.bandeau ? <Image src={logos.bandeau} style={s.marque} /> : <Text style={s.marqueTexte}>{m.entreprise.marque}</Text>}
          <Text style={s.bandeauDroite}>{m.bandeau}</Text>
        </View>
        <View style={s.pied} fixed>
          <Text style={s.piedTexte}>{m.pied}</Text>
          <Text style={s.piedTexte} render={({ pageNumber, totalPages }) => `Page ${pageNumber} de ${totalPages}`} />
        </View>

        {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
        {logos.entete ? <Image src={logos.entete} style={s.logoTete} /> : null}
        {/* Bloc du titre : place laissée au logo, en haut à droite. */}
        <View style={{ paddingRight: 96, minHeight: 58 }}>
          <Text style={s.surtitre}>SOUMISSION</Text>
          <Text style={s.titre}>{m.titre}</Text>
          {m.numero ? <Text style={s.numero}>{m.numero}</Text> : null}
          {m.resume ? <Text style={[s.petitGris, { marginTop: 4 }]}>{m.resume}</Text> : null}
        </View>
        <View style={s.entete}>
          <View style={[s.enteteCol, { width: "50%" }]}>
            <Text style={s.etiquette}>CLIENT</Text>
            <Text style={s.valeur}>{m.client}</Text>
            {m.adresse ? <Text style={s.petitGris}>{m.adresse}</Text> : null}
          </View>
          <View style={[s.enteteCol, { width: "25%" }]}>
            <Text style={s.etiquette}>DATE</Text>
            <Text style={s.valeur}>{m.date}</Text>
          </View>
          <View style={[s.enteteCol, { width: "25%" }]}>
            <Text style={s.etiquette}>VALIDE JUSQU&apos;AU</Text>
            <Text style={s.valeur}>{m.valideJusquau}</Text>
          </View>
        </View>

        <Text style={s.accueil}>{m.accueil}</Text>

        <View style={s.encadre} wrap={false}>
          <View style={s.encadreHaut}>
            <Text style={[s.encadreTitre, { marginBottom: 0 }]}>VOTRE PROJET EN BREF</Text>
            <Text style={s.garanti}>{m.encadre.garanti}</Text>
          </View>
          <View style={s.colonnes}>
            {m.encadre.colonnes.map((c, i) => <Colonne h={h} key={i} c={c} />)}
          </View>
          <Text style={s.encadreBas}>{m.encadre.bas}</Text>
          {m.encadre.atouts.length > 0 ? (
            <View style={s.atouts}>
              {m.encadre.atouts.map((a, i) => (
                <View key={i} style={s.atout}><Coche h={h} taille={7.5} /><Text style={{ marginLeft: 3 }}>{a}</Text></View>
              ))}
            </View>
          ) : null}
        </View>

        {m.projets.map((p, i) => (
          <View key={i}>
            <View wrap={false}>
              <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                <Text style={[s.h2, { flex: 1 }]}>{p.titre}</Text>
                {p.recommande ? <Text style={s.badgeReco}>RECOMMANDÉE</Text> : null}
              </View>
              {p.description ? <Text style={s.para}>{p.description}</Text> : null}
            </View>
            <Groupes h={h} groupes={p.groupes} />
            {p.rappel ? <Text style={[s.petitGris, { marginTop: 3 }]}>{p.rappel}</Text> : null}
            {p.deroulement.length > 0 ? (
              <View style={s.sousSection}>
                <View wrap={false}>
                  <Text style={s.sousTitre}>DÉROULEMENT ET DURÉE{p.duree ? ` · ${p.duree.toUpperCase()}` : ""}</Text>
                  <View style={s.phase}><Text style={{ flex: 1 }}>{p.deroulement[0].phase}</Text><Text style={s.phaseQuand}>{p.deroulement[0].quand}</Text></View>
                </View>
                {p.deroulement.slice(1).map((ph, k) => (
                  <View key={k} style={s.phase} wrap={false}><Text style={{ flex: 1 }}>{ph.phase}</Text><Text style={s.phaseQuand}>{ph.quand}</Text></View>
                ))}
              </View>
            ) : null}
            {p.materiaux.length > 0 ? (
              <View style={s.sousSection} wrap={false}>
                <Text style={s.sousTitre}>MATÉRIAUX UTILISÉS</Text>
                <View style={s.materiaux}>{p.materiaux.map((nom, k) => <Text key={k} style={s.materiau}>{nom}</Text>)}</View>
              </View>
            ) : null}
            <View style={s.prixLigne} wrap={false}>
              <Text style={s.prixLibelle}>{p.prixLibelle}</Text>
              <Text>
                <Text style={s.prixValeur}>{p.prix}</Text>
                <Text style={s.petitGris}> avant taxes</Text>
              </Text>
            </View>
          </View>
        ))}

        {m.choixMateriaux.length > 0 ? (
          // Titre collé au 1er groupe (jamais seul en bas de page), comme les autres sections.
          <Section h={h} titre="Vos choix de matériaux" premier={<GroupeChoix h={h} g={m.choixMateriaux[0]} />}>
            {m.choixMateriaux.slice(1).map((g, i) => <GroupeChoix key={i} h={h} g={g} />)}
          </Section>
        ) : null}

        {h.rendus?.length ? <RendusProjet h={h} rendus={h.rendus.slice(0, 4)} entreprise={m.entreprise.nom} /> : null}
        {h.conception ? <ConceptionProjet h={h} c={h.conception} entreprise={m.entreprise.nom} /> : null}

        {m.inclusionsEnLigne ? <Text style={[s.noteGrise, { marginTop: 10 }]}>{m.inclusionsEnLigne}</Text> : null}
        {m.inclusions.length > 0 ? (
          <Section h={h} titre="Inclusions" premier={<Puces h={h} coche items={m.inclusions.slice(0, 1)} />}>
            <Puces h={h} coche items={m.inclusions.slice(1)} />
          </Section>
        ) : null}

        {m.aNoter.length > 0 ? (
          <Section h={h} titre="À noter" premier={<Puces h={h} items={m.aNoter.slice(0, 1)} />}>
            <Puces h={h} items={m.aNoter.slice(1)} />
          </Section>
        ) : null}

        {m.forfait ? (
          <View wrap={false}>
            <Text style={s.h2}>{m.forfait.titre}</Text>
            <Text style={s.para}>{m.forfait.texte}</Text>
          </View>
        ) : null}

        <View wrap={false}>
          <Text style={s.h2}>{m.choix.titre}</Text>
          <View style={s.tableEntete}>
            <Text style={[s.th, { width: colW.libelle }]} />
            <Text style={[s.th, s.td, s.num, { width: colW.ht }]}>Avant taxes</Text>
            <Text style={[s.th, s.td, s.num, { width: colW.tps }]}>TPS 5 %</Text>
            <Text style={[s.th, s.td, s.num, { width: colW.tvq }]}>TVQ 9,975 %</Text>
            <Text style={[s.th, s.td, s.num, { width: colW.ttc }]}>Total</Text>
          </View>
          {m.choix.rangees.map((r, i) => {
            const b = r.accent ? { fontWeight: 700 as const } : {};
            return (
              <View key={i} style={r.accent ? [s.tr, s.trAccent] : s.tr}>
                <View style={{ width: colW.libelle }}>
                  <Text style={s.td}>{r.libelle}</Text>
                  {r.recommande ? <Text style={[s.td, { fontSize: 7, color: h.P.roseFonce, fontWeight: 700, marginTop: 1 }]}>Notre recommandation</Text> : null}
                </View>
                <Text style={[s.td, s.num, b, { width: colW.ht }]}>{r.ht}</Text>
                <Text style={[s.td, s.num, b, { width: colW.tps }]}>{r.tps}</Text>
                <Text style={[s.td, s.num, b, { width: colW.tvq }]}>{r.tvq}</Text>
                <Text style={[s.td, s.num, b, { width: colW.ttc }]}>{r.ttc}</Text>
              </View>
            );
          })}
          <Text style={s.noteGrise}>{m.choix.note}</Text>
        </View>

        {/* Prochaine étape : juste après les prix (le client signe sous le document, sur la page en ligne). */}
        <View style={s.signer} wrap={false}>
          <Text style={s.signerTitre}>{m.signer.titre}</Text>
          <Text style={s.para}>{m.signer.texte}</Text>
          <View style={s.etapes}>
            {m.signer.etapes.map((e, i) => (
              <View key={i} style={s.etape}>
                <Text style={s.rond}>{i + 1}</Text>
                <Text style={s.etapeTitre}>{e.titre}</Text>
                <Text style={s.petitGris}>{e.texte}</Text>
              </View>
            ))}
          </View>
          {m.signer.contact ? <Text style={s.contact}>{m.signer.contact}</Text> : null}
        </View>

        {m.echeancier.length > 0 ? (
          <Section h={h} titre="Échéancier" premier={<Text style={s.para}>Échéancier prévu, à confirmer à la signature :</Text>}>
            <Puces h={h} items={m.echeancier} />
          </Section>
        ) : null}

        {m.hypotheses.length > 0 ? (
          <Section h={h} titre="Hypothèses" premier={<Puces h={h} items={m.hypotheses.slice(0, 1)} />}>
            <Puces h={h} items={m.hypotheses.slice(1)} />
          </Section>
        ) : null}

        {m.exclusions.puces.length > 0 ? (
          <Section h={h}
            titre="Exclusions"
            premier={m.exclusions.intro ? <Text style={s.para}>{m.exclusions.intro}</Text> : <Puces h={h} items={m.exclusions.puces.slice(0, 1)} />}
          >
            <Puces h={h} items={m.exclusions.intro ? m.exclusions.puces : m.exclusions.puces.slice(1)} />
            {m.exclusions.fin ? <Text style={s.noteGrise}>{m.exclusions.fin}</Text> : null}
          </Section>
        ) : null}

        {m.garantie ? <Section h={h} titre="Garantie" premier={<Text style={s.para}>{m.garantie}</Text>} /> : null}

        <View style={s.pourquoi} wrap={false}>
          <Text style={s.pourquoiTitre}>{m.pourquoi.titre}</Text>
          {m.pourquoi.avis ? (
            <View style={s.avisVedette}>
              <Text style={s.avisNote}>{m.pourquoi.avis.note}</Text>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row" }}>{[0, 1, 2, 3, 4].map((k) => <Etoile key={k} h={h} taille={15} />)}</View>
                <Text style={s.avisTitre}>{m.pourquoi.avis.titre}</Text>
                <Text style={s.avisSous}>
                  {m.pourquoi.avis.sousTitre}{" "}
                  <Link src={m.pourquoi.avis.lien} style={s.lien}><Text>{lienCourt(m.pourquoi.avis.lien)}</Text></Link>
                </Text>
              </View>
            </View>
          ) : null}
          <Text style={[s.para, { marginBottom: 4 }]}>{m.pourquoi.intro}</Text>
          <Puces h={h} coche items={m.pourquoi.points} />
        </View>

        <Text style={[s.noteGrise, { marginTop: 10 }]}>{m.mentionLegale}</Text>

      </Page>
    </Document>
  );
}

export function SoumissionPdf({
  identite,
  d,
  type = "EXTERIEUR",
  durees = [],
  emission = new Date(),
  numero = null,
  logos,
  avis = null,
  rendus = [],
  conception = null,
}: {
  /** Identité de l'entreprise (getIdentite() chez l'appelant serveur). */
  identite: Identite;
  d: SoumissionDraft;
  /** Conservé pour compatibilité des appels ; la date affichée vient d'`emission`. */
  dateStr?: string;
  type?: TypeSoumissionValeur;
  /** Jours de chantier par option (aiDraft.details[i].mainOeuvre.jours), null si inconnu. */
  durees?: (number | null)[];
  /** Date d'émission (date du document et fin de validité). */
  emission?: Date;
  /** Numéro SOU-AAAA-NNNN (petit, en gris, sous le titre). */
  numero?: string | null;
  /** Logos (lib/marque/serveur.ts → logosPdf) ; absent : logos d'origine pour l'opératrice, aucun sinon. */
  logos?: { bandeau: SourceLogo; entete: SourceLogo };
  /** Note Google réelle (lib/avis-google.ts). */
  avis?: AvisGoogle | null;
  /** Rendus IA joints par l'estimateur (max 4), placés après les options. */
  rendus?: RenduPdf[];
  /** « Votre conception » (configurateur 3D lié) ; absent = gabarit inchangé. */
  conception?: ConceptionPdf | null;
}) {
  const P = paletteSoumission(identite.marque);
  const l = logos ?? (identite.marque.logosIntegres ? { bandeau: LOGO_BLANC, entete: LOGO_COULEUR } : { bandeau: null, entete: null });
  return (
    <DocumentSoumission h={{ s: creerStyles(P), P, logos: l, rendus, ...(conception ? { conception } : {}) }} m={modeleSoumission(d, { identite, type, durees, emission, numero, avis })} />
  );
}
