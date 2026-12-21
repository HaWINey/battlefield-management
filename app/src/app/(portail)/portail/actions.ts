"use server";

/**
 * Actions du PORTAIL. Chacune commence par exigerPortail(), par sur() → dansPortail (connexion + rôle SOUS_TRAITANT + compte
 * actif relu en base), puis vérifie le RATTACHEMENT par une lecture sur les vues du portail
 * (tâche à lui, projet attitré, signalement à lui) AVANT d'écrire. Tout est journalisé (trace.ts).
 * Aucune n'écrit directement dans une table du CRM : voir lib/portail/ecriture.ts.
 */
import { revalidatePath } from "next/cache";
import { isRedirectError } from "next/dist/client/components/redirect";
import { isNotFoundError } from "next/dist/client/components/not-found";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { projetAttitre, signalementAMoi, tacheAMoi } from "@/lib/portail/lecture";
import { ajouterMessageSignalement, creerSignalement, enregistrerDeclaration, enregistrerPrix } from "@/lib/portail/ecriture";
import { verifierLimite } from "@/lib/rate-limit";
import { changerMotDePasse } from "@/lib/portail/activation";
import { journal } from "@/lib/journal";
import { nomEntreprise } from "@/lib/portail/entreprise";

export interface ResultatPortail {
  ok: boolean;
  error?: string;
}

const INTROUVABLE = "Introuvable, ou ce chantier ne vous est plus attitré.";
const TROP = "Trop d'envois en peu de temps. Réessayez dans quelques minutes.";

/**
 * Audit M3 : chaque action tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation) ;
 * le message d'erreur nomme CETTE entreprise (jamais l'opératrice par repli).
 */
async function sur(nom: string, fn: (compte: ComptePortail) => Promise<ResultatPortail>): Promise<ResultatPortail> {
  const vu: { org: string | null } = { org: null };
  try {
    return await dansPortail((compte, org) => {
      vu.org = org;
      return fn(compte);
    });
  } catch (e) {
    // Les redirections et « introuvable » de Next doivent se propager.
    if (isRedirectError(e) || isNotFoundError(e)) throw e;
    journal.error(`[portail] ${nom} en échec`, e);
    const entreprise = vu.org ? await nomEntreprise(vu.org).catch(() => null) : null;
    return { ok: false, error: `Erreur inattendue — réessayez. Si ça persiste, appelez ${entreprise ?? "l'entreprise"}.` };
  }
}

export async function declarerAvancement(tacheId: string, progression: number, terminee: boolean, note: string): Promise<ResultatPortail> {
  return sur("declarer", async (compte) => {
    if (!verifierLimite(`portail:ecriture:${compte.id}`, 60, 3600_000).ok) return { ok: false, error: TROP };
    if (typeof tacheId !== "string" || !Number.isFinite(progression)) return { ok: false, error: "Saisie invalide." };
    const r = await tacheAMoi(compte.id, tacheId);
    if (!r) return { ok: false, error: INTROUVABLE };
    await enregistrerDeclaration(r.compte, r.tache, { progression, terminee: terminee === true, note: typeof note === "string" ? note : null });
    revalidatePath(`/portail/projets/${r.tache.projet_id}`);
    return { ok: true };
  });
}

export async function signalerProbleme(projetId: string, titre: string, texte: string): Promise<ResultatPortail> {
  return sur("signaler", async (compte) => {
    if (!verifierLimite(`portail:ecriture:${compte.id}`, 60, 3600_000).ok) return { ok: false, error: TROP };
    if (typeof titre !== "string" || !titre.trim()) return { ok: false, error: "Donnez un titre au problème." };
    if (typeof texte !== "string" || !texte.trim()) return { ok: false, error: "Décrivez le problème." };
    const r = await projetAttitre(compte.id, projetId);
    if (!r) return { ok: false, error: INTROUVABLE };
    await creerSignalement(r.compte, r.projet, titre, texte);
    revalidatePath(`/portail/projets/${projetId}`);
    return { ok: true };
  });
}

export async function repondreSignalement(signalementId: string, texte: string): Promise<ResultatPortail> {
  return sur("repondre", async (compte) => {
    if (!verifierLimite(`portail:ecriture:${compte.id}`, 60, 3600_000).ok) return { ok: false, error: TROP };
    if (typeof texte !== "string" || !texte.trim()) return { ok: false, error: "Écrivez un message." };
    const r = await signalementAMoi(compte.id, signalementId);
    if (!r) return { ok: false, error: INTROUVABLE };
    if (r.signalement.statut === "RESOLU") return { ok: false, error: "Ce signalement est réglé. Ouvrez-en un nouveau au besoin." };
    await ajouterMessageSignalement(r.compte, r.signalement, texte);
    revalidatePath(`/portail/signalements/${signalementId}`);
    return { ok: true };
  });
}

const montant = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : NaN;
};

export async function soumettrePrix(libelle: string, unite: string, prix: string, prixMin: string, prixMax: string, note: string): Promise<ResultatPortail> {
  return sur("prix", async (compte) => {
    if (!verifierLimite(`portail:ecriture:${compte.id}`, 60, 3600_000).ok) return { ok: false, error: TROP };
    if (typeof libelle !== "string" || !libelle.trim()) return { ok: false, error: "Indiquez le travail (ex. pose de céramique au mur)." };
    if (typeof unite !== "string" || !unite.trim()) return { ok: false, error: "Indiquez l'unité (ex. pi², heure, forfait)." };
    const [p, min, max] = [montant(prix), montant(prixMin), montant(prixMax)];
    if ([p, min, max].some((x) => Number.isNaN(x))) return { ok: false, error: "Montant invalide." };
    if (p === null && (min === null || max === null)) return { ok: false, error: "Donnez un prix, ou une fourchette (minimum et maximum)." };
    if (min !== null && max !== null && min > max) return { ok: false, error: "Le minimum dépasse le maximum." };
    await enregistrerPrix(compte, { libelle, unite, prix: p, prixMin: min, prixMax: max, note: typeof note === "string" ? note : null });
    revalidatePath("/portail/prix");
    return { ok: true };
  });
}

/** Changer son mot de passe (connecté). Le mot de passe n'est jamais journalisé. */
export async function changerMonMotDePasse(actuel: string, nouveau: string, confirmation: string): Promise<ResultatPortail> {
  return sur("mot-de-passe", async (compte) => {
    if (!verifierLimite(`portail:mdp:${compte.id}`, 5, 15 * 60_000).ok) return { ok: false, error: "Trop d'essais. Réessayez dans 15 minutes." };
    if (typeof actuel !== "string" || typeof nouveau !== "string" || typeof confirmation !== "string") return { ok: false, error: "Saisie invalide." };
    const r = await changerMotDePasse(compte.id, actuel, nouveau, confirmation);
    return r.ok ? { ok: true } : { ok: false, error: r.erreur };
  });
}
