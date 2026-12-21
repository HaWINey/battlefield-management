import { refusRegeneration } from "@/lib/estimate/generer-soumission";
import { etapesPersoValides } from "@/lib/estimate/etapes-client";
import { garantieChoisie, garantieDuBrouillon } from "@/lib/soumission-garantie";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import Link from "next/link";
import { planchesDuDossierEstimation, calculerApplication } from "@/lib/materiaux/estimation";
import { libelleTypePiece } from "@/lib/fiches/types";
import { libelleAvis } from "@/lib/materiaux/elements";
import { rendusDuDossier } from "@/lib/rendus/lister";
import { versementsDe } from "@/lib/soumission-versements";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { requireRole } from "@/lib/session";
import type { AjustementLigne, AjustementOption, Parametre, ResultatEstimation } from "@/lib/estimate/types";
import type { DonneesEditeur } from "./editeur";
import type { MemoGammes } from "@/lib/estimate/gammes";
import { EstimationAvecChat } from "./chat-estimation";
import { travauxSansRecette } from "../actions";
import { lireRefReleve, quantitesDepuisReleve } from "@/lib/estimate/releve";
import { calculerForme } from "@/lib/fiches/forme";
import { rapportVerifications } from "@/lib/fiches/verifications/rapport";
import { chargerFiche } from "@/lib/fiches/donnees";
import { lireRefImage } from "@/lib/estimate/mesure-image";
import { reperesEditeur } from "@/lib/historique/estimateur-donnees";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { lireTauxReels } from "@/lib/estimate/taux-reels-serveur";
import { projetsProposablesPour } from "@/lib/soumissions/ajout-projet";
import { clientDuDossier } from "@/lib/soumissions/ajout-projet-regles";

export const dynamic = "force-dynamic";

/** Écran d'estimation (T12.7) : options et lignes · résultat en direct · facteurs globaux. */
export default async function EstimationPage({ params, searchParams }: { params: { id: string }; searchParams?: { chat?: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id: params.id }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  if (!e) notFound();
  const [assemblages, materiaux, facteurs, politique, leads, quote, lead] = await Promise.all([
    db.assembly.findMany({ where: { actif: true, typeSoumission: e.typeSoumission }, orderBy: [{ nom: "asc" }, { version: "desc" }] }),
    db.material.findMany({ where: { actif: true }, select: { code: true, nom: true, categorie: true, unite: true }, orderBy: { nom: "asc" } }),
    db.estimateFactor.findMany({ orderBy: { nom: "asc" } }),
    db.pricingPolicy.findFirst({ where: { typeSoumission: e.typeSoumission, actif: true }, orderBy: { valideDu: "desc" } }),
    (await prismaOrg()).db.lead.findMany({ where: { OR: [{ archivedAt: null }, ...(e.leadId ? [{ id: e.leadId }] : [])] }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true, description: true } }),
    e.quoteId ? (await prismaOrg()).db.quote.findUnique({ where: { id: e.quoteId }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, dateValidite: true, aiDraft: true, _count: { select: { vues: true } } } }) : Promise.resolve(null),
    // T12.8 — relevés de pièces du lead (ou de son client).
    e.leadId ? db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true, lat: true, lng: true, address: true, city: true } }) : Promise.resolve(null),
  ]);
  const ou = [...(e.leadId ? [{ leadId: e.leadId }] : []), ...(lead?.clientId ? [{ clientId: lead.clientId }] : []), ...(e.clientId ? [{ clientId: e.clientId }] : []), ...(e.ficheIds.length ? [{ id: { in: e.ficheIds } }] : [])];
  // Deuxième vague, toutes ensemble (avant : huit attentes l'une après l'autre).
  //  - planches de matériaux du dossier (étape ②) et aperçu de leur application aux lignes (rien n'est écrit ici) ;
  //  - 3 gammes : derniers matériaux choisis par recette et paramètre (proposés à la prochaine création) ;
  //  - import de l'historique (H4) : repères « vos soumissions : 42–55 $/pi² » par assemblage, lecture seule.
  const [rendusDossier, planchesDossier, application, reponsesPrix, clientEstimation, releves, reglagesGammes, reperes] = await Promise.all([
    rendusDuDossier({ leadId: e.leadId, clientId: e.clientId ?? lead?.clientId ?? null }),
    planchesDuDossierEstimation(e.id),
    calculerApplication(e.id),
    db.reponsePrixProjet.findMany({ where: { demande: { estimateId: e.id } }, select: { statut: true, utiliseAt: true, demandeId: true } }),
    e.clientId ? db.client.findUnique({ where: { id: e.clientId }, select: { id: true, name: true } }) : Promise.resolve(null),
    ou.length ? db.fichePiece.findMany({ where: { OR: ou }, select: { id: true, nom: true, type: true }, orderBy: { updatedAt: "desc" } }) : Promise.resolve([]),
    reglagesOrg().then((r) => r.parPrefixe("gammes:")),
    getOrgId().then((o) => reperesEditeur(o, [...new Set(assemblages.map((a) => a.code))])).catch((err) => { journal.warn("[historique] repères de l'éditeur", err); return {}; }),
  ]);
  const prixSousTraitants = {
    demandes: new Set(reponsesPrix.map((r) => r.demandeId)).size,
    recus: reponsesPrix.filter((r) => r.statut === "REPONDUE" && !r.utiliseAt).length,
    enAttente: reponsesPrix.filter((r) => r.statut === "ENVOYEE").length,
  };
  // Quantité PROPOSÉE « armoires existantes à démolir » de chaque relevé (lecture seule ; jamais ajoutée seule).
  const demolitions = new Map(await Promise.all(releves.slice(0, 20).map(async (r) => {
    const f = await chargerFiche(r.id).catch(() => null);
    const q = f ? quantitesDepuisReleve(f.saisie).quantites.armoiresADemolir : undefined;
    // Confiance du relevé et lignes proposées par ses vérifications : lecture seule, jamais sur un document du client.
    let confiance: number | null = null;
    let proposees: { libelle: string; quantite: number; unite: string; raison: string }[] = [];
    if (f) {
      try {
        confiance = f.saisie.murs.length >= 3 ? calculerForme(f.saisie)?.moteur.confiance ?? null : null;
        proposees = rapportVerifications(f.saisie).lignes.slice(0, 12).map((x) => ({ libelle: x.libelle, quantite: x.quantite, unite: x.unite, raison: x.raison }));
      } catch (err) { journal.warn("[estimation] vérifications du relevé", err); }
    }
    return [r.id, { demolition: q ? { valeur: q.valeur, estimee: q.etat === "ESTIMEE", detail: q.detail ?? "" } : null, confiance, proposees }] as const;
  })));
  const memoGammes: MemoGammes = {};
  for (const r of reglagesGammes) { try { memoGammes[r.key] = JSON.parse(r.value); } catch { /* valeur illisible : ignorée */ } }
  const vus = new Set<string>();
  const donnees: DonneesEditeur = {
    id: e.id, titre: e.titre, typeSoumission: e.typeSoumission, statut: e.statut, version: e.version,
    leadId: e.leadId, leads: leads.map((l) => ({ id: l.id, titre: l.title })),
    client: clientEstimation ? { id: clientEstimation.id, nom: clientEstimation.name } : null,
    rendus: rendusDossier.map((r) => ({ id: r.id, nom: r.nom })),
    renduIds: e.renduIds.filter((rid) => rendusDossier.some((r) => r.id === rid)),
    renduFinalId: e.renduFinalId && rendusDossier.some((r) => r.id === e.renduFinalId) ? e.renduFinalId : null,
    planches: planchesDossier.map((p) => ({ id: p.id, nom: p.nom, piece: libelleTypePiece(p.piece), style: p.style, avis: libelleAvis(p.avisStatut) })),
    plancheIds: e.plancheIds.filter((pid) => planchesDossier.some((p) => p.id === pid)),
    planchesApplication: { aMettreAJour: application.maj.length, appliques: application.appliques, aRelier: application.aRelier },
    prixSousTraitants,
    nouveauRendu: e.leadId ? `/leads/${e.leadId}/rendu?retour=${encodeURIComponent(`/estimations/${e.id}`)}` : e.clientId ? `/clients/${e.clientId}/rendu?retour=${encodeURIComponent(`/estimations/${e.id}`)}` : null,
    demandeLead: leads.find((l) => l.id === e.leadId)?.description ?? "", questionsClient: e.questionsClient, hypotheses: e.hypotheses, sansRecette: await travauxSansRecette(e.id), quote: quote ? { id: quote.id, numero: quote.numero, statut: quote.status, refusRegeneration: refusRegeneration({ ...quote, vues: quote._count.vues }) } : null,
    facteurs: (e.facteurs as Record<string, string>) ?? {}, contingencePct: e.contingencePct === null ? null : Number(e.contingencePct),
    distanceKm: e.distanceKm === null ? null : Number(e.distanceKm), tempsTrajetMin: e.tempsTrajetMin,
    options: e.options.map((o) => ({ id: o.id, numero: o.numero, titre: o.titre, inclusDansForfait: o.inclusDansForfait, ajustements: (o.ajustements as unknown as AjustementOption[] | null) ?? [], gamme: o.gamme, groupeGamme: o.groupeGamme, etapesClientPerso: etapesPersoValides(o.etapesClientPerso), lignes: o.lignes.map((l) => ({ id: l.id, assemblyCode: l.assemblyCode, mesures: l.mesures as Record<string, number | string | boolean>, ia: l.sourceMesure === "IA", justification: l.sourceMesure === "IA" ? l.sourceRef : null, releve: lireRefReleve(l.sourceMesure, l.sourceRef), mesureImage: lireRefImage(l.sourceMesure, l.sourceRef)?.source ?? null, ajustements: (l.ajustements as unknown as AjustementLigne[] | null) ?? [] })) })),
    assemblages: assemblages.filter((a) => (vus.has(a.code) ? false : (vus.add(a.code), true))).map((a) => ({ code: a.code, nom: a.nom, unite: a.uniteMesure, parametres: a.parametres as unknown as Parametre[] })),
    lieu: { centre: lead?.lat != null && lead?.lng != null ? { lat: lead.lat, lng: lead.lng } : null, adresse: e.adresse ?? [lead?.address, lead?.city].filter(Boolean).join(", ") },
    releves: releves.map((r) => ({ id: r.id, nom: r.nom, type: r.type, demolition: demolitions.get(r.id)?.demolition ?? null, confiance: demolitions.get(r.id)?.confiance ?? null, proposees: demolitions.get(r.id)?.proposees ?? [] })),
    materiaux, facteursCatalogue: facteurs.map((f) => ({ code: f.code, nom: f.nom, choix: f.choix as { valeur: string; multiplicateur: number }[] })),
    politique: politique ? { contingenceDefautPct: Number(politique.contingenceDefautPct), markup: Number(politique.markupMainOeuvre), tauxHoraire: Number(politique.tauxHoraireCout), rayonInclusKm: Number(politique.rayonInclusKm) } : null,
    memoGammes, reperes,
    // L9-01 : taux réels des chantiers terminés (interne ; au mieux : une erreur ne bloque pas l'éditeur).
    tauxReels: await lireTauxReels().catch((err) => { journal.warn("[estimation] taux réels", err); return {}; }),
    // Choix proposés avant de générer : défauts = politique de prix (acompte) et habitude de l'entreprise (garantie).
    // Soumission déjà générée (brouillon) : les choix de la dernière génération.
    avantGeneration: await (async () => {
      const ancien = (quote?.aiDraft as { draft?: SoumissionDraft } | null)?.draft ?? null;
      const habitude = (await db.gabaritSoumissionOrganisation.findFirst({ where: { typeSoumission: e.typeSoumission }, select: { garantie2ans: true } }))?.garantie2ans ?? false;
      const reglages = await db.organizationSettings.findFirst({ select: { garantieMoisDefaut: true, garantieTexteDefaut: true } });
      const garantie = ancien
        ? garantieDuBrouillon(ancien) ?? { active: false, dureeMois: 24, texte: null }
        : garantieChoisie({ defautMois: reglages?.garantieMoisDefaut, defautTexte: reglages?.garantieTexteDefaut }) ?? { active: habitude, dureeMois: 24, texte: null };
      return {
        versements: ancien ? versementsDe(ancien) : versementsDe({ acomptePct: Number(politique?.acomptePct ?? 20) }),
        garantie2ans: garantie.active,
        garantie,
        dateValidite: quote?.dateValidite ? quote.dateValidite.toISOString().slice(0, 10) : null,
        recommandee: ancien?.recommandee ?? null,
      };
    })(),
    resultat: (e.resultat as unknown as ResultatEstimation | null) ?? null,
    // Passe 22 — « Ajout au projet / Nouveau projet » : projets ACTIFS du client du dossier (fiche de l'estimation,
    // sinon celle reliée au lead ; jamais devinée par le téléphone). Seulement avant la 1re génération.
    projetsProposables: quote ? [] : await projetsProposablesPour(clientDuDossier(e.clientId, lead?.clientId ?? null)).catch((err) => { journal.warn("[estimation] projets proposables", err); return []; }),
  };
  const titreLead = e.leadId ? leads.find((l) => l.id === e.leadId)?.title : undefined;
  const retour = e.leadId
    ? { href: `/leads/${e.leadId}?onglet=devis`, libelle: titreLead ?? "Lead" }
    : clientEstimation
      ? { href: `/clients/${clientEstimation.id}?onglet=devis`, libelle: clientEstimation.name }
      : { href: "/clients?tab=estimations", libelle: "Estimations" };
  return (
    <div className="space-y-4">
      {/* Retour au dossier d'où vient l'estimation (onglet Soumissions de la fiche), sinon à l'onglet Estimations de Clients. */}
      <Link href={retour.href} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-retour-estimation><ArrowLeft className="h-4 w-4" /> {retour.libelle}</Link>
      <EstimationAvecChat d={donnees} chatOuvert={searchParams?.chat === "1"} />
    </div>
  );
}
