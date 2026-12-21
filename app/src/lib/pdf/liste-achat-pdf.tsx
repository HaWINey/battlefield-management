import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { EnteteEntreprise, type EntreprisePdf } from "./entreprise-pdf";

/**
 * Module 16 — liste d'achat d'un projet, une page par fournisseur : liste à apporter au magasin ou à envoyer au
 * fournisseur. SANS prix par défaut (`prix` : colonnes prix unitaire estimé et montant, rôles des finances seulement).
 */
export interface ListeAchatPdfData {
  entreprise: EntreprisePdf;
  projet: string;
  chantier: string | null;
  /** Date d'impression (déjà formatée). */
  imprimeLe: string;
  prix: boolean;
  fournisseurs: {
    nom: string;
    lignes: { description: string; quantite: string; unite: string; dateRequise: string; mode: string; note: string | null; prixUnitaire: string | null; montant: string | null }[];
    total: string | null;
  }[];
}

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 40, paddingBottom: 56, fontSize: 10, color: "#1f2937", fontFamily: "Helvetica" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 16 },
  titre: { fontSize: 15, fontWeight: "bold", textAlign: "right" },
  meta: { fontSize: 9, color: "#6b7280", textAlign: "right", marginTop: 2 },
  bloc: { marginBottom: 10 },
  etiquette: { fontSize: 8, color: "#9ca3af", textTransform: "uppercase", marginBottom: 2 },
  fournisseur: { fontSize: 13, fontWeight: "bold" },
  entete: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 5, paddingHorizontal: 4, fontWeight: "bold", fontSize: 9 },
  ligne: { flexDirection: "row", paddingVertical: 6, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: "#e5e7eb", alignItems: "center" },
  case: { width: 11, height: 11, borderWidth: 1, borderColor: "#374151", marginRight: 8 },
  cCase: { width: "6%" },
  note: { fontSize: 8, color: "#6b7280", marginTop: 1 },
  total: { flexDirection: "row", justifyContent: "flex-end", marginTop: 8, fontWeight: "bold" },
  pied: { position: "absolute", bottom: 26, left: 40, right: 40, textAlign: "center", fontSize: 8, color: "#9ca3af" },
});

export function ListeAchatPdf({ data }: { data: ListeAchatPdfData }) {
  const p = data.prix;
  // Largeurs des colonnes (en %, la case à cocher compte pour 6 %).
  const w = p ? { desc: "40%", qte: "10%", unite: "10%", date: "14%", pu: "10%", mt: "10%" } : { desc: "52%", qte: "12%", unite: "12%", date: "18%", pu: "0%", mt: "0%" };
  return (
    <Document title={`Liste d'achat — ${data.projet}`}>
      {data.fournisseurs.map((f, i) => (
        <Page key={i} size="LETTER" style={s.page}>
          <View style={s.header}>
            <EnteteEntreprise e={data.entreprise} />
            <View>
              <Text style={s.titre}>LISTE D&apos;ACHAT</Text>
              <Text style={s.meta}>{data.projet}</Text>
              <Text style={s.meta}>Imprimée le {data.imprimeLe}</Text>
            </View>
          </View>

          <View style={s.bloc}>
            <Text style={s.etiquette}>Fournisseur</Text>
            <Text style={[s.fournisseur, { color: data.entreprise.accent }]}>{f.nom}</Text>
          </View>
          {data.chantier ? (
            <View style={s.bloc}>
              <Text style={s.etiquette}>Chantier</Text>
              <Text>{data.chantier}</Text>
            </View>
          ) : null}

          <View style={s.entete} fixed>
            <Text style={s.cCase}> </Text>
            <Text style={{ width: w.desc }}>Article</Text>
            <Text style={{ width: w.qte, textAlign: "right" }}>Quantité</Text>
            <Text style={{ width: w.unite, paddingLeft: 6 }}>Unité</Text>
            <Text style={{ width: w.date }}>Requis le</Text>
            {p ? <Text style={{ width: w.pu, textAlign: "right" }}>Prix est.</Text> : null}
            {p ? <Text style={{ width: w.mt, textAlign: "right" }}>Montant</Text> : null}
          </View>
          {f.lignes.map((l, j) => (
            <View key={j} style={s.ligne} wrap={false}>
              <View style={s.cCase}><View style={s.case} /></View>
              <View style={{ width: w.desc }}>
                <Text>{l.description}</Text>
                {l.note || l.mode ? <Text style={s.note}>{[l.mode, l.note].filter(Boolean).join(" — ")}</Text> : null}
              </View>
              <Text style={{ width: w.qte, textAlign: "right", fontWeight: "bold" }}>{l.quantite}</Text>
              <Text style={{ width: w.unite, paddingLeft: 6 }}>{l.unite}</Text>
              <Text style={{ width: w.date }}>{l.dateRequise}</Text>
              {p ? <Text style={{ width: w.pu, textAlign: "right" }}>{l.prixUnitaire ?? "—"}</Text> : null}
              {p ? <Text style={{ width: w.mt, textAlign: "right" }}>{l.montant ?? "—"}</Text> : null}
            </View>
          ))}
          {p && f.total ? (
            <View style={s.total}>
              <Text>Total estimé (avant taxes) : {f.total}</Text>
            </View>
          ) : null}

          <Text style={s.pied} fixed render={({ pageNumber, totalPages }) => `${data.entreprise.nom} — ${data.projet} — page ${pageNumber} / ${totalPages}`} />
        </Page>
      ))}
    </Document>
  );
}
