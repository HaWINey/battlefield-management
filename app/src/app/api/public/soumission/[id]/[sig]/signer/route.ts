import sharp from "sharp";
import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { verifyQuoteToken } from "@/lib/public-link";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { journal, ignorerErreur } from "@/lib/journal";
import { versementsDe } from "@/lib/soumission-versements";
import { nouvelleCle, stockage } from "@/lib/storage";
import { modeSignature } from "@/lib/soumission-choix";
import { ID_RABAIS_ENSEMBLE, argentFr } from "@/lib/soumissions/contenu-pdf";
import { GRACE_RABAIS_MS, offreRabais } from "@/lib/soumission-rabais";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { chargerEtatSignable, codeNonSignable, messageNonSignable } from "@/lib/soumissions/signable";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { annulerGel, ecrireGel, preparerGel, type Gel } from "@/lib/contrat/gel";
import { auditSansCompte } from "@/lib/contrat/audit";
import { optionsAcceptees, prixASigner } from "@/lib/soumissions/acceptation-regles";
import { apresAcceptation } from "@/lib/soumissions/acceptation";

export const dynamic = "force-dynamic";

/**
 * Signature électronique publique d'une soumission (lien signé HMAC).
 * Accepte la soumission : Quote → ACCEPTE + signature archivée, lead → GAGNE,
 * relances annulées, notification à l'équipe.
 */
async function _POST(
  request: Request,
  { params }: { params: { id: string; sig: string } },
) {
  if (!verifyQuoteToken(params.id, params.sig)) {
    return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  }

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    include: {
      lead: { select: { id: true, title: true, contacts: { select: { nom: true, email: true }, orderBy: { ordre: "asc" }, take: 1 } } },
      client: { select: { name: true, email: true } },
      lignes: true,
    },
  });
  if (!quote) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  if (quote.signedAt) {
    return NextResponse.json({ error: "Cette soumission est déjà signée.", dejaSignee: true }, { status: 409 });
  }
  // Lot 1 (L1-04) : même règle que la page publique (lib/soumissions/signable.ts). Brouillon, refusée, annulée, expirée
  // (fin de journée, heure de Québec), contrat pas validé (soumission d'après le plan 22) ou à revalider : rien ne se signe.
  // Une erreur de chargement du contrat refuse la signature (jamais de signature sans contrat par accident).
  let verif: Awaited<ReturnType<typeof chargerEtatSignable>>;
  try {
    verif = await chargerEtatSignable(quote);
  } catch (e) {
    journal.error(`[signature] ${quote.numero} : contrat illisible, signature refusée`, e);
    return NextResponse.json({ error: "Un problème technique empêche la signature pour le moment. Réessayez dans un instant ou appelez-nous." }, { status: 503 });
  }
  if (!verif.etat.ok) {
    const raison = verif.etat.raison;
    if (raison === "CONTRAT_A_REVALIDER") {
      await texterAdmin(`⚠️ ${quote.numero} : le client a voulu signer, mais la soumission a changé depuis la validation du contrat. Revalide le contrat : ${lienCrm(`/devis/${quote.id}?onglet=contrat`)}`, { cle: `contrat-a-revalider:${quote.id}` }).catch(ignorerErreur("signature-soumission:contrat"));
    } else if (raison === "BROUILLON" || raison === "CONTRAT_A_FAIRE") {
      journal.warn(`[signature] ${quote.numero} : signature refusée (${raison})`);
    }
    return NextResponse.json({ error: messageNonSignable(raison), ...(raison === "SIGNEE" ? { dejaSignee: true } : {}) }, { status: codeNonSignable(raison) });
  }

  let body: { nom?: string; signature?: string; optionIds?: string[]; totalAttendu?: number; accepteContrat?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }

  // ── Choix d'options (plan 24) ──────────────────────────────────────────────
  // Règles dans lib/soumissions/montants.ts (rôles des lignes : BASE incluse, CHOIX une par groupe, AJOUT au choix avec
  // « requiert » ; forfait = un choix exact parmi ceux offerts). Montants TOUJOURS recalculés ici, jamais ceux du navigateur.
  const mode = modeSignature(quote.lignes.map((l) => ({ id: l.id, description: l.description, montant: Number(l.montant) })));
  const opt = optionsAcceptees(quote.lignes, quote.aiDraft, body.optionIds);
  if (!opt.ok) return NextResponse.json({ error: opt.erreur }, { status: 400 });
  const optionsRetenues = opt.optionsRetenues;
  let totauxChoisis = opt.totauxChoisis;

  // ── Rabais de signature rapide ─────────────────────────────────────────────
  // Signée avant la fin du décompte (heure du SERVEUR, 2 min de tolérance) : le rabais est déduit du prix avant taxes
  // du choix (ou du devis entier), taxes recalculées une fois. Après le délai : prix régulier, rien ne change.
  // L2A-28 : pendant la tolérance, le décompte du navigateur est déjà fini et le client voit le prix régulier : les deux
  // montants sont acceptés et il signe celui qu'il a sous les yeux (lib/soumissions/acceptation-regles.ts).
  let rabaisHt = 0;
  const offre = offreRabais(quote, new Date(), GRACE_RABAIS_MS);
  const regulier = totauxChoisis ?? { sousTotal: Number(quote.sousTotal), tps: Number(quote.tps), tvq: Number(quote.tvq), total: Number(quote.total) };
  const prix = prixASigner(regulier, offre, body.totalAttendu);
  // Le client signe le montant qu'il a sous les yeux : un autre total (rabais terminé pendant qu'il remplissait le
  // formulaire, devis changé) → rien n'est signé et la page lui montre le bon montant.
  if (!prix.ok) {
    const termine = prix.rabaisTermine;
    return NextResponse.json(
      { error: termine ? `Trop tard : le rabais de signature rapide est terminé. Le total est de ${prix.totalServeur.toFixed(2).replace(".", ",")} $ taxes incluses. Vérifiez le montant, puis signez de nouveau.` : "Le montant a changé : rechargez la page, puis signez de nouveau.", rabaisTermine: termine },
      { status: 409 },
    );
  }
  if (prix.rabaisHt > 0) {
    rabaisHt = prix.rabaisHt;
    totauxChoisis = prix.totaux;
  }

  // ── Contrat d'entreprise et garantie (plan 22) ─────────────────────────────────────────────────────────────────
  // Soumission envoyée avec un contrat validé : UNE signature couvre la soumission, le contrat et la garantie, et la
  // case d'acceptation est obligatoire (contrat « à revalider » : déjà refusé plus haut, l'équipe est avisée).
  // Soumission d'avant le plan 22 sans contrat validé, ou organisation sans contrat : signature comme avant.
  const contrat = verif.contrat;
  if (contrat && body.accepteContrat !== true) {
    return NextResponse.json({ error: "Cochez la case « J'ai lu et j'accepte la soumission, le contrat d'entreprise et les conditions de garantie » avant de signer." }, { status: 400 });
  }

  const nom = (body.nom ?? "").trim().slice(0, 120);
  const dataUrl = body.signature ?? "";
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!nom) return NextResponse.json({ error: "Nom requis" }, { status: 400 });
  if (!m) return NextResponse.json({ error: "Signature manquante" }, { status: 400 });
  const png = Buffer.from(m[1], "base64");
  if (png.length < 500 || png.length > 2_000_000) {
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });
  }
  // Image entièrement transparente = aucune signature (zone effacée sur téléphone, constat SOU-2026-0041).
  try {
    const { channels } = await sharp(png).stats();
    if (channels.length === 4 && channels[3].max === 0) {
      return NextResponse.json({ error: "Signature vide : tracez votre signature dans la zone prévue, puis réessayez." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });
  }

  // Archiver l'image de signature
  const stored = await nouvelleCle(`signature-${randomUUID()}.png`);
  await stockage().put(stored, png, "image/png");

  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null;

  const signedAt = new Date();
  const totauxSignes = totauxChoisis ?? { sousTotal: Number(quote.sousTotal), tps: Number(quote.tps), tvq: Number(quote.tvq), total: Number(quote.total) };

  // Gel du contrat (plan 22) : le PDF combiné est fabriqué AVANT la transaction, avec les montants réellement signés.
  let gel: Gel | null = null;
  if (contrat) {
    try {
      const brouillon = (quote.aiDraft as { draft?: { acomptePct?: number; versements?: number[] | null } } | null)?.draft;
      const choixExclusif = mode.mode === "exclusif" && optionsRetenues ? mode.choix.find((c) => c.ids.length === optionsRetenues!.length && optionsRetenues!.every((o) => c.ids.includes(o.id))) : null;
      gel = await preparerGel({
        quoteId: quote.id, signedAt, nom, ip, signature: png, totaux: totauxSignes, rabaisHt,
        choix: choixExclusif ? [choixExclusif.libelle] : (optionsRetenues ?? []).map((o) => (o.id === ID_RABAIS_ENSEMBLE ? `${o.description} : −${argentFr(-o.montant)}` : o.description)),
        versements: versementsDe({ acomptePct: Number(brouillon?.acomptePct ?? 20), versements: brouillon?.versements ?? null }),
      });
    } catch (e) {
      journal.error(`[signature] ${quote.numero} : contrat non figé, signature refusée`, e);
      return NextResponse.json({ error: "Un problème technique empêche la signature pour le moment. Réessayez dans un instant ou appelez-nous." }, { status: 503 });
    }
  }

  // Lot 1 (L1-03) : signature SANS contrat figé → le PDF de la soumission tel que le client l'a lu est copié et son empreinte
  // gardée ; la copie signée est fabriquée depuis ce fichier, jamais depuis un PDF remplacé plus tard. Échec : signature
  // comme avant (copie signée = PDF courant), journalisé.
  let pdfFige: { cle: string; sha256: string } | null = null;
  if (!gel) {
    try {
      const pdf = await getQuotePdfBuffer(quote.id);
      if (pdf) {
        const cle = await nouvelleCle(`soumission-signee-${randomUUID()}.pdf`);
        await stockage().put(cle, pdf.buffer, "application/pdf");
        pdfFige = { cle, sha256: createHash("sha256").update(pdf.buffer).digest("hex") };
      }
    } catch (e) {
      journal.error(`[signature] ${quote.numero} : PDF de la soumission non figé (copie signée = PDF courant)`, e);
    }
  }
  const effacerPdfFige = async () => {
    if (pdfFige) await stockage().delete(pdfFige.cle).catch(ignorerErreur("signature-soumission:pdf-fige"));
  };

  // UNE transaction : le devis passe à « signé » seulement s'il ne l'est pas déjà (deux envois simultanés : un seul
  // signe), et le contrat figé + son document sont écrits avec lui. Tout, ou rien.
  const gelFinal = gel;
  const signe = await (await prismaOrg()).db.$transaction(async (tx) => {
    const maj = await tx.quote.updateMany({
      where: { id: quote.id, signedAt: null },
      data: {
        status: "ACCEPTE",
        signedAt,
        signedName: nom,
        signaturePath: stored,
        signedIp: ip,
        ...(optionsRetenues ? { signedOptions: optionsRetenues } : {}),
        ...(rabaisHt > 0 ? { rabaisSigneHt: rabaisHt } : {}),
        ...(pdfFige ? { pdfSigneChemin: pdfFige.cle, pdfSigneSha256: pdfFige.sha256 } : {}),
        // Le devis vaut désormais ce que le client a RETENU.
        ...(totauxChoisis ? { sousTotal: totauxChoisis.sousTotal, tps: totauxChoisis.tps, tvq: totauxChoisis.tvq, total: totauxChoisis.total } : {}),
      },
    });
    if (maj.count !== 1) return false;
    if (gelFinal) await ecrireGel(tx, gelFinal, { quoteId: quote.id, signedAt, nom, ip, clientId: quote.clientId, leadId: quote.leadId, projectId: quote.projectId });
    return true;
  }, { timeout: 20_000 }).catch(async (e) => {
    if (gelFinal) await annulerGel(gelFinal);
    await effacerPdfFige();
    throw e;
  });
  if (!signe) {
    if (gel) await annulerGel(gel);
    await effacerPdfFige();
    return NextResponse.json({ error: "Cette soumission est déjà signée.", dejaSignee: true }, { status: 409 });
  }
  // Lot 1 (L1-04, rapport 02 B5) : la signature est ENREGISTRÉE. Plus rien d'ici ne doit renvoyer une erreur au client :
  // chaque étape d'après est « au mieux » (journalisée), et la réponse 200 part quoi qu'il arrive.
  await auditSansCompte("QUOTE", quote.id, `${nom} (signature en ligne)`,
    gel ? `Soumission, contrat d'entreprise (modèle v${gel.etat.modele.version}, ${gel.etat.clausesRetenues.length} clauses) et garantie signés en ligne par ${nom}` : `Soumission signée en ligne par ${nom}${pdfFige ? ` (PDF figé, SHA-256 ${pdfFige.sha256.slice(0, 16)}…)` : ""}`).catch(ignorerErreur("signature-soumission:audit"));

  // L2A-26 : mêmes effets que « Signée sur papier » (lib/soumissions/acceptation.ts) : lead Gagné, relances, Meta,
  // commission, tâche ; puis, après la réponse au client, texto à l'équipe, projet et plan, courriel de confirmation.
  try {
    await apresAcceptation({
      quoteId: quote.id,
      numero: quote.numero,
      mode: "en_ligne",
      nom,
      leadId: quote.leadId,
      leadTitre: quote.lead?.title ?? null,
      nbLignes: quote.lignes.length,
      optionsRetenues,
      totauxChoisis,
      totalSigne: totauxChoisis ? totauxChoisis.total : Number(quote.total),
      rabaisHt,
      courriel: quote.client?.email ?? quote.lead?.contacts[0]?.email ?? null,
      destNom: quote.client?.name ?? quote.lead?.contacts[0]?.nom ?? nom,
      envoyerCourriel: true,
    });
  } catch (e) {
    journal.error(`[signature] ${quote.numero} : effets après la signature`, e);
  }

  return NextResponse.json({ ok: true });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
