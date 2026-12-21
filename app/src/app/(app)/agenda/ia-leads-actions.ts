"use server";
// Réglages de l'IA des nouveaux leads (Réglages → Disponibilités) : objectif (visite / appel / au choix) et délais des
// rappels automatiques avant une visite ou un appel. Pilotables par le MCP (lib/mcp/pont/modules/agenda.ts).
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { OBJECTIFS, objectifValide } from "@/lib/ia-leads/objectif";
import { ecrireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { libelleHeures, type TypeRappel } from "@/lib/jobs/rappels-delais";
import { ecrireHeuresRappel } from "@/lib/jobs/rappels-delais-reglage";
import { synchroniserOutilsChatbotX } from "@/lib/chatbot/outils-rdv";
import { prismaOrg } from "@/lib/organisation/db";
import { TYPES_PROJET_VIDEO, cleCase, remplacerCase } from "@/lib/videotheque/modele";
import { ecrireVideothequeOrg, lireVideothequeOrg } from "@/lib/videotheque/serveur";

interface Resultat {
  ok: boolean;
  error?: string;
  /** Objectif : consigne poussée à l'agent des messages privés (ChatbotX) ? */
  agentDmAJour?: boolean;
  heures?: number[];
}

function rafraichir() {
  revalidatePath("/reglages/disponibilites");
  revalidatePath("/agenda");
}

export const enregistrerObjectifIa = action({ nom: "agenda.enregistrerObjectifIa", roles: ["ADMIN", "OFFICE"] }, () => async (user, valeur: string): Promise<Resultat> => {
  const objectif = objectifValide(valeur);
  if (!objectif) return { ok: false, error: "Objectif invalide (visite, appel ou choix)." };
  await ecrireObjectifIa(objectif);
  // ChatbotX garde la description des outils en cache : on la lui repousse (au mieux).
  const agentDmAJour = await synchroniserOutilsChatbotX(objectif);
  const label = OBJECTIFS.find((o) => o.id === objectif)?.label ?? objectif;
  await recordAudit({ entityType: "ORGANISATION", entityId: await getOrgId(), action: "UPDATE", user, summary: `Objectif de l'IA des nouveaux leads : ${label}` });
  rafraichir();
  return { ok: true, agentDmAJour };
});

export const enregistrerRappelsRdv = action({ nom: "agenda.enregistrerRappelsRdv", roles: ["ADMIN", "OFFICE"] }, () => async (user, type: string, heures: number[]): Promise<Resultat> => {
  if (type !== "visite" && type !== "appel") return { ok: false, error: "Type invalide (visite ou appel)." };
  if (!Array.isArray(heures)) return { ok: false, error: "Heures invalides." };
  const propres = await ecrireHeuresRappel(type as TypeRappel, heures);
  await recordAudit({
    entityType: "ORGANISATION",
    entityId: await getOrgId(),
    action: "UPDATE",
    user,
    summary: `Rappels avant ${type === "appel" ? "un appel" : "une visite"} : ${propres.length ? propres.map(libelleHeures).join(", ") + " avant" : "aucun"}`,
  });
  rafraichir();
  return { ok: true, heures: propres };
});

/**
 * Plan 21 : vidéo « Préparer notre première rencontre » jointe au rappel de 24 h de la première visite (canal principal
 * du client). `videoId` = document vidéo de Fichiers (vide = aucune vidéo envoyée), `posterId` = image facultative.
 * Depuis la vidéothèque : remplit la case « avant la rencontre » des deux types (agenda.enregistrerCaseVideo pour un seul).
 */
export const enregistrerVideoRencontre = action({ nom: "agenda.enregistrerVideoRencontre", roles: ["ADMIN", "OFFICE"] }, () => async (user, videoId: string, posterId: string = ""): Promise<Resultat> => {
  const db = (await prismaOrg()).db;
  if (videoId) {
    const v = await db.document.findUnique({ where: { id: videoId }, select: { type: true } });
    if (!v || !(v.type ?? "").startsWith("video/")) return { ok: false, error: "Vidéo introuvable dans les fichiers." };
  }
  if (posterId) {
    const p = await db.document.findUnique({ where: { id: posterId }, select: { type: true } });
    if (!p || !(p.type ?? "").startsWith("image/")) return { ok: false, error: "Image introuvable dans les fichiers." };
  }
  // Vidéothèque (2026-11-30) : la vidéo « avant la rencontre » des DEUX types (intérieur et terrassement) ; garde aussi
  // les anciennes clés du plan 21 (écrites par ecrireVideothequeOrg).
  let vt = await lireVideothequeOrg();
  for (const t of TYPES_PROJET_VIDEO) {
    const avant = vt.cases[cleCase("AVANT_RENCONTRE", t)];
    vt = remplacerCase(vt, "AVANT_RENCONTRE", t, { documentId: videoId || null, url: null, posterId: posterId || null, titre: avant?.titre ?? "", actif: !!videoId });
  }
  await ecrireVideothequeOrg(vt);
  await recordAudit({ entityType: "ORGANISATION", entityId: await getOrgId(), action: "UPDATE", user, summary: videoId ? "Vidéo de préparation à la première rencontre : activée" : "Vidéo de préparation à la première rencontre : retirée" });
  rafraichir();
  return { ok: true };
});
