import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { pouces, TITRES_ZONES_EBENISTE, type CaissonEbeniste, type ListeCaissons } from "@/lib/configurateur-3d/caissons-ebeniste";

/**
 * Export pour l'ébéniste (H4) : liste des caissons cotée (tableau) puis élévations simples par zone (face avant à
 * l'échelle, portes, tiroir du haut, côté des charnières, cotes). AUCUNE info du client : l'en-tête vient de l'appelant
 * (titre interne pour l'équipe, secteur seulement pour l'ébéniste). Pas d'identité d'entreprise ni de prix.
 */
export interface CaissonsPdfData {
  entete: string[];
  liste: ListeCaissons;
  imprimeLe: string;
}

const s = StyleSheet.create({
  page: { paddingTop: 30, paddingHorizontal: 30, paddingBottom: 44, fontSize: 8.5, color: "#1f2937", fontFamily: "Helvetica" },
  titre: { fontSize: 14, fontWeight: "bold" },
  sous: { fontSize: 9, color: "#4b5563", marginTop: 2 },
  entete: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 4, paddingHorizontal: 3, fontWeight: "bold", fontSize: 8 },
  ligne: { flexDirection: "row", paddingVertical: 3.5, paddingHorizontal: 3, borderBottomWidth: 0.5, borderBottomColor: "#e5e7eb" },
  zone: { fontSize: 11, fontWeight: "bold", marginTop: 14, marginBottom: 6 },
  totaux: { marginTop: 8, fontSize: 9, fontWeight: "bold" },
  note: { fontSize: 8, color: "#6b7280", marginTop: 2 },
  rangee: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" },
  pied: { position: "absolute", bottom: 18, left: 30, right: 30, textAlign: "center", fontSize: 7.5, color: "#9ca3af" },
});

const COLS: { titre: string; w: string; f: (c: CaissonEbeniste) => string; droite?: boolean }[] = [
  { titre: "No", w: "5%", f: (c) => c.no },
  { titre: "Zone", w: "6%", f: (c) => TITRES_ZONES_EBENISTE[c.zone] },
  { titre: "Type", w: "15%", f: (c) => c.type },
  { titre: "Larg. (po)", w: "7%", f: (c) => pouces(c.largeur), droite: true },
  { titre: "Haut. (po)", w: "7%", f: (c) => pouces(c.hauteur), droite: true },
  { titre: "Prof. (po)", w: "7%", f: (c) => pouces(c.profondeur), droite: true },
  { titre: "Portes", w: "6%", f: (c) => String(c.portes), droite: true },
  { titre: "Tiroirs", w: "6%", f: (c) => String(c.tiroirs), droite: true },
  { titre: "Charn.", w: "7%", f: (c) => c.charnieres.join(" ") || "—" },
  { titre: "Vitrée", w: "5%", f: (c) => (c.vitree ? "oui" : "") },
  { titre: "Style", w: "9%", f: (c) => c.style },
  { titre: "Couleur", w: "10%", f: (c) => c.couleur },
  { titre: "Poignée", w: "10%", f: (c) => c.poignee },
];

/** Points par pouce des élévations (une colonne de 96 po ≈ 125 pt). */
const ECHELLE = 1.3;

/** Face avant d'un caisson à l'échelle : portes, tiroir du haut, charnière (trait épais), cotes. */
function Elevation({ c }: { c: CaissonEbeniste }) {
  const w = Math.max(c.largeur * ECHELLE, 8), h = Math.max(c.hauteur * ECHELLE, 8);
  const tiroir = c.tiroirs > 0 ? Math.min(6 * ECHELLE, h / 3) : 0;
  const n = Math.max(c.portes, c.genre === "caisson" ? 1 : 0);
  const trait = "#374151";
  return (
    <View style={{ marginRight: 10, marginBottom: 8, alignItems: "center" }} wrap={false}>
      <Text style={{ fontSize: 7.5, fontWeight: "bold", marginBottom: 2 }}>{c.no}</Text>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ width: w, height: h, borderWidth: 0.8, borderColor: trait, backgroundColor: c.genre === "remplissage" ? "#f3f4f6" : "#ffffff", position: "relative" }}>
          {tiroir > 0
            ? Array.from({ length: Math.max(1, c.tiroirs) }).map((_, i, t) => (
              <View key={`t${i}`} style={{ position: "absolute", top: 0, left: (w / t.length) * i, width: w / t.length, height: tiroir, borderRightWidth: i < t.length - 1 ? 0.5 : 0, borderBottomWidth: 0.5, borderColor: trait }} />
            ))
            : null}
          {c.genre !== "remplissage" && n > 0
            ? Array.from({ length: n }).map((_, i) => {
              const gauche = c.charnieres[i] === "G";
              return (
                <View
                  key={`p${i}`}
                  style={{
                    position: "absolute", top: tiroir, left: (w / n) * i, width: w / n, height: h - tiroir,
                    borderRightWidth: i < n - 1 ? 0.5 : 0, borderColor: trait, backgroundColor: c.vitree ? "#eef6fb" : undefined,
                    borderLeftWidth: c.charnieres.length && gauche ? 2 : 0, ...(c.charnieres.length && !gauche ? { borderRightWidth: 2 } : {}),
                  }}
                />
              );
            })
            : null}
        </View>
        <Text style={{ fontSize: 6.5, marginLeft: 2, color: "#4b5563" }}>{pouces(c.hauteur)}</Text>
      </View>
      <Text style={{ fontSize: 6.5, color: "#4b5563", marginTop: 1 }}>{pouces(c.largeur)} × P {pouces(c.profondeur)}</Text>
    </View>
  );
}

export function CaissonsPdf({ data }: { data: CaissonsPdfData }) {
  const { liste } = data;
  const t = liste.totaux;
  const zones = (["haut", "bas", "ilot"] as const).filter((z) => liste.caissons.some((c) => c.zone === z));
  return (
    <Document title={data.entete[0] ?? "Liste des caissons"}>
      <Page size="LETTER" orientation="landscape" style={s.page}>
        <Text style={s.titre}>{data.entete[0] ?? "Liste des caissons"}</Text>
        {data.entete.slice(1).map((e, i) => <Text key={i} style={s.sous}>{e}</Text>)}
        <Text style={[s.sous, { marginBottom: 10 }]}>Imprimée le {data.imprimeLe}</Text>

        <View style={s.entete}>
          {COLS.map((col) => <Text key={col.titre} style={{ width: col.w, textAlign: col.droite ? "right" : "left", paddingRight: col.droite ? 6 : 2, paddingLeft: col.droite ? 0 : 2 }}>{col.titre}</Text>)}
        </View>
        {liste.caissons.map((c) => (
          <View key={c.no} style={s.ligne} wrap={false}>
            {COLS.map((col) => <Text key={col.titre} style={{ width: col.w, textAlign: col.droite ? "right" : "left", paddingRight: col.droite ? 6 : 2, paddingLeft: col.droite ? 0 : 2 }}>{col.f(c)}</Text>)}
          </View>
        ))}
        <Text style={s.totaux}>
          Total : {t.caissons} caisson(s), {t.portes} porte(s), {t.tiroirs} tiroir(s), {t.remplissages} remplissage(s), {t.panneauxLaveVaisselle} panneau(x) de lave-vaisselle, {t.poignees} poignée(s)
        </Text>
        {(liste.amenagements ?? []).length > 0 && <Text style={[s.note, { fontWeight: "bold", marginTop: 6 }]}>Aménagements intérieurs (quincaillerie à prévoir)</Text>}
        {(liste.amenagements ?? []).map((a, i) => <Text key={`a${i}`} style={s.note}>{a}</Text>)}
        {liste.notes.map((n, i) => <Text key={i} style={s.note}>{n}</Text>)}

        <View break>
          <Text style={s.titre}>Élévations (face avant, à l&apos;échelle)</Text>
          <Text style={s.note}>Trait épais = côté de la charnière. Bande du haut = tiroir. Cotes en pouces.</Text>
          {zones.map((z) => (
            <View key={z}>
              <Text style={s.zone}>{TITRES_ZONES_EBENISTE[z]}</Text>
              <View style={s.rangee}>
                {liste.caissons.filter((c) => c.zone === z).map((c) => <Elevation key={c.no} c={c} />)}
              </View>
            </View>
          ))}
        </View>
        <Text style={s.pied} render={({ pageNumber, totalPages }) => `${data.entete[0] ?? ""} — page ${pageNumber} / ${totalPages}`} fixed />
      </Page>
    </Document>
  );
}
