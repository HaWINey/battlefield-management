/**
 * Plan 22 — ContratDonnees : toutes les variables du contrat résolues en UN objet (code PUR ; le chargement depuis la
 * base est dans service.ts). Un champ requis manquant bloque l'envoi : `donneesManquantes` en donne la liste claire.
 */
import { momentsVersements, montantsVersements } from "@/lib/soumission-versements";
import { enumerer } from "./garantie";
import { normaliser } from "./regles";
import type { AnalyseContrat, ContexteContrat, ContratDonnees, LigneGarantie } from "./types";

export const A_CONFIRMER = "À confirmer";
export const A_LA_SIGNATURE = "à la signature";

/** « 12 345,67 » (le « $ » est dans le texte de la clause). */
export function montant(n: number): string {
  return `${n < 0 ? "−" : ""}${Math.abs(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
}

/** « 15 janvier 2027 » (date sans heure, lue en UTC). */
export const dateLongue = (d: Date): string => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(d);

/** Arrondi d'un montant au multiple de la politique de prix (5 = au 5 $ près ; 0 ou absent = au cent). */
export function arrondir(n: number, multiple: number | null | undefined): number {
  const m = Number(multiple);
  return m > 0 ? Math.round(n / m) * m : Math.round(n * 100) / 100;
}

export interface SourceDonnees {
  entreprise: { raisonSociale: string | null; nomCommercial: string | null; licenceRbq: string | null; neq: string | null; adresseComplete: string | null; telephone: string | null; courriel: string | null; siteWeb: string | null; representant: string | null };
  client: { noms: string[]; adresse: string | null; ville: string | null; codePostal: string | null; telephone: string | null; courriel: string | null };
  /** Adresse des travaux (lead ou projet) ; absente = adresse du client. */
  adresseTravaux: string | null;
  soumission: { numero: string; sousTotal: number; tps: number; tvq: number; total: number; dateValidite: Date | null; versements: number[] | null };
  /** Acompte déjà fixé (ProjectStart.acompteMontant) ; sinon calculé. */
  acompteFixe: number | null;
  politique: { acomptePct: number | null; arrondi: number | null } | null;
  dates: { debut: Date | null; fin: Date | null };
  signature: { nom: string; date: string; ip: string | null } | null;
}

const texte = (v: string | null | undefined) => (v ?? "").trim();
const joindre = (...p: (string | null | undefined)[]) => p.map(texte).filter(Boolean).join(", ");

/** Cases « Type de travaux » du tableau d'identification. */
export function casesTypeTravaux(c: ContexteContrat, a: AnalyseContrat): { libelle: string; coche: boolean }[] {
  const lignes = c.lignes.map(normaliser);
  const a1 = a.typesTravaux.includes("TERRASSEMENT");
  const a2 = lignes.some((l) => /\b(excavation|excaver|creusage)\b/.test(l));
  const a3 = a.etiquettes.PAVE.active || lignes.some((l) => /\b(pavage|asphalte)\b/.test(l));
  const a4 = a.etiquettes.RENO.active;
  return [
    { libelle: "Terrassement / aménagement paysager", coche: a1 },
    { libelle: "Excavation", coche: a2 },
    { libelle: "Pavage", coche: a3 },
    { libelle: "Rénovation", coche: a4 },
    { libelle: "Autre", coche: (!a1 && !a2 && !a3 && !a4) || a.etiquettes.BOIS_EXT.active || a.etiquettes.NEUF.active },
  ];
}

/** {{entretien.elements}} : construit selon les étiquettes actives, joint par des virgules et « et ». */
export function elementsEntretien(a: AnalyseContrat): string {
  const e = a.etiquettes;
  const items = [
    ...(e.EXT.active ? ["des aménagements paysagers"] : []),
    ...(e.PAVE.active ? ["des ouvrages de pavé et de maçonnerie"] : []),
    ...(e.BOIS_EXT.active ? ["des ouvrages en bois extérieurs"] : []),
    ...(e.RENO.active ? ["des surfaces et ouvrages rénovés"] : []),
  ];
  return items.length ? enumerer(items) : "des ouvrages réalisés";
}

export function construireDonnees(s: SourceDonnees, c: ContexteContrat, a: AnalyseContrat): ContratDonnees {
  const adresseClient = joindre(s.client.adresse, s.client.ville, s.client.codePostal);
  const versements = s.soumission.versements?.length ? s.soumission.versements : null;
  const total = s.soumission.total;
  const montants = versements && total > 0 ? montantsVersements(total, versements) : [];
  const acompte = s.acompteFixe != null ? s.acompteFixe
    : montants.length ? montants[0]
    : s.politique?.acomptePct ? arrondir((s.soumission.sousTotal * s.politique.acomptePct) / 100, s.politique.arrondi) : 0;
  const moments = versements ? momentsVersements(versements.length) : [];
  return {
    entreprise: {
      raisonSociale: texte(s.entreprise.raisonSociale), nomCommercial: texte(s.entreprise.nomCommercial), licenceRbq: texte(s.entreprise.licenceRbq),
      neq: texte(s.entreprise.neq), adresseComplete: texte(s.entreprise.adresseComplete), telephone: texte(s.entreprise.telephone),
      courriel: texte(s.entreprise.courriel), siteWeb: texte(s.entreprise.siteWeb), representant: texte(s.entreprise.representant),
    },
    client: { noms: enumerer(s.client.noms.map(texte).filter(Boolean)), adresseComplete: adresseClient, telephone: texte(s.client.telephone), courriel: texte(s.client.courriel) },
    travaux: { adresseComplete: texte(s.adresseTravaux) || adresseClient, typesCoches: casesTypeTravaux(c, a) },
    soumission: {
      numero: s.soumission.numero,
      sousTotal: montant(s.soumission.sousTotal), tps: montant(s.soumission.tps), tvq: montant(s.soumission.tvq), total: montant(total),
      acompte: acompte > 0 ? montant(acompte) : "",
      validite: s.soumission.dateValidite ? `jusqu'au ${dateLongue(s.soumission.dateValidite)}` : "pendant la période de validité indiquée à la soumission",
      versements: versements ? versements.map((pct, i) => ({ libelle: `Versement ${i + 1} — ${moments[i]}`, pct, montant: `${montant(montants[i] ?? 0)} $` })) : [],
    },
    dates: { debutPrevue: s.dates.debut ? dateLongue(s.dates.debut) : A_CONFIRMER, finPrevue: s.dates.fin ? dateLongue(s.dates.fin) : A_CONFIRMER },
    entretien: { elements: elementsEntretien(a) },
    signature: s.signature ? { nom: s.signature.nom, date: s.signature.date, ip: s.signature.ip ?? "non disponible" } : { nom: A_LA_SIGNATURE, date: A_LA_SIGNATURE, ip: A_LA_SIGNATURE },
  };
}

/** Ce qui manque pour envoyer (liste claire, vide = rien ne manque). */
export function donneesManquantes(d: ContratDonnees, s: SourceDonnees, garanties: LigneGarantie[]): string[] {
  const m: string[] = [];
  if (!d.client.noms) m.push("Nom du client (fiche du client ou du lead).");
  if (!d.client.adresseComplete) m.push("Adresse du client (fiche du client ou du lead).");
  if (!d.travaux.adresseComplete) m.push("Adresse des travaux (fiche du lead ou du projet).");
  if (!(s.soumission.sousTotal > 0)) m.push("Prix de la soumission : le montant avant taxes est nul.");
  if (!d.soumission.acompte) m.push("Acompte : aucune modalité de paiement dans la soumission ni dans la politique de prix.");
  if (!d.entreprise.raisonSociale) m.push("Raison sociale de l'entreprise (Réglages → Entreprise).");
  if (!d.entreprise.licenceRbq) m.push("Licence RBQ de l'entreprise (Réglages → Entreprise).");
  if (!d.entreprise.neq) m.push("NEQ de l'entreprise (Réglages → Entreprise).");
  if (!d.entreprise.representant) m.push("Représentant de l'entreprise qui signe le contrat (Réglages → Entreprise).");
  if (!garanties.length) m.push("Garantie : aucune ligne de garantie (ajoutez-en une, même « Aucune »).");
  else if (garanties.some((g) => !g.confirmee)) m.push(`Garantie non confirmée : ${garanties.filter((g) => !g.confirmee).map((g) => g.libelle).join(", ")}.`);
  return m;
}
