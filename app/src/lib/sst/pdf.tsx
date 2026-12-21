import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { EnteteEntreprise, type EntreprisePdf } from "@/lib/pdf/entreprise-pdf";
import type { LigneRegistre } from "./lecture";

/**
 * Registre de santé-sécurité sur une période, pour un inspecteur (étape d) : une fiche par entrée, détails compris,
 * notes de correction datées. Ce n'est PAS un formulaire de la CNESST.
 */
export interface RegistrePdfData {
  entreprise: EntreprisePdf;
  periode: string;
  imprimeLe: string;
  compteurs: { total: number; accidents: number; incidents: number; malaises: number; arrets: number; graves: number };
  entrees: (LigneRegistre & { notes: { date: string; texte: string }[] })[];
}

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 40, paddingBottom: 56, fontSize: 9.5, color: "#1f2937", fontFamily: "Helvetica" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  titre: { fontSize: 14, fontWeight: "bold", textAlign: "right" },
  meta: { fontSize: 9, color: "#6b7280", textAlign: "right", marginTop: 2 },
  compteurs: { flexDirection: "row", flexWrap: "wrap", marginBottom: 12, backgroundColor: "#f3f4f6", padding: 6 },
  compteur: { marginRight: 14 },
  fiche: { borderWidth: 0.5, borderColor: "#d1d5db", padding: 8, marginBottom: 8 },
  ficheTitre: { fontSize: 11, fontWeight: "bold", marginBottom: 4 },
  grave: { color: "#b91c1c", fontWeight: "bold", marginBottom: 3 },
  ligne: { flexDirection: "row", marginBottom: 2 },
  etiquette: { width: "28%", color: "#6b7280" },
  valeur: { width: "72%" },
  note: { fontSize: 8.5, color: "#374151", marginTop: 2 },
  vide: { marginTop: 20, textAlign: "center", color: "#6b7280" },
  pied: { position: "absolute", bottom: 26, left: 40, right: 40, textAlign: "center", fontSize: 8, color: "#9ca3af" },
});

function Champ({ l, v }: { l: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <View style={s.ligne}>
      <Text style={s.etiquette}>{l}</Text>
      <Text style={s.valeur}>{v}</Text>
    </View>
  );
}

export function RegistreSstPdf({ data }: { data: RegistrePdfData }) {
  const c = data.compteurs;
  return (
    <Document title={`Registre santé-sécurité, ${data.periode}`}>
      <Page size="LETTER" style={s.page}>
        <View style={s.header}>
          <EnteteEntreprise e={data.entreprise} />
          <View>
            <Text style={s.titre}>REGISTRE SANTÉ-SÉCURITÉ</Text>
            <Text style={s.meta}>Accidents, incidents et premiers secours</Text>
            <Text style={s.meta}>Période : {data.periode}</Text>
            <Text style={s.meta}>Imprimé le {data.imprimeLe}</Text>
          </View>
        </View>
        <View style={s.compteurs}>
          <Text style={s.compteur}>Entrées : {c.total}</Text>
          <Text style={s.compteur}>Accidents : {c.accidents}</Text>
          <Text style={s.compteur}>Incidents : {c.incidents}</Text>
          <Text style={s.compteur}>Malaises : {c.malaises}</Text>
          <Text style={s.compteur}>Arrêts de travail : {c.arrets}</Text>
          <Text style={s.compteur}>Accidents graves : {c.graves}</Text>
        </View>
        {data.entrees.length === 0 ? <Text style={s.vide}>Aucune entrée pour cette période.</Text> : null}
        {data.entrees.map((e) => (
          <View key={e.numero} style={s.fiche} wrap={false}>
            <Text style={s.ficheTitre}>
              N° {e.numero} · {e.date}
              {e.heure ? ` à ${e.heure}` : ""} · {e.type}
            </Text>
            {e.casGraves.length ? <Text style={s.grave}>Accident grave : {e.casGraves.join(" ; ")}</Text> : null}
            <Champ l="Travailleur" v={[e.travailleur, e.poste].filter(Boolean).join(", ")} />
            <Champ l="Lieu" v={e.lieu} />
            <Champ l="Description" v={e.description} />
            <Champ l="Blessure" v={e.blessure} />
            <Champ l="Premiers secours" v={e.premiersSecours} />
            <Champ l="Secouriste" v={e.secouriste} />
            <Champ l="Suite" v={e.suite} />
            <Champ l="Transport par" v={e.transportPar} />
            <Champ l="Témoin" v={e.temoin} />
            <Champ l="Arrêt de travail" v={e.arretTravail ? "Oui" : "Non"} />
            <Champ l="Signature" v={e.signee ? `${e.signeePar ?? ""}, ${e.signeeLe ?? ""}` : "Non signée"} />
            {e.notes.map((n, i) => (
              <Text key={i} style={s.note}>
                Correction du {n.date} : {n.texte}
              </Text>
            ))}
          </View>
        ))}
        <Text style={s.pied} render={({ pageNumber, totalPages }) => `${data.entreprise.nom} · Registre santé-sécurité · page ${pageNumber} de ${totalPages}`} fixed />
      </Page>
    </Document>
  );
}
