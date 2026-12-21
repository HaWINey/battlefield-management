/**
 * L4-10 — « Prêt à envoyer » : ce qui manque avant d'envoyer une soumission, en un coup d'œil (panneau de la fiche du devis,
 * lecture MCP devis.pretAEnvoyer). Les GARDES restent celles de l'envoi (lib/send-quote-core.ts) : contrat validé exigé
 * avant le premier envoi (`refusEnvoi`, appelé tel quel par le chargeur), lien de signature toujours inclus, aucun prix
 * dans le courriel ni le texto. Ce module ne fait que les montrer AVANT le clic ; il n'en ajoute aucune.
 *
 * Partie PURE (testée) : `etatPretEnvoi(entree)`. Chargeur : `chargerPretEnvoi(quoteId)` (imports dynamiques, comme
 * lib/soumissions/signable.ts, pour que les tests n'ouvrent pas la base).
 */
import { phraseVersements } from "@/lib/soumission-versements";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import type { EtatContrat } from "@/lib/contrat/service";

export type EtatEtape = "ok" | "a_faire" | "bloquant";
export type CleEtape = "document" | "contrat" | "garantie" | "paiement" | "destinataires" | "lien";

export interface EtapePret {
  cle: CleEtape;
  titre: string;
  etat: EtatEtape;
  /** Une phrase : ce qui est fait, ou ce qui manque. */
  phrase: string;
}

export interface EntreePretEnvoi {
  numero: string;
  statut: string;
  signee: boolean;
  annule: boolean;
  /** PDF généré (ou téléversé) et à jour des lignes du devis (lib/soumissions/pdf-perime.ts). */
  pdf: { present: boolean; perime: boolean };
  /** Réponse de `refusEnvoi` (lib/contrat/service.ts) : null = le contrat ne bloque pas l'envoi. */
  refusContrat: string | null;
  /** Contrat chargé ; null = entreprise sans contrat ; "erreur" = chargement impossible. */
  contrat: { statut: "A_FAIRE" | "VALIDE" | "A_REVALIDER"; manquants: string[]; garanties: { libelle: string; dureeMois: number; confirmee: boolean }[] } | null | "erreur";
  /** Modalités de paiement en % (pourcentagesDe) ; null = non précisées. */
  paiement: number[] | null;
  destinataires: { nom: string; email: string | null; phone: string | null };
  /** Textos configurés pour l'entreprise (Twilio). */
  textosActifs: boolean;
  /** Le numéro du client est désabonné des textos (STOP) : la garde d'envoi refuserait le texto. */
  texteDesabonne: boolean;
  /** Lien de signature (publicSignUrl) : toujours inclus dans le courriel et le texto. */
  lien: string;
  /** Date de validité passée (fin de journée, heure de Québec) : le client ne pourrait plus signer. */
  validiteDepassee: boolean;
}

export interface EtatPretEnvoi {
  etapes: EtapePret[];
  /** Raisons qui empêchent l'envoi (bouton grisé, raison écrite dessous). */
  bloquants: string[];
  pret: boolean;
  /** Canaux cochés d'office : courriel s'il y a une adresse ; texto s'il y a un numéro, des textos, et pas de STOP. */
  canaux: { courriel: boolean; texto: boolean };
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

export function etatPretEnvoi(e: EntreePretEnvoi): EtatPretEnvoi {
  const etapes: EtapePret[] = [];
  const bloquants: string[] = [];

  // 1. Document : le PDF que le client ouvre avec le lien.
  etapes.push(
    !e.pdf.present
      ? { cle: "document", titre: "Document", etat: "a_faire", phrase: "Aucun PDF généré : le client ne verra que la page de signature." }
      : e.pdf.perime
        ? { cle: "document", titre: "Document", etat: "a_faire", phrase: "Le PDF ne correspond plus aux lignes du devis : regénérez-le avant l'envoi." }
        : { cle: "document", titre: "Document", etat: "ok", phrase: "PDF à jour des lignes du devis." },
  );

  // 2. Contrat : même règle que l'envoi (refusEnvoi).
  if (e.contrat === "erreur") {
    const r = "Le contrat de cette soumission n'a pas pu être chargé : rechargez la page.";
    etapes.push({ cle: "contrat", titre: "Contrat", etat: "bloquant", phrase: r });
    bloquants.push(r);
  } else if (e.refusContrat) {
    etapes.push({ cle: "contrat", titre: "Contrat", etat: "bloquant", phrase: e.refusContrat });
    bloquants.push(e.contrat?.statut === "A_REVALIDER" ? "Contrat à revalider (la soumission a changé)." : "Contrat et garantie à valider.");
  } else if (!e.contrat) {
    etapes.push({ cle: "contrat", titre: "Contrat", etat: "ok", phrase: "Pas de contrat d'entreprise pour cette soumission." });
  } else if (e.contrat.statut === "VALIDE") {
    etapes.push({ cle: "contrat", titre: "Contrat", etat: "ok", phrase: "Contrat validé pour cette version de la soumission." });
  } else {
    // Renvoi d'une soumission déjà sortie avant le contrat (refusEnvoi ne bloque pas) : signalé, pas bloquant.
    etapes.push({ cle: "contrat", titre: "Contrat", etat: "a_faire", phrase: "Contrat pas encore validé (renvoi permis : la soumission est déjà chez le client)." });
  }

  // 3. Garantie : lignes du contrat (source de vérité), confirmées à la validation.
  if (e.contrat && e.contrat !== "erreur") {
    const g = e.contrat.garanties;
    const aConfirmer = g.filter((l) => !l.confirmee).length;
    etapes.push(
      g.length === 0
        ? { cle: "garantie", titre: "Garantie", etat: "a_faire", phrase: "Aucune ligne de garantie au contrat." }
        : aConfirmer > 0 && e.contrat.statut !== "VALIDE"
          ? { cle: "garantie", titre: "Garantie", etat: "a_faire", phrase: `${pluriel(aConfirmer, "garantie")} à confirmer (avec la validation du contrat).` }
          : { cle: "garantie", titre: "Garantie", etat: "ok", phrase: g.map((l) => `${l.libelle} : ${l.dureeMois} mois`).join(" · ") },
    );
  }

  // 4. Modalités de paiement (imprimées au PDF et au contrat).
  etapes.push(
    e.paiement
      ? { cle: "paiement", titre: "Modalités de paiement", etat: "ok", phrase: `${e.paiement.join(" / ")} : ${phraseVersements(e.paiement)}.` }
      : { cle: "paiement", titre: "Modalités de paiement", etat: "a_faire", phrase: "Modalités non précisées (devis manuel) : le document ne les indique pas." },
  );

  // 5. Destinataires : les mêmes que l'envoi réel (destinatairesEnvoi).
  const { email, phone } = e.destinataires;
  const texto = e.textosActifs && !!phone && !e.texteDesabonne;
  const canaux = { courriel: !!email, texto };
  const morceaux: string[] = [];
  morceaux.push(email ? `courriel à ${email}` : "aucun courriel au dossier");
  if (!e.textosActifs) morceaux.push("textos non configurés");
  else if (!phone) morceaux.push("aucun téléphone au dossier");
  else if (e.texteDesabonne) morceaux.push("numéro désabonné des textos (STOP) : texto décoché");
  else morceaux.push(`texto au ${telephoneAffiche(phone)}`);
  if (!canaux.courriel && !canaux.texto) {
    const r = "Aucun courriel ni téléphone joignable : ajoutez une coordonnée au dossier du client.";
    etapes.push({ cle: "destinataires", titre: "Destinataires", etat: "bloquant", phrase: `${r} (${morceaux.join(" ; ")})` });
    bloquants.push(r);
  } else {
    const manque = !email || (e.textosActifs && !texto);
    etapes.push({ cle: "destinataires", titre: "Destinataires", etat: manque ? "a_faire" : "ok", phrase: `${e.destinataires.nom} : ${morceaux.join(" ; ")}.` });
  }

  // 6. Lien de signature : toujours inclus ; le client doit pouvoir signer.
  etapes.push(
    e.validiteDepassee
      ? { cle: "lien", titre: "Lien de signature", etat: "a_faire", phrase: "La date de validité est passée : le client ne pourra pas signer. Changez la validité (Modifier) puis regénérez." }
      : { cle: "lien", titre: "Lien de signature", etat: "ok", phrase: "Inclus dans le courriel et le texto (aucun prix dans le message)." },
  );

  // Soumission qui ne s'envoie plus (signée, annulée, refusée, expirée) : dit en premier.
  if (e.signee) bloquants.unshift(`${e.numero} est déjà signée.`);
  else if (e.annule) bloquants.unshift("Brouillon annulé : il ne s'envoie plus.");
  else if (e.statut !== "BROUILLON" && e.statut !== "ENVOYE") bloquants.unshift(`Statut ${e.statut} : remettez-la en brouillon pour l'envoyer.`);

  return { etapes, bloquants, pret: bloquants.length === 0, canaux };
}

// ── Chargeur (fiche du devis, lecture MCP) ─────────────────────────────────────────────────────────────────────────

export interface PretEnvoiCharge {
  quoteId: string;
  numero: string;
  statut: string;
  entree: EntreePretEnvoi;
  etat: EtatPretEnvoi;
  premierEnvoiLe: Date | null;
}

/**
 * Lit la soumission et calcule son état « prêt à envoyer ». `contrat` déjà chargé par l'appelant (fiche du devis) :
 * évite une 2e lecture ; absent = lu ici. Les destinataires, le refus de contrat et le lien viennent des MÊMES
 * fonctions que l'envoi réel.
 */
export async function chargerPretEnvoi(quoteId: string, opts: { contrat?: EtatContrat | null | "erreur" } = {}): Promise<PretEnvoiCharge | null> {
  const [{ prismaOrg }, { getOrgId }, { integrationDe }, { destinatairesEnvoi }, { refusEnvoi, chargerContrat }, { pdfPerime }, { pourcentagesDe }, { publicSignUrl }, { estDesabonne }, { finDeValidite }] = await Promise.all([
    import("@/lib/organisation/db"),
    import("@/lib/organisation/contexte"),
    import("@/lib/organisation/integrations"),
    import("@/lib/soumission-envoi-apercu"),
    import("@/lib/contrat/service"),
    import("./pdf-perime"),
    import("@/lib/projects/versements"),
    import("@/lib/public-link"),
    import("@/lib/envoi/desabonnements"),
    import("./signable"),
  ]);
  const { db } = await prismaOrg();
  const q = await db.quote.findFirst({
    where: { OR: [{ id: quoteId }, { numero: quoteId }] },
    include: { client: true, lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } }, lignes: { orderBy: { ordre: "asc" } } },
  });
  if (!q) return null;

  let contrat: EtatContrat | null | "erreur";
  if (opts.contrat !== undefined) contrat = opts.contrat;
  else {
    try {
      contrat = await chargerContrat(q.id);
    } catch {
      contrat = "erreur";
    }
  }
  let refusContrat: string | null = null;
  if (contrat !== "erreur") {
    try {
      refusContrat = await refusEnvoi(q.id, q.status);
    } catch {
      contrat = "erreur";
    }
  }
  const d = destinatairesEnvoi(q);
  const textosActifs = !!(await integrationDe(await getOrgId(), "twilio"));
  const texteDesabonne = textosActifs && !!d.phone ? await estDesabonne("SMS", d.phone).catch(() => false) : false;

  const entree: EntreePretEnvoi = {
    numero: q.numero,
    statut: q.status,
    signee: !!q.signedAt,
    annule: !!q.brouillonAnnuleLe,
    pdf: { present: !!q.pdfCustomPath, perime: pdfPerime(q) },
    refusContrat,
    contrat:
      contrat === "erreur" || contrat === null
        ? contrat
        : { statut: contrat.statut, manquants: contrat.manquants, garanties: contrat.garanties.map((g) => ({ libelle: g.libelle, dureeMois: g.dureeMois, confirmee: g.confirmee })) },
    paiement: pourcentagesDe(q.aiDraft),
    destinataires: { nom: d.destNom, email: d.email, phone: d.phone },
    textosActifs,
    texteDesabonne,
    lien: publicSignUrl(q.id),
    validiteDepassee: !!q.dateValidite && finDeValidite(q.dateValidite).getTime() <= Date.now(),
  };
  return { quoteId: q.id, numero: q.numero, statut: q.status, entree, etat: etatPretEnvoi(entree), premierEnvoiLe: q.premierEnvoiLe };
}
