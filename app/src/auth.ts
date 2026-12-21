import { journal, ignorerErreur } from "@/lib/journal";
import NextAuth, { CredentialsSignin, type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/auth.config";
import { cookies, headers } from "next/headers";
import { verifierLimite } from "@/lib/rate-limit";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { recordAudit } from "@/lib/audit";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { verifierSecondFacteur, doitActiver2fa, journaliserConnexion } from "@/lib/securite/deux-facteurs";
import { choisirOrganisation, COOKIE_ORG_PREFEREE } from "@/lib/organisation/active";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { appliquerSupport, restaurerIdentite, type JetonSupportable } from "@/lib/console/support-jeton";
import { providersExternes } from "@/lib/auth/fournisseurs";
import { preuveAcceptee } from "@/lib/auth/fournisseurs-regles";

/** Mot de passe juste, code 2FA absent : le formulaire affiche le champ « code ». */
class CodeRequis extends CredentialsSignin { code = "code_requis"; }
/** Code 2FA (ou de secours) invalide. */
class CodeInvalide extends CredentialsSignin { code = "code_invalide"; }
/** Limite d'essais atteinte : message clair à l'écran (la limite vaut pour tout courriel, connu ou non : rien n'est révélé). */
class TropDEssais extends CredentialsSignin { code = "trop_essais"; }
/** Module 13 R15/R17 : toutes les entreprises du compte sont suspendues (ou fermées). Dit APRÈS le mot de passe et la 2FA. */
class EntrepriseSuspendue extends CredentialsSignin { code = "entreprise_suspendue"; }
class EntrepriseFermee extends CredentialsSignin { code = "entreprise_fermee"; }

/**
 * Anti force brute (2026-11-15) : EN BASE (survit aux redémarrages) 5 essais par minute par IP et par courriel,
 * plus, en mémoire, 10 essais / 15 min par courriel ET par IP. Compteur en base en panne = connexion refusée.
 */
const ESSAIS_CONNEXION = 10;
const FENETRE_CONNEXION_MS = 15 * 60_000;
const ESSAIS_PAR_MINUTE = 5;

/** Dernier choix d'organisation (cookie, non sensible : vérifié contre les Membership). */
function organisationPreferee(): string | null {
  try { return cookies().get(COOKIE_ORG_PREFEREE)?.value ?? null; } catch { return null; }
}

/** Membership actif de l'utilisateur dans l'organisation (rôle effectif), ou null. */
async function appartenance(userId: string, organizationId: string) {
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } }, select: { role: true, actif: true } });
  return m?.actif ? m : null;
}

/** Statut bloquant (SUSPENDUE / FERMEE) de l'entreprise d'une fiche de sous-traitant, sinon null. */
async function blocageDuSousTraitant(sousTraitantId: string): Promise<"SUSPENDUE" | "FERMEE" | null> {
  const { orgDeLigne } = await import("@/lib/organisation/ligne");
  const { statutOrganisation, estStatutBloque } = await import("@/lib/organisation/statut");
  const org = await orgDeLigne("SousTraitant", "id", sousTraitantId);
  const s = org ? await statutOrganisation(org) : null;
  return estStatutBloque(s) ? (s as "SUSPENDUE" | "FERMEE") : null;
}

/** Fiche de sous-traitant d'un compte du portail (cache 5 min : le lien ne change pas) → entreprise bloquée ? */
const sousTraitantDuCompte = new Map<string, { a: number; st: string | null }>();
async function portailBloque(uid: string): Promise<boolean> {
  let c = sousTraitantDuCompte.get(uid);
  if (!c || Date.now() - c.a > 300_000) {
    const u = await prisma.user.findUnique({ where: { id: uid }, select: { sousTraitantId: true } });
    c = { a: Date.now(), st: u?.sousTraitantId ?? null };
    sousTraitantDuCompte.set(uid, c);
  }
  return c.st ? !!(await blocageDuSousTraitant(c.st)) : false;
}

function userAgentClient(): string | null {
  try { return headers().get("user-agent"); } catch { return null; }
}

/** IP = CF-Connecting-IP seulement (non falsifiable derrière le tunnel) ; absente = accès direct, un seul seau. */
function ipClient(): string {
  try {
    return headers().get("cf-connecting-ip")?.trim() || "sans-cf";
  } catch {
    return "sans-cf"; // hors contexte de requête
  }
}

const nextAuth = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    /**
     * Fournisseurs d'identité (Google, Microsoft, Apple — lib/auth/) : le retour du fournisseur n'ouvre JAMAIS de
     * session ; il rend une redirection vers /login avec une preuve signée, présentée ensuite au provider Credentials
     * (mêmes contrôles que le mot de passe, second facteur compris). Credentials : inchangé.
     */
    async signIn({ account, profile }) {
      if (!account || account.type === "credentials") return true;
      const { retourConnexionExterne } = await import("@/lib/auth/fournisseurs-serveur");
      return retourConnexionExterne(account.provider, profile);
    },
    /**
     * Changement d'organisation (T7.9, R5) : unstable_update({ orgId }) depuis l'action serveur, mais
     * aussi POST /api/auth/session (appelable par le navigateur) → le Membership ACTIF est revérifié ICI
     * (côté serveur, Node) ; organisation non permise = jeton inchangé. Le rôle effectif et l'obligation
     * de 2FA suivent l'organisation choisie.
     */
    async jwt(params) {
      const token = authConfig.callbacks.jwt(params);
      const uid = typeof token.uid === "string" ? token.uid : "";
      // Module 13 R15/R17 : compte du portail d'une entreprise suspendue ou fermée → relu à chaque lecture de la session.
      if (token.role === "SOUS_TRAITANT" && uid) {
        if (await portailBloque(uid).catch(() => false)) token.portailSuspendu = true;
        else delete token.portailSuspendu;
      }
      if (params.trigger !== "update" || !uid || token.role === "SOUS_TRAITANT") return token;
      // Session support (module 13 R16) : début (id de PlatformSession revalidé EN BASE) et fin (identité réelle).
      const maj = params.session as { orgId?: unknown; support?: unknown; finSupport?: unknown } | undefined;
      if (maj?.finSupport === true) return restaurerIdentite(token as JetonSupportable) as typeof token;
      if (token.support) return token; // pendant une session support : ni changement d'organisation ni nouvelle session
      if (typeof maj?.support === "string" && maj.support) {
        const { cibleDeSession } = await import("@/lib/console/support");
        const cible = await cibleDeSession(maj.support, uid);
        const bascule = cible ? appliquerSupport(token as JetonSupportable, cible) : null;
        return (bascule ?? token) as typeof token;
      }
      const demande = maj?.orgId;
      if (typeof demande !== "string" || !demande) return token;
      const m = await appartenance(uid, demande);
      if (!m || m.role === "SOUS_TRAITANT") return token;
      // Module 13 R15/R17 : pas de bascule vers une entreprise suspendue ou fermée.
      const { organisationDisponible } = await import("@/lib/organisation/statut");
      if (!(await organisationDisponible(demande))) return token;
      token.orgId = demande;
      token.role = m.role;
      token.doit2fa = await doitActiver2fa(uid, m.role);
      return token;
    },
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Courriel", type: "email" },
        password: { label: "Mot de passe", type: "password" },
        code: { label: "Code de vérification", type: "text" },
        // Preuve signée d'un fournisseur d'identité (lib/auth/) : remplace le MOT DE PASSE seulement, jamais le code.
        preuve: { type: "hidden" },
      },
      authorize: async (credentials) => {
        const preuveBrute = typeof credentials?.preuve === "string" ? credentials.preuve : "";
        const preuve = preuveBrute ? (await import("@/lib/auth/fournisseurs-serveur")).lirePreuveExterne(preuveBrute) : null;
        if (preuveBrute && !preuve) return null; // falsifiée ou expirée
        const email = preuve ? preuve.courriel : (credentials?.email as string | undefined)?.toLowerCase().trim();
        const password = credentials?.password as string | undefined;
        if (!email || (!preuve && !password)) return null;

        const ip = ipClient();
        const parCourriel = verifierLimite(`connexion:courriel:${email}`, ESSAIS_CONNEXION, FENETRE_CONNEXION_MS);
        const parIp = verifierLimite(`connexion:ip:${ip}`, ESSAIS_CONNEXION, FENETRE_CONNEXION_MS);
        const [baseIp, baseCourriel] = await Promise.all([
          limiteParFenetre(`connexion:ip:${ip}`, ESSAIS_PAR_MINUTE, 60_000),
          limiteParFenetre(`connexion:courriel:${email}`, ESSAIS_PAR_MINUTE, 60_000),
        ]);
        if (!parCourriel.ok || !parIp.ok || !baseIp.ok || !baseCourriel.ok) {
          journal.warn(`[auth] trop d'essais de connexion (${email}, ${ip})`);
          throw new TropDEssais();
        }

        const ua = userAgentClient();
        const echec = (motif: string, userId?: string) =>
          journaliserConnexion({ userId, email, succes: false, motif, ip, userAgent: ua }).catch(ignorerErreur("auth.journal"));

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.active) { await echec(user ? "inactif" : "inconnu", user?.id); return null; }

        if (preuve) {
          // Même compte que la preuve, actif, jamais un compte de la plateforme (mot de passe + code seulement).
          if (!preuveAcceptee(preuve, { ...user, platformRole: user.platformRole ? String(user.platformRole) : null })) { await echec(`${preuve.fournisseur}_preuve`, user.id); return null; }
        } else {
          const ok = await bcrypt.compare(password ?? "", user.passwordHash);
          if (!ok) { await echec("mot_de_passe", user.id); return null; }
        }

        // Second facteur (étape 0 R9) : un compte inscrit DOIT fournir un code TOTP ou de secours.
        const deux = await verifierSecondFacteur(user.id, credentials?.code as string | undefined);
        if (deux === "requis") throw new CodeRequis();
        if (deux === "invalide") { await echec("code_2fa", user.id); throw new CodeInvalide(); }
        // Compte du portail : il doit représenter un sous-traitant (sinon refus). Connexion journalisée.
        if (user.role === "SOUS_TRAITANT") {
          if (!user.sousTraitantId) return null;
          // Module 13 R15/R17 : portail d'une entreprise suspendue ou fermée → connexion refusée (message clair).
          const st = await blocageDuSousTraitant(user.sousTraitantId);
          if (st) { await echec(`entreprise_${st.toLowerCase()}`, user.id); throw st === "FERMEE" ? new EntrepriseFermee() : new EntrepriseSuspendue(); }
          // Audit M3 : aucune session à cette étape → journal dans l'organisation du SOUS-TRAITANT (avant : Exemple par repli).
          const sousTraitantId = user.sousTraitantId;
          await dansOrgDeLigne(
            "SousTraitant",
            "id",
            sousTraitantId,
            () =>
              recordAudit({
                entityType: "PORTAIL_SOUS_TRAITANT",
                entityId: sousTraitantId,
                action: "UPDATE",
                user,
                summary: `Portail : connexion de ${user.name} (${ip})`,
              }),
            () => undefined,
          );
        }

        // Organisation active (T7.9, R5) : dernier choix, sinon l'opératrice si membre, sinon le 1er
        // Membership actif. Rôle effectif = Membership.role (= User.role pour Exemple). Aucun Membership
        // actif = connexion refusée (sauf compte du portail : rôle et organisation gérés par le portail).
        let role = user.role;
        let orgId: string | undefined;
        if (user.role !== "SOUS_TRAITANT") {
          const tous = await prisma.membership.findMany({
            where: { userId: user.id, actif: true },
            select: { organizationId: true, role: true, actif: true, organization: { select: { statut: true } } },
            orderBy: { createdAt: "asc" },
          });
          // Module 13 R15/R17 : une entreprise suspendue ou fermée n'est jamais choisie ; si c'était la seule → refus clair.
          const memberships = tous.filter((m) => m.organizationId === ORG_OPERATEUR_ID || (m.organization?.statut !== "SUSPENDUE" && m.organization?.statut !== "FERMEE"));
          const choisie = choisirOrganisation(memberships, organisationPreferee(), ORG_OPERATEUR_ID);
          // Compte de la PLATEFORME (rôle de plateforme, AUCUNE appartenance) : session sans organisation, console seulement.
          if (!choisie && user.platformRole === "SUPER_ADMIN" && tous.length === 0) {
            const doit2faP = await doitActiver2fa(user.id, user.role);
            await journaliserConnexion({ userId: user.id, email, succes: true, ip, userAgent: ua }).catch(ignorerErreur("auth.journal"));
            return { id: user.id, name: user.name, email: user.email, role: user.role, doit2fa: doit2faP, plateforme: true };
          }
          if (!choisie && tous.length) {
            const fermee = tous.every((m) => m.organization?.statut === "FERMEE");
            await echec(fermee ? "entreprise_fermee" : "entreprise_suspendue", user.id);
            throw fermee ? new EntrepriseFermee() : new EntrepriseSuspendue();
          }
          if (!choisie) { await echec("sans_organisation", user.id); return null; }
          // Un Membership « SOUS_TRAITANT » ne donne jamais accès au CRM.
          if (choisie.role === "SOUS_TRAITANT") { await echec("sans_organisation", user.id); return null; }
          role = choisie.role;
          orgId = choisie.organizationId;
        }

        await journaliserConnexion({ userId: user.id, email, succes: true, ip, userAgent: ua }).catch(ignorerErreur("auth.journal"));
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role,
          orgId,
          // Rôle à 2FA obligatoire pas encore inscrit : renvoyé vers /securite (middleware) jusqu'à l'activation.
          doit2fa: await doitActiver2fa(user.id, role),
        };
      },
    }),
    // Fournisseurs d'identité actifs ET configurés (AUTH_FOURNISSEURS_ACTIFS, défaut vide = aucun).
    ...providersExternes(),
  ],
});

export const { handlers, signIn, signOut } = nextAuth;
/** Ré-émission du jeton (changement d'organisation, T7.9) : passe par le callback jwt ci-dessus. */
export const majSession = nextAuth.unstable_update;

/**
 * Session BRUTE, y compris celle d'un compte SOUS_TRAITANT. Réservée au portail
 * (lib/portail/garde.ts) : le CRM utilise `auth()` ci-dessous.
 */
export const authBrut = nextAuth.auth;

/**
 * Session du CRM. VERROU N° 2 du portail : un compte SOUS_TRAITANT n'a PAS de session pour le CRM —
 * toute route ou page qui appelle auth() / requireUser() le traite comme NON CONNECTÉ.
 */
export async function auth(): Promise<Session | null> {
  const s = await nextAuth.auth();
  if (!s?.user || (s.user as { role?: string }).role === "SOUS_TRAITANT") return null;
  return s;
}
