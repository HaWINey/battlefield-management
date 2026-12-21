import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { formatCAD } from "@/lib/utils";
import type { TableauRapport } from "@/lib/accounting/rapports-detail";

/** PDF d'un rapport comptable (lot 5) : en-tête de l'entreprise, tableau avec sections et totaux. */
export function RapportPdf({ t, entreprise, accent, genere }: { t: TableauRapport; entreprise: string; accent: string; genere: string }) {
  const large = t.colonnes.length > 4;
  const tresLarge = t.colonnes.length > 9;
  const wLabel = t.colonnes.some((c) => c.type === "texte") ? 14 : large ? 28 : 52;
  const wCol = (100 - wLabel) / Math.max(1, t.colonnes.length);
  const largeur = (type: string) => (type === "texte" ? wCol * 1.6 : wCol);
  const totalPoids = t.colonnes.reduce((s, c) => s + largeur(c.type), 0);
  const w = (type: string) => `${(largeur(type) / totalPoids) * (100 - wLabel)}%`;
  const s = StyleSheet.create({
    page: { padding: 32, fontSize: tresLarge ? 6.5 : large ? 7.5 : 9, color: "#1f2937", fontFamily: "Helvetica" },
    entete: { borderBottomWidth: 2, borderBottomColor: accent, paddingBottom: 8, marginBottom: 12 },
    entreprise: { fontSize: 13, fontFamily: "Helvetica-Bold", color: accent },
    titre: { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 4 },
    sous: { fontSize: 9, color: "#6b7280", marginTop: 2 },
    rangEntete: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 4, fontFamily: "Helvetica-Bold" },
    rang: { flexDirection: "row", paddingVertical: 2.5, borderBottomWidth: 0.4, borderBottomColor: "#e5e7eb" },
    pied: { position: "absolute", bottom: 16, left: 32, right: 32, fontSize: 7, color: "#9ca3af", flexDirection: "row", justifyContent: "space-between" },
  });
  return (
    <Document title={`${t.titre} — ${t.sousTitre}`}>
      <Page size="LETTER" orientation={large ? "landscape" : "portrait"} style={s.page}>
        <View style={s.entete} fixed>
          <Text style={s.entreprise}>{entreprise}</Text>
          <Text style={s.titre}>{t.titre}</Text>
          <Text style={s.sous}>{t.sousTitre}</Text>
        </View>
        <View style={s.rangEntete} fixed>
          <Text style={{ width: `${wLabel}%`, paddingHorizontal: 3 }}>{t.libelleColonne}</Text>
          {t.colonnes.map((c) => <Text key={c.cle} style={{ width: w(c.type), textAlign: c.type === "texte" ? "left" : "right", paddingHorizontal: 3 }}>{c.label}</Text>)}
        </View>
        {t.lignes.map((l) => {
          const fort = l.style === "total" || l.style === "grand-total";
          return (
            <View key={l.cle} wrap={false} style={[s.rang, l.style === "section" ? { backgroundColor: "#fafafa", marginTop: 4 } : {}, l.style === "grand-total" ? { borderTopWidth: 1, borderTopColor: "#9ca3af" } : {}]}>
              <Text style={{ width: `${wLabel}%`, paddingHorizontal: 3, paddingLeft: 3 + (l.niveau === 2 ? 14 : l.niveau === 1 && l.style !== "grand-total" ? 7 : 0), fontFamily: fort || l.style === "section" || l.style === "groupe" ? "Helvetica-Bold" : "Helvetica" }}>
                {l.label}
              </Text>
              {t.colonnes.map((c, i) => {
                const v = l.valeurs[i];
                const txt = typeof v === "number" ? (v === 0 && !fort ? "" : c.type === "pct" ? `${v.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} %` : formatCAD(v)) : v ?? "";
                return <Text key={c.cle} style={{ width: w(c.type), textAlign: c.type === "texte" ? "left" : "right", paddingHorizontal: 3, fontFamily: fort ? "Helvetica-Bold" : "Helvetica" }}>{txt}</Text>;
              })}
            </View>
          );
        })}
        {t.note && <Text style={{ marginTop: 8, color: "#6b7280" }}>{t.note}</Text>}
        <View style={s.pied} fixed>
          <Text>Généré le {genere}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
