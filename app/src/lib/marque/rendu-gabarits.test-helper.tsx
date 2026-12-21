/**
 * Rendu des gabarits PDF et courriels pour une identité donnée (module 13 T13.9, R23) — partagé par :
 *  - rendu-gabarits.test.ts : Exemple → empreintes IDENTIQUES à celles d'avant le module 13 (empreintes-operatrice.json,
 *    produites par CE fichier sur le code de `main` avant la passe) ; organisation de test → aucun « Exemple » ;
 *  - la production des empreintes (même fichier, lancé sur l'arbre `main`).
 * N'utilise que des API présentes avant le module 13 (mêmes signatures).
 */
import { createHash } from "node:crypto";
import * as React from "react";
import { createElement } from "react";

// Sous vitest, le JSX des fichiers qui n'importent pas React (facture, devis simple) vise React global.
(globalThis as { React?: typeof React }).React ??= React;
import JSZip from "jszip";
import type { Identite } from "@/lib/organisation/identite";
import type { SoumissionDraft } from "@/lib/soumission-ai";

export const EMISSION = new Date(2026, 10, 15, 12, 0, 0);

export const draft = (): SoumissionDraft => ({
  client: { nom: "Julie Exemple", adresse: "2, rue Test", telephone: null, courriel: "julie@exemple.test" },
  projet: "Réfection de toiture",
  validite: "30 jours",
  structure: "A_LA_CARTE",
  reglesCombinaison: null,
  garantie2ans: true,
  signatureOperatrice: true,
  acomptePct: 20,
  options: [
    { numero: 1, titre: "Bardeaux", description: "Remplacement.", etapes: ["Arrachage.", "Pose."], ht: 9000, tps: 0, tvq: 0, ttc: 0 },
    { numero: 2, titre: "Gouttières", description: "Neuves.", etapes: ["Pose."], ht: 1500, tps: 0, tvq: 0, ttc: 0 },
  ],
  forfait: null,
  inclusions: ["Nettoyage."],
  exclusions: ["Permis."],
  hypotheses: [],
  notes: [],
  avertissements: [],
  totaux: { ht: 0, tps: 0, tvq: 0, ttc: 0, acompte: 0, solde: 0 },
});

const contenuInfolettre = {
  numero: 3, envoiAt: "2026-11-17T14:00:00.000Z", dateTexte: "17 novembre 2026",
  clients: { sujet: "s", preheader: "p", intro: "i" },
  partenaires: { sujet: "s", preheader: "p", introReferencement: "r", introSousTraitants: "t" },
  projet: { cle: "k", titre: "Un toit", texte: "Neuf.", avant: "https://x.test/b.jpg", apres: "https://x.test/a.jpg", lien: "https://x.test" },
  conseil: { sujet: "s", titre: "Avant l'hiver", points: [{ titre: "A.", texte: "B." }, { titre: "C.", texte: "D." }] },
  recette: { slug: "r", titre: "Soupe", texte: "Bonne.", url: "https://x.test/r", image: "https://x.test/r.jpg" },
  referencement: { titre: "t", texte: "x", avantage: "y" },
  sousTraitants: { titre: "t", texte: "x" },
  nouvelle: { titre: "t", texte: "x" },
};

const lignes = [{ description: "Bardeaux", quantite: 1, prixUnitaire: 9000, montant: 9000 }];
const donneesSimples = {
  numero: "FAC-2026-0001", date: "15 nov. 2026", clientName: "Julie Exemple", clientAddress: "2, rue Test", clientCity: "Lévis G6V 1A1",
  clientEmail: "julie@exemple.test", clientPhone: null, projectName: "Toiture", lignes, sousTotal: 9000, tps: 450, tvq: 897.75, total: 10347.75, notes: "Merci.",
};

/**
 * Forme canonique d'un PDF : ses objets (contenu, polices, images) sans numéros ni renvois, triés — l'ordre d'écriture
 * des objets varie d'un rendu à l'autre (chargements asynchrones de react-pdf) — et sans les parties variables (dates,
 * identifiant, préfixe aléatoire des sous-ensembles de polices). Deux PDF de même forme canonique s'affichent pareil.
 */
export function normaliserPdf(b: Buffer | Uint8Array): Buffer {
  const brut = Buffer.from(b).toString("latin1")
    .replace(/\(D:\d{14}Z?\)/g, "(D:)")
    .replace(/\/[A-Z]{6}\+/g, "/XXXXXX+");
  const objets = [...brut.matchAll(/\d+ 0 obj\n([\s\S]*?)\nendobj/g)].map((m) => m[1].replace(/\d+ 0 R\b/g, "R").replace(/\/ID \[[^\]]*\]/g, "/ID []"));
  return Buffer.from(objets.sort().join("\n--\n"), "latin1");
}

export async function textePdf(b: Buffer): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require("pdf-parse/lib/pdf-parse.js");
  return (await pdfParse(b)).text as string;
}

const hash = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export interface Rendus { [nom: string]: { contenu: string; texte: string } }

/** Rend chaque gabarit ; `contenu` = ce qui est comparé (HTML, XML, ou PDF normalisé en latin1). */
export async function rendreGabarits(identite: Identite): Promise<Rendus> {
  const { renderToBuffer } = await import("@react-pdf/renderer");
  const r: Rendus = {};
  const pdf = async (nom: string, el: unknown) => {
    const b = Buffer.from(await renderToBuffer(el as Parameters<typeof renderToBuffer>[0]));
    const texte = await textePdf(Buffer.concat([b]));
    r[nom] = { contenu: normaliserPdf(b).toString("latin1"), texte };
  };

  const { SoumissionPdf } = await import("@/lib/pdf/soumission-pdf");
  await pdf("soumission.pdf", createElement(SoumissionPdf, { identite, d: draft(), type: "EXTERIEUR", durees: [3, null], emission: EMISSION, numero: "SOU-2026-0001" }));

  const { generateSoumissionDocx } = await import("@/lib/soumission-docx");
  const zip = await JSZip.loadAsync(await generateSoumissionDocx(identite, draft(), "", "EXTERIEUR", [3, null], EMISSION, "SOU-2026-0001"));
  const fichiers = Object.keys(zip.files).filter((n) => /^word\/[^/]+\.xml$/.test(n)).sort();
  // Clés d'obfuscation des polices incorporées : aléatoires à chaque rendu.
  const xml = (await Promise.all(fichiers.map((n) => zip.file(n)!.async("string")))).join("\n").replace(/w:fontKey="\{[^}]*\}"/g, 'w:fontKey=""');
  r["soumission.docx"] = { contenu: xml, texte: xml.replace(/<[^>]+>/g, " ") };

  // Facture et devis simples : en-tête de l'entreprise (2026-11-27 : Exemple comprise, plus jamais « Battlefield Management »).
  const { entreprisePdfDepuis } = await import("@/lib/pdf/entreprise-pdf");
  const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
  await pdf("facture.pdf", createElement(InvoicePdf, { data: { ...donneesSimples, dateEcheance: "15 déc. 2026", paye: 1000, solde: 9347.75, entreprise: entreprisePdfDepuis(identite, "facture") } }));
  const { QuotePdf } = await import("@/lib/pdf/quote-pdf");
  await pdf("devis.pdf", createElement(QuotePdf, { data: { ...donneesSimples, numero: "SOU-2026-0001", dateValidite: "15 déc. 2026", entreprise: entreprisePdfDepuis(identite, "soumission") } }));

  const { courrielSoumission, textoSoumission } = await import("@/lib/soumission-courriel");
  const c = courrielSoumission(identite, { numero: "SOU-1", destNom: "Julie", lien: "https://x.test/s" });
  r["soumission.courriel"] = { contenu: c.sujet + "\n" + c.html, texte: c.sujet + "\n" + c.html };
  const t = textoSoumission(identite, { prenom: "Julie", numero: "SOU-1", lien: "https://x.test/s" });
  r["soumission.texto"] = { contenu: t, texte: t };

  const { buildCourriel } = await import("@/lib/soumission-ai");
  const ia = buildCourriel(identite, draft(), "https://x.test/s");
  r["soumission.courriel-ia"] = { contenu: ia, texte: ia };

  const { EDITIONS, MISES_EN_PAGE, rendreEdition } = await import("@/lib/infolettre/gabarit");
  for (const mise of MISES_EN_PAGE) {
    for (const e of EDITIONS) {
      const html = rendreEdition(identite, contenuInfolettre, e, "C.P. 1", mise);
      r[`infolettre.${mise}.${e}`] = { contenu: html, texte: html };
    }
  }

  const { courrielConfirmationRdv, sujetConfirmationRdv } = await import("@/lib/rdv-email");
  const rdv = sujetConfirmationRdv(identite, new Date("2026-11-20T15:00:00Z")) + "\n" + courrielConfirmationRdv(identite, "Julie", new Date("2026-11-20T15:00:00Z"), "Visite", "2, rue Test");
  r["rdv.courriel"] = { contenu: rdv, texte: rdv };

  const { expediteurDepuis } = await import("@/lib/partenaires/gabarits");
  const exp = expediteurDepuis(identite, { adressePostale: "C.P. 1, Lévis" });
  const { courrielDemandePrix } = await import("@/lib/fournisseurs/demande-prix");
  const f = courrielDemandePrix({
    fournisseur: "Béton Test", contactNom: "Paul Essai", articles: [{ materialId: "m1", code: "PIERRE", nom: "Pierre 0-3/4", quantite: 10, unite: "t" }],
    adresseLivraison: "2, rue Test", dateSouhaitee: "20 novembre", message: null, lien: "https://x.test/p", identite: exp, lienDesabonnement: "https://x.test/d",
  });
  r["fournisseur.demande-prix"] = { contenu: f.sujet + "\n" + f.html + "\n" + f.texte, texte: f.sujet + "\n" + f.html + "\n" + f.texte };

  const { courrielPrix } = await import("@/lib/sous-traitants/gabarits-prix");
  const st = courrielPrix({ etape: "j0", specialite: "Plombier", contactNom: "Paul Essai", entreprise: "Plomberie Test", lienTarifs: "https://x.test/t", lienDesabonnement: "https://x.test/d", identite: exp });
  r["sous-traitant.prix"] = { contenu: st.sujet + "\n" + st.html, texte: st.sujet + "\n" + st.html };

  return r;
}

/** Empreintes (sha256) des rendus. */
export async function empreintes(identite: Identite): Promise<Record<string, string>> {
  const r = await rendreGabarits(identite);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, hash(v.contenu)]));
}
