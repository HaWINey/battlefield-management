"use server";
// Vidéothèque (2026-11-30, lib/videotheque) : quelle vidéo part au client avant la rencontre, avant et après les travaux,
// selon le type de projet (intérieur / terrassement). Réglages → Disponibilités ; bouton « Envoyer maintenant » des fiches.
// Pilotables par le MCP (lib/mcp/pont/modules/agenda.ts : réglages = interne, envoi = sortant donc approbation de l'admin).
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { LIBELLE_MOMENT, LIBELLE_TYPE, MOMENTS_MESSAGES, borneJours, borneJoursApres, cleCase, erreurMessage, estMomentMessage, empilerVersion, estMoment, estTypeProjet, remplacerCase, urlValide, type MomentVideo, type TypeProjetVideo, type Videotheque } from "@/lib/videotheque/modele";
import { contientMontant } from "@/lib/courriel/transactionnels";
import { apercuEnvoiVideo, documentDuType, ecrireHistoriqueOrg, ecrireMessagesOrg, lireMessagesOrg, ecrireVideothequeOrg, envoiExistant, envoyerVideoManuel, lireHistoriqueOrg, lireVideothequeOrg } from "@/lib/videotheque/serveur";

interface ResultatVideo {
  ok: boolean;
  error?: string;
  /** Envoi : id de l'envoi, à qui, canal, et heure prévue si reporté (après 20 h). */
  id?: string;
  a?: string;
  canal?: string;
  planifie?: string;
}

function rafraichir() {
  revalidatePath("/reglages/disponibilites");
  revalidatePath("/agenda");
}

/**
 * Une case de la vidéothèque (moment × type) : document vidéo de Fichiers OU lien externe https, image d'aperçu
 * facultative, titre, actif. Case sans vidéo = jamais active (rien n'est envoyé pour ce cas).
 */
export const enregistrerCaseVideo = action({ nom: "agenda.enregistrerCaseVideo", roles: ["ADMIN", "OFFICE"] }, () => async (
  user,
  moment: string,
  type: string,
  entree: { documentId?: string | null; url?: string | null; posterId?: string | null; titre?: string | null; actif?: boolean },
): Promise<ResultatVideo> => {
  if (!estMoment(moment)) return { ok: false, error: "Moment invalide (AVANT_RENCONTRE, AVANT_TRAVAUX ou APRES_TRAVAUX)." };
  if (!estTypeProjet(type)) return { ok: false, error: "Type invalide (INTERIEUR ou EXTERIEUR)." };
  const documentId = (entree?.documentId ?? "").trim() || null;
  const posterId = (entree?.posterId ?? "").trim() || null;
  const urlBrute = (entree?.url ?? "").trim();
  const url = urlBrute ? urlValide(urlBrute) : null;
  if (urlBrute && !url) return { ok: false, error: "Lien invalide : il doit commencer par https://." };
  if (documentId && !(await documentDuType(documentId, "video/"))) return { ok: false, error: "Vidéo introuvable dans les fichiers." };
  if (posterId && !(await documentDuType(posterId, "image/"))) return { ok: false, error: "Image introuvable dans les fichiers." };
  const actif = entree?.actif === true;
  if (actif && !documentId && !url) return { ok: false, error: "Choisissez une vidéo (fichier ou lien) avant d'activer cette case." };
  const avant = await lireVideothequeOrg();
  const vt = remplacerCase(avant, moment, type, { documentId, url: documentId ? null : url, posterId, titre: entree?.titre ?? "", actif });
  await ecrireCase(user, avant, vt, moment, type, "");
  return { ok: true };
});

/**
 * Écrit la vidéothèque modifiée, garde l'ANCIENNE valeur de la case dans l'historique (videotheque_historique) et
 * journalise avant / après dans AuditLog. Aucun message envoyé.
 */
async function ecrireCase(user: { id: string; name?: string | null; email?: string | null }, avant: Videotheque, vt: Videotheque, moment: MomentVideo, type: TypeProjetVideo, prefixe: string) {
  const cle = cleCase(moment, type);
  await ecrireVideothequeOrg(vt);
  const qui = user.name || user.email || user.id;
  await ecrireHistoriqueOrg(empilerVersion(await lireHistoriqueOrg(), moment, type, avant.cases[cle], vt.cases[cle], qui));
  const c = vt.cases[cle];
  await recordAudit({
    entityType: "ORGANISATION",
    entityId: await getOrgId(),
    action: "UPDATE",
    user,
    summary: `${prefixe}Vidéothèque — ${LIBELLE_MOMENT[moment]}, ${LIBELLE_TYPE[type]} : ${c?.actif ? `« ${c.titre} » active` : c && (c.documentId || c.url) ? `« ${c.titre} » inactive` : "aucune vidéo"}`,
    changes: { [cle]: { from: JSON.stringify(avant.cases[cle] ?? null), to: JSON.stringify(c ?? null) } },
  });
  rafraichir();
}

/** Remet une version précédente d'une case (videotheque_historique). La version actuelle part à son tour dans l'historique. */
export const restaurerCaseVideo = action({ nom: "agenda.restaurerCaseVideo", roles: ["ADMIN", "OFFICE"] }, () => async (user, moment: string, type: string, versionId: string): Promise<ResultatVideo> => {
  if (!estMoment(moment)) return { ok: false, error: "Moment invalide (AVANT_RENCONTRE, AVANT_TRAVAUX ou APRES_TRAVAUX)." };
  if (!estTypeProjet(type)) return { ok: false, error: "Type invalide (INTERIEUR ou EXTERIEUR)." };
  const v = (await lireHistoriqueOrg())[cleCase(moment, type)]?.find((x) => x.id === versionId);
  if (!v) return { ok: false, error: "Version introuvable dans l'historique de cette case." };
  const c = v.avant;
  if (c?.documentId && !(await documentDuType(c.documentId, "video/"))) return { ok: false, error: "La vidéo de cette version n'est plus dans les fichiers." };
  const avant = await lireVideothequeOrg();
  const vt = remplacerCase(avant, moment, type, c ? { documentId: c.documentId, url: c.url, posterId: c.posterId, titre: c.titre, actif: c.actif } : { documentId: null, url: null, posterId: null, titre: "", actif: false });
  await ecrireCase(user, avant, vt, moment, type, `Restauration (version du ${v.le.slice(0, 16).replace("T", " ")}) — `);
  return { ok: true };
});

/**
 * Délais : avant les travaux = jours ouvrables avant le début prévu (0 à 20) ; après les travaux (phase 3 VID) = jours
 * ouvrables après le passage à « Terminé » (0 à 7). `joursApres` absent = gardé.
 */
export const enregistrerDelaiVideo = action({ nom: "agenda.enregistrerDelaiVideo", roles: ["ADMIN", "OFFICE"] }, () => async (user, jours: number, joursApres: number | null = null): Promise<ResultatVideo> => {
  const n = borneJours(jours);
  const vt = await lireVideothequeOrg();
  const apres = joursApres === null || joursApres === undefined ? vt.joursApresFin : borneJoursApres(joursApres);
  await ecrireVideothequeOrg({ ...vt, joursAvantDebut: n, joursApresFin: apres });
  const pl = (k: number) => (k > 1 ? "s" : "");
  await recordAudit({
    entityType: "ORGANISATION", entityId: await getOrgId(), action: "UPDATE", user,
    summary: `Vidéothèque : « avant les travaux » ${n} jour${pl(n)} ouvrable${pl(n)} avant le début ; « après les travaux » ${apres} jour${pl(apres)} ouvrable${pl(apres)} après la fin`,
    changes: { delais: { from: `${vt.joursAvantDebut}/${vt.joursApresFin}`, to: `${n}/${apres}` } },
  });
  rafraichir();
  return { ok: true };
});

/**
 * Textes des vidéos de projet (avant / après les travaux) : `{prenom}`, `{lien}` (obligatoire), `{signature}`. Tout texte
 * avec un montant est REFUSÉ. Texte vide = retour au texte par défaut. N'envoie rien.
 */
export const enregistrerMessagesVideo = action({ nom: "agenda.enregistrerMessagesVideo", roles: ["ADMIN", "OFFICE"] }, () => async (user, textes: Record<string, string | null>): Promise<ResultatVideo> => {
  const actuels = await lireMessagesOrg();
  const { MESSAGES_DEFAUT } = await import("@/lib/videotheque/modele");
  const nouveaux = { ...actuels };
  for (const [m, t] of Object.entries(textes ?? {})) {
    if (!estMomentMessage(m)) return { ok: false, error: `Moment non modifiable : ${m} (seulement ${MOMENTS_MESSAGES.join(", ")}).` };
    if (t === null || !String(t).trim()) {
      nouveaux[m] = MESSAGES_DEFAUT[m];
      continue;
    }
    const err = erreurMessage(String(t), contientMontant);
    if (err) return { ok: false, error: `${LIBELLE_MOMENT[m]} : ${err}` };
    nouveaux[m] = String(t).trim();
  }
  await ecrireMessagesOrg(nouveaux);
  await recordAudit({
    entityType: "ORGANISATION", entityId: await getOrgId(), action: "UPDATE", user,
    summary: "Vidéothèque : textes des messages modifiés",
    changes: Object.fromEntries(MOMENTS_MESSAGES.filter((m) => actuels[m] !== nouveaux[m]).map((m) => [m, { from: actuels[m], to: nouveaux[m] }])),
  });
  rafraichir();
  return { ok: true };
});

/**
 * Réglage vidéo d'un dossier (phase 3 VID) : `videosAuto` (non = AUCUNE vidéo automatique, quel que soit le moment ;
 * l'envoi manuel reste possible avec l'approbation) et `typeForce` (INTERIEUR | EXTERIEUR | "" = déduit du dossier).
 * Projet : videosAuto va sur le CLIENT du projet, le type sur le projet. Lead : les deux sur le lead. N'envoie rien.
 */
export const reglerVideosDossier = action({ nom: "agenda.reglerVideosDossier", roles: ["ADMIN", "OFFICE"] }, () => async (
  user,
  cible: { leadId?: string | null; projectId?: string | null },
  reglage: { videosAuto?: boolean | null; typeForce?: string | null },
): Promise<ResultatVideo> => {
  const projectId = (cible?.projectId ?? "").trim() || null;
  const leadId = projectId ? null : (cible?.leadId ?? "").trim() || null;
  if (!projectId && !leadId) return { ok: false, error: "Projet ou lead requis." };
  const tf = reglage?.typeForce === undefined ? undefined : (reglage.typeForce ?? "").trim();
  if (tf && !estTypeProjet(tf)) return { ok: false, error: "Type invalide (INTERIEUR, EXTERIEUR, ou vide pour déduire)." };
  const auto = typeof reglage?.videosAuto === "boolean" ? reglage.videosAuto : undefined;
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { db } = await prismaOrg();
  const changements: string[] = [];
  if (projectId) {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true, typeVideoForce: true, client: { select: { videosAuto: true } } } });
    if (!p) return { ok: false, error: "Projet introuvable." };
    if (tf !== undefined) {
      await db.project.update({ where: { id: projectId }, data: { typeVideoForce: tf || null } });
      changements.push(`type ${p.typeVideoForce ?? "déduit"} → ${tf || "déduit"}`);
    }
    if (auto !== undefined) {
      await db.client.update({ where: { id: p.clientId }, data: { videosAuto: auto } });
      changements.push(`vidéos automatiques du client ${p.client.videosAuto ? "oui" : "non"} → ${auto ? "oui" : "non"}`);
    }
  } else {
    const l = await db.lead.findUnique({ where: { id: leadId as string }, select: { videosAuto: true, typeVideoForce: true, clientId: true } });
    if (!l) return { ok: false, error: "Lead introuvable." };
    await db.lead.update({ where: { id: leadId as string }, data: { ...(tf !== undefined ? { typeVideoForce: tf || null } : {}), ...(auto !== undefined ? { videosAuto: auto } : {}) } });
    if (auto === false && l.clientId) await db.client.update({ where: { id: l.clientId }, data: { videosAuto: false } });
    if (tf !== undefined) changements.push(`type ${l.typeVideoForce ?? "déduit"} → ${tf || "déduit"}`);
    if (auto !== undefined) changements.push(`vidéos automatiques ${l.videosAuto ? "oui" : "non"} → ${auto ? "oui" : "non"}`);
  }
  if (!changements.length) return { ok: false, error: "Rien à changer (videosAuto ou typeForce)." };
  await recordAudit({
    entityType: projectId ? "PROJECT" : "LEAD", entityId: (projectId ?? leadId) as string, action: "UPDATE", user,
    summary: `Vidéos : ${changements.join(" ; ")}`,
  });
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return { ok: true };
});

/**
 * « Envoyer maintenant » : la vidéo du moment et du type choisis, au client du projet (ou au lead), sur son canal
 * principal (texto, sinon courriel). Entre 20 h et 9 h : reportée au prochain 9 h. Jamais de prix dans le texte.
 */
export const envoyerVideoMaintenant = action({ nom: "agenda.envoyerVideoMaintenant", roles: ["ADMIN", "OFFICE"] }, () => async (
  user,
  cible: { leadId?: string | null; projectId?: string | null },
  moment: string,
  type: string = "",
): Promise<ResultatVideo> => {
  if (!estMoment(moment)) return { ok: false, error: "Moment invalide." };
  if (type && !estTypeProjet(type)) return { ok: false, error: "Type invalide (INTERIEUR ou EXTERIEUR)." };
  const projectId = (cible?.projectId ?? "").trim() || null;
  const leadId = projectId ? null : (cible?.leadId ?? "").trim() || null;
  if (!projectId && !leadId) return { ok: false, error: "Projet ou lead requis." };
  const r = await envoyerVideoManuel({ moment, projectId, leadId, type: estTypeProjet(type) ? type : null, userId: user.id });
  if (!r.ok) return { ok: false, error: r.error };
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return { ok: true, id: r.envoiId, a: r.a, canal: r.canal, planifie: r.planifie };
});

/**
 * Envoi manuel d'une vidéo (connecteur : video_envoyer, approbation de l'admin) : comme envoyerVideoMaintenant, avec
 * `documentId` (une autre vidéo de Fichiers que celle de la case) et `forcer` (renvoyer une vidéo déjà partie pour ce
 * dossier et ce moment ; sans lui, refusé).
 */
export const envoyerVideoDossier = action({ nom: "agenda.envoyerVideo", roles: ["ADMIN", "OFFICE"] }, () => async (
  user,
  cible: { leadId?: string | null; projectId?: string | null },
  moment: string,
  options: { type?: string | null; documentId?: string | null; forcer?: boolean } = {},
): Promise<ResultatVideo> => {
  if (!estMoment(moment)) return { ok: false, error: "Moment invalide." };
  const type = (options?.type ?? "").trim();
  if (type && !estTypeProjet(type)) return { ok: false, error: "Type invalide (INTERIEUR ou EXTERIEUR)." };
  const projectId = (cible?.projectId ?? "").trim() || null;
  const leadId = projectId ? null : (cible?.leadId ?? "").trim() || null;
  if (!projectId && !leadId) return { ok: false, error: "Projet ou lead requis." };
  if (!options?.forcer) {
    const deja = await envoiExistant({ projectId, leadId }, moment);
    if (deja) return { ok: false, error: `Cette vidéo est déjà ${deja.statut === "PLANIFIE" ? "prévue" : "partie"} pour ce dossier (le ${deja.quand.toISOString().slice(0, 10)}). Utiliser forcer pour la renvoyer.` };
  }
  const documentId = (options?.documentId ?? "").trim() || null;
  const r = await envoyerVideoManuel({ moment, projectId, leadId, type: estTypeProjet(type) ? type : null, documentId, userId: user.id });
  if (!r.ok) return { ok: false, error: r.error };
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return { ok: true, id: r.envoiId, a: r.a, canal: r.canal, planifie: r.planifie };
});

/**
 * Aperçu d'un envoi, SANS rien envoyer (bouton « Envoyer maintenant » des fiches, outil video_apercu_envoi, et aperçu
 * joint à la demande d'approbation de video_envoyer) : même fonction serveur partout.
 */
export const apercuEnvoiVideoDossier = action({ nom: "agenda.apercuEnvoiVideo", roles: ["ADMIN", "OFFICE"] }, () => async (
  _user,
  cible: { leadId?: string | null; projectId?: string | null },
  moment: string,
  options: { type?: string | null; documentId?: string | null; forcer?: boolean } = {},
) => {
  if (!estMoment(moment)) return { ok: false as const, error: "Moment invalide (AVANT_RENCONTRE, AVANT_TRAVAUX ou APRES_TRAVAUX)." };
  const type = (options?.type ?? "").trim();
  if (type && !estTypeProjet(type)) return { ok: false as const, error: "Type invalide (INTERIEUR ou EXTERIEUR)." };
  const projectId = (cible?.projectId ?? "").trim() || null;
  const leadId = projectId ? null : (cible?.leadId ?? "").trim() || null;
  if (!projectId && !leadId) return { ok: false as const, error: "projectId ou leadId requis." };
  return apercuEnvoiVideo({ moment, projectId, leadId, type: estTypeProjet(type) ? type : null, documentId: (options?.documentId ?? "").trim() || null, forcer: !!options?.forcer });
});
