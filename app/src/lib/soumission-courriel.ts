/**
 * Courriel et texto envoyés au client avec sa soumission — code PUR, partagé par l'envoi (lib/send-quote-core.ts)
 * et par la page d'aperçu (/devis/[id]/courriel) : ce que l'admin voit à l'aperçu est EXACTEMENT ce qui part.
 * Conventions : JAMAIS de montant, lien de consultation + signature toujours présent, signé `identite.signature`.
 */
import type { Identite } from "@/lib/organisation/identite";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { paletteSoumission } from "@/lib/marque/marque";
import { hexCourt } from "@/lib/marque/couleurs";

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function courrielSoumission(identite: Identite, p: { numero: string; destNom: string; lien: string }): { sujet: string; html: string } {
  const lien = echapper(p.lien);
  const nom = echapper(identite.nom);
  const tel = echapper(telephoneSoumission(identite));
  const pied = [nom, tel, identite.site && echapper(identite.site)].filter(Boolean).join(" · ");
  return {
    sujet: `Votre soumission ${p.numero} — ${identite.nom}`,
    html:
      `<p>Bonjour ${echapper(p.destNom)},</p>` +
      `<p>Votre soumission <strong>${echapper(p.numero)}</strong> de <strong>${nom}</strong> est prête. Tous les détails (étapes, prix et taxes) s'y trouvent — vous pouvez la consulter et la signer directement en ligne :</p>` +
      `<p><a href="${lien}" style="display:inline-block;background:${paletteSoumission(identite.marque).rose};color:${hexCourt(identite.marque.texteSurPrimaire)};padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Consulter et signer la soumission</a></p>` +
      `<p style="font-size:12px;color:#6b7280">Ou copiez ce lien : ${lien}</p>` +
      `<p>Si vous avez des questions ou souhaitez ajuster quoi que ce soit, répondez simplement à ce courriel ou appelez-nous au ${tel} — ça nous fera plaisir d'en discuter.</p>` +
      `<p>Merci de votre confiance,<br/>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${pied}</span></p>`,
  };
}

export function textoSoumission(identite: Identite, p: { prenom: string; numero: string; lien: string; aussiParCourriel?: string | null }): string {
  return (
    `Bonjour ${p.prenom}! Votre soumission ${p.numero} de ${identite.nom} est prête.` +
    ` Vous pouvez la consulter et la signer directement ici : ${p.lien}` +
    (p.aussiParCourriel ? ` (aussi envoyée par courriel à ${p.aussiParCourriel})` : "") +
    ` — Si vous avez des questions, répondez simplement à ce message. 😊`
  );
}

/**
 * Courriel de remerciement envoyé au client APRÈS sa signature, avec la copie signée en pièce jointe.
 * Conventions : aucun montant dans le texte (ils sont dans la pièce jointe), prochaines étapes en pourcentages, signé
 * `identite.signature`. Ordinaire (pas un 1er courriel de séquence) : sobre, sans bouton.
 */
export function courrielRemerciement(identite: Identite, p: { numero: string; destNom: string; paiement: string; lienPage: string; contact: string | null }): { sujet: string; html: string } {
  const tel = echapper(telephoneSoumission(identite));
  const pied = [echapper(identite.nom), tel, identite.site && echapper(identite.site)].filter(Boolean).join(" · ");
  return {
    sujet: `Merci ! Votre soumission ${p.numero} est signée — ${identite.nom}`,
    html:
      `<p>Bonjour ${echapper(p.destNom)},</p>` +
      `<p>Merci de votre confiance ! Nous avons bien reçu votre signature pour la soumission <strong>${echapper(p.numero)}</strong>. Votre copie signée est jointe à ce courriel (vous pouvez aussi la télécharger sur <a href="${echapper(p.lienPage)}">la page de votre soumission</a>).</p>` +
      `<p><strong>Vos prochaines étapes</strong></p>` +
      `<ol>` +
      `<li>Nous vous contactons très bientôt pour confirmer les détails et réserver votre date de début.</li>` +
      `<li>Paiement : ${echapper(p.paiement)}.</li>` +
      `<li>Nous réalisons les travaux tels que décrits dans la soumission.</li>` +
      `</ol>` +
      `<p>${p.contact ? `${echapper(p.contact)}. ` : ""}Vous pouvez aussi répondre directement à ce courriel ou nous appeler au ${tel}.</p>` +
      `<p>Au plaisir de travailler avec vous,<br/>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${pied}</span></p>`,
  };
}
