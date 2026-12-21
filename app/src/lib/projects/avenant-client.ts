/**
 * Avenant signé en ligne par le client.
 *
 * Le bureau chiffre l'avenant (lib/projects/terrain.ts), puis l'ENVOIE : courriel SANS montant avec le lien de la page
 * de suivi du projet (/suivi/<projet>/<sig>), où le client lit la description, le montant (avant taxes, taxes, total)
 * et les jours ajoutés, puis SIGNE (nom + signature tracée) ou REFUSE (raison). Signé → ACCEPTE : il compte dans le
 * revenu et les versements du projet (lib/projects/revenu.ts, versements.ts), tâche + texto à l'équipe. La fin du projet
 * n'est jamais repoussée toute seule (bouton de la fiche, comme avant).
 *
 * Accès public : jeton HMAC du PROJET (le même que la page de suivi) ET avenant de CE projet au statut ENVOYE. Un avenant
 * signé ne se modifie plus (corriger = nouvel avenant) ; le prix ne paraît que sur la page, jamais dans un courriel ou
 * un texto.
 *
 * L6-06 (téléphone) : un rôle des finances peut aussi PRÉSENTER l'avenant au client sur place (`presenterAvenantSurPlace`,
 * aucun envoi) ; le client signe sur l'appareil de l'équipe (/m/avenant/<id>) par la même route publique.
 */
import { ignorerErreur } from "@/lib/journal";
import { randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { publicSuiviUrl } from "@/lib/public-link";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { taxesSur } from "@/lib/soumission-choix";
import { jourQuebec, type Jour } from "./calendrier";

export interface AvenantClient {
  id: string;
  numero: string;
  description: string;
  impactJours: number;
  ht: number;
  tps: number;
  tvq: number;
  total: number;
  etat: "a_signer" | "signe" | "refuse";
  envoyeLe: Jour | null;
  signeLe: Jour | null;
  signePar: string | null;
}

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Ce que le client voit d'un avenant. PUR. */
export function vueAvenantClient(a: { id: string; numero: string; description: string; montant: number; impactEcheancierJours: number; status: string; envoyeLe: Date | null; signedAt: Date | null; signedName: string | null }): AvenantClient {
  const t = taxesSur(a.montant);
  return {
    id: a.id,
    numero: a.numero,
    description: a.description,
    impactJours: a.impactEcheancierJours,
    ht: t.ht,
    tps: t.tps,
    tvq: t.tvq,
    total: t.ttc,
    etat: a.status === "ACCEPTE" ? "signe" : a.status === "REFUSE" ? "refuse" : "a_signer",
    envoyeLe: a.envoyeLe ? jourQuebec(a.envoyeLe) : null,
    signeLe: a.signedAt ? jourQuebec(a.signedAt) : null,
    signePar: a.signedName,
  };
}

/** Peut-on envoyer cet avenant au client ? PUR. */
export function envoiAvenantPermis(a: { status: string; signedAt: Date | null; description: string }): string | null {
  if (a.signedAt) return "Cet avenant est déjà signé par le client.";
  if (a.status === "ACCEPTE") return "Cet avenant est déjà accepté.";
  if (!a.description.trim()) return "Décris les travaux de l'avenant avant de l'envoyer.";
  return null;
}

/**
 * L6-06 — peut-on faire signer cet avenant SUR PLACE (téléphone ou tablette de l'équipe tendu au client) ? PUR.
 * Mêmes refus que l'envoi, et un avenant à 0 $ n'est présenté que si l'on confirme « sans frais » (sinon un imprévu
 * pas encore chiffré se signerait gratuit par erreur).
 */
export function presentationSurPlacePermise(a: { status: string; signedAt: Date | null; description: string; montant: number }, o: { sansFrais: boolean }): string | null {
  const refus = envoiAvenantPermis(a);
  if (refus) return refus;
  if (!Number.isFinite(a.montant) || a.montant < 0) return "Montant invalide.";
  if (a.montant === 0 && !o.sansFrais) return "Chiffre l'avenant avant de le faire signer (ou confirme qu'il est sans frais).";
  return null;
}

/**
 * L6-06 — présente l'avenant au client sur place : ENVOYE (date d'envoi gardée si déjà envoyé), SANS courriel ni texto.
 * La signature passe ensuite par la même route que la page de suivi (même réservation atomique, même texto à l'équipe).
 */
export async function presenterAvenantSurPlace(avenantId: string, o: { parNom: string; sansFrais: boolean }): Promise<{ ok: true; projectId: string; numero: string } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const a = await db.changeOrder.findUnique({ where: { id: avenantId }, select: { id: true, numero: true, projectId: true, status: true, signedAt: true, description: true, montant: true, envoyeLe: true } });
  if (!a) return { ok: false, error: "Avenant introuvable." };
  const refus = presentationSurPlacePermise({ ...a, montant: Number(a.montant) }, { sansFrais: o.sansFrais });
  if (refus) return { ok: false, error: refus };
  const pris = await db.changeOrder.updateMany({
    where: { id: a.id, signedAt: null, status: { not: "ACCEPTE" } },
    data: { status: "ENVOYE", envoyeLe: a.status === "ENVOYE" && a.envoyeLe ? a.envoyeLe : new Date(), refuseLe: null, refusNote: null },
  });
  if (!pris.count) return { ok: false, error: "Cet avenant est déjà signé." };
  await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Avenant ${a.numero} présenté au client pour signature sur place par ${o.parNom}.`, projectId: a.projectId } });
  return { ok: true, projectId: a.projectId, numero: a.numero };
}

/** L6-06 — l'avenant tel que le client le signe sur place (écran /m/avenant/<id>). null : introuvable. */
export async function avenantPourSignatureSurPlace(avenantId: string): Promise<{ projectId: string; nomProjet: string; vue: AvenantClient; aSigner: boolean } | null> {
  const { db } = await prismaOrg();
  const a = await db.changeOrder.findUnique({
    where: { id: avenantId },
    select: { id: true, numero: true, description: true, montant: true, impactEcheancierJours: true, status: true, envoyeLe: true, signedAt: true, signedName: true, projectId: true, project: { select: { name: true } } },
  });
  if (!a) return null;
  const vue = vueAvenantClient({ ...a, montant: Number(a.montant) });
  return { projectId: a.projectId, nomProjet: a.project.name, vue, aSigner: a.status === "ENVOYE" && !!a.envoyeLe && !a.signedAt };
}

/**
 * Avenants montrés au client sur sa page de suivi : ceux qui lui ont été ENVOYÉS (à signer) et ceux qu'il a signés en
 * ligne. Jamais un brouillon, ni un avenant accepté à la main par le bureau sans passer par lui.
 */
export async function avenantsPourClient(projectId: string): Promise<AvenantClient[]> {
  const { db } = await prismaOrg();
  const l = await db.changeOrder.findMany({
    where: { projectId, OR: [{ status: "ENVOYE", envoyeLe: { not: null } }, { status: "ACCEPTE", signedAt: { not: null } }] },
    orderBy: { createdAt: "asc" },
    select: { id: true, numero: true, description: true, montant: true, impactEcheancierJours: true, status: true, envoyeLe: true, signedAt: true, signedName: true },
  });
  return l.map((a) => vueAvenantClient({ ...a, montant: Number(a.montant) }));
}

type Echec = { ok: false; error: string; code: number };

/**
 * Signature du client (route publique, jeton du projet déjà vérifié). Réservation ATOMIQUE : ENVOYE → ACCEPTE une seule
 * fois. `totalAttendu` = le total qu'il avait sous les yeux : s'il a changé entre-temps, rien n'est signé.
 */
export async function signerAvenant(projectId: string, avenantId: string, s: { nom: string; png: Buffer; ip: string | null; totalAttendu: number | null }): Promise<{ ok: true; numero: string; impactJours: number; nomProjet: string } | Echec> {
  const { db, orgId } = await prismaOrg();
  const a = await db.changeOrder.findFirst({
    where: { id: avenantId, projectId },
    select: { id: true, numero: true, montant: true, status: true, envoyeLe: true, signedAt: true, impactEcheancierJours: true, project: { select: { name: true, clientId: true } } },
  });
  if (!a) return { ok: false, error: "Introuvable", code: 404 };
  if (a.signedAt || a.status === "ACCEPTE") return { ok: false, error: "Cet avenant est déjà signé.", code: 409 };
  if (a.status !== "ENVOYE" || !a.envoyeLe) return { ok: false, error: "Cet avenant n'est plus à signer : contactez-nous.", code: 410 };
  const total = taxesSur(Number(a.montant)).ttc;
  if (s.totalAttendu != null && Math.abs(s.totalAttendu - total) > 0.011) return { ok: false, error: "Le montant a changé : rechargez la page, puis signez de nouveau.", code: 409 };

  const { nouvelleCle, stockage } = await import("@/lib/storage");
  const cle = await nouvelleCle(`signature-avenant-${randomUUID()}.png`);
  await stockage().put(cle, s.png, "image/png");
  const pris = await db.changeOrder.updateMany({
    where: { id: a.id, projectId, status: "ENVOYE", signedAt: null },
    data: { status: "ACCEPTE", signedAt: new Date(), signedName: s.nom, signaturePath: cle, signedIp: s.ip, refuseLe: null, refusNote: null },
  });
  if (!pris.count) return { ok: false, error: "Cet avenant est déjà signé.", code: 409 };

  const jours = a.impactEcheancierJours;
  await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Avenant ${a.numero} signé en ligne par ${s.nom}.`, projectId } });
  await db.todo.create({
    data: {
      organizationId: orgId,
      titre: `Avenant ${a.numero} SIGNÉ par ${s.nom}`,
      description: `Accepté en ligne sur la page de suivi du projet « ${a.project.name} ». Il compte maintenant dans le revenu et les versements du projet.${jours > 0 ? `\nImpact prévu : ${jours} jour${jours > 1 ? "s" : ""} de plus — repousse la fin du projet depuis la fiche (bouton de l'avenant).` : ""}`,
      priorite: "HAUTE",
      statut: "A_FAIRE",
      projectId,
    },
  });
  // I6 : avenant préparé depuis le configurateur 3D → la version préparée devient la conception de référence (au mieux).
  await import("@/lib/configurateur-3d/serveur/avenant").then((m) => m.referenceApresAvenant(a.id)).catch(ignorerErreur("configurateur-avenant"));
  return { ok: true, numero: a.numero, impactJours: jours, nomProjet: a.project.name };
}

/** Refus du client (route publique, jeton du projet déjà vérifié) : ENVOYE → REFUSE avec sa raison. */
export async function refuserAvenant(projectId: string, avenantId: string, note: string): Promise<{ ok: true; numero: string; nomProjet: string } | Echec> {
  const { db, orgId } = await prismaOrg();
  const a = await db.changeOrder.findFirst({ where: { id: avenantId, projectId }, select: { id: true, numero: true, status: true, envoyeLe: true, signedAt: true, project: { select: { name: true } } } });
  if (!a) return { ok: false, error: "Introuvable", code: 404 };
  if (a.signedAt || a.status === "ACCEPTE") return { ok: false, error: "Cet avenant est déjà signé.", code: 409 };
  if (a.status !== "ENVOYE" || !a.envoyeLe) return { ok: false, error: "Cet avenant n'est plus à signer : contactez-nous.", code: 410 };
  const raison = note.replace(/\s+/g, " ").trim().slice(0, 1000);
  const pris = await db.changeOrder.updateMany({ where: { id: a.id, projectId, status: "ENVOYE", signedAt: null }, data: { status: "REFUSE", refuseLe: new Date(), refusNote: raison || null } });
  if (!pris.count) return { ok: false, error: "Cet avenant n'est plus à signer.", code: 409 };
  await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", contenu: `Avenant ${a.numero} refusé par le client${raison ? ` : « ${raison} »` : "."}`, projectId } });
  await db.todo.create({
    data: { organizationId: orgId, titre: `Avenant ${a.numero} REFUSÉ par le client`, description: `Projet « ${a.project.name} ».${raison ? `\nSa raison : ${raison}` : ""}\nÀ rappeler avant de continuer ces travaux.`, priorite: "HAUTE", statut: "A_FAIRE", projectId },
  });
  return { ok: true, numero: a.numero, nomProjet: a.project.name };
}

/** Courriel sobre « une modification à approuver » avec le lien de la page de suivi. AUCUN montant (vérifié à l'envoi). */
export async function courrielAvenant(avenantId: string): Promise<{ ok: true; projectId: string; numero: string; a: string | null; sujet: string; html: string; lien: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const av = await db.changeOrder.findUnique({
    where: { id: avenantId },
    select: { numero: true, description: true, status: true, signedAt: true, projectId: true, project: { select: { name: true, client: { select: { name: true, email: true } } } } },
  });
  if (!av) return { ok: false, error: "Avenant introuvable." };
  const refus = envoiAvenantPermis(av);
  if (refus) return { ok: false, error: refus };
  const p = av.project;
  const q = p.client.email ? null : await db.quote.findFirst({ where: { projectId: av.projectId, status: "ACCEPTE" }, orderBy: { signedAt: "desc" }, select: { lead: { select: { contacts: { select: { email: true }, orderBy: { ordre: "asc" }, take: 1 } } } } });
  const a = p.client.email ?? q?.lead?.contacts[0]?.email ?? null;
  const identite = await getIdentite();
  const prenom = p.client.name.trim().split(/\s+/)[0] || "bonjour";
  const lien = `${publicSuiviUrl(av.projectId)}#avenants`;
  return {
    ok: true,
    projectId: av.projectId,
    numero: av.numero,
    a,
    lien,
    sujet: `Une modification à approuver pour vos travaux — ${identite.nom}`,
    html:
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:620px">` +
      `<p>Bonjour ${echapper(prenom)},</p>` +
      `<p>Une modification s'ajoute à votre projet ${echapper(p.name)}. Le détail et le montant sont sur votre page de suivi : vous pouvez l'approuver en la signant en ligne, ou la refuser.</p>` +
      `<p><a href="${echapper(lien)}">Voir et approuver la modification</a></p>` +
      `<p>Nous attendons votre approbation avant de faire ces travaux. Pour toute question, répondez à ce courriel ou appelez-nous au ${echapper(telephoneSoumission(identite))}.</p>` +
      `<p>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${echapper(identite.nom)}</span></p></div>`,
  };
}

/** ENVOI RÉEL de l'avenant au client (appelé seulement à l'approbation) : courriel, puis ENVOYE + date d'envoi. */
export async function envoyerAvenant(avenantId: string): Promise<{ ok: true; a: string; projectId: string; numero: string } | { ok: false; error: string }> {
  const c = await courrielAvenant(avenantId);
  if (!c.ok) return c;
  if (!c.a) return { ok: false, error: "Le client n'a pas d'adresse courriel." };
  const { contientMontant } = await import("@/lib/courriel/transactionnels");
  if (contientMontant(c.html.replace(/<[^>]+>/g, " "))) return { ok: false, error: "Courriel refusé : il contient un montant." };
  const { db, orgId } = await prismaOrg();
  // Statut AVANT le courriel : le lien doit montrer l'avenant dès que le client clique.
  const pris = await db.changeOrder.updateMany({ where: { id: avenantId, signedAt: null, status: { not: "ACCEPTE" } }, data: { status: "ENVOYE", envoyeLe: new Date(), refuseLe: null, refusNote: null } });
  if (!pris.count) return { ok: false, error: "Cet avenant est déjà signé." };
  const { sendEmail } = await import("@/lib/gmail");
  try {
    await sendEmail({ to: c.a, subject: c.sujet, html: c.html, envoi: { categorie: "CLIENT_TRANSACTION", source: "avenant au client" } });
  } catch (e) {
    const { estEnvoiRefuse } = await import("@/lib/envoi/erreurs");
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  await db.activity.create({ data: { organizationId: orgId, type: "COURRIEL", contenu: `Avenant ${c.numero} envoyé à ${c.a} pour signature.`, projectId: c.projectId } });
  return { ok: true, a: c.a, projectId: c.projectId, numero: c.numero };
}
