import { invaliderCacheOrganisation } from "@/lib/cache/organisation";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { reglagesDe } from "@/lib/reglages";
import { enregistrerIntegration, etatIntegration } from "@/lib/integrations/coffre";
import { basePostiz, type BasePostiz, type RequetesPostiz } from "./base";
import {
  CLE_ESPACE_POSTIZ,
  POSTIZ_API_INTERNE,
  POSTIZ_URL_PUBLIQUE,
  courrielValide,
  genererCleApi,
  genererMotDePasse,
  lireFiche,
  marqueurEspace,
  nomEspace,
  normaliserCourriel,
  nouvelIdPostiz,
  type FicheEspacePostiz,
} from "./espace-pur";

/**
 * Espace Postiz PAR ENTREPRISE (lot I2, chantiers/integrations/PLAN-INTEGRATIONS.md) sur l'instance commune
 * auto-hébergée (POSTIZ_PUBLIC_URL). Le CRM crée lui-même, dans la base de Postiz et en UNE transaction :
 *   Organization (marqueur « battlefield:<org> » dans description, clé d'API aléatoire)
 *   + User LOCAL (courriel d'un ADMIN de l'entreprise, mot de passe aléatoire bcrypt, jamais super-administrateur)
 *   + UserOrganization (rôle SUPERADMIN = propriétaire de CET espace seulement).
 * Puis la clé est rangée CHIFFRÉE dans le coffre de l'entreprise (integration:postiz) et la fiche (sans secret) dans
 * le réglage « postiz:espace ». Idempotent (marqueur + verrou consultatif). JAMAIS pour l'opératrice (Exemple : .env).
 * Le mot de passe n'est renvoyé qu'une fois, à l'appelant (affiché une fois) ; il n'est rangé nulle part en clair.
 */

export class EspacePostizRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EspacePostizRefuse";
  }
}

export const MESSAGE_POSTIZ_DESACTIVE =
  "Création d'espace Postiz désactivée : POSTIZ_DATABASE_URL n'est pas configurée sur le serveur.";
const MESSAGE_OPERATRICE = "L'organisation opératrice utilise le Postiz du serveur : aucun espace à créer.";

export interface Auteur {
  id: string;
  nom?: string | null;
}

const estOperatrice = async (orgId: string): Promise<boolean> => {
  if (orgId === ORG_OPERATEUR_ID) return true;
  const o = await prisma.organization.findUnique({ where: { id: orgId }, select: { estOperateur: true } });
  if (!o) throw new EspacePostizRefuse("Entreprise introuvable.");
  return o.estOperateur;
};

const urlApi = () => (process.env.POSTIZ_API_URL?.trim() || POSTIZ_API_INTERNE).replace(/\/$/, "");
const urlPublique = () => (process.env.POSTIZ_PUBLIC_URL?.trim() || POSTIZ_URL_PUBLIQUE).replace(/\/$/, "");

/** Administrateurs (membres ADMIN actifs, hors personnel de la plateforme), du plus ancien au plus récent. */
export async function administrateurs(orgId: string): Promise<{ email: string; name: string }[]> {
  const m = await prisma.membership.findMany({
    where: { organizationId: orgId, role: "ADMIN", actif: true, user: { active: true, platformRole: null } },
    orderBy: { createdAt: "asc" },
    select: { user: { select: { email: true, name: true } } },
  });
  return m.map((x) => x.user);
}

export async function lireFicheEspace(orgId: string): Promise<FicheEspacePostiz | null> {
  return lireFiche(await reglagesDe(orgId).lire(CLE_ESPACE_POSTIZ));
}

export interface EtatEspacePostiz {
  operatrice: boolean;
  /** POSTIZ_DATABASE_URL présente : création et nouveau mot de passe possibles. */
  disponible: boolean;
  /** Fiche de l'espace créé par le CRM (sans secret). */
  fiche: FicheEspacePostiz | null;
  /** Une configuration Postiz est rangée dans le coffre (espace créé ou saisie manuelle). */
  configuree: boolean;
  urlPublique: string;
}

/** État pour l'écran (console, Réglages) : rien n'est déchiffré, aucun secret. */
export async function etatEspacePostiz(orgId: string): Promise<EtatEspacePostiz> {
  const operatrice = await estOperatrice(orgId);
  if (operatrice) return { operatrice, disponible: false, fiche: null, configuree: true, urlPublique: urlPublique() };
  const [fiche, etat] = await Promise.all([lireFicheEspace(orgId), etatIntegration(orgId, "postiz", { apercu: false })]);
  return { operatrice, disponible: basePostiz() !== null, fiche, configuree: etat.configuree, urlPublique: urlPublique() };
}

/**
 * Menu, /publier et connecteur Claude : l'entreprise a-t-elle SON Postiz (coffre) ? Opératrice : toujours (son .env).
 * En cas de panne de lecture : non (fermé par défaut).
 */
export async function espacePostizConfigure(orgId: string): Promise<boolean> {
  if (orgId === ORG_OPERATEUR_ID) return true;
  try {
    return (await etatIntegration(orgId, "postiz", { apercu: false })).configuree;
  } catch {
    return false;
  }
}

/** Ligne du journal de l'entreprise (visible par elle), sans secret. */
export async function journaliserEspace(orgId: string, par: Auteur, resume: string): Promise<void> {
  await prismaPourOrg(prisma, orgId).auditLog.create({
    data: { organizationId: orgId, entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", userId: par.id, userName: (par.nom ?? "—").slice(0, 200), summary: resume },
  });
}

export interface ResultatCreation {
  /** Espace créé à l'instant (false = il existait déjà : rien de neuf côté Postiz). */
  cree: boolean;
  courriel: string;
  /** Mot de passe du compte créé : À AFFICHER UNE FOIS. null = compte existant ou déjà créé avant. */
  motDePasse: string | null;
  compteExistant: boolean;
}

interface LigneOrg { id: string; apiKey: string | null }
interface LigneUser { id: string; isSuperAdmin: boolean; deletedAt: Date | null }

async function verrou(q: RequetesPostiz, cle: string): Promise<void> {
  await q.lire(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${cle}))::text AS v`);
}

/** Aucun super-administrateur de Postiz dans l'espace (sinon sa clé ouvrirait l'API « x-postiz-org » sur tous les espaces). */
async function exigerSansSuperAdmin(q: RequetesPostiz, postizOrgId: string): Promise<void> {
  const r = await q.lire<{ n: number }>(Prisma.sql`
    SELECT count(*)::int AS n FROM "UserOrganization" uo JOIN "User" u ON u.id = uo."userId"
    WHERE uo."organizationId" = ${postizOrgId} AND u."isSuperAdmin" = true`);
  if ((r[0]?.n ?? 0) > 0) throw new EspacePostizRefuse("Un super-administrateur de Postiz est membre de cet espace : création annulée.");
}

/**
 * Crée (ou retrouve) l'espace Postiz de l'entreprise et range sa clé dans le coffre. `courriel` : celui d'un ADMIN de
 * l'entreprise (défaut : le plus ancien). `base` injectable (tests : copie jetable de Postiz).
 */
export async function creerEspacePostiz(orgId: string, par: Auteur, opts: { courriel?: string | null; base?: BasePostiz | null } = {}): Promise<ResultatCreation> {
  if (await estOperatrice(orgId)) throw new EspacePostizRefuse(MESSAGE_OPERATRICE);
  const base = opts.base === undefined ? basePostiz() : opts.base;
  if (!base) throw new EspacePostizRefuse(MESSAGE_POSTIZ_DESACTIVE);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { nom: true } });

  const admins = await administrateurs(orgId);
  if (!admins.length) throw new EspacePostizRefuse("L'entreprise n'a aucun administrateur actif : impossible de créer son compte Postiz.");
  const demande = opts.courriel ? normaliserCourriel(opts.courriel) : null;
  const admin = demande ? admins.find((a) => normaliserCourriel(a.email) === demande) : admins[0];
  if (!admin) throw new EspacePostizRefuse("Ce courriel n'est pas celui d'un administrateur de l'entreprise.");
  const courriel = normaliserCourriel(admin.email);
  if (!courrielValide(courriel)) throw new EspacePostizRefuse("Courriel de l'administrateur invalide.");

  const ficheAvant = await lireFicheEspace(orgId);
  const etatCoffre = await etatIntegration(orgId, "postiz", { apercu: false });
  if (etatCoffre.configuree && !ficheAvant) {
    throw new EspacePostizRefuse("Une configuration Postiz saisie à la main existe déjà pour cette entreprise : la retirer d'abord (Réglages → Intégrations).");
  }

  const marqueur = marqueurEspace(orgId);
  const r = await base.transaction(async (q) => {
    await verrou(q, marqueur);
    let cree = false;
    let [espace] = await q.lire<LigneOrg>(Prisma.sql`
      SELECT id, "apiKey" FROM "Organization" WHERE description = ${marqueur} AND "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1`);
    if (!espace) {
      espace = { id: nouvelIdPostiz(), apiKey: genererCleApi() };
      await q.ecrire(Prisma.sql`
        INSERT INTO "Organization" (id, name, description, "apiKey", "allowTrial", "isTrailing", "createdAt", "updatedAt")
        VALUES (${espace.id}, ${nomEspace(org.nom)}, ${marqueur}, ${espace.apiKey}, true, true, now(), now())`);
      cree = true;
    } else if (!espace.apiKey) {
      espace.apiKey = genererCleApi();
      await q.ecrire(Prisma.sql`UPDATE "Organization" SET "apiKey" = ${espace.apiKey}, "updatedAt" = now() WHERE id = ${espace.id}`);
    }

    // Espace déjà peuplé (création antérieure) : on garde son compte, aucun nouveau mot de passe.
    const [membre] = await q.lire<{ id: string }>(Prisma.sql`
      SELECT u.id FROM "UserOrganization" uo JOIN "User" u ON u.id = uo."userId"
      WHERE uo."organizationId" = ${espace.id} AND uo.disabled = false AND u."deletedAt" IS NULL ORDER BY uo."createdAt" LIMIT 1`);
    let userId: string;
    let motDePasse: string | null = null;
    let compteExistant = ficheAvant?.compteExistant ?? false;
    if (membre) {
      userId = membre.id;
    } else {
      const [u] = await q.lire<LigneUser>(Prisma.sql`
        SELECT id, "isSuperAdmin", "deletedAt" FROM "User" WHERE lower(email) = ${courriel} AND "providerName" = 'LOCAL'::"Provider" LIMIT 1`);
      if (u) {
        if (u.deletedAt) throw new EspacePostizRefuse("Un compte Postiz supprimé porte déjà ce courriel : choisissez un autre administrateur.");
        if (u.isSuperAdmin) throw new EspacePostizRefuse("Ce courriel est celui d'un super-administrateur de Postiz : choisissez un autre administrateur.");
        userId = u.id;
        compteExistant = true;
      } else {
        userId = nouvelIdPostiz();
        motDePasse = genererMotDePasse();
        const hash = await bcrypt.hash(motDePasse, 10);
        await q.ecrire(Prisma.sql`
          INSERT INTO "User" (id, email, password, "providerName", "providerId", name, "isSuperAdmin", timezone, activated, "createdAt", "updatedAt", "lastReadNotifications", "lastOnline")
          VALUES (${userId}, ${courriel}, ${hash}, 'LOCAL'::"Provider", '', ${admin.name.slice(0, 120) || null}, false, 0, true, now(), now(), now(), now())`);
        compteExistant = false;
      }
      await q.ecrire(Prisma.sql`
        INSERT INTO "UserOrganization" (id, "userId", "organizationId", role, disabled, "createdAt", "updatedAt")
        VALUES (${nouvelIdPostiz()}, ${userId}, ${espace.id}, 'SUPERADMIN'::"Role", false, now(), now())
        ON CONFLICT ("userId", "organizationId") DO UPDATE SET disabled = false, "updatedAt" = now()`);
    }
    await exigerSansSuperAdmin(q, espace.id);
    return { postizOrgId: espace.id, apiKey: espace.apiKey!, userId, motDePasse, compteExistant, cree };
  });

  await enregistrerIntegration(orgId, "postiz", { apiUrl: urlApi(), apiKey: r.apiKey, publicUrl: urlPublique() }, { id: par.id, nom: par.nom ?? null });
  const fiche: FicheEspacePostiz = {
    v: 1,
    postizOrgId: r.postizOrgId,
    postizUserId: r.userId,
    courriel: ficheAvant && ficheAvant.postizUserId === r.userId ? ficheAvant.courriel : courriel,
    creeLe: ficheAvant?.creeLe ?? new Date().toISOString(),
    creeParNom: ficheAvant?.creeParNom ?? par.nom ?? null,
    compteExistant: r.compteExistant,
    motDePasseReinitialiseLe: ficheAvant?.motDePasseReinitialiseLe ?? null,
  };
  await reglagesDe(orgId).ecrire(CLE_ESPACE_POSTIZ, JSON.stringify(fiche));
  invaliderCacheOrganisation(orgId, "*"); // statistiques des réseaux : relues depuis le nouvel espace
  return { cree: r.cree, courriel: fiche.courriel, motDePasse: r.motDePasse, compteExistant: r.compteExistant };
}

/**
 * Nouveau mot de passe du compte Postiz de l'entreprise (renvoyé UNE fois). Refusé pour un compte qui existait avant
 * l'espace ou qui est membre d'un autre espace : on ne touche jamais au mot de passe d'un compte qui ouvre autre chose.
 */
export async function reinitialiserMotDePassePostiz(orgId: string, opts: { base?: BasePostiz | null } = {}): Promise<{ courriel: string; motDePasse: string }> {
  if (await estOperatrice(orgId)) throw new EspacePostizRefuse(MESSAGE_OPERATRICE);
  const base = opts.base === undefined ? basePostiz() : opts.base;
  if (!base) throw new EspacePostizRefuse(MESSAGE_POSTIZ_DESACTIVE);
  const fiche = await lireFicheEspace(orgId);
  if (!fiche) throw new EspacePostizRefuse("Aucun espace Postiz créé pour cette entreprise.");
  if (fiche.compteExistant) throw new EspacePostizRefuse("Ce compte Postiz existait avant l'espace : son mot de passe se change dans Postiz (« Mot de passe oublié »).");
  const motDePasse = genererMotDePasse();
  const hash = await bcrypt.hash(motDePasse, 10);
  await base.transaction(async (q) => {
    const [u] = await q.lire<LigneUser>(Prisma.sql`SELECT id, "isSuperAdmin", "deletedAt" FROM "User" WHERE id = ${fiche.postizUserId}`);
    if (!u || u.deletedAt) throw new EspacePostizRefuse("Le compte Postiz de l'entreprise est introuvable : recréez l'espace depuis la console.");
    if (u.isSuperAdmin) throw new EspacePostizRefuse("Compte super-administrateur de Postiz : refusé.");
    const autres = await q.lire<{ n: number }>(Prisma.sql`
      SELECT count(*)::int AS n FROM "UserOrganization" WHERE "userId" = ${u.id} AND "organizationId" <> ${fiche.postizOrgId}`);
    if ((autres[0]?.n ?? 0) > 0) throw new EspacePostizRefuse("Ce compte Postiz ouvre aussi un autre espace : mot de passe non modifié.");
    const membre = await q.lire<{ n: number }>(Prisma.sql`
      SELECT count(*)::int AS n FROM "UserOrganization" WHERE "userId" = ${u.id} AND "organizationId" = ${fiche.postizOrgId}`);
    if ((membre[0]?.n ?? 0) !== 1) throw new EspacePostizRefuse("Le compte Postiz n'est plus membre de l'espace de l'entreprise.");
    await q.ecrire(Prisma.sql`UPDATE "User" SET password = ${hash}, "updatedAt" = now() WHERE id = ${u.id}`);
  });
  await reglagesDe(orgId).ecrire(CLE_ESPACE_POSTIZ, JSON.stringify({ ...fiche, motDePasseReinitialiseLe: new Date().toISOString() }));
  return { courriel: fiche.courriel, motDePasse };
}
