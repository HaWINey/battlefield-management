/**
 * Courriel « votre soumission avance » (parcours matériaux, lot 5) — code PUR, partagé par l'aperçu et l'envoi.
 * Courriel ORDINAIRE (pas le gabarit de la marque : ce n'est pas un premier contact), signé `identite.signature`
 * (« Exemple »), JAMAIS de prix. Date de réception facultative, choisie à l'envoi.
 */
import type { Identite } from "@/lib/organisation/identite";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { contientUnPrix } from "@/lib/marketing/publication";

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** « 2026-11-28 » → « vendredi 28 novembre » (heure de Québec, à midi pour éviter le changement de jour). */
export function dateLisible(iso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T17:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" });
}

export class ErreurNouvelles extends Error {}

export function courrielNouvelles(identite: Identite, p: { prenom: string; date?: string | null; mot?: string | null }): { sujet: string; html: string; texte: string } {
  const mot = (p.mot ?? "").trim();
  if (contientUnPrix(mot)) throw new ErreurNouvelles("Jamais de prix dans un courriel : retirez le montant du message.");
  const quand = p.date ? dateLisible(p.date) : null;
  if (p.date && !quand) throw new ErreurNouvelles("Date invalide (AAAA-MM-JJ).");
  const tel = telephoneSoumission(identite);
  const paragraphes = [
    `Bonjour ${p.prenom},`,
    "Un petit mot pour vous dire que nous travaillons sur votre soumission. Nous attendons les derniers prix de nos partenaires pour vous donner un prix juste et complet.",
    quand ? `Vous la recevrez d'ici ${quand}.` : "Vous la recevrez très bientôt.",
    ...(mot ? [mot] : []),
    `D'ici là, si vous avez une question, répondez simplement à ce courriel ou appelez-nous au ${tel}.`,
  ];
  const texte = `${paragraphes.join("\n\n")}\n\nMerci de votre patience,\n${identite.signature}`;
  const html =
    `<div dir="ltr">${paragraphes.map((x) => `<p>${echapper(x).replace(/\n/g, "<br/>")}</p>`).join("")}` +
    `<p>Merci de votre patience,<br/>${echapper(identite.signature)}</p></div>`;
  return { sujet: `Votre soumission avance — ${identite.nom}`, html, texte };
}

/**
 * Jours ouvrables (lun.–ven.) écoulés entre deux instants, comptés en jours de Québec.
 * Sert au rappel « Donner des nouvelles » : 3 jours ouvrables après les mesures ou l'avis du client.
 */
export function joursOuvrablesEntre(debut: Date, fin: Date): number {
  const jour = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    return new Date(`${p}T12:00:00Z`);
  };
  const a = jour(debut);
  const b = jour(fin);
  let n = 0;
  for (const t = new Date(a); t < b; ) {
    t.setUTCDate(t.getUTCDate() + 1);
    const j = t.getUTCDay();
    if (t <= b && j !== 0 && j !== 6) n++;
  }
  return n;
}

export const JOURS_AVANT_RAPPEL = 3;
/** Événements plus vieux que ça : pas de rappel (évite une avalanche de tâches sur les vieux dossiers). */
export const FENETRE_RAPPEL_JOURS = 30;

/**
 * Dossiers à rappeler (PUR une fois les données lues) : dernier événement (mesures, avis du client) il y a au moins
 * 3 jours ouvrables et au plus 30 jours, aucune soumission envoyée depuis, aucune nouvelle donnée depuis.
 */
export function aRappeler(c: { depuis: Date; soumissionEnvoyeeDepuis: boolean; nouvellesDepuis: boolean }, maintenant: Date): boolean {
  if (c.soumissionEnvoyeeDepuis || c.nouvellesDepuis) return false;
  if (maintenant.getTime() - c.depuis.getTime() > FENETRE_RAPPEL_JOURS * 86_400_000) return false;
  return joursOuvrablesEntre(c.depuis, maintenant) >= JOURS_AVANT_RAPPEL;
}

