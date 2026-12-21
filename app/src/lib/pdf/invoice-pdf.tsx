import { Document, Image, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { formatCAD } from "@/lib/utils";
import { EnteteEntreprise, piedPdf, teintePale, type EntreprisePdf } from "./entreprise-pdf";

export type { EntreprisePdf };

export interface InvoicePdfData {
  numero: string;
  date: string;
  dateEcheance: string | null;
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
  paye: number;
  solde: number;
  notes: string | null;
  /** Entreprise émettrice : celle de l'organisation de la facture (lib/pdf/entreprise-pdf.tsx), Exemple comprise. */
  entreprise: EntreprisePdf;
}

const styles = StyleSheet.create({
  // Bas de page réservé au pied (2 lignes de 8 pt à 30 pt du bord) + au moins 16 pt d'air au-dessus : le contenu ne
  // passe jamais dessous.
  page: { paddingTop: 36, paddingHorizontal: 40, paddingBottom: 68, fontSize: 10, color: "#1f2937", fontFamily: "Helvetica" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 16 },
  docTitle: { fontSize: 16, fontWeight: "bold", textAlign: "right" },
  docMeta: { fontSize: 9, color: "#6b7280", textAlign: "right", marginTop: 2 },
  section: { marginBottom: 12 },
  label: { fontSize: 8, color: "#9ca3af", textTransform: "uppercase", marginBottom: 2 },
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
  totals: { marginTop: 10, marginLeft: "auto", width: "45%" },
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
  solde: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 2,
    fontWeight: "bold",
  },
  // Encadré « Comment payer » : pleine largeur, fond très pâle et filet gauche à la couleur de l'entreprise (posés au rendu).
  payer: { marginTop: 14, paddingVertical: 9, paddingHorizontal: 14, borderLeftWidth: 4 },
  payerTitre: { fontSize: 12, fontWeight: "bold", marginBottom: 5 },
  payerSection: { fontSize: 11, fontWeight: "bold", marginBottom: 3 },
  payerLigne: { flexDirection: "row", fontSize: 10.5, marginBottom: 1.5 },
  payerLibelle: { width: 150, color: "#4b5563" },
  payerDepot: { marginTop: 6, paddingTop: 6, borderTopWidth: 0.5, borderTopColor: "#d1d5db" },
  payerDepotTitre: { fontSize: 9.5, fontWeight: "bold", marginBottom: 2 },
  payerDepotTexte: { fontSize: 9.5, color: "#374151" },
  gras: { fontWeight: "bold" },
  // Spécimen de chèque : juste après les totaux et les notes (24 pt), jamais coupé entre deux pages.
  depot: { marginTop: 14, alignItems: "center" },
  depotTitre: { fontSize: 10, fontWeight: "bold", marginBottom: 6 },
  // Cadre gris fin autour de l'image, avec un peu d'air.
  depotCadre: { borderWidth: 1, borderColor: "#dddddd", padding: 6 },
  // 65 % de la zone de contenu (A4 : 595 − 2 × 40 = 515 pt) ; AUCUNE hauteur imposée : l'image garde son ratio d'origine
  // et n'est jamais rognée (pleine résolution du fichier déposé, pas de vignette).
  depotImage: { width: 335 },
  notes: { marginTop: 12, fontSize: 9, color: "#374151" },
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

export function InvoicePdf({ data }: { data: InvoicePdfData }) {
  const e = data.entreprise;
  const accent = { color: e.accent };
  // Montant à payer : le solde s'il y a déjà eu des paiements, sinon le total. Facture entièrement payée : pas d'encadré.
  const aPayer = data.paye > 0 ? data.solde : data.total;
  const payer = aPayer > 0.004 && (e.interac || e.specimen);
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <EnteteEntreprise e={e} />
          <View>
            <Text style={styles.docTitle}>FACTURE</Text>
            <Text style={styles.docMeta}>{data.numero}</Text>
            <Text style={styles.docMeta}>Date : {data.date}</Text>
            {data.dateEcheance && (
              <Text style={styles.docMeta}>Échéance : {data.dateEcheance}</Text>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Facturé à</Text>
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
          {data.paye > 0 && (
            <>
              <View style={styles.totalRow}>
                <Text>Payé</Text>
                <Text>-{formatCAD(data.paye)}</Text>
              </View>
              <View style={[styles.solde, accent]}>
                <Text>Solde dû</Text>
                <Text>{formatCAD(data.solde)}</Text>
              </View>
            </>
          )}
        </View>

        {payer ? (
          <View style={[styles.payer, { backgroundColor: teintePale(e.accent), borderLeftColor: e.accent }]} wrap={false}>
            <Text style={styles.payerTitre}>Comment payer</Text>
            {e.interac ? (
              <View>
                <Text style={styles.payerSection}>1. Virement Interac</Text>
                <View style={styles.payerLigne}><Text style={styles.payerLibelle}>Envoyer à :</Text><Text style={styles.gras}>{e.interac.courriel}</Text></View>
                <View style={styles.payerLigne}><Text style={styles.payerLibelle}>Montant :</Text><Text>{formatCAD(aPayer)}</Text></View>
                <View style={styles.payerLigne}><Text style={styles.payerLibelle}>Message / référence :</Text><Text style={styles.gras}>{data.numero}</Text></View>
                {e.interac.question ? (
                  <View style={styles.payerLigne}><Text style={styles.payerLibelle}>Question de sécurité :</Text><Text>{e.interac.question}</Text></View>
                ) : null}
                {e.interac.reponse ? (
                  <View style={styles.payerLigne}><Text style={styles.payerLibelle}>Réponse :</Text><Text>{e.interac.reponse}</Text></View>
                ) : null}
              </View>
            ) : null}
            {e.specimen ? (
              <View style={e.interac ? styles.payerDepot : undefined}>
                <Text style={styles.payerDepotTitre}>{e.interac ? "2. Dépôt direct" : "Dépôt direct"}</Text>
                <Text style={styles.payerDepotTexte}>
                  Voir le spécimen de chèque ci-dessous — indiquez <Text style={styles.gras}>{data.numero}</Text> comme référence.
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {data.notes && (
          <View style={styles.notes}>
            <Text style={styles.label}>Notes</Text>
            <Text>{data.notes}</Text>
          </View>
        )}

        {e.specimen ? (
          <View style={styles.depot} wrap={false}>
            <Text style={styles.depotTitre}>Paiement par dépôt direct</Text>
            <View style={styles.depotCadre}>
              {/* eslint-disable-next-line jsx-a11y/alt-text */}
              <Image style={styles.depotImage} src={e.specimen} />
            </View>
          </View>
        ) : null}

        <Text style={styles.footer} fixed>
          {piedPdf(e)}
        </Text>
      </Page>
    </Document>
  );
}
