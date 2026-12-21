/**
 * Connexion par un fournisseur d'identité : partie SERVEUR (base, témoins). Règles pures : fournisseurs-regles.ts.
 *
 * Parcours :
 *  1. bouton « Continuer avec … » (page /login ou /invitation/<jeton>) → action serveur : témoin d'INTENTION
 *     (chemin de retour, jeton d'invitation éventuel) puis signIn(<fournisseur>) (état / PKCE / nonce gérés par Auth.js) ;
 *  2. retour du fournisseur → rappel `signIn` de src/auth.ts → retourConnexionExterne() ci-dessous : courriel vérifié
 *     exigé, invitation acceptée si elle vise EXACTEMENT ce courriel, compte rattaché par courriel normalisé. AUCUNE
 *     session n'est ouverte ici (le rappel rend toujours une redirection) : une PREUVE signée de 5 min est posée dans un
 *     témoin httpOnly limité à /login ;
 *  3. /login envoie cette preuve au provider Credentials (à la place du mot de passe) : mêmes contrôles que la
 *     connexion par mot de passe, second facteur compris (champ du code si la 2FA est active).
 */
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { journal, ignorerErreur } from "@/lib/journal";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { journaliserConnexion } from "@/lib/securite/deux-facteurs";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { accepterInvitationCompteExistant, empreinteJeton, invitationDuJeton, jetonBienForme } from "@/lib/organisation/invitation";
import { fournisseursOfferts } from "./fournisseurs";
import {
  cleDeIdAuthjs,
  courrielVerifie,
  decisionCompte,
  decisionInvitation,
  DUREE_PREUVE_MS,
  etapeApresFournisseur,
  LIBELLE_FOURNISSEUR,
  lirePreuve,
  signerPreuve,
  type CleFournisseur,
  type MotifRefus,
  type PreuveExterne,
} from "./fournisseurs-regles";

export const COOKIE_INTENTION = "bm_connexion_externe";
export const COOKIE_PREUVE = "bm_preuve_externe";
const securise = () => process.env.NODE_ENV === "production";

export interface Intention {
  /** Chemin interne de retour (revalidé à l'usage). */
  retour?: string;
  /** Jeton d'invitation à accepter avec ce fournisseur. */
  invitation?: string;
}

/** Témoin d'intention, 10 min. SameSite=None en production : Apple revient par un POST d'un autre site (form_post). */
export function poserIntention(i: Intention): void {
  const valeur = Buffer.from(JSON.stringify({ r: i.retour, i: i.invitation }), "utf8").toString("base64url");
  cookies().set(COOKIE_INTENTION, valeur, { httpOnly: true, secure: securise(), sameSite: securise() ? "none" : "lax", path: "/", maxAge: 600 });
}

export function lireIntention(): Intention {
  try {
    const v = cookies().get(COOKIE_INTENTION)?.value;
    if (!v || v.length > 2000) return {};
    const o = JSON.parse(Buffer.from(v, "base64url").toString("utf8")) as { r?: unknown; i?: unknown };
    return { retour: typeof o.r === "string" ? o.r : undefined, invitation: jetonBienForme(o.i) ? o.i : undefined };
  } catch {
    return {};
  }
}

function effacer(nom: string, path = "/"): void {
  try { cookies().set(nom, "", { httpOnly: true, secure: securise(), path, maxAge: 0 }); } catch { /* hors requête */ }
}

const secret = () => process.env.AUTH_SECRET ?? "";

/** Preuve en cours (témoin) ou null (absente, falsifiée ou expirée). */
export function preuveEnCours(): PreuveExterne | null {
  try { return lirePreuve(cookies().get(COOKIE_PREUVE)?.value, secret()); } catch { return null; }
}
export function preuveBrute(): string | undefined {
  try { return cookies().get(COOKIE_PREUVE)?.value; } catch { return undefined; }
}
export const effacerPreuve = () => effacer(COOKIE_PREUVE, "/login");
export const effacerIntention = () => effacer(COOKIE_INTENTION);

/** Lecture par le provider Credentials (src/auth.ts). */
export const lirePreuveExterne = (jeton: unknown) => lirePreuve(jeton, secret());

function ipClient(): string {
  try { return headers().get("cf-connecting-ip")?.trim() || "sans-cf"; } catch { return "sans-cf"; }
}
function userAgent(): string | null {
  try { return headers().get("user-agent"); } catch { return null; }
}

const refus = (motif: MotifRefus, cle?: CleFournisseur) => `/login?erreur_externe=${motif}${cle ? `&fournisseur=${cle}` : ""}`;

/**
 * Acceptation d'une invitation de NOUVEAU compte sans mot de passe local : consomme le lien (usage unique garanti par la
 * base, comme accepterInvitation) ; le compte garde son mot de passe inutilisable et pourra en choisir un par la
 * réinitialisation. Journal de l'organisation invitée.
 */
async function accepterNouveauCompteParFournisseur(jeton: string, userId: string, cle: CleFournisseur, maintenant = new Date()): Promise<boolean> {
  const inv = await invitationDuJeton(jeton, maintenant);
  if (!inv || inv.compteExistant || inv.userId !== userId) return false;
  return prismaPourOrg(prisma, inv.organizationId).$transaction(async (tx) => {
    const pris = await tx.jetonActivation.updateMany({
      where: { empreinte: empreinteJeton(jeton), utiliseLe: null, expireLe: { gt: maintenant } },
      data: { utiliseLe: maintenant },
    });
    if (pris.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        organizationId: inv.organizationId, entityType: "ORGANISATION", entityId: inv.organizationId, action: "UPDATE",
        userId: inv.userId, userName: inv.nom,
        summary: `Invitation acceptée : ${inv.nom} (${inv.courriel}) avec ${LIBELLE_FOURNISSEUR[cle]}, sans mot de passe local`.slice(0, 500),
      },
    });
    return true;
  });
}

/**
 * Rappel `signIn` d'Auth.js pour un fournisseur : rend TOUJOURS une redirection (jamais de session ouverte ici).
 * Refus = /login?erreur_externe=<motif> (ou la page d'invitation) ; succès = /login?externe=auto|code avec la preuve.
 */
export async function retourConnexionExterne(idAuthjs: string, profil: unknown): Promise<string> {
  const cle = cleDeIdAuthjs(idAuthjs);
  if (!cle || !fournisseursOfferts().some((f) => f.cle === cle)) return refus("erreur");
  const ip = ipClient();
  const ua = userAgent();
  const intention = lireIntention();
  effacerIntention();
  try {
    if (!(await limiteParFenetre(`externe:ip:${ip}`, 10, 60_000)).ok) return refus("trop_essais", cle);
    const echec = (motif: string, email: string, userId?: string) =>
      journaliserConnexion({ userId, email, succes: false, motif: `${cle}_${motif}`, ip, userAgent: ua }).catch(ignorerErreur("auth.externe"));

    const v = courrielVerifie(cle, profil);
    if (!v.ok) {
      const brut = (profil as { email?: unknown } | null)?.email;
      await echec(v.motif, typeof brut === "string" ? brut.slice(0, 200) : "");
      return intention.invitation ? `/invitation/${intention.invitation}?externe=${v.motif}&fournisseur=${cle}` : refus(v.motif, cle);
    }
    const courriel = v.courriel;

    // Invitation (nouveau compte ou compte existant) : même courriel EXACTEMENT, sinon refus sur la page d'invitation.
    if (intention.invitation) {
      const jeton = intention.invitation;
      const d = decisionInvitation(await invitationDuJeton(jeton), courriel);
      if (!d.ok) {
        await echec(d.motif, courriel);
        return `/invitation/${jeton}?externe=${d.motif}&fournisseur=${cle}`;
      }
      const acceptee = d.mode === "existant"
        ? (await accepterInvitationCompteExistant(jeton, d.userId)).ok
        : await accepterNouveauCompteParFournisseur(jeton, d.userId, cle);
      if (!acceptee) return `/invitation/${jeton}?externe=invitation_invalide&fournisseur=${cle}`;
    }

    const compte = await prisma.user.findUnique({ where: { email: courriel }, select: { id: true, active: true, role: true, platformRole: true } });
    const d = decisionCompte(compte ? { ...compte, platformRole: compte.platformRole ? String(compte.platformRole) : null } : null);
    if (!d.ok) {
      await echec(d.motif, courriel, compte?.id);
      return refus(d.motif, cle);
    }
    const tf = await prisma.userTwoFactor.findUnique({ where: { userId: d.userId }, select: { actifDepuis: true } });
    const preuve = signerPreuve({ userId: d.userId, courriel, fournisseur: cle, exp: Date.now() + DUREE_PREUVE_MS }, secret());
    cookies().set(COOKIE_PREUVE, preuve, { httpOnly: true, secure: securise(), sameSite: "lax", path: "/login", maxAge: Math.floor(DUREE_PREUVE_MS / 1000) });
    // Le chemin de retour reste dans le témoin d'intention, relu (et revalidé) par l'action de /login.
    if (intention.retour) poserIntention({ retour: intention.retour });
    return `/login?externe=${etapeApresFournisseur(!!tf?.actifDepuis)}`;
  } catch (e) {
    journal.error(`[auth] connexion ${cle} : ${(e as Error).message}`);
    return refus("erreur", cle);
  }
}
