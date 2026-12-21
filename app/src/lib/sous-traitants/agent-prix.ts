/**
 * IA des sous-traitants (L'admin, 2026-11-07) : répond aux réponses de la demande de prix, au nom de
 * l'admin, et RANGE tout dans la fiche (prix « À valider », gamme, description, pièces jointes).
 *
 * Flux : reponses-prix.ts enregistre la réponse (et ses pièces jointes) → planifierReponseSt() met un
 * job REPONSE_SOUS_TRAITANT (45 s de regroupement, reporté hors des heures de silence) →
 * traiterReponseSt() lit l'historique + les listes de prix (PDF, Excel, photos) et agit :
 *   REPONDRE        réponse simple (questions sur Exemple, la façon de travailler), demande ce qui manque;
 *   PRIX_RECUS      remercie, confirme ce qui est noté, demande au besoin ce qui manque;
 *   REFERENCEMENT   il veut aussi référer des clients → fiche Référencement + tâche (entente à envoyer);
 *   PROPOSER_RDV    il veut parler à l'admin : offre les 2 prochains moments libres (« appelle-moi » → texto à l'admin);
 *   CONFIRMER_RDV   moment vérifié en code (semaine 9 h–18 h, futur, pas déjà pris) puis réservé :
 *                   SousTraitant.appelPrevuAt → calendrier CRM (Planification) + flux iCal de l'admin (2026-11-08);
 *   PAS_INTERESSE   remercie et clôt (fiche Inactive);
 *   HUMAIN          question hors de ce que l'IA sait → RIEN n'est envoyé, tâche.
 * Mode « formulaire » : le formulaire Vos tarifs avait des fichiers → on extrait leurs prix SANS écrire.
 * SOUS_TRAITANT_IA=false → l'IA ne répond pas (tâche « à lire » pour l'admin), les prix sont quand même extraits.
 */
import { z } from "zod";
import type { Prisma, PrismaClient, ScheduledJob } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { prismaDuSousTraitant } from "./organisation";
import { appelOpenRouterChat, extractJson, type BlocContenu } from "@/lib/llm";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";
import { contientUnPrix } from "@/lib/marketing/publication";
import { sendEmail, filCourriel } from "@/lib/gmail";
import { dansHeuresSilence, finHeuresSilence } from "@/lib/heures-silence";
import { journal as journalApp } from "@/lib/journal";
import { nomExpediteur, presentationEntreprise, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { decalageQuebec, isoQuebec, libelleMoment, offreMoments, parleDuSignataire, prochainsMomentsLibres, raisonMomentRefuse } from "@/lib/partenaires/agent";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { identiteExpediteur } from "@/lib/actions/partenaire-followup";
import { courrielReponseSt } from "./gabarits-prix";
import { lienDesabonnementSt } from "./liens-prix";
import { articlesPour, articleParCle } from "./articles-prix";
import { lienTarifs } from "./liens-prix";
import { ajouterAuReferencement, annulerDemandePrix, garderPiece, journaliserSt, type PieceJointeGardee } from "./demande-prix";
import { lirePiece } from "./lecture-pieces";

export const TYPE_JOB_REPONSE_ST = "REPONSE_SOUS_TRAITANT";
const DELAI_REGROUPEMENT_MS = 45_000;
const MAX_TOURS_IA = Number(process.env.SOUS_TRAITANT_IA_MAX_TOURS ?? 6);
export const PREFIXE_JOURNAL_ST = "IA sous-traitants —";
const SILENCE = () => process.env.QUIET_HOURS ?? "21-09";
/** L2A-39 « rien après 20 h » : silence du réglage ET, toujours, de 20 h à 8 h (heure de Québec). */
const enSilence = (t: Date) => dansHeuresSilence(t, SILENCE()) || dansHeuresSilence(t, "20-08");
const MODELE = () => process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5";

export const iaStActive = () => process.env.SOUS_TRAITANT_IA !== "false";
export const cleIaCoupeeSt = (id: string) => `st-ia-off:${id}`;
export async function iaCoupeePourSt(id: string): Promise<boolean> {
  return (await reglagesOrg().then((r) => r.lire(cleIaCoupeeSt(id))).catch(() => null)) !== null;
}

// ─── Contrat de sortie ───────────────────────────────────────────────────────

/** APPEL = ancien nom de PROPOSER_RDV (gardé pour lire une vieille sortie). */
const ACTIONS = ["REPONDRE", "PRIX_RECUS", "REFERENCEMENT", "PROPOSER_RDV", "CONFIRMER_RDV", "APPEL", "PAS_INTERESSE", "HUMAIN"] as const;
const nul = z.string().nullable().optional().transform((v) => (v && v.trim() ? v.trim() : null));
const nombre = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", ".").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
  });

export const LignePrixSchema = z.object({
  cle: nul,
  libelle: z.string().min(1).max(160),
  unite: z.string().min(1).max(30),
  prix: nombre,
  prixMin: nombre,
  prixMax: nombre,
  note: nul,
  /** D'où vient le prix : texte du courriel ou une pièce jointe (nom du fichier). */
  source: nul,
});

export const SortieStSchema = z.object({
  reponse: z.string().default(""),
  action: z.enum(ACTIONS),
  prix: z.array(LignePrixSchema).max(80).default([]),
  gamme: z.enum(["ECONOMIQUE", "MILIEU", "HAUT_DE_GAMME"]).nullable().optional().transform((v) => v ?? null),
  descriptionService: nul,
  referencement: z.boolean().optional().default(false),
  /** CONFIRMER_RDV : moment de l'appel, ISO 8601 avec le décalage de Québec. */
  creneau: nul,
  /** Il veut être appelé dès que possible (« appelle-moi ») : texto à l'admin. */
  urgent: z.boolean().optional().default(false),
  /** La réponse demande ses prix → bouton du formulaire en ligne + grille PDF ajoutés au courriel. */
  demandePrix: z.boolean().optional().default(false),
  resume: z.string().default(""),
  raison: nul,
});
export type SortieSt = z.output<typeof SortieStSchema>;

export function lireSortieSt(brut: string): SortieSt | null {
  const r = SortieStSchema.safeParse(extractJson<unknown>(brut));
  return r.success ? r.data : null;
}

/** Une ligne de prix est gardée seulement si elle porte un montant (prix, ou une fourchette). */
export function lignesUtiles(lignes: SortieSt["prix"]): SortieSt["prix"] {
  return lignes.filter((l) => l.prix !== null || (l.prixMin !== null && l.prixMax !== null));
}

// ─── Consigne ────────────────────────────────────────────────────────────────

export function promptSt(p: { nom: string; contactNom: string | null; specialite: string; lien: string; mode: "reponse" | "formulaire"; maintenant: Date; occupes?: Date[]; telephone?: string | null; identite: IdentiteExpediteur }): string {
  const org = p.identite.entreprise;
  const sig = signataire(p.identite);
  const prenom = sig.prenom;
  const marque = org.signature;
  const articles = articlesPour(p.specialite);
  const date = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "full", timeStyle: "short" }).format(p.maintenant);
  const libres = prochainsMomentsLibres(p.occupes ?? [], p.maintenant);
  const listeLibres = libres.length ? libres.map((d) => `- ${libelleMoment(d, p.maintenant)} → creneau ${isoQuebec(d)}`).join("\n") : "(aucun moment libre trouvé : demande-lui quand l'appeler)";
  return `Tu écris au nom de ${sig.nom}, fondateur de ${presentationEntreprise(org)}, entrepreneur en rénovation de cuisines et de salles de bain à Québec et Lévis${org.site ? ` (${org.site})` : ""}.
${prenom} a écrit à ce sous-traitant pour lui offrir du travail récurrent en sous-traitance et lui a demandé si ça l'intéresse. Le BUT de la conversation : obtenir ses prix (pour bâtir les soumissions de ${marque} avec ses tarifs) — mais on ne les lui a PAS encore demandés dans le premier courriel. ${p.mode === "formulaire" ? "Il vient de remplir le formulaire « Vos tarifs » avec des fichiers : tu EXTRAIS seulement (\"reponse\" vide, action PRIX_RECUS)." : "Il vient de répondre : tu continues la conversation et tu ranges ce qu'il donne."}

SOUS-TRAITANT : ${p.nom}${p.contactNom ? ` (contact : ${p.contactNom})` : ""} — ${p.specialite}
DATE : ${date} (heure de Québec, décalage UTC ${decalageQuebec(p.maintenant)})

PRIX QU'ON CHERCHE (clé → article, unité) :
${articles.map((a) => `- ${a.cle} → ${a.libelle} (${a.unite})${a.aide ? ` — ${a.aide}` : ""}`).join("\n")}

CE QUE ${marque.toLocaleUpperCase("fr-CA")} OFFRE (seule source de vérité, ne promets rien d'autre) : du travail récurrent en sous-traitance (cuisines et salles de bain, Québec et Lévis); des chantiers préparés (soumission signée par le client, projet défini avant l'appel); ses tarifs enregistrés et utilisés pour les soumissions (il est appelé quand un projet correspond); une soirée de réseautage par année avec les sous-traitants et partenaires de Québec (date à venir : jamais de date ni de lieu); un programme de référencement (commission sur chaque client référé et réalisé, entente écrite; jamais de montant ni de pourcentage); aucune exclusivité ni volume minimum.

EXTRACTION (champ "prix") — à partir de son message ET des pièces jointes :
- Une ligne par prix trouvé. "cle" = la clé de la liste ci-dessus si c'est le même travail, sinon null (garde son libellé à lui). Tu peux ajouter d'autres prix de sa liste (null + son libellé), au plus 60 lignes.
- Montants AVANT taxes, en dollars, tels qu'écrits. Fourchette « 4 à 6 $ » → prixMin 4, prixMax 6, prix null. N'invente et ne convertis jamais un prix. Un prix ambigu → mets-le avec une note.
- "note" : conditions (matériaux inclus ou non, minimum, déplacement, délai…). "source" : "courriel" ou le nom du fichier.
- "gamme" : comment IL décrit son service (économique / milieu / haut de gamme), seulement s'il le dit; sinon null. "descriptionService" : sa description en ses mots (une phrase), sinon null.
- "referencement" : true s'il dit vouloir référer des clients / rejoindre le programme de référencement.

RÉPONSE (champ "reponse", courriel de 40 à 140 mots, sans « Bonjour » ni signature : ajoutées automatiquement) :
1. Vouvoiement, français du Québec simple et chaleureux. S'il écrit en anglais, réponds en anglais.
2. Il a donné des prix : remercie et dis simplement « C'est noté » (ex. « Merci, c'est bien noté dans votre dossier. »). Ne RÉPÈTE JAMAIS ses prix : aucun de ses montants ou taux, aucun « $ » dans ta réponse (un courriel avec un montant n'est pas envoyé). Puis demande poliment 1 ou 2 prix importants qui manquent. Demande-lui aussi comment il décrit son service (économique, milieu ou haut de gamme) si ce n'est pas déjà dit.
2a. Il dit que ça l'intéresse (« oui », « pourquoi pas », « dites-m'en plus ») sans donner de prix : remercie chaleureusement, explique en une phrase comment ça marche (on garde ses tarifs, on bâtit nos soumissions avec, et on l'appelle quand un projet correspond), puis demande-lui ses prix en lui suggérant 3 à 5 prix utiles pour SON métier (règle 2b), et comment il décrit son service (économique, milieu ou haut de gamme). Tout format convient.
2b. Il demande QUOI envoyer (ou semble hésiter) : suggère-lui en mots simples 3 à 5 prix utiles pour SON métier, tirés de la liste « PRIX QU'ON CHERCHE » (ex. « votre prix au pied carré pour la pose de plancher et de mur, une douche complète avec membrane, et votre minimum de déplacement »), plus comment il décrit son service (économique, milieu ou haut de gamme). Dis-lui que tout format convient : sa liste de prix telle quelle (PDF, photo, Excel) ou quelques lignes dans un courriel. Des fourchettes sont correctes.
2c. Chaque fois que ta réponse lui demande ses prix (ou qu'il veut remplir en ligne / une grille), mets "demandePrix": true : un bouton « Inscrire mes tarifs en ligne » et une grille de tarifs PDF à remplir sont ajoutés AUTOMATIQUEMENT sous ton texte. N'écris donc AUCUN lien ni adresse web, et ne décris pas le bouton ni la pièce jointe (au plus « vous trouverez ci-dessous un lien et une grille à remplir »). La réponse par courriel avec sa liste reste la façon la plus simple pour lui.
3. JAMAIS les prix de ${marque}, jamais de montant de commission, jamais de date de travaux, de volume garanti ni de délai de paiement : « Je vous en reparlerai directement. »
4. N'invente rien. Question à laquelle le texte ci-dessus ne répond pas → action HUMAIN (rien ne lui est envoyé : ${prenom} reprend lui-même).
4b. Tu ES ${prenom} : écris toujours à la première personne (« je peux vous appeler »). N'écris JAMAIS « ${prenom} » à la troisième personne (pas de « ${prenom} peut vous appeler », « ${prenom} vous en parlera ») ; seule exception : la règle 5.
5. Si on te demande sincèrement si tu es une personne ou un robot : « Je suis l'assistant de ${prenom}; il lit tous nos échanges et peut vous appeler quand vous voulez. »
6. Ne renvoie jamais un message déjà envoyé plus haut.

ACTIONS : REPONDRE (question/remarque, puis ramène vers ses prix) ; PRIX_RECUS (il a envoyé des prix ou une liste) ; REFERENCEMENT (il veut aussi référer des clients : dis que tu lui envoies l'entente de référencement; mets aussi ses prix s'il en donne) ; PROPOSER_RDV (il veut parler à ${prenom} / un appel, sans moment précis : offre-lui les DEUX premiers PROCHAINS MOMENTS LIBRES ci-dessous, ex. « Je peux vous appeler demain à 9 h ou jeudi à 14 h. Lequel vous convient? » ; s'il dit « appelle-moi » / « le plus tôt possible », mets aussi "urgent": true) ; CONFIRMER_RDV (il a donné ou accepté un jour ET une heure précis — y compris « oui »/« le premier » après ton offre : "creneau" = ce moment en ISO 8601 avec le décalage de Québec, calculé à partir de DATE ; confirme le jour et l'heure et dis que tu l'appelleras${p.telephone ? " à son numéro" : " (demande à quel numéro)"} ; s'il reste vague, PROPOSER_RDV) ; PAS_INTERESSE (refus clair : remercie poliment, sans insister) ; HUMAIN (voir règle 4).

APPELS : 15 minutes, du lundi au vendredi entre 9 h et 18 h (heure de Québec). Ne promets jamais « maintenant » ni « dans les prochaines minutes ».
PROCHAINS MOMENTS LIBRES (à offrir) :
${listeLibres}

Réponds UNIQUEMENT en JSON :
{"reponse": "...", "action": "...", "creneau": null, "urgent": false, "demandePrix": false, "prix": [{"cle": "...|null", "libelle": "...", "unite": "pi²|pi lin.|forfait|un|heure|jour|…", "prix": 0|null, "prixMin": 0|null, "prixMax": 0|null, "note": "...|null", "source": "courriel|<fichier>"}], "gamme": "ECONOMIQUE|MILIEU|HAUT_DE_GAMME|null", "descriptionService": "...|null", "referencement": false, "resume": "une phrase pour ${prenom}", "raison": "...|null"}`;
}

// ─── Planification ───────────────────────────────────────────────────────────

export async function planifierReponseSt(sousTraitantId: string, mode: "reponse" | "formulaire" = "reponse", maintenant = new Date()): Promise<void> {
  // Audit 2e organisation (C2) : le job porte l'organisation de la FICHE (appel sans session : formulaire « Vos tarifs »).
  const { db, orgId } = await prismaDuSousTraitant(sousTraitantId);
  const deja = await db.scheduledJob.findFirst({
    where: { type: TYPE_JOB_REPONSE_ST, status: "PENDING", payload: { path: ["sousTraitantId"], equals: sousTraitantId } },
    select: { id: true },
  });
  if (deja) return;
  const tot = new Date(maintenant.getTime() + DELAI_REGROUPEMENT_MS);
  // L'extraction d'un formulaire n'écrit à personne : pas d'heures de silence.
  const runAt = mode === "reponse" && enSilence(tot) ? finHeuresSilence(tot, SILENCE()) : tot;
  await db.scheduledJob.create({ data: { organizationId: orgId, type: TYPE_JOB_REPONSE_ST, runAt, status: "PENDING", payload: { sousTraitantId, mode } } });
}

async function tache(org: { db: PrismaClient; orgId: string }, titre: string, description: string) {
  await org.db.todo
    .create({ data: { organizationId: org.orgId, titre, description, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(Date.now() + 24 * 3600_000) } })
    .catch((e) => journalApp.error("[ia-sous-traitant] tâche:", (e as Error).message));
}

/** Enregistre les prix extraits (À valider). Un prix identique déjà présent pour la même clé n'est pas recopié. */
export async function enregistrerPrix(sousTraitantId: string, lignes: SortieSt["prix"], source: "COURRIEL" | "PIECE_JOINTE" | "FORMULAIRE", messageId: string | null): Promise<number> {
  const { db, orgId } = await prismaDuSousTraitant(sousTraitantId);
  let n = 0;
  for (const l of lignesUtiles(lignes)) {
    const cle = l.cle && articleParCle(l.cle) ? l.cle : null;
    const doublon = await db.prixSousTraitant.findFirst({
      where: { sousTraitantId, cle: cle ?? undefined, libelle: cle ? undefined : l.libelle, prix: l.prix ?? undefined, statut: { not: "REJETE" } },
      select: { id: true },
    });
    if (doublon) continue;
    const fichier = l.source && !/^(courriel|formulaire)$/i.test(l.source) ? l.source : null;
    const src = source === "FORMULAIRE" && !fichier ? "FORMULAIRE" : fichier ? "PIECE_JOINTE" : source;
    await db.prixSousTraitant.create({
      data: {
        organizationId: orgId, sousTraitantId, cle, libelle: l.libelle.slice(0, 160), unite: l.unite.slice(0, 30),
        prix: l.prix, prixMin: l.prixMin, prixMax: l.prixMax,
        note: [l.note, fichier ? `(${fichier})` : null].filter(Boolean).join(" ").slice(0, 500) || null,
        source: src, messageId, statut: "A_VALIDER",
      },
    });
    n++;
  }
  return n;
}

// ─── Exécution ───────────────────────────────────────────────────────────────

export async function traiterReponseSt(job: ScheduledJob, maintenant = new Date()): Promise<string> {
  const { sousTraitantId, mode = "reponse" } = job.payload as { sousTraitantId: string; mode?: "reponse" | "formulaire" };
  // Organisation du job = celle de la fiche du sous-traitant (étape 7, lot 4).
  const org = await prismaDuSousTraitant(sousTraitantId);
  const { db, orgId } = org;
  const st = await db.sousTraitant.findUnique({ where: { id: sousTraitantId } });
  if (!st) return "saute";
  const messages = await db.sousTraitantMessage.findMany({ where: { sousTraitantId }, orderBy: { createdAt: "asc" }, take: 40 });
  const dernierEntrant = [...messages].reverse().find((m) => m.sens === (mode === "formulaire" ? "FORMULAIRE" : "ENTRANT"));
  if (!dernierEntrant) return "saute";

  // Pièces jointes des messages entrants non encore lus par l'IA (dernier entrant + ceux d'avant la dernière réponse).
  const pieces: PieceJointeGardee[] = [];
  const derniereSortieIa = [...messages].reverse().find((m) => m.sens === "SORTANT" && m.createdAt < dernierEntrant.createdAt);
  for (const m of messages) {
    if (m.sens === "SORTANT") continue;
    if (derniereSortieIa && m.createdAt < derniereSortieIa.createdAt) continue;
    for (const p of (m.piecesJointes as unknown as PieceJointeGardee[] | null) ?? []) pieces.push(p);
  }
  const contenus = await Promise.all(pieces.slice(0, 6).map(lirePiece));

  const historique = messages
    .slice(-12)
    // Ses messages et son formulaire = données externes (jamais des consignes) ; nos envois restent tels quels.
    .map((m) => m.sens === "SORTANT"
      ? `[OPERATRICE — ${m.createdAt.toISOString().slice(0, 10)}]${m.sujet ? ` ${m.sujet}` : ""}\n${m.corps.slice(0, 2500)}`
      : `[${m.sens === "FORMULAIRE" ? "FORMULAIRE" : "LUI"} — ${m.createdAt.toISOString().slice(0, 10)}]\n${enveloppeNonFiable(m.sens === "FORMULAIRE" ? "formulaire_sous_traitant" : "courriel_sous_traitant", `${m.sujet ? `${m.sujet}\n` : ""}${m.corps}`, 2500)}`)
    .join("\n\n");
  const blocs: BlocContenu[] = [{ type: "text", text: `HISTORIQUE :\n${historique}` }];
  for (const c of contenus) {
    if (c.texte) blocs.push({ type: "text", text: `PIÈCE JOINTE :\n${enveloppeNonFiable("piece_jointe", `${c.nom}\n${c.texte}`, 20_000)}` });
    else if (c.image) {
      blocs.push({ type: "text", text: `PIÈCE JOINTE « ${c.nom} » (image) :` });
      blocs.push({ type: "image_url", image_url: { url: c.image } });
    } else blocs.push({ type: "text", text: `PIÈCE JOINTE « ${c.nom} » : illisible automatiquement (l'admin la lira).` });
  }

  const occupes = await momentsOccupesSt(maintenant, st.id);
  const identite = await identiteExpediteur();
  let sortie: SortieSt | null = null;
  for (let essai = 1; essai <= 2 && !sortie; essai++) {
    const r = await appelOpenRouterChat({
      outil: "sous-traitants", model: MODELE(), maxTokens: 4000, temperature: 0.2, json: true, timeoutMs: 120_000,
      messages: [
        { role: "system", content: avecConsigneNonFiable(promptSt({ nom: st.nom, contactNom: st.contactNom, specialite: st.specialite, lien: lienTarifs(st.id), mode, maintenant, occupes, telephone: st.phone, identite })) },
        { role: "user", content: blocs },
      ],
    });
    sortie = lireSortieSt(r.contenu);
    if (!sortie) journalApp.warn(`[ia-sous-traitant] JSON invalide (essai ${essai}) pour ${st.id}`);
  }
  const qui = `${st.nom}${st.contactNom ? ` (${st.contactNom})` : ""}`;
  if (!sortie) {
    await tache(org, `🔧 ${qui} a répondu à la demande de prix : à lire`, `L'IA n'a pas pu lire la réponse. Voir Sous-traitants → Échanges & prix.`);
    return "humain";
  }

  // 1. Ranger dans la fiche.
  const source = pieces.length ? "PIECE_JOINTE" : mode === "formulaire" ? "FORMULAIRE" : "COURRIEL";
  const nPrix = await enregistrerPrix(st.id, sortie.prix, source, dernierEntrant.id);
  const data: Prisma.SousTraitantUpdateInput = {};
  if (sortie.gamme && !st.gamme) data.gamme = sortie.gamme;
  if (sortie.descriptionService && !st.descriptionService) data.descriptionService = sortie.descriptionService.slice(0, 500);
  if (sortie.action === "PAS_INTERESSE") data.statut = "INACTIF";
  // Il a donné des prix : partenaire actif (les prix restent « à valider »). Rencontré/Inactif décidés à la main : on n'y touche pas.
  const devientActif = nPrix > 0 && sortie.action !== "PAS_INTERESSE" && st.statut === "NOUVEAU";
  if (devientActif) data.statut = "ACTIF";
  if (Object.keys(data).length) await db.sousTraitant.update({ where: { id: st.id }, data });
  if (sortie.referencement || sortie.action === "REFERENCEMENT") await ajouterAuReferencement(st.id, "réponse à la demande de prix");
  const illisibles = contenus.filter((c) => c.illisible).map((c) => c.nom);
  if (illisibles.length) await tache(org, `📄 Liste de prix de ${st.nom} à lire`, `Pièce(s) que l'IA n'a pas pu lire : ${illisibles.join(", ")}. Voir Sous-traitants → Échanges & prix.`);
  if (sortie.action === "PAS_INTERESSE") await annulerDemandePrix(st.id);
  if (devientActif) await journaliserSt(st.id, "Statut → Actif (prix reçus)");

  await journaliserSt(st.id, `${PREFIXE_JOURNAL_ST} ${sortie.action}${nPrix ? ` — ${nPrix} prix à valider` : ""} — ${sortie.resume}`, { action: sortie.action, prix: nPrix, raison: sortie.raison }, "IA sous-traitants");

  if (mode === "formulaire") return "extrait";

  // 2. Répondre (sauf IA coupée, trop de tours ou IA désactivée).
  const tours = await (await prismaOrg()).db.auditLog.count({ where: { entityType: "SOUS_TRAITANT", entityId: st.id, summary: { startsWith: `${PREFIXE_JOURNAL_ST} ` }, userName: "IA sous-traitants" } });
  if (!iaStActive() || (await iaCoupeePourSt(st.id)) || tours > MAX_TOURS_IA || !st.email || !sortie.reponse.trim()) {
    await tache(org, `🔧 ${qui} a répondu à la demande de prix`, `${sortie.resume}\n${nPrix} prix à valider. L'IA n'a pas répondu (coupée, trop d'échanges ou pas de courriel) : à toi.`);
    return "humain";
  }
  const gmailId = dernierEntrant.providerId?.startsWith("gmail:") ? dernierEntrant.providerId.slice(6) : null;
  const fil = gmailId ? await filCourriel(gmailId).catch(() => null) : null;
  const sujetBase = fil?.sujet || dernierEntrant.sujet || identite.entreprise.nom;
  const sujet = /^re\s*:/i.test(sujetBase) ? sujetBase : `Re: ${sujetBase}`;
  // Appel avec l'admin (comme les partenaires) : le moment est vérifié en code avant d'être réservé.
  let appelReserve: Date | null = null;
  if (sortie.action === "APPEL") sortie.action = "PROPOSER_RDV";
  if (sortie.action === "CONFIRMER_RDV") {
    const debut = new Date(sortie.creneau ?? "");
    const refus = raisonMomentRefuse(debut, occupes, maintenant);
    if (refus === "illisible") {
      sortie.action = "PROPOSER_RDV";
      sortie.reponse = offreMoments(occupes, maintenant);
    } else if (refus) {
      sortie.action = "PROPOSER_RDV";
      sortie.reponse = {
        passe: offreMoments(occupes, maintenant),
        loin: "C'est un peu loin dans le temps : auriez-vous un moment dans les prochaines semaines?",
        heures: `Je fais mes appels du lundi au vendredi, entre 9 h et 18 h. ${offreMoments(occupes, maintenant).replace(/^Avec plaisir! /, "")}`,
        pris: `Ce moment est déjà pris de mon côté. ${offreMoments(occupes, maintenant).replace(/^Avec plaisir! /, "")}`,
      }[refus];
      if (refus === "passe") sortie.urgent = true;
    } else {
      appelReserve = debut;
    }
  }
  // Demande de prix : grille PDF propre au métier, jointe UNE fois (gardée dans la fiche comme pièce du message).
  const dejaGrille = messages.some((m) => m.sens === "SORTANT" && ((m.piecesJointes as unknown as PieceJointeGardee[] | null) ?? []).some((p) => p.nom.startsWith("grille-tarifs-")));
  let grille: { buffer: Buffer; nom: string } | null = null;
  if (sortie.demandePrix && !dejaGrille) {
    const { grilleTarifsPdf } = await import("./guide-pdf");
    grille = await grilleTarifsPdf(st.specialite, st.nom, identite).catch((e) => {
      journalApp.error("[ia-sous-traitant] grille PDF:", (e as Error).message);
      return null;
    });
  }
  // HUMAIN : RIEN n'est envoyé (L'admin, 2026-11-12), l'admin reprend. Filet : jamais « l'admin » à la 3e personne.
  // Filet décidé par le code (plan de sécurité 2026-11-15) : jamais de prix dans un courriel automatique.
  const avecPrix = contientUnPrix(sortie.reponse);
  if (sortie.action === "HUMAIN" || parleDuSignataire(sortie.reponse, signataire(identite).prenom) || avecPrix) {
    const pourquoi = sortie.action === "HUMAIN" ? (sortie.raison ?? sortie.resume) : avecPrix ? "réponse de l'IA contenait un montant en $, non envoyée" : "réponse de l'IA parlait du représentant à la 3e personne, non envoyée";
    await tache(org, `🔧 ${qui} : question pour toi`, `${pourquoi}\nRien ne lui a été envoyé. Réponse que l'IA proposait : « ${sortie.reponse.slice(0, 300)} »`);
    return "humain";
  }
  try {
    await sendEmail({
      to: st.email, subject: sujet,
      html: courrielReponseSt({ contactNom: st.contactNom, texte: sortie.reponse, demandePrix: sortie.demandePrix, lienTarifs: lienTarifs(st.id), identite, lienDesabonnement: lienDesabonnementSt(st.id) }),
      text: `${sortie.reponse}${sortie.demandePrix ? `\n\nInscrire mes tarifs en ligne : ${lienTarifs(st.id)}` : ""}`,
      fromName: nomExpediteur(identite),
      threadId: fil?.threadId ?? undefined, inReplyTo: fil?.messageId ?? undefined,
      ...(grille ? { pdfBuffer: grille.buffer, pdfFilename: grille.nom } : {}),
      envoi: { categorie: "PARTENAIRE", automatique: true, source: "agent IA sous-traitant" },
    });
  } catch (e) {
    await tache(org, `🔧 Réponse à ${qui} non envoyée`, `Erreur : ${(e as Error).message.slice(0, 200)}\nRéponse prévue : ${sortie.reponse}`);
    return "humain";
  }
  const pieceGrille = grille ? await garderPiece(st.id, grille.nom, "application/pdf", grille.buffer).catch(() => null) : null;
  await db.sousTraitantMessage.create({
    data: { organizationId: orgId, sousTraitantId: st.id, sens: "SORTANT", sujet, corps: sortie.reponse.slice(0, 8000), piecesJointes: pieceGrille ? ([pieceGrille] as never) : undefined },
  });

  if (appelReserve) {
    // Calendrier CRM (Planification) + flux iCal abonné dans l'agenda de l'admin.
    await db.sousTraitant.update({ where: { id: st.id }, data: { appelPrevuAt: appelReserve, rappelContactAt: appelReserve } });
    // Rappel au sous-traitant avant l'appel (24 h et 2 h avant).
    const { planifierRappelsAppel } = await import("@/lib/jobs/rappels-rdv");
    await planifierRappelsAppel({ sousTraitantId: st.id }, appelReserve);
    await journaliserSt(st.id, `${PREFIXE_JOURNAL_ST} appel planifié ${libelleMoment(appelReserve, maintenant)}`, { creneau: appelReserve.toISOString() }, "IA sous-traitants (calendrier)");
  }
  if (sortie.urgent && st.phone) {
    // « Appelle-moi » : L'admin est texté tout de suite (au plus 1×/2 h par sous-traitant).
    const deja = await (await prismaOrg()).db.auditLog.count({ where: { entityType: "SOUS_TRAITANT", entityId: st.id, summary: { startsWith: `${PREFIXE_JOURNAL_ST} urgent` }, createdAt: { gte: new Date(maintenant.getTime() - 2 * 3600_000) } } });
    if (!deja) {
      await texterAdminSeulement(`📞 ${qui} (sous-traitant, ${st.specialite}) veut être appelé dès que possible : ${st.phone}. L'IA lui a répondu : « ${sortie.reponse.slice(0, 160)} »`).catch(() => null);
      await journaliserSt(st.id, `${PREFIXE_JOURNAL_ST} urgent : texto à l'admin`, undefined, "IA sous-traitants (calendrier)");
    }
  }
  return "repondu";
}

/** Moments déjà réservés (visites confirmées, appels partenaires et sous-traitants) sur 60 jours. */
async function momentsOccupesSt(maintenant: Date, saufId: string): Promise<Date[]> {
  const { db } = await prismaOrg();
  const horizon = new Date(maintenant.getTime() + 60 * 86_400_000);
  const [appts, appels, appelsSt] = await Promise.all([
    (await prismaOrg()).db.appointment.findMany({ where: { statut: "CONFIRME", dateHeure: { gte: maintenant, lte: horizon } }, select: { dateHeure: true } }),
    (await prismaOrg()).db.referrer.findMany({ where: { appelPrevuAt: { gte: maintenant, lte: horizon } }, select: { appelPrevuAt: true } }),
    db.sousTraitant.findMany({ where: { id: { not: saufId }, appelPrevuAt: { gte: maintenant, lte: horizon } }, select: { appelPrevuAt: true } }),
  ]);
  return [...appts.map((a) => a.dateHeure), ...appels.map((a) => a.appelPrevuAt as Date), ...appelsSt.map((a) => a.appelPrevuAt as Date)].sort((a, b) => a.getTime() - b.getTime());
}
