"use server";

/**
 * Programme de chantier (lib/projects/programme.ts) : aperçu, publication dans le canal du chantier (chat d'équipe),
 * texto aux sous-traitants. Le chat et les employés sont de l'interne ; tout texto à un SOUS-TRAITANT passe par une
 * demande d'approbation (`demanderProgrammeSousTraitants` ne fait rien partir).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { recordAudit } from "@/lib/audit";
import { envoyerProgrammeTextos, moyenDe, programmeDuJour, publierProgramme } from "@/lib/projects/programme";
import { assurerCanalProjet } from "@/lib/chat/chantier";

/** Bureau et chargé de projet (sur SES projets : exigerProjetVisible), L2B-06. L'envoi réel aux sous-traitants reste ADMIN. */
const ROLES_PROJET = rolesPour("projets");
const estJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** Action du pont exécutée à l'approbation (lib/mcp/pont/modules/projets.ts). */
const ACTION_PROGRAMME_ST = "projets.programmeSousTraitants";

/** Qui fait quoi ce jour-là sur le projet, par où chacun sera joint, et le texte exact (lecture). */
export const apercuProgramme = action({ nom: "projets.programmeApercu", roles: ROLES_PROJET }, () => async (user, projectId: string, jour: string) => {
  await exigerProjetVisible(user, projectId);
  if (!estJour(jour)) return { ok: false as const, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const dest = await programmeDuJour(jour, { projectId });
  return { ok: true as const, jour, destinataires: dest.map((d) => ({ cle: d.cle, type: d.type, nom: d.nom, telephone: d.telephone, moyen: moyenDe(d), taches: d.chantiers.flatMap((c) => c.taches), texte: d.texte })) };
});

/** Publie le programme du jour dans le canal du chantier (créé au besoin) ; texto aux employés sans compte. */
export const publierProgrammeProjet = action({ nom: "projets.programmePublier", roles: ROLES_PROJET }, () => async (user, projectId: string, jour: string) => {
  await exigerProjetVisible(user, projectId);
  if (!estJour(jour)) return { ok: false as const, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const r = await publierProgramme(jour, { projectId, auteurId: user.id });
  if (!r.canaux.length && !r.textos.length) {
    return { ok: false as const, error: r.echecs[0] ?? (r.sansMoyen.length ? `${r.sansMoyen.join(", ")} : ni compte ni cellulaire.` : "Aucun employé n'est assigné à une tâche ce jour-là : assigne quelqu'un dans l'échéancier.") };
  }
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Programme du ${jour} publié${r.canaux.length ? ` dans #${r.canaux[0].canal}` : ""}${r.textos.length ? ` ; texto à ${r.textos.join(", ")}` : ""}` });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, ...r };
});

/** Ouvre (ou crée) le canal de chat du chantier et y met l'équipe assignée. Rien n'est publié. */
export const ouvrirCanalProjet = action({ nom: "projets.canalChantier", roles: ROLES_PROJET }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const c = await assurerCanalProjet(projectId, { creeParId: user.id });
  if (!c) return { ok: false as const, error: "Projet introuvable." };
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, ...c, lien: `/chat?c=${c.canalId}` };
});

/** Demande d'approbation du texto de programme aux sous-traitants du projet ce jour-là. Rien ne part. */
export const demanderProgrammeSousTraitants = action({ nom: "projets.programmeDemander", roles: ROLES_PROJET }, () => async (user, projectId: string, jour: string) => {
  await exigerProjetVisible(user, projectId);
  if (!estJour(jour)) return { ok: false as const, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const st = (await programmeDuJour(jour, { projectId })).filter((d) => d.type === "SOUS_TRAITANT");
  if (!st.length) return { ok: false as const, error: "Aucun sous-traitant n'est attitré à ce projet ce jour-là." };
  if (!st.some((d) => d.telephone)) return { ok: false as const, error: "Aucun de ces sous-traitants n'a de téléphone dans sa fiche." };
  const { mettreEnAttente, PREFIXE_APPROBATION } = await import("@/lib/ai/actions-en-attente");
  const d = await mettreEnAttente(`${PREFIXE_APPROBATION}${ACTION_PROGRAMME_ST}`, { projectId, jour }, { canal: "crm", userId: user.id, nom: user.name ?? user.email ?? "CRM" });
  return { ok: true as const, id: d.action_id, message: `Demande créée pour ${st.filter((x) => x.telephone).map((x) => x.nom).join(", ")} : le texto partira après l'approbation (Réglages → Approbations).` };
});

/** ENVOI RÉEL du texto de programme aux sous-traitants (exécutée à l'approbation). Aucun prix dans le texte. */
export const envoyerProgrammeSousTraitants = action({ nom: "projets.programmeSousTraitants", roles: ["ADMIN"] }, () => async (user, projectId: string, jour: string) => {
  if (!estJour(jour)) return { ok: false as const, error: "Date invalide (AAAA-MM-JJ attendu)." };
  const r = await envoyerProgrammeTextos(jour, "SOUS_TRAITANT", { projectId });
  if (!r.envoyes.length) return { ok: false as const, error: r.echecs[0] ?? "Aucun sous-traitant à joindre (pas de téléphone, ou plus attitré)." };
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Programme du ${jour} envoyé par texto à ${r.envoyes.join(", ")} (sous-traitants)` });
  return { ok: true as const, ...r };
});
