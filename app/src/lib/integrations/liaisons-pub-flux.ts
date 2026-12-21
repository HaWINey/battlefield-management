import type { EtatLiaisonPub, LiaisonPub } from "@prisma/client";
import { journal } from "@/lib/journal";
import { recordAudit } from "@/lib/audit";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { journaliserPlateformeAuMieux } from "@/lib/console/journal";
import { abonnerPageLeadAds, annulerInvitationGoogle, inviterGoogle, lienGoogle, testerGoogle, testerLiaison, type VerdictAcces } from "./acces-pub";
import { liaisonDe, liaisonPlateforme, liaisonsEnAttenteDAcces, majLiaison, MSG_NUMERO_PRIS } from "./liaisons-pub-db";
import {
  DESCRIPTION_TYPE,
  estReserve,
  etatSelonLienGoogle,
  LIBELLE_ETAT,
  numeroAffiche,
  peutApprouver,
  peutRefuser,
  peutRetirer,
  peutVerifier,
} from "./liaisons-pub";

/**
 * Cycle de vie d'une liaison pub (lots I4 / I3) : approbation, refus, retrait, vérification, abonnement Lead Ads.
 * Chaque décision de l'opératrice est inscrite au journal IMMUABLE de la plateforme (ressource « liaison-pub ») et au
 * journal de l'entreprise (sans aucun secret). Google : approuver = envoyer l'invitation du MCC (sauf lien déjà actif,
 * à confirmer) ; Meta : approuver = vérifier que le jeton système lit bien l'actif.
 */

export interface AdminPlateforme {
  id: string;
  name?: string | null;
  email?: string | null;
}

type Resultat = { ok: true; message: string; liaison?: LiaisonPub | null } | { ok: false; error: string };

const RESSOURCE = "liaison-pub";
const nomAdmin = (a: AdminPlateforme) => a.name ?? a.email ?? "plateforme";
const resume = (l: { type: LiaisonPub["type"]; numero: string }) => `${DESCRIPTION_TYPE[l.type].libelle} ${numeroAffiche(l.type, l.numero)}`;

async function journaliser(admin: AdminPlateforme, l: { id: string; organizationId: string; type: LiaisonPub["type"]; numero: string }, details: string, motif?: string | null) {
  await journaliserPlateformeAuMieux({ admin, orgCibleId: l.organizationId, ressource: RESSOURCE, ressourceId: l.id, action: "MODIFICATION", motif: motif ?? null, details: `${resume(l)} : ${details}` });
  await avecOrganisation(l.organizationId, () =>
    recordAudit({ entityType: "ORGANISATION", entityId: l.organizationId, action: "UPDATE", user: { id: admin.id, name: `${nomAdmin(admin)} (plateforme)` }, summary: `${resume(l)} : ${details}` }),
  ).catch(() => undefined);
}

const champsTest = (v: VerdictAcces) => ({
  testLe: new Date(),
  testOk: v.ok,
  testMessage: v.message.slice(0, 300),
  ...(v.ok && v.nomCompte ? { nomCompte: v.nomCompte.slice(0, 200) } : {}),
  ...(v.proprietaire ? { proprietaire: v.proprietaire.slice(0, 200) } : {}),
  ...(v.leadgenAbonne !== undefined ? { leadgenAbonne: v.leadgenAbonne } : {}),
});

/**
 * L'opératrice APPROUVE une demande. Google : lien déjà ACTIF sous le MCC (sans invitation de notre part) → refus tant
 * que `confirmerDejaLie` n'est pas coché (l'entreprise pourrait demander le compte d'un autre client du MCC).
 */
export async function approuverLiaison(id: string, admin: AdminPlateforme, opts: { confirmerDejaLie?: boolean } = {}): Promise<Resultat> {
  const l = await liaisonPlateforme(id);
  if (!l) return { ok: false, error: "Demande introuvable." };
  if (!peutApprouver(l.etat)) return { ok: false, error: `Rien à approuver (état : ${LIBELLE_ETAT[l.etat]}).` };
  if (estReserve(l.type, l.numero, process.env)) return { ok: false, error: MSG_NUMERO_PRIS };
  const decision = { decideParNom: nomAdmin(admin).slice(0, 200), decideLe: new Date() };

  if (l.type === "GOOGLE_ADS_CLIENT") {
    let lien: Awaited<ReturnType<typeof lienGoogle>>;
    try {
      lien = await lienGoogle(l.numero);
    } catch (e) {
      return { ok: false, error: `Google Ads injoignable : ${(e as Error).message.slice(0, 200)}` };
    }
    if (lien?.statut === "ACTIVE") {
      if (!opts.confirmerDejaLie) {
        return { ok: false, error: "Ce compte est DÉJÀ lié au MCC (sans invitation du CRM). Vérifiez qu'il appartient bien à cette entreprise, puis cochez la confirmation." };
      }
      const t = await testerGoogle(l.numero);
      const n = await majLiaison(l.organizationId, l.id, { etat: "ACTIVE", invitation: lien.ressource, ...decision, ...champsTest(t) });
      await journaliser(admin, l, "approuvée (compte déjà lié au MCC, confirmé)");
      return { ok: true, message: "Approuvée : compte déjà lié, lecture active.", liaison: n };
    }
    if (lien?.statut === "PENDING") {
      const n = await majLiaison(l.organizationId, l.id, { etat: "INVITATION_ENVOYEE", invitation: lien.ressource, ...decision });
      await journaliser(admin, l, "approuvée (invitation déjà en attente chez Google)");
      return { ok: true, message: "Approuvée : une invitation est déjà en attente chez Google.", liaison: n };
    }
    const inv = await inviterGoogle(l.numero);
    if (!inv.ok) return { ok: false, error: `Invitation non envoyée : ${inv.message}` };
    const n = await majLiaison(l.organizationId, l.id, { etat: "INVITATION_ENVOYEE", invitation: inv.ressource, ...decision });
    await journaliser(admin, l, "approuvée, invitation du MCC envoyée");
    return { ok: true, message: "Approuvée : invitation envoyée. L'entreprise doit l'accepter dans Google Ads.", liaison: n };
  }

  const v = await testerLiaison(l.type, l.numero);
  const etat: EtatLiaisonPub = v.ok ? "ACTIVE" : "APPROUVEE";
  const n = await majLiaison(l.organizationId, l.id, { etat, ...decision, ...champsTest(v) });
  await journaliser(admin, l, v.ok ? `approuvée, accès confirmé${v.proprietaire ? ` (propriétaire : ${v.proprietaire})` : ""}` : "approuvée, accès pas encore reçu");
  return { ok: true, message: v.ok ? `Approuvée et active. ${v.message}` : `Approuvée, mais la plateforme ne lit pas encore l'actif : ${v.message}`, liaison: n };
}

export async function refuserLiaison(id: string, admin: AdminPlateforme, motif: string): Promise<Resultat> {
  const l = await liaisonPlateforme(id);
  if (!l) return { ok: false, error: "Demande introuvable." };
  if (!peutRefuser(l.etat)) return { ok: false, error: `Impossible de refuser (état : ${LIBELLE_ETAT[l.etat]}).` };
  const m = motif.trim().slice(0, 500);
  if (!m) return { ok: false, error: "Motif requis (l'entreprise le verra)." };
  if (l.etat === "INVITATION_ENVOYEE" && l.invitation) await annulerInvitationGoogle(l.invitation).catch(() => undefined);
  const n = await majLiaison(l.organizationId, l.id, { etat: "REFUSEE", motif: m, decideParNom: nomAdmin(admin).slice(0, 200), decideLe: new Date() });
  await journaliser(admin, l, "refusée", m);
  return { ok: true, message: "Demande refusée.", liaison: n };
}

/**
 * Retrait (console ou entreprise) : le CRM cesse aussitôt de lire le compte et le numéro se libère. Invitation Google en
 * attente : annulée chez Google (au mieux). Lien Google déjà actif / partage Meta : à défaire chez Google / Meta.
 */
export async function retirerLiaison(id: string, par: { admin: AdminPlateforme } | { orgId: string; user: AdminPlateforme }): Promise<Resultat> {
  const l = "admin" in par ? await liaisonPlateforme(id) : await liaisonDe(par.orgId, id);
  if (!l) return { ok: false, error: "Liaison introuvable." };
  if (!peutRetirer(l.etat)) return { ok: false, error: "Liaison déjà refusée ou retirée." };
  let note = "";
  if (l.etat === "INVITATION_ENVOYEE" && l.invitation) {
    const r = await annulerInvitationGoogle(l.invitation).catch((e: Error) => ({ ok: false, message: e.message }));
    note = r.ok ? " Invitation annulée chez Google." : "";
  }
  const auteur = "admin" in par ? par.admin : par.user;
  const n = await majLiaison(l.organizationId, l.id, { etat: "RETIREE", decideParNom: nomAdmin(auteur).slice(0, 200), decideLe: new Date() });
  if ("admin" in par) await journaliser(par.admin, l, "retirée par la plateforme");
  else {
    await recordAudit({ entityType: "ORGANISATION", entityId: l.organizationId, action: "UPDATE", user: par.user, summary: `${resume(l)} : liaison retirée` });
    await journaliserPlateformeAuMieux({ admin: par.user, orgCibleId: l.organizationId, ressource: RESSOURCE, ressourceId: l.id, action: "MODIFICATION", details: `${resume(l)} : retirée par l'entreprise` });
  }
  return { ok: true, message: `Liaison retirée : le CRM ne lit plus ce compte.${note}`, liaison: n };
}

/**
 * « Vérifier » / « Tester l'accès » (console, entreprise, synchro) : SEULEMENT après l'approbation. Met l'état à jour :
 * Google → selon le lien du MCC ; Meta approuvée → ACTIVE dès que l'accès est lu. Une liaison ACTIVE qui échoue reste
 * active (panne passagère) : le test en échec est affiché.
 */
export async function verifierLiaison(l: LiaisonPub): Promise<{ ok: boolean; message: string; liaison: LiaisonPub | null; devenueActive: boolean }> {
  if (!peutVerifier(l.etat)) return { ok: false, message: "Disponible après l'approbation de la plateforme.", liaison: l, devenueActive: false };
  let etat: EtatLiaisonPub = l.etat;
  let v: VerdictAcces;
  if (l.type === "GOOGLE_ADS_CLIENT") {
    let lien: Awaited<ReturnType<typeof lienGoogle>> = null;
    try {
      lien = await lienGoogle(l.numero);
    } catch (e) {
      const m = (e as Error).message.slice(0, 200);
      return { ok: false, message: `Google Ads injoignable : ${m}`, liaison: await majLiaison(l.organizationId, l.id, { testLe: new Date(), testOk: false, testMessage: m }), devenueActive: false };
    }
    etat = etatSelonLienGoogle(lien?.statut ?? null) ?? etat;
    if (etat === "ACTIVE") v = await testerGoogle(l.numero);
    else
      v = {
        ok: false,
        message:
          lien?.statut === "PENDING" ? "Invitation en attente : à accepter dans Google Ads (Accès et sécurité → Gestionnaires)." :
          lien ? `Lien ${lien.statut.toLowerCase()} chez Google : invitation à renvoyer (retirer puis redemander).` :
          "Aucune invitation chez Google.",
      };
  } else {
    v = await testerLiaison(l.type, l.numero);
    if (v.ok && l.etat === "APPROUVEE") etat = "ACTIVE";
  }
  const n = await majLiaison(l.organizationId, l.id, { etat, ...champsTest(v) });
  return { ok: v.ok, message: v.message, liaison: n, devenueActive: etat === "ACTIVE" && l.etat !== "ACTIVE" };
}

export async function verifierLiaisonConsole(id: string, admin: AdminPlateforme): Promise<Resultat> {
  const l = await liaisonPlateforme(id);
  if (!l) return { ok: false, error: "Liaison introuvable." };
  const r = await verifierLiaison(l);
  if (r.devenueActive) await journaliser(admin, l, "accès confirmé, liaison active");
  return r.ok ? { ok: true, message: r.message, liaison: r.liaison } : { ok: false, error: r.message };
}

/** Abonnement Lead Ads d'une page liée ACTIVE (console). */
export async function abonnerLeadAdsConsole(id: string, admin: AdminPlateforme): Promise<Resultat> {
  const l = await liaisonPlateforme(id);
  if (!l) return { ok: false, error: "Liaison introuvable." };
  if (l.type !== "META_PAGE" || l.etat !== "ACTIVE") return { ok: false, error: "Seulement pour une page Facebook liée et active." };
  const r = await abonnerPageLeadAds(l.numero);
  if (!r.ok) return { ok: false, error: r.message };
  await majLiaison(l.organizationId, l.id, { leadgenAbonne: true });
  await journaliser(admin, l, "Lead Ads abonnés (webhook leadgen)");
  return { ok: true, message: r.message };
}

/**
 * Suivi automatique (appelé par la synchro pub) : invitations Google acceptées, partages Meta reçus. Une liaison
 * qui devient active est notée au journal de la plateforme au nom du système.
 */
export async function suivreLiaisonsEnAttente(): Promise<{ verifiees: number; activees: number }> {
  let activees = 0;
  const liste = await liaisonsEnAttenteDAcces();
  for (const l of liste) {
    try {
      const r = await verifierLiaison(l);
      if (r.devenueActive) {
        activees++;
        await journaliser({ id: "systeme", name: "Synchro pub" }, l, "accès confirmé, liaison active");
      }
    } catch (e) {
      journal.warn("[liaisons-pub] vérification impossible :", l.id, (e as Error).message.slice(0, 160));
    }
  }
  return { verifiees: liste.length, activees };
}
