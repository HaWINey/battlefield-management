/**
 * Copie SIGNÉE d'une soumission : le PDF officiel (tel que le client l'a lu) + une page « Certificat de signature
 * électronique » (signataire, date et heure de Québec, option retenue, montant, modalités de paiement, image de la
 * signature, empreinte SHA-256 du document signé). Produite à la demande depuis le PDF FIGÉ à la signature
 * (Quote.pdfSigneChemin, lot 1 L1-03) : un PDF téléversé ou régénéré plus tard ne change jamais la copie. Soumission
 * signée avant le lot 1 (aucun PDF figé) : le PDF courant, comme avant.
 *
 * Téléchargée depuis la page de signature (/api/public/soumission/[id]/[sig]/copie-signee) et jointe au courriel de
 * remerciement envoyé au client après la signature.
 */
import { ID_RABAIS_ENSEMBLE, argentFr } from "@/lib/soumissions/contenu-pdf";
import * as React from "react";
import { createHash } from "node:crypto";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { cleTeleversement, stockage } from "@/lib/storage";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { paletteSoumission } from "@/lib/marque/marque";
import { argent } from "@/lib/soumission-document";
import { phraseVersements, versementsDe } from "@/lib/soumission-versements";
import { modeSignature } from "@/lib/soumission-choix";

export interface DonneesCertificat {
  entreprise: string;
  mention: string;
  numero: string;
  signataire: string;
  /** « 21 novembre 2026 à 14 h 05 (heure de Québec) » */
  quand: string;
  ip: string | null;
  choix: string[];
  totalTtc: string;
  /** Rabais de signature rapide accordé (avant taxes), déjà formaté ; null = aucun. */
  rabais?: string | null;
  paiement: string;
  empreinte: string;
  signature: Buffer | null;
  couleur: string;
}

/** « 21 novembre 2026 à 14 h 05 (heure de Québec) » */
export function dateHeureQuebec(d: Date): string {
  const f = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year} à ${p.hour} h ${p.minute} (heure de Québec)`;
}

const styles = (c: string) =>
  StyleSheet.create({
    page: { fontFamily: "Helvetica", fontSize: 10, padding: 54, color: "#1f1c24", lineHeight: 1.45 },
    bande: { position: "absolute", top: 0, left: 0, right: 0, height: 10, backgroundColor: c },
    titre: { fontSize: 18, fontFamily: "Helvetica-Bold", color: c, marginBottom: 4 },
    sous: { fontSize: 9, color: "#5a5563", marginBottom: 18 },
    ligne: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#e3dee6", paddingVertical: 6 },
    etiquette: { width: 150, color: "#5a5563", fontSize: 9 },
    valeur: { flex: 1 },
    sigCadre: { marginTop: 18, borderWidth: 0.75, borderColor: "#e3dee6", borderRadius: 4, padding: 10, alignItems: "flex-start" },
    sig: { height: 80, objectFit: "contain" },
    petit: { fontSize: 8, color: "#5a5563", marginTop: 16, lineHeight: 1.4 },
  });

export function CertificatSignature({ c }: { c: DonneesCertificat }) {
  const s = styles(c.couleur);
  const ligne = (e: string, v: string) => (
    <View style={s.ligne}>
      <Text style={s.etiquette}>{e}</Text>
      <Text style={s.valeur}>{v}</Text>
    </View>
  );
  return (
    <Document title={`Certificat de signature — ${c.numero}`} author={c.entreprise} language="fr-CA">
      <Page size="LETTER" style={s.page}>
        <View style={s.bande} fixed />
        <Text style={s.titre}>Certificat de signature électronique</Text>
        <Text style={s.sous}>Soumission {c.numero} · {c.entreprise}</Text>
        {ligne("Signée par", c.signataire)}
        {ligne("Date et heure", c.quand)}
        {ligne("Choix retenu", c.choix.join("\n") || "Soumission complète")}
        {c.rabais ? ligne("Rabais de signature rapide", `${c.rabais} avant taxes, déjà déduit du montant accepté`) : null}
        {ligne("Montant accepté", `${c.totalTtc} taxes incluses`)}
        {ligne("Modalités de paiement", c.paiement)}
        {c.ip ? ligne("Adresse IP", c.ip) : null}
        {ligne("Empreinte du document", c.empreinte)}
        <View style={s.sigCadre}>
          <Text style={{ fontSize: 9, color: "#5a5563", marginBottom: 4 }}>Signature</Text>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF (react-pdf) */}
          {c.signature ? <Image src={c.signature} style={s.sig} /> : <Text>{c.signataire}</Text>}
        </View>
        <Text style={s.petit}>
          Le client a lu la soumission ci-jointe en ligne et l&apos;a acceptée en la signant électroniquement. La signature électronique a la
          même valeur qu&apos;une signature manuscrite. L&apos;empreinte SHA-256 ci-dessus identifie le document exact qui a été signé.{"\n"}
          {c.mention}
        </Text>
      </Page>
    </Document>
  );
}

/** PDF officiel + certificat. null si la soumission n'est pas signée (ou introuvable). */
export async function copieSignee(quoteId: string): Promise<{ buffer: Buffer; filename: string } | null> {
  const q = await (await prismaOrg()).db.quote.findUnique({
    where: { id: quoteId },
    select: {
      numero: true, signedAt: true, signedName: true, signedIp: true, signaturePath: true, signedOptions: true, total: true, aiDraft: true, rabaisSigneHt: true,
      pdfSigneChemin: true,
      lignes: { select: { id: true, description: true, montant: true }, orderBy: { ordre: "asc" } },
    },
  });
  if (!q?.signedAt) return null;
  // Plan 22 : soumission signée AVEC son contrat = le PDF combiné figé à la signature (jamais recalculé).
  const fige = await (await import("@/lib/contrat/certificat")).pdfContratSigne(quoteId).catch(() => null);
  if (fige) return fige;
  // Lot 1 (L1-03) : PDF figé à la signature (signature sans contrat) ; sinon (signée avant le lot 1) le PDF courant.
  const original = (await pdfFige(q.pdfSigneChemin)) ?? (await getQuotePdfBuffer(quoteId));
  if (!original) return null;

  const identite = await getIdentite();
  let signature: Buffer | null = null;
  if (q.signaturePath) signature = await stockage().get(cleTeleversement(q.signaturePath)).catch(() => null);

  const brouillon = (q.aiDraft as { draft?: { acomptePct?: number; versements?: number[] | null } } | null)?.draft;
  const versements = versementsDe({ acomptePct: Number(brouillon?.acomptePct ?? 20), versements: brouillon?.versements ?? null });
  const total = Number(q.total);
  const retenues = (q.signedOptions as { id?: string; description: string; montant: number }[] | null) ?? [];
  const mode = modeSignature(q.lignes.map((l) => ({ id: l.id, description: l.description, montant: Number(l.montant) })));
  const choixExclusif = mode.mode === "exclusif" ? mode.choix.find((c) => c.ids.length === retenues.length && retenues.every((o) => o.id && c.ids.includes(o.id))) : null;
  // Plan 25 : la ligne du rabais « si on fait tout » est imprimée avec son montant, comme dans le contrat signé.
  const choix = choixExclusif ? [choixExclusif.libelle] : retenues.map((o) => (o.id === ID_RABAIS_ENSEMBLE ? `${o.description} : −${argentFr(-o.montant)}` : o.description));

  const c: DonneesCertificat = {
    entreprise: identite.nom,
    mention: [`${identite.nom} — ${identite.raisonSociale}`, identite.rbq].filter(Boolean).join(" · "),
    numero: q.numero,
    signataire: q.signedName ?? "—",
    quand: dateHeureQuebec(q.signedAt),
    ip: q.signedIp,
    choix,
    totalTtc: argent(total),
    rabais: q.rabaisSigneHt != null && Number(q.rabaisSigneHt) > 0 ? argent(Number(q.rabaisSigneHt)) : null,
    paiement: phraseVersements(versements, total, argent),
    empreinte: createHash("sha256").update(original.buffer).digest("hex"),
    signature,
    couleur: paletteSoumission(identite.marque).rose,
  };
  const certificat = Buffer.from(await renderToBuffer(<CertificatSignature c={c} /> as unknown as Parameters<typeof renderToBuffer>[0]));

  const fusion = await PDFDocument.load(original.buffer, { ignoreEncryption: true });
  const page = await PDFDocument.load(certificat);
  for (const p of await fusion.copyPages(page, page.getPageIndices())) fusion.addPage(p);
  fusion.setTitle(`Soumission ${q.numero} — signée`);
  return { buffer: Buffer.from(await fusion.save()), filename: `${q.numero}-signee.pdf` };
}

/** PDF de la soumission figé à la signature (Quote.pdfSigneChemin). null = aucun, ou fichier illisible (repli sur le PDF courant). */
export async function pdfFige(chemin: string | null): Promise<{ buffer: Buffer } | null> {
  if (!chemin) return null;
  try {
    return { buffer: await stockage().get(cleTeleversement(chemin)) };
  } catch {
    return null;
  }
}
