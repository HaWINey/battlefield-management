/**
 * État de l'infolettre et actions de l'admin, partagées par la page Marketing & analyse → Infolettre
 * et par les liens signés du courriel d'aperçu.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";

const CLE_PAUSE = "infolettre:pause";

/** Active si INFOLETTRE_ACTIVE ≠ false et pas mise en pause depuis le CRM. */
export async function infolettreActive(): Promise<boolean> {
  if (process.env.INFOLETTRE_ACTIVE === "false") return false;
  const p = await reglagesOrg().then((r) => r.lire(CLE_PAUSE)).catch(() => null);
  return p === null;
}

export async function mettreEnPause(pause: boolean): Promise<void> {
  const reglages = await reglagesOrg();
  if (pause) await reglages.creerSiAbsent(CLE_PAUSE, new Date().toISOString());
  else await reglages.supprimer(CLE_PAUSE);
}

type Resultat = { ok: boolean; error?: string };

export async function bloquer(id: string, raison: string): Promise<Resultat> {
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id }, select: { statut: true, numero: true } });
  if (!inf) return { ok: false, error: "Infolettre introuvable." };
  if (inf.statut === "ENVOYEE") return { ok: false, error: "Trop tard : elle est déjà partie." };
  await (await prismaOrg()).db.infolettre.update({ where: { id }, data: { statut: "BLOQUEE", raisonBlocage: raison, bloqueeAt: new Date() } });
  journal.info(`[infolettre] nº ${inf.numero} bloquée (${raison})`);
  return { ok: true };
}

export async function debloquer(id: string): Promise<Resultat> {
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id } });
  if (!inf || inf.statut !== "BLOQUEE") return { ok: false, error: "Rien à débloquer." };
  if (inf.problemes.length) return { ok: false, error: "Les contrôles automatiques ont trouvé des problèmes : préparez un nouveau numéro." };
  if (inf.envoiAt.getTime() < Date.now()) return { ok: false, error: "Le moment d'envoi est passé." };
  await (await prismaOrg()).db.infolettre.update({ where: { id }, data: { statut: "PRETE", raisonBlocage: null, bloqueeAt: null } });
  const deja = await (await prismaOrg()).db.scheduledJob.findFirst({ where: { type: "INFOLETTRE_ENVOYER", status: "PENDING", payload: { path: ["infolettreId"], equals: id } } });
  if (!deja) await (await prismaOrg()).db.scheduledJob.create({ data: { organizationId: await getOrgId(), type: "INFOLETTRE_ENVOYER", runAt: inf.envoiAt, status: "PENDING", payload: { infolettreId: id } } });
  return { ok: true };
}

/**
 * « Préparer maintenant » : refait le prochain numéro (pas encore envoyé) avec de nouveaux textes.
 * L'ancien est supprimé avec son envoi planifié ; le numéro garde le même rang.
 */
export async function preparerMaintenant(): Promise<Resultat & { statut?: string }> {
  const { prochainEnvoi } = await import("@/lib/infolettre/temps");
  const envoiAt = prochainEnvoi(new Date());
  const ancien = await (await prismaOrg()).db.infolettre.findFirst({ where: { envoiAt, statut: { not: "ENVOYEE" } } });
  if (ancien) {
    await (await prismaOrg()).db.scheduledJob.updateMany({ where: { type: "INFOLETTRE_ENVOYER", status: "PENDING", payload: { path: ["infolettreId"], equals: ancien.id } }, data: { status: "CANCELLED" } });
    await (await prismaOrg()).db.infolettre.delete({ where: { id: ancien.id } });
  } else if (await (await prismaOrg()).db.infolettre.findFirst({ where: { envoiAt, statut: "ENVOYEE" } })) {
    return { ok: false, error: "Le numéro de cette semaine est déjà parti." };
  }
  const { preparerInfolettre } = await import("@/lib/infolettre/preparer");
  const statut = await preparerInfolettre({ force: true });
  return { ok: true, statut };
}

/** Envoie les 3 éditions d'un numéro à l'admin seulement (sujet « [TEST …] »), sans suivi. */
export async function envoyerTest(id: string, a: string): Promise<Resultat> {
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id } });
  const c = inf?.contenu as import("@/lib/infolettre/gabarit").ContenuInfolettre | undefined;
  if (!inf || !c?.projet) return { ok: false, error: "Ce numéro n'a pas de contenu." };
  const { EDITIONS, rendreEdition, sujetEdition } = await import("@/lib/infolettre/gabarit");
  const { adressePostale } = await import("@/lib/infolettre/preparer");
  const { sendEmail } = await import("@/lib/gmail");
  const { getIdentite } = await import("@/lib/organisation/parametres");
  const identite = await getIdentite();
  const site = identite.siteUrl ?? "#";
  const noms = { clients: "Clients", referencement: "Partenaires", soustraitants: "Sous-traitants" } as const;
  for (const e of EDITIONS) {
    await sendEmail({
      to: a,
      subject: `[TEST ${noms[e]}] ${sujetEdition(c, e)}`,
      html: rendreEdition(identite, c, e, adressePostale()).replaceAll("{salut}", "Bonjour l'admin,").replaceAll("{lien_desabonnement}", site).replaceAll("{lien_cta}", site),
      fromName: `${identite.signature} | ${identite.nom}`,
      envoi: { categorie: "INTERNE", source: "test de l'infolettre" },
    });
  }
  return { ok: true };
}
