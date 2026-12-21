import React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

/**
 * Plans et élévations pour le fabricant d'armoires (plan 26 §5.2) : une page par image (vue en plan, puis une élévation
 * par mur ou face d'îlot), format lettre paysage. AUCUNE info du client ni prix : le titre (référence « OPERATRICE-… »,
 * pièce, secteur) vient de l'appelant.
 */
export interface PagePlan {
  titre: string;
  png: Buffer;
  largeur: number;
  hauteur: number;
}

const s = StyleSheet.create({
  page: { padding: 24, fontSize: 9, fontFamily: "Helvetica", color: "#111" },
  entete: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  titre: { fontSize: 12, fontWeight: "bold" },
  pied: { position: "absolute", bottom: 12, left: 24, right: 24, fontSize: 7.5, color: "#6b7280", flexDirection: "row", justifyContent: "space-between" },
});

const LARGEUR_UTILE = 792 - 48, HAUTEUR_UTILE = 612 - 48 - 36;

function PlansPdf({ reference, sousTitre, pages }: { reference: string; sousTitre: string; pages: PagePlan[] }) {
  return (
    <Document title={`${reference} — plans et élévations`}>
      {pages.map((p, i) => {
        const k = Math.min(LARGEUR_UTILE / p.largeur, HAUTEUR_UTILE / p.hauteur);
        return (
          <Page key={i} size="LETTER" orientation="landscape" style={s.page}>
            <View style={s.entete}>
              <Text style={s.titre}>{reference}</Text>
              <Text>{sousTitre}</Text>
            </View>
            <Image src={{ data: p.png, format: "png" }} style={{ width: p.largeur * k, height: p.hauteur * k }} />
            <View style={s.pied} fixed>
              <Text>{p.titre}</Text>
              <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
            </View>
          </Page>
        );
      })}
    </Document>
  );
}

export async function pdfPlansFabricant(reference: string, sousTitre: string, pages: PagePlan[]): Promise<Buffer> {
  return Buffer.from(await renderToBuffer(<PlansPdf reference={reference} sousTitre={sousTitre} pages={pages} /> as unknown as Parameters<typeof renderToBuffer>[0]));
}
