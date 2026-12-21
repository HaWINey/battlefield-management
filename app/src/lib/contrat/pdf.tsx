/**
 * Plan 22 — PDF du contrat rempli et de la page « Certificat de garantie » (react-pdf, même identité que le PDF de
 * soumission : bandeau, Montserrat, palette de la marque). Les blocs viennent de lib/contrat/assembler.ts : le PDF
 * imprime exactement le texte que le client a lu sur la page de signature.
 */
import * as React from "react";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text as TextePdf, View } from "@react-pdf/renderer";
import type { Identite } from "@/lib/organisation/identite";
import { paletteSoumission, type PaletteSoumission } from "@/lib/marque/marque";
import { CERTIFICAT } from "./garantie-textes";
import type { LigneCertificat } from "./garantie";
import type { Bloc } from "./types";

const POLICES = path.join(process.cwd(), "src/lib/pdf/polices");
Font.register({
  family: "Montserrat",
  fonts: [
    { src: path.join(POLICES, "Montserrat-Regular.ttf"), fontWeight: 400 },
    { src: path.join(POLICES, "Montserrat-Medium.ttf"), fontWeight: 500 },
    { src: path.join(POLICES, "Montserrat-SemiBold.ttf"), fontWeight: 600 },
    { src: path.join(POLICES, "Montserrat-Bold.ttf"), fontWeight: 700 },
  ],
});

const MARGE = 50.4;
const sansCesure = (mot: string) => [mot];
function Text(props: React.ComponentProps<typeof TextePdf>) {
  return <TextePdf hyphenationCallback={sansCesure} {...props} />;
}

export type SourceLogo = Buffer | string | null;

const creerStyles = (P: PaletteSoumission) => StyleSheet.create({
  page: { fontFamily: "Montserrat", fontSize: 8.5, color: P.encre, paddingTop: 53, paddingBottom: 62, paddingHorizontal: MARGE, lineHeight: 1.45 },
  bandeau: { position: "absolute", top: 0, left: 0, right: 0, height: 30, backgroundColor: P.rose, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: MARGE },
  marque: { height: 14, width: 76.8 },
  marqueTexte: { color: "#ffffff", fontSize: 10, fontWeight: 700, lineHeight: 1 },
  bandeauDroite: { color: "#ffffff", fontSize: 8.5, lineHeight: 1 },
  pied: { position: "absolute", top: 740, left: MARGE, right: MARGE, borderTopWidth: 0.75, borderTopColor: P.filet, paddingTop: 7, flexDirection: "row", justifyContent: "space-between" },
  piedTexte: { fontSize: 7.5, color: P.gris, lineHeight: 1.2 },
  titre: { fontSize: 15, fontWeight: 700, lineHeight: 1.25, marginBottom: 4 },
  enteteLigne: { fontSize: 8, color: P.gris },
  h2: { fontSize: 10.5, fontWeight: 700, color: P.roseFonce, marginTop: 14, marginBottom: 4, lineHeight: 1.3 },
  h3: { fontSize: 9, fontWeight: 600, marginTop: 7, marginBottom: 3 },
  para: { marginBottom: 4 },
  article: { flexDirection: "row", marginBottom: 4 },
  articleNumero: { width: 20, fontWeight: 600 },
  puce: { flexDirection: "row", paddingLeft: 4, marginBottom: 2 },
  puceRond: { width: 14 },
  tableau: { marginTop: 10, borderTopWidth: 0.75, borderTopColor: P.filet },
  tr: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: P.filet, paddingVertical: 4.5 },
  th: { width: "36%", color: P.gris, paddingRight: 8 },
  td: { flex: 1 },
  cases: { flexDirection: "row", flexWrap: "wrap" },
  caseLigne: { flexDirection: "row", alignItems: "center", marginRight: 10, marginBottom: 1 },
  caseCarre: { width: 7, height: 7, borderWidth: 0.75, borderColor: P.encre, marginRight: 3 },
  casePleine: { backgroundColor: P.encre },
  encadre: { borderWidth: 1.25, borderColor: P.encre, borderRadius: 3, padding: 8, marginVertical: 5, fontWeight: 600 },
  versements: { marginVertical: 5, marginLeft: 14, borderTopWidth: 0.75, borderTopColor: P.filet },
  signature: { marginTop: 16, borderWidth: 0.75, borderColor: P.filet, borderRadius: 4, padding: 10 },
  signatureImage: { height: 70, objectFit: "contain", alignSelf: "flex-start" },
  petitGris: { fontSize: 7.5, color: P.gris },
  certTitre: { fontSize: 16, fontWeight: 700, color: P.roseFonce, lineHeight: 1.25, marginBottom: 6 },
  certTh: { fontSize: 7.5, color: P.gris, paddingRight: 6 },
  certTd: { fontSize: 8.5, paddingRight: 6 },
});
type Styles = ReturnType<typeof creerStyles>;

export interface Habillage { identite: Identite; logos: { bandeau: SourceLogo; entete: SourceLogo } }

function Cadre({ s, h, droite, pied }: { s: Styles; h: Habillage; droite: string; pied: string }) {
  return (
    <>
      <View style={s.bandeau} fixed>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
        {h.logos.bandeau ? <Image src={h.logos.bandeau} style={s.marque} /> : <Text style={s.marqueTexte}>{h.identite.nomMajuscules}</Text>}
        <Text style={s.bandeauDroite}>{droite}</Text>
      </View>
      <View style={s.pied} fixed>
        <Text style={s.piedTexte}>{pied}</Text>
        <Text style={s.piedTexte} render={({ pageNumber, totalPages }) => `Page ${pageNumber} de ${totalPages}`} />
      </View>
    </>
  );
}

function BlocPdf({ b, s }: { b: Bloc; s: Styles }) {
  switch (b.type) {
    case "entete":
      return (
        <View>
          <Text style={s.titre}>{b.titre}</Text>
          {b.lignes.map((l, i) => <Text key={i} style={s.enteteLigne}>{l}</Text>)}
        </View>
      );
    case "tableau":
      return (
        <View style={s.tableau}>
          {b.lignes.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={s.th}>{l.etiquette}</Text>
              {l.cases ? (
                <View style={[s.td, s.cases]}>
                  {l.cases.map((c, j) => (
                    <View key={j} style={s.caseLigne}>
                      <View style={[s.caseCarre, c.coche ? s.casePleine : {}]} />
                      <Text>{c.libelle}</Text>
                    </View>
                  ))}
                </View>
              ) : <Text style={s.td}>{l.valeur}</Text>}
            </View>
          ))}
        </View>
      );
    case "section": return <Text style={s.h2} minPresenceAhead={40}>{b.titre}</Text>;
    case "sousTitre": return <Text style={s.h3} minPresenceAhead={30}>{b.texte}</Text>;
    case "p":
      return b.numero ? (
        <View style={s.article}>
          <Text style={s.articleNumero}>{b.numero}.</Text>
          <Text style={{ flex: 1 }}>{b.texte}</Text>
        </View>
      ) : <Text style={s.para}>{b.texte}</Text>;
    case "liste":
      return (
        <View style={{ marginBottom: 3 }}>
          {b.items.map((x, i) => (
            <View key={i} style={s.puce}>
              <Text style={s.puceRond}>{b.ordonnee ? `${(b.debut ?? 1) + i}.` : "•"}</Text>
              <Text style={{ flex: 1 }}>{x}</Text>
            </View>
          ))}
        </View>
      );
    case "encadre": return <Text style={s.encadre}>{b.texte}</Text>;
    case "versements":
      return (
        <View style={s.versements}>
          {b.lignes.map((l, i) => (
            <View key={i} style={s.tr} wrap={false}>
              <Text style={{ flex: 1 }}>{l.libelle}</Text>
              <Text style={{ width: 50, textAlign: "right" }}>{l.pct} %</Text>
              <Text style={{ width: 90, textAlign: "right" }}>{l.montant}</Text>
            </View>
          ))}
        </View>
      );
  }
}

export interface SignaturePdf { nom: string; quand: string; ip: string | null; image: Buffer | null }

export interface DonneesCertificatGarantie {
  client: string;
  adresseTravaux: string;
  numero: string;
  lignes: LigneCertificat[];
  /** « 21 novembre 2026 à 14 h 05 (heure de Québec) » */
  signeLe: string;
  telephone: string;
  courriel: string;
  /** Fin des travaux, si le certificat est daté. */
  finTravaux?: string | null;
}

function PageCertificat({ s, h, c, signature }: { s: Styles; h: Habillage; c: DonneesCertificatGarantie; signature: SignaturePdf | null }) {
  const colonnes: { titre: string; largeur: string; valeur: (l: LigneCertificat) => string }[] = [
    { titre: "Travaux", largeur: "32%", valeur: (l) => l.travaux },
    { titre: "Durée", largeur: "12%", valeur: (l) => l.duree },
    { titre: "Début", largeur: "22%", valeur: (l) => l.debut },
    { titre: "Expiration", largeur: "22%", valeur: (l) => l.expiration },
    { titre: "Visites max.", largeur: "12%", valeur: (l) => l.visitesMax },
  ];
  return (
    <Page size="LETTER" style={s.page}>
      <Cadre s={s} h={h} droite={`Soumission ${c.numero}`} pied={`Certificat de garantie — ${c.numero}`} />
      <Text style={s.certTitre}>{CERTIFICAT.titre}</Text>
      <Text style={s.para}>Client : {c.client} · Adresse des travaux : {c.adresseTravaux} · Soumission n° {c.numero}</Text>
      {c.finTravaux ? <Text style={s.para}>Fin des travaux : {c.finTravaux}</Text> : null}
      <View style={[s.tableau, { marginTop: 12 }]}>
        <View style={s.tr}>
          {colonnes.map((col) => <Text key={col.titre} style={[s.certTh, { width: col.largeur }]}>{col.titre}</Text>)}
        </View>
        {c.lignes.map((l, i) => (
          <View key={i} style={s.tr} wrap={false}>
            {colonnes.map((col) => <Text key={col.titre} style={[s.certTd, { width: col.largeur }]}>{col.valeur(l)}</Text>)}
          </View>
        ))}
      </View>
      <Text style={[s.para, { marginTop: 12 }]}>{CERTIFICAT.rappel(c.signeLe)}</Text>
      <Text style={s.para}>{CERTIFICAT.service(c.telephone, c.courriel)}</Text>
      {signature ? <BlocSignature s={s} signature={signature} /> : null}
    </Page>
  );
}

function BlocSignature({ s, signature }: { s: Styles; signature: SignaturePdf }) {
  return (
    <View style={s.signature} wrap={false}>
      <Text style={[s.petitGris, { marginBottom: 4 }]}>Signature électronique du Client</Text>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
      {signature.image ? <Image src={signature.image} style={s.signatureImage} /> : null}
      <Text style={{ fontWeight: 600, marginTop: 4 }}>{signature.nom}</Text>
      <Text style={s.petitGris}>Signé le {signature.quand}{signature.ip ? ` · adresse IP ${signature.ip}` : ""}</Text>
    </View>
  );
}

/** Contrat rempli (avec signature et horodatage) + page « Certificat de garantie » signée. */
export function ContratPdf({ h, blocs, numero, signature, certificat }: { h: Habillage; blocs: Bloc[]; numero: string; signature: SignaturePdf | null; certificat: DonneesCertificatGarantie | null }) {
  const s = creerStyles(paletteSoumission(h.identite.marque));
  return (
    <Document title={`Contrat d'entreprise — ${numero}`} author={h.identite.nom} language="fr-CA">
      <Page size="LETTER" style={s.page}>
        <Cadre s={s} h={h} droite={`Soumission ${numero}`} pied={`Contrat d'entreprise — ${numero}`} />
        {blocs.map((b, i) => <BlocPdf key={i} b={b} s={s} />)}
        {signature ? <BlocSignature s={s} signature={signature} /> : null}
      </Page>
      {certificat ? <PageCertificat s={s} h={h} c={certificat} signature={signature} /> : null}
    </Document>
  );
}

/** Page « Certificat de garantie » seule (régénérée avec les vraies dates quand le projet est terminé). */
export function CertificatGarantiePdf({ h, certificat, signature }: { h: Habillage; certificat: DonneesCertificatGarantie; signature: SignaturePdf | null }) {
  const s = creerStyles(paletteSoumission(h.identite.marque));
  return (
    <Document title={`Certificat de garantie — ${certificat.numero}`} author={h.identite.nom} language="fr-CA">
      <PageCertificat s={s} h={h} c={certificat} signature={signature} />
    </Document>
  );
}
