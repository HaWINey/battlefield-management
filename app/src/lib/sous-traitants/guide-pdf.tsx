/**
 * Grille de tarifs à remplir (PDF), propre au métier du sous-traitant (L'admin, 2026-11-07) : jointe au courriel
 * de l'IA quand elle demande les prix, pour qui ne veut pas remplir le formulaire en ligne. Elle se remplit
 * à la main (ou à l'ordinateur), se renvoie en photo / numérisation, ou sert d'aide-mémoire.
 * Volontairement SANS question sur la gamme du service (économique / haut de gamme) : demande de l'admin.
 */
import * as React from "react";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { articlesPour } from "./articles-prix";
import { metierPluriel } from "./gabarits-prix";

const POLICES = path.join(process.cwd(), "src/lib/pdf/polices");
Font.register({
  family: "Poppins",
  fonts: [
    { src: path.join(POLICES, "Poppins-Regular.ttf"), fontWeight: 400 },
    { src: path.join(POLICES, "Poppins-SemiBold.ttf"), fontWeight: 600 },
    { src: path.join(POLICES, "Poppins-Bold.ttf"), fontWeight: 700 },
  ],
});

const LOGO = path.join(process.cwd(), "public/marque/logo.png");
const C = { rose: "#d04c6c", action: "#b23a58", encre: "#1a1718", doux: "#6b6466", ligne: "#ece6e2", fond: "#faf8f6" };

const s = StyleSheet.create({
  page: { fontFamily: "Poppins", fontSize: 9, color: C.encre, padding: 36, paddingBottom: 48 },
  bande: { height: 5, backgroundColor: C.rose, marginBottom: 14, borderRadius: 3 },
  entete: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  logo: { width: 50, height: 50, marginRight: 12 },
  titre: { fontSize: 17, fontWeight: 700 },
  sousTitre: { fontSize: 10, color: C.doux, marginTop: 2 },
  intro: { marginBottom: 8, lineHeight: 1.3 },
  h2: { fontSize: 10.5, fontWeight: 700, color: C.action, marginTop: 8, marginBottom: 5 },
  tete: { flexDirection: "row", backgroundColor: C.fond, borderBottomWidth: 1, borderColor: C.ligne, paddingVertical: 5, fontWeight: 600, fontSize: 9 },
  rang: { flexDirection: "row", borderBottomWidth: 1, borderColor: C.ligne, minHeight: 25, alignItems: "center" },
  cTravail: { width: "42%", paddingHorizontal: 6 },
  cUnite: { width: "12%", paddingHorizontal: 4, color: C.doux },
  cPrix: { width: "16%", paddingHorizontal: 4 },
  cNote: { width: "30%", paddingHorizontal: 4 },
  aide: { fontSize: 7.5, color: C.doux, marginTop: 1 },
  case: { borderBottomWidth: 0.8, borderColor: "#b9adb0", height: 14, marginRight: 4 },
  champ: { flexDirection: "row", alignItems: "flex-end", marginBottom: 6, width: "48%" },
  champs: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  libChamp: { width: 92, fontSize: 8.5 },
  trait: { flexGrow: 1, borderBottomWidth: 0.8, borderColor: "#b9adb0", height: 12 },
  encadre: { marginTop: 8, padding: 8, backgroundColor: C.fond, borderRadius: 6, lineHeight: 1.3 },
  pied: { position: "absolute", bottom: 20, left: 36, right: 36, fontSize: 7, color: C.doux, textAlign: "center" },
});

function Grille({ specialite, entreprise, identite }: { specialite: string; entreprise: string | null; identite: IdentiteExpediteur }) {
  const org = identite.entreprise;
  const courriel = org.courriel ?? identite.courriel;
  const articles = articlesPour(specialite);
  return (
    <Document title={`Grille de tarifs — ${org.nom}`} author={org.nom} language="fr-CA">
      <Page size="LETTER" style={s.page}>
        <View style={s.bande} />
        <View style={s.entete}>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={LOGO} style={s.logo} />
          <View>
            <Text style={s.titre}>Grille de tarifs</Text>
            <Text style={s.sousTitre}>{org.nom} · sous-traitance · {specialite}</Text>
          </View>
        </View>
        <Text style={s.intro}>
          Merci de votre intérêt à travailler avec {org.nom}{entreprise ? `, ${entreprise}` : ""}. Nous rénovons des cuisines et des salles de
          bain à Québec et Lévis, et nous cherchons des {metierPluriel(specialite)} avec qui travailler régulièrement. Inscrivez vos prix
          avant taxes dans les cases (une fourchette est correcte), puis renvoyez-nous la grille : une simple photo suffit. Vous pouvez
          aussi nous envoyer votre propre liste de prix à la place.
        </Text>

        <Text style={s.h2}>Vos prix</Text>
        <View style={s.tete}>
          <Text style={s.cTravail}>Travail</Text>
          <Text style={s.cUnite}>Unité</Text>
          <Text style={s.cPrix}>Votre prix ($)</Text>
          <Text style={s.cNote}>Précisions (inclus, minimum…)</Text>
        </View>
        {articles.map((a) => (
          <View key={a.cle} style={s.rang} wrap={false}>
            <View style={s.cTravail}>
              <Text>{a.libelle}</Text>
              {a.aide ? <Text style={s.aide}>{a.aide}</Text> : null}
            </View>
            <Text style={s.cUnite}>{a.unite}</Text>
            <View style={s.cPrix}><View style={s.case} /></View>
            <View style={s.cNote}><View style={s.case} /></View>
          </View>
        ))}
        {[1, 2, 3].map((i) => (
          <View key={`autre-${i}`} style={s.rang} wrap={false}>
            <View style={s.cTravail}><Text style={{ color: C.doux }}>Autre travail :</Text><View style={s.case} /></View>
            <View style={s.cUnite}><View style={s.case} /></View>
            <View style={s.cPrix}><View style={s.case} /></View>
            <View style={s.cNote}><View style={s.case} /></View>
          </View>
        ))}

        <Text style={s.h2}>Vos coordonnées</Text>
        <View style={s.champs}>
          {["Entreprise", "Contact", "Téléphone", "Courriel", "Licence RBQ", "Délai habituel", "Secteurs", "Autre"].map((l) => (
            <View key={l} style={s.champ} wrap={false}>
              <Text style={s.libChamp}>{l}</Text>
              <View style={s.trait} />
            </View>
          ))}
        </View>

        <View style={s.encadre} wrap={false}>
          <Text style={{ fontWeight: 600 }}>Comment nous la renvoyer</Text>
          <Text>Répondez au courriel de l'admin avec une photo ou une numérisation de la grille. Une question sur quoi inscrire? Répondez simplement au courriel : on vous guide.</Text>
          <Text>Courriel : {courriel} · Téléphone : {identite.telephone}</Text>
        </View>

        <Text style={s.pied} fixed>
          {[identite.raisonSociale, identite.rbq, identite.telephone, courriel, org.site].filter(Boolean).join(" · ")}
        </Text>
      </Page>
    </Document>
  );
}

/** PDF de la grille + nom de fichier (« grille-tarifs-ceramique.pdf »). */
export async function grilleTarifsPdf(specialite: string, entreprise: string | null, identite: IdentiteExpediteur): Promise<{ buffer: Buffer; nom: string }> {
  const buffer = await renderToBuffer(<Grille specialite={specialite} entreprise={entreprise} identite={identite} />);
  const slug = specialite.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { buffer: Buffer.from(buffer), nom: `grille-tarifs-${slug}.pdf` };
}
