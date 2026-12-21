import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { formatCAD } from "@/lib/utils";
import { EnteteEntreprise, piedPdf, type EntreprisePdf } from "./entreprise-pdf";

export interface QuotePdfData {
  numero: string;
  date: string;
  dateValidite: string | null;
  clientName: string;
  clientAddress: string | null;
  clientCity: string | null;
  clientEmail: string | null;
  clientPhone: string | null;
  projectName: string | null;
  lignes: { description: string; quantite: number; prixUnitaire: number; montant: number }[];
  sousTotal: number;
  tps: number;
  tvq: number;
  total: number;
  notes: string | null;
  /** Entreprise émettrice : celle de l'organisation du devis (lib/pdf/entreprise-pdf.tsx), Exemple comprise. */
  entreprise: EntreprisePdf;
}

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, color: "#1f2937", fontFamily: "Helvetica" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  docTitle: { fontSize: 16, fontWeight: "bold", textAlign: "right" },
  docMeta: { fontSize: 9, color: "#6b7280", textAlign: "right", marginTop: 2 },
  section: { marginBottom: 16 },
  label: { fontSize: 8, color: "#9ca3af", textTransform: "uppercase", marginBottom: 2 },
  row: { flexDirection: "row" },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f3f4f6",
    paddingVertical: 6,
    paddingHorizontal: 4,
    fontWeight: "bold",
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: "#e5e7eb",
  },
  cDesc: { width: "50%" },
  cQty: { width: "15%", textAlign: "right" },
  cPrice: { width: "17%", textAlign: "right" },
  cAmount: { width: "18%", textAlign: "right" },
  totals: { marginTop: 12, marginLeft: "auto", width: "45%" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grandTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#1f2937",
    paddingTop: 4,
    marginTop: 4,
    fontSize: 12,
    fontWeight: "bold",
  },
  notes: { marginTop: 24, fontSize: 9, color: "#374151" },
  footer: {
    position: "absolute",
    bottom: 30,
    left: 40,
    right: 40,
    textAlign: "center",
    fontSize: 8,
    color: "#9ca3af",
  },
});

export function QuotePdf({ data }: { data: QuotePdfData }) {
  const e = data.entreprise;
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <EnteteEntreprise e={e} />
          <View>
            <Text style={styles.docTitle}>SOUMISSION</Text>
            <Text style={styles.docMeta}>{data.numero}</Text>
            <Text style={styles.docMeta}>Date : {data.date}</Text>
            {data.dateValidite && (
              <Text style={styles.docMeta}>Valide jusqu&apos;au : {data.dateValidite}</Text>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Client</Text>
          <Text style={{ fontWeight: "bold" }}>{data.clientName}</Text>
          {data.clientAddress && <Text>{data.clientAddress}</Text>}
          {data.clientCity && <Text>{data.clientCity}</Text>}
          {data.clientEmail && <Text>{data.clientEmail}</Text>}
          {data.clientPhone && <Text>{data.clientPhone}</Text>}
          {data.projectName && (
            <Text style={{ marginTop: 4 }}>Projet : {data.projectName}</Text>
          )}
        </View>

        <View style={styles.tableHeader}>
          <Text style={styles.cDesc}>Description</Text>
          <Text style={styles.cQty}>Qté</Text>
          <Text style={styles.cPrice}>Prix unit.</Text>
          <Text style={styles.cAmount}>Montant</Text>
        </View>
        {data.lignes.map((l, i) => (
          <View style={styles.tableRow} key={i}>
            <Text style={styles.cDesc}>{l.description}</Text>
            <Text style={styles.cQty}>{l.quantite}</Text>
            <Text style={styles.cPrice}>{formatCAD(l.prixUnitaire)}</Text>
            <Text style={styles.cAmount}>{formatCAD(l.montant)}</Text>
          </View>
        ))}

        <View style={styles.totals}>
          <View style={styles.totalRow}>
            <Text>Sous-total</Text>
            <Text>{formatCAD(data.sousTotal)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text>TPS (5 %)</Text>
            <Text>{formatCAD(data.tps)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text>TVQ (9,975 %)</Text>
            <Text>{formatCAD(data.tvq)}</Text>
          </View>
          <View style={styles.grandTotal}>
            <Text>Total</Text>
            <Text>{formatCAD(data.total)}</Text>
          </View>
        </View>

        {data.notes && (
          <View style={styles.notes}>
            <Text style={styles.label}>Notes</Text>
            <Text>{data.notes}</Text>
          </View>
        )}

        <Text style={styles.footer}>
          {piedPdf(e)}
        </Text>
      </Page>
    </Document>
  );
}
