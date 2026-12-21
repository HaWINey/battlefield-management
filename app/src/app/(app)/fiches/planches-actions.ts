"use server";
/**
 * Planches de matériaux (étape ② du dossier : Mesures → Matériaux → Rendu IA → Soumission, plan 2026-11-21).
 * Une planche = style + gamme visée + un choix par élément de la pièce (lib/materiaux/elements.ts).
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { action } from "@/server/action";
import { rattacherPlancheAuProjet } from "@/lib/dossiers/rattacher";
import { recordAudit } from "@/lib/audit";
import { appelOpenRouterChat } from "@/lib/llm";
import { ignorerErreur, journal } from "@/lib/journal";
import { sendEmail } from "@/lib/gmail";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { getIdentite } from "@/lib/organisation/parametres";
import { courrielAvis } from "@/lib/materiaux/avis-courriel";
import { urlApercu } from "@/lib/materiaux/avis";
import { TYPES_PIECE, libelleTypePiece, type TypePiece } from "@/lib/fiches/types";
import { elementsDePiece, estGammePlanche, normaliserElements, type ElementPlanche } from "@/lib/materiaux/elements";

const ROLES = ["ADMIN", "OFFICE"] as const; // + SUPERADMIN (toujours admis par requireRole)
type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function revalider(p: { id: string; leadId: string | null; clientId: string | null }) {
  revalidatePath(`/fiches/planche/${p.id}`);
  if (p.leadId) revalidatePath(`/leads/${p.leadId}`);
  if (p.clientId) revalidatePath(`/clients/${p.clientId}`);
}

/**
 * Crée une planche rattachée à un lead et/ou un client (au moins un ; lead converti → aussi son client).
 * `ficheId` facultatif : fiche de mesures de la même pièce (photos avant, mesures).
 */
export async function creerPlanche(input: { piece: TypePiece; leadId?: string | null; clientId?: string | null; ficheId?: string | null; nom?: string | null }): Promise<Res<{ id: string }>> {
  await exigerFonctionActive("fiches");
  const user = await requireRole(...ROLES);
  if (!TYPES_PIECE.includes(input.piece)) return { ok: false, error: "Type de pièce invalide." };
  const { db } = await prismaOrg();
  let clientId = input.clientId || null;
  let leadId = input.leadId || null;
  let ficheId = input.ficheId || null;
  if (ficheId) {
    const f = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { leadId: true, clientId: true } });
    if (!f) return { ok: false, error: "Fiche de mesures introuvable." };
    leadId = leadId ?? f.leadId;
    clientId = clientId ?? f.clientId;
  }
  if (!clientId && !leadId) return { ok: false, error: "Une planche doit être rattachée à un lead ou à un client." };
  if (leadId) {
    const lead = await db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
    if (!lead) return { ok: false, error: "Lead introuvable." };
    clientId = clientId ?? lead.clientId;
  }
  if (clientId && !(await db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { ok: false, error: "Client introuvable." };
  const nom = (input.nom ?? "").trim().slice(0, 80) || libelleTypePiece(input.piece);
  const planche = await db.plancheMateriaux.create({
    data: { organizationId: await getOrgId(), piece: input.piece, nom, leadId, clientId, ficheId },
  });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: planche.id, action: "CREATE", user, summary: `Planche de matériaux « ${nom} » créée` });
  revalider(planche);
  return { ok: true, id: planche.id };
}

export interface SaisiePlanche {
  nom?: string;
  style?: string | null;
  gamme?: string;
  notes?: string | null;
  ficheId?: string | null;
  /** Liste COMPLÈTE : un élément absent est retiré. */
  elements?: unknown;
}

/** Enregistre la planche (champs fournis seulement ; `elements` remplace la liste). */
export async function enregistrerPlanche(id: string, s: SaisiePlanche): Promise<Res<{ elements: ElementPlanche[] }>> {
  await exigerFonctionActive("fiches");
  const user = await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Planche introuvable." };
  const data: Prisma.PlancheMateriauxUpdateInput = {};
  if (s.nom !== undefined) {
    const nom = s.nom.trim().slice(0, 80);
    if (!nom) return { ok: false, error: "Le nom est requis." };
    data.nom = nom;
  }
  if (s.style !== undefined) data.style = (s.style ?? "").trim().slice(0, 80) || null;
  if (s.notes !== undefined) data.notes = (s.notes ?? "").trim().slice(0, 2000) || null;
  if (s.gamme !== undefined) {
    if (!estGammePlanche(s.gamme)) return { ok: false, error: "Gamme invalide." };
    data.gamme = s.gamme;
  }
  if (s.ficheId !== undefined) {
    if (s.ficheId) {
      const f = await db.fichePiece.findUnique({ where: { id: s.ficheId }, select: { leadId: true, clientId: true } });
      const memeDossier = f && ((p.leadId && f.leadId === p.leadId) || (p.clientId && f.clientId === p.clientId));
      if (!memeDossier) return { ok: false, error: "Cette fiche de mesures n'est pas du même dossier." };
      data.fiche = { connect: { id: s.ficheId } };
    } else data.fiche = { disconnect: true };
  }
  let elements = normaliserElements(p.piece, p.elements);
  if (s.elements !== undefined) {
    elements = normaliserElements(p.piece, s.elements);
    const codes = [...new Set(elements.flatMap((e) => (e.materialCode ? [e.materialCode] : [])))];
    if (codes.length) {
      const connus = new Set((await db.material.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((m) => m.code));
      const inconnu = codes.find((c) => !connus.has(c));
      if (inconnu) return { ok: false, error: `Matériau inconnu du catalogue : ${inconnu}.` };
    }
    data.elements = elements as unknown as Prisma.InputJsonValue;
  }
  await db.plancheMateriaux.update({ where: { id }, data });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: id, action: "UPDATE", user, summary: `Planche « ${p.nom} » modifiée` });
  revalider(p);
  return { ok: true, elements };
}

export async function supprimerPlanche(id: string): Promise<Res> {
  await exigerFonctionActive("fiches");
  const user = await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id }, select: { id: true, nom: true, leadId: true, clientId: true } });
  if (!p) return { ok: false, error: "Planche introuvable." };
  await db.plancheMateriaux.delete({ where: { id } });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: id, action: "DELETE", user, summary: `Planche « ${p.nom} » supprimée` });
  revalider(p);
  return { ok: true };
}

/**
 * « Proposer avec Claude » : propose une description par élément d'après la pièce, le style, la gamme et la demande
 * du client. RIEN n'est enregistré : l'écran montre la proposition, qu'on garde ou qu'on change.
 */
export async function proposerPlanche(id: string, consigne?: string | null): Promise<Res<{ elements: ElementPlanche[] }>> {
  await exigerFonctionActive("fiches");
  await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({
    where: { id },
    include: { lead: { select: { title: true, description: true } }, client: { select: { notes: true } } },
  });
  if (!p) return { ok: false, error: "Planche introuvable." };
  const defs = elementsDePiece(p.piece);
  const demande = [p.lead?.title, p.lead?.description, p.notes, consigne].filter(Boolean).join("\n").slice(0, 3000);
  try {
    const r = await appelOpenRouterChat({
      outil: "planche-materiaux",
      model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
      maxTokens: 1200,
      temperature: 0.4,
      json: true,
      timeoutMs: 60000,
      messages: [
        {
          role: "system",
          content:
            "Tu es designer en rénovation résidentielle au Québec. Tu proposes des matériaux et finis cohérents entre eux, réalistes et disponibles chez les fournisseurs du Québec. " +
            "Réponds en JSON seulement : { \"elements\": [{ \"cle\": \"…\", \"description\": \"…\" }] }, une description courte (moins de 120 caractères) par élément, en français, sans prix ni marque inventée.",
        },
        {
          role: "user",
          content:
            `Pièce : ${libelleTypePiece(p.piece)}\nStyle : ${p.style || "à proposer"}\nGamme visée : ${p.gamme}\n` +
            `Éléments (cle : libellé) :\n${defs.map((d) => `- ${d.cle} : ${d.libelle}`).join("\n")}\n` +
            `Choix déjà faits à respecter :\n${normaliserElements(p.piece, p.elements).map((e) => `- ${e.cle} : ${e.description}`).join("\n") || "(aucun)"}\n` +
            `Demande du client et notes :\n${demande || "(aucune)"}`,
        },
      ],
    });
    const json = JSON.parse(r.contenu) as { elements?: unknown };
    const proposes = normaliserElements(p.piece, json.elements);
    // Les matériaux du catalogue déjà reliés restent attachés à leur élément.
    const actuels = new Map(normaliserElements(p.piece, p.elements).map((e) => [e.cle, e]));
    const elements = proposes.map((e) => ({ ...actuels.get(e.cle), ...e, materialCode: actuels.get(e.cle)?.materialCode ?? null }));
    return { ok: true, elements: normaliserElements(p.piece, elements) };
  } catch (e) {
    journal.warn(`[planche] proposition IA impossible : ${(e as Error).message}`);
    return { ok: false, error: "La proposition de Claude n'a pas marché. Réessayez ou choisissez une ambiance." };
  }
}

// ── Avis du client sur la direction proposée (lot 2) ──────────────────────────

/** Destinataire du courriel d'avis : courriel du client, sinon du 1er contact du lead. */
async function destinataireAvis(p: { leadId: string | null; clientId: string | null }) {
  const { db } = await prismaOrg();
  const client = p.clientId ? await db.client.findUnique({ where: { id: p.clientId }, select: { name: true, email: true } }) : null;
  const lead = p.leadId ? await db.lead.findUnique({ where: { id: p.leadId }, select: { title: true, client: { select: { name: true, email: true } }, contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, email: true } } } }) : null;
  const c = client ?? lead?.client ?? null;
  const contact = lead?.contacts[0];
  const email = c?.email ?? contact?.email ?? null;
  const nom = c?.name ?? contact?.nom ?? lead?.title ?? "";
  return { email, prenom: nom.split(/\s+/)[0] || "Bonjour" };
}

/** Aperçu EXACT du courriel d'avis (rien n'est envoyé). */
export async function apercuAvisPlanche(id: string, mot?: string | null): Promise<Res<{ a: string | null; sujet: string; html: string; nbRendus: number }>> {
  await exigerFonctionActive("fiches");
  await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Planche introuvable." };
  const d = await destinataireAvis(p);
  const { sujet, html } = courrielAvis(await getIdentite(), { destNom: d.prenom, piece: libelleTypePiece(p.piece), lien: urlApercu(p.id), mot });
  return { ok: true, a: d.email, sujet, html, nbRendus: p.renduIds.length };
}

/**
 * Envoie au client le courriel « voici la direction proposée » (aucun prix) avec le lien vers la page d'avis :
 * rendus IA de la planche + matériaux choisis en mots. Exige au moins un rendu et un courriel au dossier.
 */
export async function envoyerAvisPlanche(id: string, mot?: string | null): Promise<Res<{ a: string }>> {
  await exigerFonctionActive("fiches");
  const user = await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Planche introuvable." };
  const rendus = await db.document.count({ where: { id: { in: p.renduIds } } });
  if (!rendus) return { ok: false, error: "Faites d'abord au moins un rendu IA depuis cette planche." };
  const d = await destinataireAvis(p);
  if (!d.email) return { ok: false, error: "Aucun courriel au dossier : ajoutez-le au client ou au contact du lead." };
  const { sujet, html } = courrielAvis(await getIdentite(), { destNom: d.prenom, piece: libelleTypePiece(p.piece), lien: urlApercu(p.id), mot });
  try {
    await sendEmail({ to: d.email, subject: sujet, html, envoi: { categorie: "CLIENT_TRANSACTION", leadId: p.leadId ?? null, source: "planche de matériaux pour avis" } });
  } catch (e) {
    // Garde d'envoi (L1-01) : la raison du refus s'affiche (désabonné, prix).
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  await db.plancheMateriaux.update({ where: { id }, data: { avisStatut: "ENVOYEE", avisEnvoyeAt: new Date(), avisReponduAt: null, avisCommentaire: null } });
  if (p.leadId) {
    await db.leadMessage.create({
      data: { organizationId: await getOrgId(), leadId: p.leadId, channel: "EMAIL", direction: "OUTBOUND", body: `[Courriel] Direction proposée (« ${p.nom} ») envoyée pour avis`, aiGenerated: false },
    }).catch(ignorerErreur("planche-avis"));
    const { mettreProposition3D } = await import("@/lib/leads/etape-proposition");
    await mettreProposition3D(p.leadId, "planche de matériaux envoyée pour avis", user);
  }
  await recordAudit({ entityType: "FICHE_PIECE", entityId: id, action: "UPDATE", user, summary: `Planche « ${p.nom} » envoyée au client pour avis (${d.email})` });
  revalider(p);
  return { ok: true, a: d.email };
}

/** Retire un rendu de la planche (il reste dans le dossier du client) : il ne sera plus montré sur la page d'avis. */
export async function retirerRenduPlanche(id: string, documentId: string): Promise<Res> {
  await exigerFonctionActive("fiches");
  await requireRole(...ROLES);
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({ where: { id }, select: { id: true, renduIds: true, leadId: true, clientId: true } });
  if (!p) return { ok: false, error: "Planche introuvable." };
  await db.plancheMateriaux.update({ where: { id }, data: { renduIds: p.renduIds.filter((r) => r !== documentId) } });
  revalider(p);
  return { ok: true };
}

/**
 * Niveau dossier (lot 5b) : rattache la planche à un projet du même client (ou la détache, `projectId` null) pour que
 * la barre d'étapes la compte dans le bon dossier quand le client a plusieurs projets.
 */
export const rattacherPlancheProjet = action({ nom: "fiches.rattacherPlancheProjet", roles: [...ROLES] }, () => async (user, id: string, projectId: string | null) => {
  await exigerFonctionActive("fiches");
  const r = await rattacherPlancheAuProjet(String(id), projectId ? String(projectId) : null);
  if (!r.ok) return r;
  await recordAudit({ entityType: "FICHE_PIECE", entityId: r.planche.id, action: "UPDATE", user, summary: projectId ? `Planche « ${r.planche.nom} » rattachée au projet` : `Planche « ${r.planche.nom} » détachée du projet` });
  revalider(r.planche);
  for (const p of [projectId, r.planche.ancienProjet]) if (p) revalidatePath(`/projets/${p}`);
  return { ok: true as const };
});
