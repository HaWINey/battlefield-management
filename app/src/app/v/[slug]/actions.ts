"use server";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — action PUBLIQUE de la carte d'affaires QR /v/<slug> (aucune
 * connexion, comme les pages /partenaire/ : /v/ est dans PAGES_A_ACTIONS_PUBLIQUES). Autonome : l'organisation vient du
 * SLUG du vendeur (lib/organisation/ligne.ts), jamais du visiteur. Protections du formulaire du site : champ piège,
 * durée de remplissage, limite par IP (en base), Turnstile (sauf INTAKE_TURNSTILE_REQUIRED=false, même interrupteur que
 * le site), 2 demandes au plus par numéro en 24 h. Fonction porte_a_porte exigée.
 */
import { headers } from "next/headers";
import { journal } from "@/lib/journal";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { prisma } from "@/lib/prisma";
import { etatFonction } from "@/lib/acces/garde";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { verifierTurnstile } from "@/lib/securite/turnstile";
import { telephoneNanp } from "@/lib/securite/intake-site";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { validerDemandeCarte } from "@/lib/pap/motivation";
import { lirePorteSignee } from "@/lib/pap/motivation-lien";
import { carteDuSlug, creerLeadCarte } from "@/lib/pap/motivation-donnees";
import { slugValide } from "@/lib/pap/vendeurs";

interface Resultat { ok: boolean; error?: string }

const DEMANDES_PAR_IP_HEURE = 5;
const DEMANDES_PAR_TELEPHONE_24H = 2;
export async function demanderEstimationCarte(slug: string, champs: Record<string, unknown>): Promise<Resultat> {
  if (typeof slug !== "string" || !slugValide(slug) || !champs || typeof champs !== "object" || Array.isArray(champs)) return { ok: false, error: "Demande invalide." };
  try {
    return await dansOrgDeLigne("VendeurPap", "slug", slug, () => traiter(slug, champs), () => ({ ok: false, error: "Ce service est temporairement indisponible." }));
  } catch (e) {
    journal.error("[pap] carte QR : échec de la demande", (e as Error).message);
    return { ok: false, error: "Un pépin est survenu. Réessayez dans un instant ou appelez-nous." };
  }
}

async function traiter(slug: string, champs: Record<string, unknown>): Promise<Resultat> {
  const orgId = await getOrgId();
  if ((await etatFonction("porte_a_porte", orgId)) !== "permis") return { ok: false, error: "Demande invalide." };
  const carte = await carteDuSlug(orgId, slug);
  if (!carte) return { ok: false, error: "Demande invalide." };

  const verdict = validerDemandeCarte(champs, telephoneNanp);
  if (verdict.type === "faux-succes") {
    journal.warn(`[pap] carte QR ${slug} : envoi ignoré (${verdict.raison}), rien créé`);
    return { ok: true };
  }
  if (verdict.type === "refus") return { ok: false, error: verdict.message };

  const h = headers();
  const ip = h.get("cf-connecting-ip")?.trim() || "sans-cf";
  const parIp = await limiteParFenetre(`pap-carte:ip:${ip}`, DEMANDES_PAR_IP_HEURE, 3600_000);
  if (!parIp.ok) return { ok: false, error: "Trop de demandes. Réessayez plus tard ou appelez-nous." };
  if (process.env.INTAKE_TURNSTILE_REQUIRED !== "false" && !(await verifierTurnstile(champs.jeton, ip, "pap_carte"))) {
    return { ok: false, error: "La vérification anti-robot a échoué. Rechargez la page et réessayez." };
  }

  const d = verdict.demande;
  const recents = await prismaPourOrg(prisma, orgId).lead.count({ where: { phone: d.telephone, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (recents >= DEMANDES_PAR_TELEPHONE_24H) {
    journal.warn(`[pap] carte QR ${slug} : ${recents} lead(s) de ce numéro en 24 h, rien créé`);
    return { ok: true };
  }

  const porteId = lirePorteSignee(typeof champs.p === "string" ? champs.p : null, process.env.AUTH_SECRET);
  const r = await creerLeadCarte(orgId, carte.vendeur?.id ?? null, d, porteId);
  if (!r.ok) return { ok: false, error: r.error };
  await texterAdminSeulement(`📇 Carte QR${carte.vendeur ? ` de ${carte.vendeur.prenom}` : ""} : demande d'estimation de ${d.nom}${r.nouveau ? "" : " (dossier déjà actif)"}. À rappeler.`).catch((e) =>
    journal.warn("[pap] carte QR : texto à l'admin", (e as Error).message),
  );
  return { ok: true };
}
