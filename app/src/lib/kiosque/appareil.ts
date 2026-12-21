/**
 * L5-08 (vague 22) — KIOSQUE SUR UN APPAREIL DÉDIÉ, sans session de bureau (page publique /borne).
 *
 * Appairage : un ADMIN crée l'appareil (/equipe/kiosques) et reçoit un CODE D'APPAIRAGE à usage unique (8 caractères,
 * 10 min). La tablette tape ce code sur /borne : le serveur l'échange contre un JETON D'APPAREIL (32 octets aléatoires)
 * posé dans un témoin httpOnly. Le jeton n'est jamais montré à personne (ni à l'ADMIN ni au connecteur MCP) ; la base ne
 * garde que les EMPREINTES SHA-256 du code et du jeton. Révocable à tout moment (définitif).
 *
 * Périmètre du jeton, et RIEN d'autre : (1) les prénoms des employés ACTIFS à NIP de l'organisation de l'appareil ;
 * (2) l'entrée / la sortie d'un de ces employés avec SON NIP (bcrypt, celui du registre des employés). Aucun client,
 * projet, paie, taux ni coût. Pointage écrit par la même machine d'états que le téléphone (L5-04 :
 * app/api/terrain/pointage/enregistrer.ts, verrou par employé, idempotent par idClient : un réessai après une réponse
 * perdue ne bascule jamais à l'envers), méthode KIOSK, appareil noté sur l'entrée.
 *
 * Essais (réservés ATOMIQUEMENT avant bcrypt, rendus si le NIP est bon) : 5 NIP ratés / 15 min par employé ; 15 / 15 min
 * et 50 / jour (Québec) par appareil — au 50e, avis aux ADMIN et blocage jusqu'au lendemain ou au déblocage
 * (/equipe/kiosques). Employé absent de la liste servie : refusé sans compter. 10 essais de code / 15 min par IP.
 * Compteurs EN BASE (lib/securite/limite-base). POST : JSON et Origin du CRM exigés (reponses.ts, refusOrigine).
 * Sans session : l'organisation vient de la LIGNE de l'appareil (orgDeLigne), tout le travail se fait dans
 * avecOrganisation(organisation de l'appareil) — jamais getOrgId() hors contexte. Aucun appareil appairé = rien ne
 * change (l'ancienne page /kiosque reste telle quelle).
 */
import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { organisationDisponible } from "@/lib/organisation/statut";
import { etatFonction } from "@/lib/acces/garde";
import { compterTentative, fenetreFixe, limiteParFenetre } from "@/lib/securite/limite-base";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { notifier } from "@/lib/notifications/cloche";
import { secretsEgaux } from "@/lib/securite/secret";
import { ignorerErreur } from "@/lib/journal";
import {
  DUREE_CODE_MS, FENETRE_ESSAIS_MS, MAX_APPAREILS_ACTIFS, MAX_ECHECS_APPAREIL, MAX_ECHECS_APPAREIL_JOUR, MAX_ECHECS_NIP_EMPLOYE, MESSAGE_APPAREIL_BLOQUE,
  MESSAGE_APPAREIL_BLOQUE_JOUR, MESSAGE_EMPLOYE,
  MESSAGE_NIP, MESSAGE_TROP_ESSAIS, USAGE_MS, empreinte, genererCode, genererJetonAppareil, jetonBienForme, normaliserCode, prenomsAffiches,
  type DemandePointage, type ResultatPointageKiosque,
} from "./pur";
import { MESSAGE_AUCUN_ACTIF, MESSAGE_DEJA_POINTE, heureQuebecCourte } from "@/lib/timeclock/gestes";
import { enregistrerGeste } from "@/app/api/terrain/pointage/enregistrer";

export * from "./pur";

// ── Gestion (bureau, client de l'organisation) ──────────────────────────────────────────────

export class AppareilRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppareilRefuse";
  }
}

/** Crée un appareil et son 1er code d'appairage. Le code en clair n'est rendu qu'ici (à l'écran de l'ADMIN). */
export async function creerAppareil(
  db: PrismaClient,
  e: { organizationId: string; nom: string; creeParId: string },
  maintenant: Date = new Date(),
): Promise<{ id: string; code: string; expireLe: Date }> {
  const nom = (e.nom ?? "").trim().slice(0, 60);
  if (!nom) throw new AppareilRefuse("Donnez un nom à l'appareil (ex. « Tablette de la roulotte »).");
  const actifs = await db.appareilKiosque.count({ where: { organizationId: e.organizationId, revoqueLe: null } });
  if (actifs >= MAX_APPAREILS_ACTIFS) throw new AppareilRefuse(`Au plus ${MAX_APPAREILS_ACTIFS} appareils actifs : révoquez-en un d'abord.`);
  const code = genererCode();
  const expireLe = new Date(maintenant.getTime() + DUREE_CODE_MS);
  const a = await db.appareilKiosque.create({
    data: { organizationId: e.organizationId, nom, creeParId: e.creeParId, codeHash: empreinte(code), codeExpireLe: expireLe },
    select: { id: true },
  });
  return { id: a.id, code, expireLe };
}

/**
 * Nouveau code d'appairage (tablette remplacée, code expiré). Le jeton en place reste valide jusqu'au prochain
 * appairage, qui le REMPLACE (un appareil = un seul jeton). null = appareil introuvable ou révoqué.
 */
export async function nouveauCodeAppareil(db: PrismaClient, organizationId: string, id: string, maintenant: Date = new Date()): Promise<{ code: string; expireLe: Date } | null> {
  const code = genererCode();
  const expireLe = new Date(maintenant.getTime() + DUREE_CODE_MS);
  const r = await db.appareilKiosque.updateMany({ where: { id, organizationId, revoqueLe: null }, data: { codeHash: empreinte(code), codeExpireLe: expireLe } });
  return r.count ? { code, expireLe } : null;
}

/** Révoque (définitif) : le jeton ne vaut plus rien, le code en attente non plus. false = introuvable ou déjà révoqué. */
export async function revoquerAppareil(db: PrismaClient, organizationId: string, id: string, maintenant: Date = new Date()): Promise<boolean> {
  const r = await db.appareilKiosque.updateMany({ where: { id, organizationId, revoqueLe: null }, data: { revoqueLe: maintenant, codeHash: null, codeExpireLe: null } });
  return r.count > 0;
}

export interface AppareilListe {
  id: string;
  nom: string;
  appaire: boolean;
  appaireLe: Date | null;
  derniereUtilisation: Date | null;
  codeEnAttenteJusqua: Date | null;
  revoqueLe: Date | null;
  createdAt: Date;
  /** Adresse IP et navigateur de la tablette au moment de l'appairage (repère pour l'ADMIN). */
  appaireIp: string | null;
  appaireAgent: string | null;
  /** Plafond quotidien de NIP ratés atteint : bloqué jusqu'à demain ou au déblocage. */
  bloque: boolean;
}

/** Appareils de l'organisation (jamais d'empreinte rendue). */
export async function listerAppareils(db: PrismaClient, organizationId: string, maintenant: Date = new Date()): Promise<AppareilListe[]> {
  const l = await db.appareilKiosque.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, nom: true, jetonHash: true, appaireLe: true, derniereUtilisation: true, codeExpireLe: true, revoqueLe: true, createdAt: true, appaireIp: true, appaireAgent: true },
  });
  const cles = l.filter((a) => !a.revoqueLe).map((a) => compteurJour(a.id, maintenant).cle);
  const compteurs = cles.length ? await prisma.limiteCompteur.findMany({ where: { cle: { in: cles } }, select: { cle: true, compte: true } }) : [];
  const bloques = new Set(compteurs.filter((c) => c.compte >= MAX_ECHECS_APPAREIL_JOUR).map((c) => c.cle));
  return l.map((a) => ({
    id: a.id,
    nom: a.nom,
    appaire: !!a.jetonHash && !a.revoqueLe,
    appaireLe: a.appaireLe,
    derniereUtilisation: a.derniereUtilisation,
    codeEnAttenteJusqua: !a.revoqueLe && a.codeExpireLe && a.codeExpireLe > maintenant ? a.codeExpireLe : null,
    revoqueLe: a.revoqueLe,
    createdAt: a.createdAt,
    appaireIp: a.appaireIp,
    appaireAgent: a.appaireAgent,
    bloque: !a.revoqueLe && bloques.has(compteurJour(a.id, maintenant).cle),
  }));
}

/**
 * Débloque un appareil de l'organisation (ADMIN) : remet à zéro ses compteurs d'échecs (15 min et jour). Les compteurs
 * par employé restent (5 / 15 min). false = introuvable ou révoqué.
 */
export async function debloquerAppareil(db: PrismaClient, organizationId: string, id: string): Promise<boolean> {
  const a = await db.appareilKiosque.findFirst({ where: { id, organizationId, revoqueLe: null }, select: { id: true } });
  if (!a) return false;
  await prisma.limiteCompteur.deleteMany({ where: { OR: [{ cle: { startsWith: `${cleAppareil(a.id)}|` } }, { cle: { startsWith: `${cleAppareilJour(a.id)}|` } }] } });
  return true;
}

// ── Tablette (sans session) ─────────────────────────────────────────────────────────────────

export type ResultatAppairage = { ok: true; jeton: string; nom: string } | { ok: false; raison: "inconnu" | "indisponible" };

/**
 * Échange un code d'appairage contre un jeton d'appareil (usage unique : le code est effacé dans la même écriture, sous
 * condition qu'il soit encore là — deux tablettes qui tapent le même code : une seule l'obtient). « inconnu » couvre
 * aussi expiré / révoqué : la route répond la même chose.
 */
export async function echangerCode(
  codeBrut: unknown,
  maintenant: Date = new Date(),
  contexte: { ip?: string | null; agent?: string | null } = {},
): Promise<ResultatAppairage> {
  const code = normaliserCode(codeBrut);
  if (!code) return { ok: false, raison: "inconnu" };
  const h = empreinte(code);
  const organizationId = await orgDeLigne("AppareilKiosque", "codeHash", h);
  if (!organizationId) return { ok: false, raison: "inconnu" };
  if (!(await organisationDisponible(organizationId))) return { ok: false, raison: "indisponible" };
  return avecOrganisation(organizationId, async (): Promise<ResultatAppairage> => {
    const db = prismaPourOrg(prisma, organizationId);
    const a = await db.appareilKiosque.findFirst({ where: { codeHash: h }, select: { id: true, nom: true, codeHash: true, codeExpireLe: true, revoqueLe: true } });
    if (!a || !a.codeHash || !secretsEgaux(a.codeHash, h) || a.revoqueLe || !a.codeExpireLe || a.codeExpireLe <= maintenant) return { ok: false, raison: "inconnu" };
    const jeton = genererJetonAppareil();
    const r = await db.appareilKiosque.updateMany({
      where: { id: a.id, codeHash: h, revoqueLe: null },
      data: {
        jetonHash: empreinte(jeton), codeHash: null, codeExpireLe: null, appaireLe: maintenant, derniereUtilisation: maintenant,
        appaireIp: contexte.ip?.slice(0, 64) || null, appaireAgent: contexte.agent?.slice(0, 300) || null,
      },
    });
    if (!r.count) return { ok: false, raison: "inconnu" };
    return { ok: true, jeton, nom: a.nom };
  });
}

export interface AppareilVerifie {
  id: string;
  nom: string;
  organizationId: string;
}

export type VerificationAppareil =
  | { ok: true; appareil: AppareilVerifie }
  | { ok: false; raison: "inconnu" | "revoque" | "indisponible" | "fonction" };

/** Vérifie le jeton du témoin. Relu à CHAQUE appel : révoqué, entreprise bloquée ou pointage hors forfait = refus. */
export async function verifierAppareil(jeton: unknown, maintenant: Date = new Date()): Promise<VerificationAppareil> {
  if (!jetonBienForme(jeton)) return { ok: false, raison: "inconnu" };
  const h = empreinte(jeton);
  const organizationId = await orgDeLigne("AppareilKiosque", "jetonHash", h);
  if (!organizationId) return { ok: false, raison: "inconnu" };
  if (!(await organisationDisponible(organizationId))) return { ok: false, raison: "indisponible" };
  return avecOrganisation(organizationId, async (): Promise<VerificationAppareil> => {
    const db = prismaPourOrg(prisma, organizationId);
    const a = await db.appareilKiosque.findFirst({ where: { jetonHash: h }, select: { id: true, nom: true, jetonHash: true, revoqueLe: true, derniereUtilisation: true } });
    if (!a || !a.jetonHash || !secretsEgaux(a.jetonHash, h)) return { ok: false, raison: "inconnu" };
    if (a.revoqueLe) return { ok: false, raison: "revoque" };
    if ((await etatFonction("pointage", organizationId)) !== "permis") return { ok: false, raison: "fonction" };
    if (!a.derniereUtilisation || maintenant.getTime() - a.derniereUtilisation.getTime() > USAGE_MS) {
      await db.appareilKiosque.update({ where: { id: a.id }, data: { derniereUtilisation: maintenant } }).catch(ignorerErreur("kiosque.appareil"));
    }
    return { ok: true, appareil: { id: a.id, nom: a.nom, organizationId } };
  });
}

/** Prénoms des employés actifs à NIP de l'organisation de l'appareil (rien d'autre). */
export async function employesDuKiosque(appareil: AppareilVerifie): Promise<{ id: string; prenom: string }[]> {
  return avecOrganisation(appareil.organizationId, async () => {
    const db = prismaPourOrg(prisma, appareil.organizationId);
    const l = await db.resource.findMany({
      where: { type: "EMPLOYE", actif: true, pinHash: { not: null } },
      select: { id: true, nom: true },
      take: 300,
    });
    return prenomsAffiches(l);
  });
}

const cleNip = (resourceId: string) => `kiosque:nip:${resourceId}`;
const cleAppareil = (appareilId: string) => `kiosque:appareil:${appareilId}`;
const cleAppareilJour = (appareilId: string) => `kiosque:appareil-jour:${appareilId}`;

/** Compteur du jour (heure de Québec) d'un appareil : clé complète et fin (au plus tard 26 h plus tard, purgé ensuite). */
function compteurJour(appareilId: string, maintenant: Date): { cle: string; expireAt: Date } {
  return { cle: `${cleAppareilJour(appareilId)}|${aujourdhuiQuebec(maintenant)}`, expireAt: new Date(maintenant.getTime() + 26 * 3_600_000) };
}

/** Rend un essai réservé (succès, ou essai refusé avant toute comparaison) : décrément, jamais sous zéro. */
async function rendreEssai(cleComplete: string): Promise<void> {
  await prisma.limiteCompteur.updateMany({ where: { cle: cleComplete, compte: { gt: 0 } }, data: { compte: { decrement: 1 } } }).catch(ignorerErreur("kiosque.essais"));
}

/**
 * Réserve l'essai AVANT bcrypt, atomiquement (INSERT … ON CONFLICT … RETURNING de lib/securite/limite-base), sur les
 * trois compteurs : employé (5 / 15 min), appareil (15 / 15 min), appareil par jour (50). Cent requêtes simultanées ne
 * testent donc jamais plus de NIP que la limite. Refus : les réservations encore sous leur limite sont rendues (l'essai
 * n'a rien testé) ; celles au-delà restent (un compteur dépassé ne redescend jamais sous sa limite par ce chemin).
 */
async function reserverEssai(appareilId: string, resourceId: string, maintenant: Date): Promise<{ ok: true; cles: string[]; compteJour: number } | { ok: false; error: string }> {
  const fenetre = fenetreFixe(FENETRE_ESSAIS_MS, maintenant.getTime()).suffixe;
  const jour = compteurJour(appareilId, maintenant);
  const [nip, app, parJour] = await Promise.all([
    limiteParFenetre(cleNip(resourceId), MAX_ECHECS_NIP_EMPLOYE, FENETRE_ESSAIS_MS, maintenant.getTime()),
    limiteParFenetre(cleAppareil(appareilId), MAX_ECHECS_APPAREIL, FENETRE_ESSAIS_MS, maintenant.getTime()),
    compterTentative(jour.cle, MAX_ECHECS_APPAREIL_JOUR, jour.expireAt),
  ]);
  const reservees = [
    { r: nip, cle: `${cleNip(resourceId)}|${fenetre}` },
    { r: app, cle: `${cleAppareil(appareilId)}|${fenetre}` },
    { r: parJour, cle: jour.cle },
  ];
  if (nip.ok && app.ok && parJour.ok) return { ok: true, cles: reservees.map((x) => x.cle), compteJour: parJour.compte };
  await Promise.all(reservees.filter((x) => x.r.ok).map((x) => rendreEssai(x.cle)));
  if (!parJour.ok) return { ok: false, error: MESSAGE_APPAREIL_BLOQUE_JOUR };
  if (!app.ok) return { ok: false, error: MESSAGE_APPAREIL_BLOQUE };
  return { ok: false, error: MESSAGE_TROP_ESSAIS };
}

/** Avis interne (cloche des ADMIN de l'organisation de l'appareil) : appareil bloqué pour la journée. Jamais un client. */
async function avisBlocage(appareil: AppareilVerifie): Promise<void> {
  await notifier({
    type: "alerte",
    titre: `Tablette de pointage « ${appareil.nom} » bloquée`,
    corps: `${MAX_ECHECS_APPAREIL_JOUR} NIP ratés aujourd'hui : plus aucun pointage sur cette tablette jusqu'à demain, ou jusqu'au déblocage dans Équipe → Kiosques.`,
    href: "/equipe/kiosques",
    pour: "admins",
  });
}

/**
 * Entrée ou sortie EXPLICITE (fin de la bascule aveugle) d'un employé de l'organisation de l'appareil, avec son NIP.
 * Un employé absent de la liste servie (autre organisation, inactif, sans NIP) : « Employé invalide », sans compter
 * d'essai (rien n'est testé : aucun NIP n'est comparé).
 */
export async function pointerAuKiosque(appareil: AppareilVerifie, d: DemandePointage, maintenant: Date = new Date()): Promise<ResultatPointageKiosque> {
  return avecOrganisation(appareil.organizationId, async (): Promise<ResultatPointageKiosque> => {
    const db = prismaPourOrg(prisma, appareil.organizationId);
    const emp = await db.resource.findFirst({ where: { id: d.resourceId, type: "EMPLOYE", actif: true, pinHash: { not: null } }, select: { id: true, nom: true, pinHash: true } });
    if (!emp || !emp.pinHash) return { ok: false, error: MESSAGE_EMPLOYE };
    const essai = await reserverEssai(appareil.id, emp.id, maintenant);
    if (!essai.ok) return { ok: false, error: essai.error };
    if (!(await bcrypt.compare(d.nip, emp.pinHash))) {
      // Échec : les trois réservations restent comptées. L'essai qui a réservé la 50e place du jour (une seule
      // réservation la reçoit : compteur atomique) et qui échoue bloque la tablette → avis aux ADMIN, une fois.
      if (essai.compteJour === MAX_ECHECS_APPAREIL_JOUR) await avisBlocage(appareil);
      return { ok: false, error: MESSAGE_NIP };
    }
    // Succès : l'essai réservé est rendu (l'employé et la tablette ne restent jamais bloqués par un bon NIP).
    await Promise.all(essai.cles.map(rendreEssai));
    const [prenom] = prenomsAffiches([{ id: emp.id, nom: emp.nom }]).map((p) => p.prenom);
    const quand = maintenant.toISOString();
    const r = await enregistrerGeste(
      appareil.organizationId,
      emp.id,
      { idClient: d.idClient, type: d.type, faitLe: quand, envoyeLe: quand, projectId: null, taskId: null, lat: null, lng: null, photo: null, entreeIdClient: null, pauseIdClient: null },
      maintenant,
      { methode: "KIOSK", appareilKiosqueId: appareil.id },
    );
    if (r.ok) return { ok: true, type: d.type, prenom, heure: r.heure, deja: r.deja };
    // État montré APRÈS le NIP seulement : « Tu es pointé depuis… » au lieu du simple refus.
    if (r.raison === MESSAGE_DEJA_POINTE) {
      const o = await db.timeClockEntry.findFirst({ where: { resourceId: emp.id, clockOut: null }, orderBy: { clockIn: "desc" }, select: { clockIn: true } });
      if (o) return { ok: false, error: `${prenom}, tu es déjà pointé depuis le ${heureQuebecCourte(o.clockIn)} : choisis « Sortie ».` };
    }
    if (r.raison === MESSAGE_AUCUN_ACTIF) return { ok: false, error: `${prenom}, tu n'es pas pointé : choisis « Entrée ».` };
    return { ok: false, error: r.raison };
  });
}
