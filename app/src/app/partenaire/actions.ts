"use server";
import { journal as journalApp } from "@/lib/journal";

import { prismaOrg } from "@/lib/organisation/db";
import { sendEmail } from "@/lib/gmail";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { verifierPartenaire } from "@/lib/partenaires/liens";
import { echapper } from "@/lib/partenaires/gabarits";
import { annulerSuivisPartenaire } from "@/lib/actions/partenaire-followup";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { resultatIndisponible } from "@/lib/organisation/statut";
import { getOrgId } from "@/lib/organisation/contexte";
import { urlApp } from "@/lib/config/url-app";

/**
 * Actions des pages PUBLIQUES du suivi des partenaires (aucune connexion : le
 * lien signé HMAC fait office d'accès). Les deux passent par un bouton (POST) :
 * les antivirus de messagerie qui « ouvrent » les liens ne déclenchent rien.
 */

interface Resultat {
  ok: boolean;
  error?: string;
}

async function journal(referrerId: string, summary: string) {
  await (await prismaOrg()).db.auditLog
    .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "Page publique partenaire", summary } })
    .catch((e) => journalApp.error("[partenaire] journal:", (e as Error).message));
}

async function _confirmerInteret(id: string, sig: string, message: string, telephone: string): Promise<Resultat> {
  if (!verifierPartenaire(id, sig)) return { ok: false, error: "Lien invalide." };
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id } });
  if (!r) return { ok: false, error: "Lien expiré." };

  const msg = message.trim().slice(0, 1000) || null;
  const tel = telephone.trim().slice(0, 40) || null;
  const premiereFois = !r.interesseAt;

  await (await prismaOrg()).db.referrer.update({
    where: { id },
    data: {
      interesseAt: r.interesseAt ?? new Date(),
      interesseMessage: msg ?? r.interesseMessage,
      phone: r.phone ?? tel,
      statut: r.statut === "ACTIF" ? "ACTIF" : "INTERESSE",
      // Relance manuelle due tout de suite : quelqu'un doit rappeler ce partenaire.
      rappelContactAt: new Date(),
    },
  });
  const annules = await annulerSuivisPartenaire(id);
  await journal(id, `« Ça m'intéresse » cliqué${annules ? ` — ${annules} relance(s) automatique(s) arrêtée(s)` : ""}${msg ? ` — message : ${msg.slice(0, 200)}` : ""}`);

  // L'IA des partenaires prend le relais (entente + offre d'appel) : L'admin n'est plus dérangé pour un clic.
  // Elle ne peut pas (IA coupée, pas de courriel…) → ancien chemin : alerte à l'admin, à lui de rappeler.
  let iaPrend = false;
  if (premiereFois || msg) {
    const { confierInteretALia } = await import("@/lib/partenaires/interet");
    iaPrend = await confierInteretALia(id, msg, tel).catch((e) => {
      journalApp.error("[partenaire] IA après « Ça m'intéresse »:", (e as Error).message);
      return false;
    });
    if (iaPrend) await journal(id, "« Ça m'intéresse » : confié à l'IA (entente + offre d'appel)");
  }

  if (premiereFois && !iaPrend) {
    const qui = `${r.nom}${r.agence ? ` (${r.agence})` : ""} — ${r.type}`;
    const lignes = [
      `${qui} est intéressé(e) par un partenariat.`,
      `Courriel : ${r.email ?? "—"} · Téléphone : ${tel ?? r.phone ?? "—"}`,
      msg ? `Message : ${msg}` : null,
      "Le suivi automatique est arrêté : à vous de le ou la contacter (Référencement).",
    ].filter(Boolean) as string[];
    await texterAdminSeulement(lignes.join(" "));
    // Le texto peut être coupé (SMS_ENABLED=false → no-op silencieux) : courriel en plus.
    try {
      if (process.env.NOTIFY_ADMIN_EMAIL) await sendEmail({
        to: process.env.NOTIFY_ADMIN_EMAIL,
        subject: `🤝 Partenaire intéressé : ${r.nom}`,
        html:
          lignes.map((l) => `<p>${echapper(l)}</p>`).join("") +
          `<p><a href="${urlApp()}/referencement">Ouvrir Référencement</a></p>`,
        envoi: { categorie: "INTERNE", automatique: true, source: "alerte partenaire intéressé à l'admin" },
      });
    } catch (e) {
      journalApp.error("[partenaire] alerte courriel:", (e as Error).message);
    }
  }
  return { ok: true };
}

async function _desabonnerPartenaire(id: string, sig: string): Promise<Resultat> {
  if (!verifierPartenaire(id, sig)) return { ok: false, error: "Lien invalide." };
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id }, select: { id: true, emailOptOut: true } });
  if (!r) return { ok: true }; // fiche supprimée : plus rien ne partira de toute façon
  if (!r.emailOptOut) {
    await (await prismaOrg()).db.referrer.update({ where: { id }, data: { emailOptOut: true, statut: "INACTIF" } });
    const annules = await annulerSuivisPartenaire(id);
    await journal(id, `Désabonnement par le lien du courriel${annules ? ` — ${annules} relance(s) arrêtée(s)` : ""}`);
  }
  return { ok: true };
}

export async function confirmerInteret(a0: Parameters<typeof _confirmerInteret>[0], a1: Parameters<typeof _confirmerInteret>[1], a2: Parameters<typeof _confirmerInteret>[2], a3: Parameters<typeof _confirmerInteret>[3]): Promise<Resultat> {
  return dansOrgDeLigne("Referrer", "id", a0, () => _confirmerInteret(a0, a1, a2, a3), resultatIndisponible);
}

export async function desabonnerPartenaire(a0: Parameters<typeof _desabonnerPartenaire>[0], a1: Parameters<typeof _desabonnerPartenaire>[1]): Promise<Resultat> {
  return dansOrgDeLigne("Referrer", "id", a0, () => _desabonnerPartenaire(a0, a1), resultatIndisponible);
}
