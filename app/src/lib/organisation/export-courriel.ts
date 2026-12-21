/**
 * Courriels du cycle de vie d'une entreprise (module 13 R17) : au nom de la PLATEFORME « Battlefield » (R23), jamais de
 * l'organisation opératrice, aucun prix. Gabarits PURS (testés).
 */
import { NOM_PLATEFORME, type Courriel } from "./invitation-courriel";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const jour = (d: Date) => d.toLocaleDateString("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "long", day: "numeric" });

/** Export prêt : lien personnel (7 jours), qui redemande le mot de passe du propriétaire. */
export function courrielExport(e: { nom: string; organisation: string; lien: string; expireLe: Date }): Courriel {
  return {
    subject: `${NOM_PLATEFORME} — l'export des données de « ${e.organisation} » est prêt`,
    text:
      `Bonjour ${e.nom},\n\n` +
      `L'export complet des données de « ${e.organisation} » est prêt (fichier ZIP : tableaux JSON et CSV, documents et photos).\n\n` +
      `Téléchargez-le ici jusqu'au ${jour(e.expireLe)} (votre mot de passe vous sera demandé) :\n${e.lien}\n\n` +
      `Ce lien est personnel : ne le transférez pas.\n\n— ${NOM_PLATEFORME}`,
    html:
      `<p>Bonjour ${esc(e.nom)},</p>` +
      `<p>L'export complet des données de « ${esc(e.organisation)} » est prêt (fichier ZIP : tableaux JSON et CSV, documents et photos).</p>` +
      `<p><a href="${esc(e.lien)}">Télécharger l'export</a> — jusqu'au ${esc(jour(e.expireLe))}, votre mot de passe vous sera demandé.</p>` +
      `<p style="color:#888">Ce lien est personnel : ne le transférez pas.</p><p style="color:#888">— ${NOM_PLATEFORME}</p>`,
  };
}
