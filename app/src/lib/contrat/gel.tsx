/**
 * Plan 22 — GEL à la signature. Le PDF combiné (soumission + contrat signé + certificat de garantie + certificat de
 * signature électronique) est fabriqué AVANT la transaction de signature, à partir des données exactes que le client
 * signe ; la transaction écrit ensuite tout ensemble (devis, Document « Contrat », ContratSigne). Après, plus rien ne
 * change : la copie signée est ce fichier archivé, avec son empreinte SHA-256.
 */
import * as React from "react";
import { createHash, randomUUID } from "node:crypto";
import { renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import type { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { logosPdf } from "@/lib/marque/serveur";
import { paletteSoumission } from "@/lib/marque/marque";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { nouvelleCle, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import { argent } from "@/lib/soumission-document";
import { phraseVersements } from "@/lib/soumission-versements";
import { CertificatSignature, dateHeureQuebec, type DonneesCertificat } from "@/lib/soumission-copie-signee";
import { lignesCertificat } from "./garantie";
import { CERTIFICAT } from "./garantie-textes";
import { ContratPdf } from "./pdf";
import { documentHtmlFige } from "./rendu-html";
import { chargerContrat, type EtatContrat } from "./service";

type Element = Parameters<typeof renderToBuffer>[0];
const rendre = async (e: React.ReactElement) => Buffer.from(await renderToBuffer(e as unknown as Element));

export interface EntreeGel {
  quoteId: string;
  signedAt: Date;
  nom: string;
  ip: string | null;
  /** Image PNG de la signature. */
  signature: Buffer;
  /** Libellés des choix retenus (options), vide = soumission complète. */
  choix: string[];
  totaux: { sousTotal: number; tps: number; tvq: number; total: number };
  rabaisHt: number;
  /** Modalités de paiement en % (pour le certificat de signature). */
  versements: number[];
}

export interface Gel {
  etat: EtatContrat;
  html: string;
  pdfCle: string;
  pdfTaille: number;
  pdfSha256: string;
  nomFichier: string;
}

/** Fabrique et stocke le PDF combiné. Lève une erreur si le contrat ou le PDF de soumission manque. */
export async function preparerGel(e: EntreeGel): Promise<Gel> {
  const quand = dateHeureQuebec(e.signedAt);
  const etat = await chargerContrat(e.quoteId, { signature: { nom: e.nom, date: quand.replace(" (heure de Québec)", ""), ip: e.ip }, totaux: e.totaux });
  if (!etat) throw new Error("Contrat introuvable pour cette soumission.");
  const original = await getQuotePdfBuffer(e.quoteId);
  if (!original) throw new Error("PDF de la soumission introuvable.");
  const identite = await getIdentite();
  const h = { identite, logos: await logosPdf(identite.marque) };
  const signature = { nom: e.nom, quand, ip: e.ip, image: e.signature };

  const contrat = await rendre(
    <ContratPdf h={h} blocs={etat.blocs} numero={etat.numero} signature={signature}
      certificat={{
        client: etat.donnees.client.noms, adresseTravaux: etat.donnees.travaux.adresseComplete, numero: etat.numero,
        lignes: lignesCertificat(etat.garanties, null, CERTIFICAT.enAttente), signeLe: quand,
        telephone: etat.donnees.entreprise.telephone, courriel: etat.donnees.entreprise.courriel,
      }} />,
  );
  const c: DonneesCertificat = {
    entreprise: identite.nom,
    mention: [`${identite.nom} — ${identite.raisonSociale}`, identite.rbq].filter(Boolean).join(" · "),
    numero: etat.numero, signataire: e.nom, quand, ip: e.ip, choix: e.choix,
    totalTtc: argent(e.totaux.total), rabais: e.rabaisHt > 0 ? argent(e.rabaisHt) : null,
    paiement: phraseVersements(e.versements, e.totaux.total, argent),
    empreinte: createHash("sha256").update(original.buffer).digest("hex"),
    signature: e.signature, couleur: paletteSoumission(identite.marque).rose,
  };
  const certificatSignature = await rendre(<CertificatSignature c={c} />);

  const fusion = await PDFDocument.load(original.buffer, { ignoreEncryption: true });
  for (const partie of [contrat, certificatSignature]) {
    const doc = await PDFDocument.load(partie);
    for (const p of await fusion.copyPages(doc, doc.getPageIndices())) fusion.addPage(p);
  }
  fusion.setTitle(`Soumission ${etat.numero} — contrat et garantie signés`);
  const pdf = Buffer.from(await fusion.save());
  const pdfCle = await nouvelleCle(`contrat-${randomUUID()}.pdf`);
  await stockage().put(pdfCle, pdf, "application/pdf");
  return {
    etat, pdfCle, pdfTaille: pdf.length, pdfSha256: createHash("sha256").update(pdf).digest("hex"),
    html: documentHtmlFige(etat.blocs, `Contrat d'entreprise — ${etat.numero}`), nomFichier: `${etat.numero}-contrat-signe.pdf`,
  };
}

/** Écritures du gel — à appeler DANS la transaction de signature, après la mise à jour du devis. */
export async function ecrireGel(tx: Prisma.TransactionClient, g: Gel, s: { quoteId: string; signedAt: Date; nom: string; ip: string | null; clientId: string | null; leadId: string | null; projectId: string | null }): Promise<void> {
  const organizationId = await getOrgId();
  const doc = await tx.document.create({
    data: { organizationId, nom: g.nomFichier, cheminFichier: g.pdfCle, type: "application/pdf", taille: g.pdfTaille, categorie: "CONTRAT", clientId: s.clientId, leadId: s.leadId, projectId: s.projectId },
  });
  await tx.contratSigne.create({
    data: {
      organizationId, quoteId: s.quoteId, modeleId: g.etat.modele.id, modeleVersion: g.etat.modele.version,
      clausesRetenues: g.etat.clausesRetenues, donneesSnapshot: g.etat.donnees as unknown as Prisma.InputJsonValue,
      garantiesSnapshot: g.etat.garanties.map(({ id: _id, ...l }) => l) as unknown as Prisma.InputJsonValue,
      htmlRendu: g.html, pdfSha256: g.pdfSha256, signedName: s.nom, signedAt: s.signedAt, signedIp: s.ip, documentId: doc.id,
    },
  });
}

/** Efface le PDF d'un gel dont la transaction n'a pas abouti (au mieux). */
export async function annulerGel(g: Gel): Promise<void> {
  await stockage().delete(g.pdfCle).catch((err: unknown) => journal.error(`[contrat] PDF de gel non effacé : ${g.pdfCle}`, err));
}
