/**
 * Courriels de la demande de prix d'UN projet aux sous-traitants (parcours matériaux, lot 4) — code PUR (testé).
 * Écrits EN TANT QUE l'admin, à la 1re personne (comme la campagne sous-traitants). Le 1er porte le gabarit de la
 * marque, la relance unique (J+3 ouvrables) est un courriel ordinaire. Aucune info du client : secteur seulement.
 * La référence « [réf. DP-XXXXX] » reste dans le sujet pour relier une réponse par courriel à la demande.
 */
import { courrielSimple, echapper, salutation, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { bouton, couleursPrix, enveloppe, paragraphe } from "./gabarits-prix";
import type { TravailDemande } from "./travaux-specialites";

export interface EntreeCourrielProjet {
  ref: string;
  specialite: string;
  secteur: string | null;
  delaiSouhaite: string | null;
  travaux: Pick<TravailDemande, "libelle" | "details">[];
  contactNom: string | null;
  lienProjet: string;
  /** Lien 3D anonyme en lecture seule (H1) ; null = demande sans 3D. */
  lien3d?: string | null;
  lienDesabonnement: string;
  identite: IdentiteExpediteur;
}

const MAX_TRAVAUX_SUJET = 2;

/** « Céramique de plancher, Céramique murale de douche » (2 au plus dans le sujet). */
function resumeTravaux(travaux: EntreeCourrielProjet["travaux"], max = 99): string {
  const noms = [...new Set(travaux.map((t) => t.libelle))];
  return noms.length > max ? `${noms.slice(0, max).join(", ")} et autres` : noms.join(", ");
}

export function sujetProjet(e: Pick<EntreeCourrielProjet, "ref" | "secteur" | "travaux" | "specialite">): string {
  const quoi = resumeTravaux(e.travaux, MAX_TRAVAUX_SUJET) || e.specialite;
  return `Demande de prix : ${quoi}${e.secteur ? ` à ${e.secteur}` : ""} [réf. ${e.ref}]`;
}

function lignesTravaux(travaux: EntreeCourrielProjet["travaux"]): string[] {
  return travaux.map((t) => `• ${t.libelle}${t.details.length ? ` (${t.details.join(", ")})` : ""}`);
}

export function courrielProjet(e: EntreeCourrielProjet): { sujet: string; html: string } {
  const sig = signataire(e.identite);
  const c = couleursPrix(e.identite);
  const sujet = sujetProjet(e);
  const intro = `Je suis ${sig.nom}, de ${sig.entreprise}. J'ai un projet${e.secteur ? ` à ${e.secteur}` : ""} et j'aimerais avoir votre prix pour ces travaux :`;
  const corps =
    paragraphe(intro, c) +
    `<p style="margin:0 0 16px;font-family:${c.police};font-size:15px;line-height:1.65;color:${c.encre}">${lignesTravaux(e.travaux).map(echapper).join("<br/>")}</p>` +
    (e.delaiSouhaite ? paragraphe(`Délai souhaité : ${e.delaiSouhaite}.`, c) : "") +
    paragraphe("Tout est sur la page du projet : les photos de la pièce, l'image du résultat visé, les mesures et le devis technique. Vous pouvez y inscrire votre prix et joindre votre soumission.", c) +
    bouton(e.lienProjet, "Voir le projet et donner mon prix", c) +
    (e.lien3d ? paragraphe("La pièce est aussi en 3D : tournez autour, ouvrez les armoires et consultez le plan coté.", c) + bouton(e.lien3d, "Voir la pièce en 3D", c) : "") +
    paragraphe(`Vous préférez répondre par courriel? Répondez simplement à ce message avec votre prix, en gardant la référence ${e.ref} dans le sujet.`, c);
  const html = enveloppe({ titre: sujet, apercu: intro, contactNom: e.contactNom, corps, identite: e.identite, lienDesabonnement: e.lienDesabonnement });
  return { sujet, html };
}

/** Relance unique, courriel ordinaire. */
export function courrielRelanceProjet(e: EntreeCourrielProjet): { sujet: string; html: string } {
  const sujet = `Relance — ${sujetProjet(e)}`;
  const html = courrielSimple({
    salut: salutation(e.contactNom),
    paragraphes: [
      `Je reviens sur ma demande de prix pour le projet${e.secteur ? ` à ${e.secteur}` : ""} (${resumeTravaux(e.travaux) || e.specialite}).`,
      "Avez-vous eu le temps d'y jeter un œil? Si ce n'est pas pour vous en ce moment, dites-le-moi simplement, aucun souci.",
    ],
    extraHtml: `<p>Le projet et le formulaire de prix : <a href="${echapper(e.lienProjet)}">${echapper(e.lienProjet)}</a></p>${e.lien3d ? `<p>La pièce en 3D : <a href="${echapper(e.lien3d)}">${echapper(e.lien3d)}</a></p>` : ""}`,
    telephone: e.identite.telephone,
    identite: e.identite,
    pied: { identite: e.identite, lienDesabonnement: e.lienDesabonnement },
  });
  return { sujet, html };
}

/** Ajoute n jours ouvrables (lun.–ven., heure de Québec approximée par le jour UTC − 5 h). */
export function ajouterJoursOuvrables(d: Date, n: number): Date {
  const t = new Date(d);
  let restants = n;
  while (restants > 0) {
    t.setUTCDate(t.getUTCDate() + 1);
    const jour = new Date(t.getTime() - 5 * 3600_000).getUTCDay();
    if (jour !== 0 && jour !== 6) restants--;
  }
  return t;
}
