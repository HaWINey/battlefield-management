import { journal } from "@/lib/journal";
/**
 * Notification texto à l'admin (NOTIFY_ADMIN_PHONE) quand une intervention humaine est
 * requise (handoff, échec d'envoi, RDV confirmé, réponse à traiter…).
 * Best-effort : ne bloque jamais le flux appelant.
 */

import { sendText } from "@/lib/sms";
import { sendEmailPlateforme } from "@/lib/gmail";
import { urlApp } from "@/lib/config/url-app";

/**
 * Cellulaires des administrateurs (séparés par des virgules) : ils reçoivent TOUS la même chose, y compris les alertes
 * « propriétaire seulement » (partenaires, bogues, coûts, approbations). Le premier est le numéro principal.
 * Absent : aucun texto d'alerte (repli courriel NOTIFY_ADMIN_EMAIL s'il est posé).
 */
const ADMIN_PHONES = (process.env.NOTIFY_ADMIN_PHONE ?? "")
  .split(",")
  .map((n) => n.trim())
  .filter(Boolean);
const ADMIN_EMAIL = process.env.NOTIFY_ADMIN_EMAIL ?? "";

/** Lien absolu vers une page du CRM (pour les textos d'alerte). */
export function lienCrm(chemin: string): string {
  return `${urlApp()}${chemin}`;
}

/**
 * Coordonnées INTERNES (NOTIFY_*) : les relances automatiques destinées aux clients ne leur sont jamais
 * envoyées (fiches d'essai faites avec le numéro ou le courriel de l'admin). Gmail ignore les points et le « +… ».
 */
export function estContactInterne(tel?: string | null, courriel?: string | null): boolean {
  const chiffres = (t: string) => t.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const tels = new Set([...ADMIN_PHONES, ...AUTRES_PHONES].map(chiffres).filter((x) => x.length === 10));
  if (tel && tels.has(chiffres(tel))) return true;
  const norm = (c: string) => {
    const [u, d] = c.trim().toLowerCase().split("@");
    if (!u || !d) return c.trim().toLowerCase();
    const base = u.split("+")[0];
    return `${d === "gmail.com" || d === "googlemail.com" ? base.replace(/\./g, "") : base}@${d === "googlemail.com" ? "gmail.com" : d}`;
  };
  const courriels = new Set([ADMIN_EMAIL, ...(process.env.NOTIFY_EXTRA_EMAILS ?? "").split(",")].map((c) => c.trim()).filter(Boolean).map(norm));
  return !!courriel && courriels.has(norm(courriel));
}
/**
 * Autres cellulaires en copie des alertes de leads et de RDV seulement (séparés par des virgules). Défaut : personne.
 */
const AUTRES_PHONES = (process.env.NOTIFY_EXTRA_PHONES ?? "")
  .split(",")
  .map((n) => n.trim())
  .filter(Boolean);

/**
 * Alerte « intervention humaine requise » pour l'organisation EN COURS (getOrgId) :
 * - opératrice (Exemple) : texto à l'admin et aux autres numéros, repli courriel (comportement d'origine) ;
 * - autre entreprise : courriel à SES administrateurs, par SA boîte (jamais le Twilio ni le cellulaire de l'admin ou d'Jean,
 *   jamais les noms de ses clients chez Exemple). Sans boîte connectée : journalisé seulement.
 */
export interface OptionsAlerte {
  /** Copie aux autres cellulaires (NOTIFY_EXTRA_PHONES, Jean). Défaut : oui pour les leads et RDV ; mettre false
   *  pour ce qui ne concerne que l'admin (partenaires, sous-traitants, fournisseurs, infolettre, coûts). */
  equipe?: boolean;
  /** Anti-répétition : même `cle` → au plus une alerte par `delaiMs` (défaut 6 h). */
  cle?: string;
  delaiMs?: number;
  /** Banque et finances privées : le PREMIER cellulaire de NOTIFY_ADMIN_PHONE seulement (L'admin), jamais les suivants (Jean). */
  proprietaireSeul?: boolean;
}

/** true si l'alerte de cette clé est déjà partie depuis moins de `delaiMs` (et sinon, la marque comme partie). */
async function dejaAlerte(cle: string, delaiMs: number, maintenant = Date.now()): Promise<boolean> {
  try {
    const { reglagesPlateforme } = await import("@/lib/reglages");
    const r = reglagesPlateforme();
    const key = `notif:${cle}`;
    const deja = await r.lire(key);
    if (deja !== null && maintenant - Number(deja) < delaiMs) return true;
    await r.ecrire(key, String(maintenant));
    return false;
  } catch (e) {
    journal.warn("[notify-admin] anti-répétition illisible :", (e as Error).message);
    return false;
  }
}

export async function texterAdmin(texte: string, opts: OptionsAlerte = {}): Promise<void> {
  const { getOrgId } = await import("@/lib/organisation/contexte");
  const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
  // Organisation illisible : on ne devine pas (jamais l'alerte d'une autre entreprise sur le cellulaire de l'admin ou d'Jean).
  const org = await getOrgId().catch((e: unknown) => {
    journal.error("[notify-admin] organisation illisible, alerte non envoyée :", (e as Error)?.message ?? String(e));
    return null;
  });
  if (!org) return;
  if (opts.cle && (await dejaAlerte(`${org}:${opts.cle}`, opts.delaiMs ?? DELAI_ALERTE_MS))) return;
  // Cloche du CRM (2026-12-13) : la même alerte dans les notifications (équipe = administrateurs ; sinon le propriétaire).
  try {
    const { notifier } = await import("@/lib/notifications/cloche");
    const { depuisTexteAlerte } = await import("@/lib/notifications/cloche-regles");
    const equipe = opts.proprietaireSeul ? false : (opts.equipe ?? true);
    await notifier({ type: "alerte", ...depuisTexteAlerte(texte, lienCrm("")), pour: equipe ? "admins" : "proprietaire" });
  } catch (e) {
    journal.warn("[notify-admin] cloche :", (e as Error).message);
  }
  if (org !== ORG_OPERATEUR_ID) return avertirAdministrateurs(org, texte);
  const { avecPlateforme } = await import("@/lib/organisation/plateforme");
  return avecPlateforme(() => texterAdminIci(texte, opts.proprietaireSeul ? false : (opts.equipe ?? true), opts.proprietaireSeul === true));
}

/** Alerte pour l'admin SEULEMENT (partenaires, sous-traitants, fournisseurs, infolettre, coûts, approbations). */
export async function texterAdminSeulement(texte: string, opts: OptionsAlerte = {}): Promise<void> {
  return texterAdmin(texte, { ...opts, equipe: false });
}

/** Alerte de la PLATEFORME (bogues, santé) : canal de l'admin (numéro Twilio, boîte de la plateforme), quelle que soit l'organisation. */
export async function alerterPlateforme(texte: string): Promise<void> {
  // Bogues, santé, quotas, coûts : L'admin seulement (pas de copie à l'équipe).
  const { avecPlateforme } = await import("@/lib/organisation/plateforme");
  return avecPlateforme(() => texterAdminIci(texte, false));
}

async function avertirAdministrateurs(org: string, texte: string): Promise<void> {
  try {
    const { prisma } = await import("@/lib/prisma");
    const membres = await prisma.membership.findMany({
      where: { organizationId: org, actif: true, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true, platformRole: null } },
      select: { user: { select: { email: true } } },
    });
    const a = [...new Set(membres.map((m) => m.user.email).filter(Boolean))];
    if (!a.length) return void journal.warn(`[notify] ${org} : aucun administrateur à avertir — ${texte.slice(0, 120)}`);
    const { sendEmail } = await import("@/lib/gmail");
    const { avecOrganisation } = await import("@/lib/organisation/contexte");
    const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    await avecOrganisation(org, () =>
      sendEmail({ to: a.join(", "), subject: "🔔 CRM — action requise", html: `<p>${echapper(texte).replace(/\n/g, "<br>")}</p>`, envoi: { categorie: "INTERNE", automatique: true, source: "avis aux administrateurs" } }),
    );
  } catch (e) {
    journal.warn(`[notify] ${org} : avis aux administrateurs impossible (${(e as Error).message.slice(0, 120)}) — ${texte.slice(0, 120)}`);
  }
}

async function texterAdminIci(texte: string, equipe: boolean, proprietaireSeul = false): Promise<void> {
  const destinataires = proprietaireSeul ? ADMIN_PHONES.slice(0, 1) : ADMIN_PHONES;
  const message = `🔔 CRM — ${texte}`.slice(0, 900);
  // Copies aux autres destinataires (leads et RDV seulement) : best-effort, n'affecte pas l'envoi à l'admin.
  await Promise.all(
    (equipe ? AUTRES_PHONES : []).map((n) =>
      sendText(n, message, { categorie: "INTERNE", automatique: true, source: "texterAdmin (équipe)" }).catch((e) => journal.error(`[notify-admin] échec texto à ${n}:`, (e as Error).message)),
    ),
  );
  // Tous les cellulaires de l'admin reçoivent le même texto ; repli courriel seulement si AUCUN n'a passé.
  const envois = await Promise.allSettled(destinataires.map((n) => sendText(n, message, { categorie: "INTERNE", automatique: true, source: "texterAdmin" })));
  const erreurs: string[] = [];
  envois.forEach((r, i) => {
    if (r.status !== "rejected") return;
    const m = (r.reason as Error)?.message ?? String(r.reason);
    erreurs.push(m);
    journal.error(`[notify-admin] échec texto à ${destinataires[i]}:`, m);
  });
  if (envois.length > 0 && erreurs.length < envois.length) return;
  const raison = erreurs[0] ?? "aucun cellulaire configuré (NOTIFY_ADMIN_PHONE)";
  // Repli courriel : si le canal SMS est en panne, l'alerte passe quand même (si NOTIFY_ADMIN_EMAIL est posé).
  if (!ADMIN_EMAIL) {
    journal.warn(`[notify-admin] alerte non livrée (${raison.slice(0, 120)}) : ni NOTIFY_ADMIN_PHONE ni NOTIFY_ADMIN_EMAIL — ${texte.slice(0, 120)}`);
    return;
  }
  try {
    // Courriel de la PLATEFORME (lib/gmail.ts) ; à l'admin lui-même : la boîte de Exemple en secours.
    await sendEmailPlateforme({
      to: ADMIN_EMAIL,
      subject: "🔔 CRM — notification (texto en panne)",
      html: `<p>${texte}</p><p style="font-size:12px;color:#6b7280">Envoyé par courriel car le texto a échoué : ${raison.slice(0, 200)}</p>`,
    }, { secoursOperatrice: true });
  } catch (e2) {
    journal.error("[notify-admin] échec courriel à l'admin:", (e2 as Error).message);
  }
}

/** Délai minimal entre deux alertes pour le MÊME problème (pas de bombardement). */
const DELAI_ALERTE_MS = 6 * 3600_000;

/**
 * Alerte « quelque chose est brisé » : texto à l'admin (repli courriel), au plus une
 * fois par 6 h pour une même `cle` (mémorisée dans AppSetting « alerte-bug:<cle> »).
 * Renvoie true si l'alerte est partie. Ne lance jamais d'erreur.
 */
export async function alerterBug(cle: string, texte: string, maintenant = new Date()): Promise<boolean> {
  try {
    // Réglage de la PLATEFORME (lib/reglages.ts) : une alerte par problème, toutes organisations confondues.
    const { reglagesPlateforme } = await import("@/lib/reglages");
    const r = reglagesPlateforme();
    const key = `alerte-bug:${cle}`;
    const deja = await r.lire(key);
    if (deja !== null && maintenant.getTime() - Number(deja) < DELAI_ALERTE_MS) return false;
    const value = String(maintenant.getTime());
    await r.ecrire(key, value);
    await alerterPlateforme(`⚠️ BUG — ${texte} (prochaine alerte pour ce problème dans 6 h au plus tôt)`);
    return true;
  } catch (e) {
    journal.error("[notify-admin] alerterBug:", (e as Error).message);
    return false;
  }
}

/**
 * Compte les échecs CONSÉCUTIFS d'une tâche répétée (ex. lecture Gmail aux 2 min) :
 * une panne passagère ne déclenche rien, 3 échecs de suite → alerterBug.
 * Un succès remet le compteur à zéro.
 */
export async function suivreSante(cle: string, ok: boolean, detail = "", seuil = 3): Promise<void> {
  try {
    // Réglage de la PLATEFORME (lib/reglages.ts) : santé des tâches et intégrations du service.
    const { reglagesPlateforme } = await import("@/lib/reglages");
    const r = reglagesPlateforme();
    const key = `sante:${cle}`;
    if (ok) {
      await r.supprimer(key);
      return;
    }
    const deja = await r.lire(key);
    const n = (deja !== null ? Number(deja) : 0) + 1;
    await r.ecrire(key, String(n));
    if (n >= seuil) await alerterBug(cle, `${detail} (${n} échecs de suite)`);
  } catch (e) {
    journal.error("[notify-admin] suivreSante:", (e as Error).message);
  }
}
