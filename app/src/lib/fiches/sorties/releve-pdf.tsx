import * as React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { paletteDossier } from "@/lib/marque/marque";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { ENTETES, type DonneesRelevePdf } from "./releve-donnees";

/**
 * PDF du relevé de mesures (plan mesures-reekon § 12) — même identité que le dossier de plans et les soumissions
 * (bandeau, couleurs de la marque). AUCUN PRIX. Pages : relevé (plan coté, note de confiance, constats), tableaux
 * (murs avec l'état de chaque mesure, ouvertures, éléments), quantités, élévations et photos cotées (si fournies),
 * journal des mesures. Données préparées par releve-donnees.ts (module pur).
 */

const creerStyles = (P: ReturnType<typeof paletteDossier>) => StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 36, paddingBottom: 56, fontSize: 9, color: P.charcoal, fontFamily: "Helvetica" },
  header: { flexDirection: "row", marginBottom: 12 },
  headerLeft: { flex: 7, backgroundColor: P.roseDeep, padding: 12 },
  headerRight: { flex: 3, backgroundColor: P.rose, padding: 12, alignItems: "flex-end", justifyContent: "center" },
  brand: { color: "#FFFFFF", fontSize: 17, fontFamily: "Helvetica-Bold" },
  brandSub: { color: P.lightPink, fontSize: 8, marginTop: 3 },
  docType: { color: "#FFFFFF", fontSize: 11, fontFamily: "Helvetica-Bold" },
  docDate: { color: "#FFFFFF", fontSize: 8, marginTop: 3 },
  h1: { fontSize: 18, fontFamily: "Helvetica-Bold", color: P.roseDeep, marginBottom: 2 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", color: P.roseDeep, marginTop: 10, marginBottom: 4 },
  sub: { fontSize: 9, color: P.graySoft, marginBottom: 8 },
  rule: { borderBottomWidth: 1.5, borderBottomColor: P.rose, marginBottom: 8 },
  box: { backgroundColor: P.blushPink, borderWidth: 0.5, borderColor: P.grayLine, marginBottom: 8, flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "50%", padding: 6, borderWidth: 0.5, borderColor: P.grayLine },
  label: { fontSize: 6.5, color: P.roseDeep, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  constat: { marginBottom: 2, lineHeight: 1.3 },
  planCadre: { height: 380, alignItems: "center", justifyContent: "center", marginTop: 6 },
  plan: { maxWidth: "100%", maxHeight: 380, objectFit: "contain" },
  table: { borderWidth: 0.5, borderColor: P.grayLine, marginBottom: 6 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: P.grayLine },
  th: { flex: 1, padding: 3, fontFamily: "Helvetica-Bold", fontSize: 7.5, color: P.roseDeep, backgroundColor: P.blushPink },
  td: { flex: 1, padding: 3, fontSize: 8 },
  image: { maxWidth: "100%", maxHeight: 300, objectFit: "contain" },
  legende: { fontSize: 8, color: P.graySoft, marginTop: 2, marginBottom: 8, textAlign: "center" },
  vide: { color: P.graySoft, marginBottom: 6 },
  footer: {
    position: "absolute", bottom: 18, left: 36, right: 36, textAlign: "center", fontSize: 7, color: P.graySoft,
    borderTopWidth: 1, borderTopColor: P.rose, paddingTop: 4,
  },
  numero: { position: "absolute", bottom: 18, right: 36, fontSize: 7, color: P.graySoft },
});
type Styles = ReturnType<typeof creerStyles>;

function Bandeau({ d, identite, s }: { d: DonneesRelevePdf; identite: Identite; s: Styles }) {
  return (
    <View style={s.header} fixed>
      <View style={s.headerLeft}>
        <Text style={s.brand}>{identite.nomMajuscules}</Text>
        <Text style={s.brandSub}>Relevé de mesures</Text>
      </View>
      <View style={s.headerRight}>
        <Text style={s.docType}>RELEVÉ</Text>
        <Text style={s.docDate}>{d.date}</Text>
      </View>
    </View>
  );
}

const Pied = ({ identite: i, s }: { identite: Identite; s: Styles }) => (
  <>
    <Text style={s.footer} fixed>{[`${i.nom} (${i.raisonSociale})`, i.rbq, telephoneFormate(i.telephone, "-")].filter(Boolean).join("  ·  ")}</Text>
    <Text style={s.numero} fixed render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
  </>
);

function Tableau({ entetes, lignes, s, largeurs }: { entetes: readonly string[]; lignes: string[][]; s: Styles; largeurs?: number[] }) {
  const w = (i: number) => (largeurs ? { flex: largeurs[i] } : {});
  return (
    <View style={s.table}>
      <View style={s.tr} fixed>{entetes.map((e, i) => <Text key={i} style={[s.th, w(i)]}>{e}</Text>)}</View>
      {lignes.map((l, k) => (
        <View key={k} style={s.tr} wrap={false}>{l.map((c, i) => <Text key={i} style={[s.td, w(i)]}>{c}</Text>)}</View>
      ))}
    </View>
  );
}

export function RelevePdf({ d, identite }: { d: DonneesRelevePdf; identite: Identite }) {
  const s = creerStyles(paletteDossier(identite.marque));
  return (
    <Document title={`Relevé de mesures : ${d.titre}`} author={identite.nom} creator={identite.nom}>
      {/* 1. Relevé : en-tête, note de confiance, constats, plan coté */}
      <Page size="LETTER" style={s.page}>
        <Bandeau d={d} identite={identite} s={s} />
        <Text style={s.h1}>{d.titre}</Text>
        <Text style={s.sub}>{d.sousTitre}</Text>
        <View style={s.rule} />
        <View style={s.box}>
          {d.client ? (
            <>
              <View style={s.cell}><Text style={s.label}>CLIENT</Text><Text>{d.client.nom}</Text></View>
              <View style={s.cell}><Text style={s.label}>ADRESSE</Text><Text>{d.client.adresse ?? "-"}</Text></View>
            </>
          ) : (
            <View style={[s.cell, { width: "100%" }]}><Text style={s.label}>DIFFUSION</Text><Text>Version sans renseignements du client</Text></View>
          )}
          <View style={s.cell}><Text style={s.label}>DIMENSIONS</Text><Text>{d.dimensions}</Text></View>
          <View style={s.cell}><Text style={s.label}>PLAFOND</Text><Text>{d.plafond}</Text></View>
          <View style={s.cell}><Text style={s.label}>NOTE DE CONFIANCE DU RELEVÉ</Text><Text>{d.confiance === null ? "non calculée (moins de 3 murs)" : `${d.confiance} %`}</Text></View>
          <View style={s.cell}><Text style={s.label}>RELEVÉ</Text><Text>{d.releve ?? d.date}</Text></View>
        </View>
        {d.constats.length > 0 && (
          <View>
            <Text style={s.h2}>Constats</Text>
            {d.constats.map((c, i) => <Text key={i} style={s.constat}>- {c}</Text>)}
          </View>
        )}
        <Text style={s.h2}>Plan coté</Text>
        {d.plan ? (
          <View style={s.planCadre}><Image style={s.plan} src={{ data: d.plan, format: "png" }} /></View>
        ) : (
          <Text style={s.vide}>Aucun plan : pas assez de murs mesurés.</Text>
        )}
        <Text style={s.legende}>Cotes en noir : confirmées sur place ; « ~ » : estimées ; « ? » : non mesurées.</Text>
        <Pied identite={identite} s={s} />
      </Page>

      {/* 2. Tableaux */}
      <Page size="LETTER" style={s.page} wrap>
        <Bandeau d={d} identite={identite} s={s} />
        <Text style={s.h2}>Murs</Text>
        {d.murs.length ? <Tableau entetes={ENTETES.murs} lignes={d.murs} s={s} largeurs={[0.5, 2.4, 1.2, 1.1, 1, 2]} /> : <Text style={s.vide}>Aucun mur.</Text>}
        <Text style={s.h2}>Ouvertures</Text>
        {d.ouvertures.length ? <Tableau entetes={ENTETES.ouvertures} lignes={d.ouvertures} s={s} largeurs={[2.4, 0.7, 1.2, 1.2, 1.2, 1.2]} /> : <Text style={s.vide}>Aucune ouverture.</Text>}
        <Text style={s.h2}>Éléments</Text>
        {d.elements.length ? <Tableau entetes={ENTETES.elements} lignes={d.elements} s={s} largeurs={[2.4, 0.7, 1.2, 1.2, 1.2, 1.2]} /> : <Text style={s.vide}>Aucun élément.</Text>}
        {d.quantites.length > 0 && (
          <View>
            <Text style={s.h2}>Quantités tirées du relevé</Text>
            <Tableau entetes={ENTETES.quantites} lignes={d.quantites} s={s} largeurs={[3, 1.4, 1.4]} />
          </View>
        )}
        <Pied identite={identite} s={s} />
      </Page>

      {/* 3. Élévations (lot D) : deux par page */}
      {chunk(d.elevations, 2).map((groupe, k) => (
        <Page key={`el${k}`} size="LETTER" style={s.page}>
          <Bandeau d={d} identite={identite} s={s} />
          <Text style={s.h2}>Élévations</Text>
          {groupe.map((e, i) => (
            <View key={i} wrap={false}>
              <Image style={s.image} src={{ data: e.image, format: e.format }} />
              <Text style={s.legende}>{e.titre}</Text>
            </View>
          ))}
          <Pied identite={identite} s={s} />
        </Page>
      ))}

      {/* 4. Photos cotées (lot D) : deux par page */}
      {chunk(d.photos, 2).map((groupe, k) => (
        <Page key={`ph${k}`} size="LETTER" style={s.page}>
          <Bandeau d={d} identite={identite} s={s} />
          <Text style={s.h2}>Photos cotées</Text>
          {groupe.map((p, i) => (
            <View key={i} wrap={false}>
              <Image style={s.image} src={{ data: p.image, format: p.format }} />
              <Text style={s.legende}>{p.titre}</Text>
            </View>
          ))}
          <Pied identite={identite} s={s} />
        </Page>
      ))}

      {/* 5. Journal des mesures */}
      {d.journal.length > 0 && (
        <Page size="LETTER" style={s.page} wrap>
          <Bandeau d={d} identite={identite} s={s} />
          <Text style={s.h2}>Journal des mesures</Text>
          <Text style={s.sub}>Chaque prise, telle que reçue, et ce qui en a été fait. Rien n&apos;y est jamais modifié.</Text>
          <Tableau entetes={ENTETES.journal} lignes={d.journal} s={s} largeurs={[1.4, 2.2, 1.2, 1.4, 1]} />
          <Pied identite={identite} s={s} />
        </Page>
      )}
    </Document>
  );
}

function chunk<T>(t: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < t.length; i += n) out.push(t.slice(i, i + n));
  return out;
}

/** PDF du relevé → Buffer (serveur). Rien n'est écrit sur disque. */
export async function rendreRelevePdf(d: DonneesRelevePdf, identite: Identite): Promise<Buffer> {
  const b = await renderToBuffer(React.createElement(RelevePdf, { d, identite }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return Buffer.from(b);
}
