/**
 * Courriel « voici la direction proposée pour votre projet » (lot 2 du parcours matériaux) — code PUR, partagé par
 * l'envoi et l'aperçu : ce que l'on voit à l'aperçu est EXACTEMENT ce qui part.
 * Conventions : JAMAIS de prix, lien vers la page d'avis toujours présent, signé `identite.signature`. Envoi
 * ponctuel (pas une séquence) : présenté comme le courriel de soumission, avec un bouton.
 */
import type { Identite } from "@/lib/organisation/identite";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { paletteSoumission } from "@/lib/marque/marque";
import { hexCourt } from "@/lib/marque/couleurs";

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function courrielAvis(identite: Identite, p: { destNom: string; piece: string; lien: string; mot?: string | null }): { sujet: string; html: string } {
  const lien = echapper(p.lien);
  const tel = echapper(telephoneSoumission(identite));
  const pied = [echapper(identite.nom), tel, identite.site && echapper(identite.site)].filter(Boolean).join(" · ");
  const mot = (p.mot ?? "").trim();
  return {
    sujet: `Votre projet de ${p.piece.toLowerCase()} : la direction proposée — ${identite.nom}`,
    html:
      `<p>Bonjour ${echapper(p.destNom)},</p>` +
      `<p>Avant de finaliser votre soumission, voici la direction que nous vous proposons pour votre ${echapper(p.piece.toLowerCase())} : une image de votre pièce rénovée et les matériaux choisis.</p>` +
      (mot ? `<p>${echapper(mot).replace(/\n/g, "<br/>")}</p>` : "") +
      `<p>Dites-nous en un clic si on s'en va dans la bonne direction, ou ce que vous aimeriez changer :</p>` +
      `<p><a href="${lien}" style="display:inline-block;background:${paletteSoumission(identite.marque).rose};color:${hexCourt(identite.marque.texteSurPrimaire)};padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Voir la direction proposée</a></p>` +
      `<p style="font-size:12px;color:#6b7280">Ou copiez ce lien : ${lien}</p>` +
      `<p>Vous pouvez aussi répondre simplement à ce courriel ou nous appeler au ${tel}.</p>` +
      `<p>Merci,<br/>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${pied}</span></p>`,
  };
}
