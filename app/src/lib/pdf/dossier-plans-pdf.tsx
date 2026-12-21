import * as React from "react";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { DonneesDossier } from "@/lib/fiches/dossier";
import { paletteDossier } from "@/lib/marque/marque";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { FORMAT_VUES_3D, LEGENDES_VUES_3D } from "@/lib/fiches/format-vues-3d";

/**
 * Dossier de plans — PDF client. Même identité que les soumissions (bandeau, couleurs),
 * sous-titre « Aménagement intérieur ». AUCUN PRIX : ce document ne reçoit que des mesures.
 */

/** Styles pour la palette de la marque (module 13 T13.9 ; Exemple : palette d'origine, lib/pdf/identite-operatrice.ts). */
const creerStyles = (OPERATRICE: ReturnType<typeof paletteDossier>) => StyleSheet.create({
  page: { paddingTop: 42, paddingHorizontal: 42, paddingBottom: 64, fontSize: 10, color: OPERATRICE.charcoal, fontFamily: "Helvetica" },
  header: { flexDirection: "row", marginBottom: 16 },
  headerLeft: { flex: 7, backgroundColor: OPERATRICE.roseDeep, padding: 14 },
  headerRight: { flex: 3, backgroundColor: OPERATRICE.rose, padding: 14, alignItems: "flex-end", justifyContent: "center" },
  brand: { color: "#FFFFFF", fontSize: 19, fontFamily: "Helvetica-Bold" },
  brandSub: { color: OPERATRICE.lightPink, fontSize: 9, marginTop: 3 },
  docType: { color: "#FFFFFF", fontSize: 12, fontFamily: "Helvetica-Bold" },
  docDate: { color: "#FFFFFF", fontSize: 9, marginTop: 3 },
  h1: { fontSize: 22, fontFamily: "Helvetica-Bold", color: OPERATRICE.roseDeep, marginTop: 40, marginBottom: 4 },
  h2: { fontSize: 15, fontFamily: "Helvetica-Bold", color: OPERATRICE.roseDeep, marginBottom: 4 },
  sub: { fontSize: 10, color: OPERATRICE.graySoft, marginBottom: 10 },
  rule: { borderBottomWidth: 2, borderBottomColor: OPERATRICE.rose, marginBottom: 14 },
  box: { backgroundColor: OPERATRICE.blushPink, borderWidth: 0.5, borderColor: OPERATRICE.grayLine, marginBottom: 16 },
  row: { flexDirection: "row" },
  cell: { flex: 1, padding: 8, borderWidth: 0.5, borderColor: OPERATRICE.grayLine },
  label: { fontSize: 7, color: OPERATRICE.roseDeep, fontFamily: "Helvetica-Bold", marginBottom: 3 },
  para: { marginBottom: 4, lineHeight: 1.35 },
  piece: { marginBottom: 14, paddingBottom: 10, borderBottomWidth: 0.5, borderBottomColor: OPERATRICE.grayLine },
  pieceTitre: { fontSize: 12, fontFamily: "Helvetica-Bold", color: OPERATRICE.roseDark, marginBottom: 4 },
  kv: { flexDirection: "row", marginBottom: 2 },
  k: { width: 120, color: OPERATRICE.graySoft },
  v: { flex: 1 },
  mur: { fontSize: 9, color: OPERATRICE.charcoal, marginLeft: 120, marginBottom: 1 },
  details: { fontSize: 9, color: OPERATRICE.charcoal, marginBottom: 2, lineHeight: 1.3 },
  planCadre: { height: 440, alignItems: "center", justifyContent: "center", marginTop: 8 },
  // Page des vues 3D en PAYSAGE : vue d'ensemble en haut, les deux vues intérieures côte à côte en
  // dessous, toutes à la MÊME taille (296 × 185 pt = 4,11 × 2,57 po, le maximum qui tient au-dessus de
  // l'avertissement). Le paysage les rend plus grandes que trois images empilées en portrait
  // (3,9 po de large au plus), sur une seule page.
  vues3dRangee: { flexDirection: "row", justifyContent: "center", marginTop: 6 },
  vue3dBloc: { alignItems: "center", marginHorizontal: 8 },
  vue3d: { width: 296, height: 185, objectFit: "contain" },
  vue3dLegende: { fontSize: 8, color: OPERATRICE.graySoft, marginTop: 3 },
  plan: { maxWidth: "100%", maxHeight: 440, objectFit: "contain" },
  avertissement: {
    position: "absolute", bottom: 40, left: 42, right: 42, textAlign: "center",
    fontSize: 9, fontFamily: "Helvetica-Bold", color: OPERATRICE.roseDeep,
  },
  footer: {
    position: "absolute", bottom: 20, left: 42, right: 42, textAlign: "center", fontSize: 8, color: OPERATRICE.graySoft,
    borderTopWidth: 1, borderTopColor: OPERATRICE.rose, paddingTop: 5,
  },
});

type Styles = ReturnType<typeof creerStyles>;

function Bandeau({ date, identite, s }: { date: string; identite: Identite; s: Styles }) {
  return (
    <View style={s.header}>
      <View style={s.headerLeft}>
        <Text style={s.brand}>{identite.nomMajuscules}</Text>
        <Text style={s.brandSub}>Aménagement intérieur</Text>
      </View>
      <View style={s.headerRight}>
        <Text style={s.docType}>DOSSIER DE PLANS</Text>
        <Text style={s.docDate}>{date}</Text>
      </View>
    </View>
  );
}

const Pied = ({ identite: i, s }: { identite: Identite; s: Styles }) => (
  <Text style={s.footer} fixed>
    {[`${i.nom} — ${i.raisonSociale}`, i.rbq, telephoneFormate(i.telephone, "-")].filter(Boolean).join("  ·  ")}
  </Text>
);

export function DossierPlansPdf({ d, identite }: { d: DonneesDossier; identite: Identite }) {
  const s = creerStyles(paletteDossier(identite.marque));
  const nbPlans = d.plans.length;
  return (
    <Document title={`Dossier de plans — ${d.client.nom}`} author={identite.nom} creator={identite.nom}>
      {/* 1. Page de garde */}
      <Page size="LETTER" style={s.page}>
        <Bandeau s={s} date={d.date} identite={identite} />
        <Text style={s.h1}>Dossier de plans</Text>
        <Text style={s.sub}>{d.projet}</Text>
        <View style={s.rule} />
        <View style={s.box}>
          <View style={s.row}>
            <View style={s.cell}><Text style={s.label}>CLIENT</Text><Text>{d.client.nom}</Text></View>
            <View style={s.cell}><Text style={s.label}>DATE</Text><Text>{d.date}</Text></View>
          </View>
          <View style={s.row}>
            <View style={s.cell}><Text style={s.label}>ADRESSE</Text><Text>{d.client.adresse ?? "—"}</Text></View>
            <View style={s.cell}><Text style={s.label}>PROJET</Text><Text>{d.projet}</Text></View>
          </View>
        </View>
        <Text style={s.para}>
          Ce dossier présente les mesures relevées et {nbPlans === 0 ? "aucun plan (mesures à relever)" : nbPlans === 1 ? "le plan proposé" : `les ${nbPlans} plans proposés`} pour votre projet.
        </Text>
        <Text style={s.para}>Il s&apos;agit d&apos;un concept préliminaire : les mesures seront confirmées sur place avant les travaux.</Text>
        <Pied s={s} identite={identite} />
      </Page>

      {/* 2. Résumé des mesures, pièce par pièce */}
      <Page size="LETTER" style={s.page}>
        <Bandeau s={s} date={d.date} identite={identite} />
        <Text style={s.h2}>Résumé des mesures</Text>
        <View style={s.rule} />
        {d.pieces.length === 0 && <Text style={s.para}>Aucune fiche de mesures.</Text>}
        {d.pieces.map((p, i) => (
          <View key={i} style={s.piece} wrap={false}>
            <Text style={s.pieceTitre}>{p.titre}</Text>
            <View style={s.kv}><Text style={s.k}>Dimensions</Text><Text style={s.v}>{p.dimensions}</Text></View>
            <View style={s.kv}><Text style={s.k}>Hauteur de plafond</Text><Text style={s.v}>{p.plafond}</Text></View>
            <View style={s.kv}>
              <Text style={s.k}>Murs</Text>
              <Text style={s.v}>
                {p.murs.total} au total — {p.murs.confirmes} confirmé{p.murs.confirmes > 1 ? "s" : ""}, {p.murs.estimes} estimé{p.murs.estimes > 1 ? "s" : ""}, {p.murs.nonMesures} non mesuré{p.murs.nonMesures > 1 ? "s" : ""}
              </Text>
            </View>
            {p.planPossible && p.lignesMurs.map((l, k) => <Text key={k} style={s.mur}>{l}</Text>)}
            <View style={s.kv}><Text style={s.k}>Éléments relevés</Text><Text style={s.v}>{p.elements}</Text></View>
          </View>
        ))}
        <Pied s={s} identite={identite} />
      </Page>

      {/* 3. Une page par plan (pièce existante, ou chaque variante) */}
      {d.plans.map((p, i) => (
        <React.Fragment key={i}>
        <Page size="LETTER" style={s.page}>
          <Bandeau s={s} date={d.date} identite={identite} />
          <Text style={s.h2}>{p.titre}</Text>
          {p.details.map((l, k) => <Text key={k} style={s.details}>{l}</Text>)}
          <View style={s.planCadre}>
            <Image style={s.plan} src={{ data: p.png, format: "png" }} />
          </View>
          <Text style={s.avertissement} fixed>Concept préliminaire — mesures à confirmer sur place</Text>
          <Pied s={s} identite={identite} />
        </Page>
        {/* Vues 3D de cette page (ordre de LEGENDES_VUES_3D) — seulement si le navigateur en a fourni. */}
        {p.vues3d && p.vues3d.length > 0 && (
          <Page size="LETTER" orientation="landscape" style={s.page}>
            <Bandeau s={s} date={d.date} identite={identite} />
            <Text style={s.h2}>Vues 3D — {p.titre}</Text>
            {[p.vues3d.slice(0, 1), p.vues3d.slice(1, 3)].map((rangee, r) => rangee.length > 0 && (
              <View key={r} style={s.vues3dRangee}>
                {rangee.map((img, k) => (
                  <View key={k} style={s.vue3dBloc}>
                    <Image style={s.vue3d} src={{ data: img, format: FORMAT_VUES_3D }} />
                    <Text style={s.vue3dLegende}>{LEGENDES_VUES_3D[r === 0 ? 0 : k + 1]}</Text>
                  </View>
                ))}
              </View>
            ))}
            <Text style={s.avertissement} fixed>Concept préliminaire — mesures à confirmer sur place</Text>
            <Pied s={s} identite={identite} />
          </Page>
        )}
        </React.Fragment>
      ))}
    </Document>
  );
}
