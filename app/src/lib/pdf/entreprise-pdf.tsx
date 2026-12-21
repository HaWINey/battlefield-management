import { Image, Text, View, StyleSheet } from "@react-pdf/renderer";
import type { Identite } from "@/lib/organisation/identite";

/**
 * Entreprise émettrice d'un PDF simple (facture, devis simple) : TOUJOURS celle de l'organisation du document, Exemple
 * comprise — jamais le nom de la plateforme (« Battlefield Management »). Lecture en base : entreprisePdf
 * (lib/marque/serveur.ts) ; dérivation pure : entreprisePdfDepuis (ci-dessous, testée).
 */
export interface EntreprisePdf {
  /** Nom commercial, écrit en gros dans la couleur principale. */
  nom: string;
  /** Couleur principale de l'entreprise (#rrggbb). */
  accent: string;
  /** Logo (chemin d'un fichier livré avec le code, ou contenu PNG/JPEG) ; null : aucun. */
  logo: Buffer | string | null;
  /** Lignes sous le nom : raison sociale, adresse, « Ville, QC G1A 1A1 », courriel, site (+ téléphone et RBQ sur un devis). */
  coordonnees: string[];
  /** « TPS : … », « TVQ : … » — seulement les numéros remplis. */
  taxes: string[];
  /** Pied de page des paramètres (facture) ; null : « Merci de votre confiance — nom ». */
  pied: string | null;
  /** Spécimen de chèque (PNG) imprimé au bas de la facture ; null : aucun. */
  specimen: Buffer | null;
  /** Virement Interac de l'encadré « Comment payer » (facture) ; null : aucun courriel connu. */
  interac: { courriel: string; question: string | null; reponse: string | null } | null;
}

/**
 * `pour` = « facture » : NI téléphone NI licence RBQ (décision de l'admin, 2026-11-27), pied des paramètres et spécimen ;
 * « soumission » : les mêmes coordonnées plus le téléphone des soumissions et la licence RBQ, pied par défaut.
 */
export function entreprisePdfDepuis(
  id: Identite,
  pour: "facture" | "soumission",
  fichiers: { logo?: Buffer | string | null; specimen?: Buffer | null } = {},
): EntreprisePdf {
  const facture = pour === "facture";
  return {
    nom: id.nom,
    accent: id.couleurPrimaire,
    logo: fichiers.logo ?? null,
    coordonnees: [
      id.raisonSociale && id.raisonSociale !== id.nom ? id.raisonSociale : null,
      id.adresseRue,
      id.adresseVille,
      facture ? null : id.telephoneSoumissions,
      id.courriel,
      id.site,
      facture ? null : id.rbq,
    ].filter((x): x is string => !!x),
    taxes: [id.numeroTps && `TPS : ${id.numeroTps}`, id.numeroTvq && `TVQ : ${id.numeroTvq}`].filter((x): x is string => !!x),
    pied: facture ? id.piedFacture?.trim() || null : null,
    specimen: facture ? (fichiers.specimen ?? null) : null,
    interac: facture && id.interacCourriel ? { courriel: id.interacCourriel, question: id.interacQuestion, reponse: id.interacReponse } : null,
  };
}

/** Couleur #rrggbb mêlée à du blanc : `part` = part de la couleur (0,1 = fond très pâle). Couleur illisible : gris pâle. */
export function teintePale(hex: string, part = 0.1): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return "#f3f4f6";
  return "#" + m.slice(1).map((c) => Math.round(255 - (255 - parseInt(c, 16)) * part).toString(16).padStart(2, "0")).join("");
}

/** Pied de page : celui des paramètres, sinon le remerciement au nom de l'entreprise. */
export const piedPdf = (e: EntreprisePdf) => e.pied ?? `Merci de votre confiance — ${e.nom}`;

const s = StyleSheet.create({
  bloc: { flexDirection: "row", alignItems: "flex-start", maxWidth: "62%" },
  logo: { width: 84, height: 70, objectFit: "contain", marginRight: 12 },
  nom: { fontSize: 18, fontWeight: "bold" },
  ligne: { fontSize: 9, color: "#6b7280", marginTop: 2 },
  taxes: { fontSize: 8, color: "#6b7280", marginTop: 4 },
});

/** Côté gauche de l'en-tête : logo (s'il y en a un), nom commercial en gros, coordonnées, numéros de taxes. */
export function EnteteEntreprise({ e }: { e: EntreprisePdf }) {
  return (
    <View style={s.bloc}>
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      {e.logo ? <Image style={s.logo} src={e.logo} /> : null}
      <View style={{ flexShrink: 1 }}>
        <Text style={[s.nom, { color: e.accent }]}>{e.nom}</Text>
        {e.coordonnees.map((l, i) => (
          <Text style={s.ligne} key={i}>{l}</Text>
        ))}
        {e.taxes.length > 0 ? <Text style={s.taxes}>{e.taxes.join("   ·   ")}</Text> : null}
      </View>
    </View>
  );
}
