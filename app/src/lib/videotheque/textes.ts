/**
 * Vidéothèque — textes au client (PUR, testé). Texto court ou courriel ORDINAIRE (pas le gabarit de la marque : ce n'est
 * pas un premier contact), signé `identite.signature` (« Exemple »), JAMAIS de prix ni de montant : un texte qui en
 * contiendrait (titre mal saisi…) est REFUSÉ plutôt qu'envoyé.
 */
import { contientMontant, textoSansMontant } from "@/lib/courriel/transactionnels";
import type { Identite } from "@/lib/organisation/identite";
import { estMomentMessage, remplirMessage, type MessagesVideotheque, type MomentVideo } from "./modele";

const echapper = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const PHRASES: Record<MomentVideo, { intro: string; fin: string; sujet: string }> = {
  AVANT_RENCONTRE: { intro: "Pour bien préparer notre rencontre, voici une courte vidéo", fin: "Au plaisir de vous rencontrer !", sujet: "Préparer notre rencontre" },
  AVANT_TRAVAUX: { intro: "Vos travaux approchent ! Pour bien vous y préparer, voici une courte vidéo", fin: "Au plaisir de commencer chez vous !", sujet: "Préparer le début de vos travaux" },
  APRES_TRAVAUX: { intro: "Merci de nous avoir fait confiance pour vos travaux. Voici une courte vidéo pour la suite", fin: "Merci encore !", sujet: "Merci pour votre confiance" },
};

export interface TextesVideo {
  sms: string;
  sujet: string;
  html: string;
}

/**
 * `messages` (phase 3 VID) : textes modifiables des vidéos de projet. Avant / après les travaux : le texto est le gabarit
 * rempli ; le courriel reprend le même texte (lien cliquable, image d'aperçu), objet « Votre projet avec {entreprise} ».
 * Avant la rencontre : texte d'origine (PHRASES), inchangé.
 */
export function textesVideo(identite: Pick<Identite, "nom" | "signature">, moment: MomentVideo, o: { prenom: string; titre: string; lien: string; poster?: string | null }, messages?: MessagesVideotheque): TextesVideo {
  if (messages && estMomentMessage(moment)) {
    const sms = textoSansMontant(remplirMessage(messages[moment], { prenom: o.prenom, lien: o.lien, signature: identite.signature }));
    const sujet = `Votre projet avec ${identite.nom}`;
    const corps = remplirMessage(messages[moment], { prenom: o.prenom, lien: "\u0000", signature: identite.signature });
    const [avant, apres = ""] = corps.split("\u0000");
    const html =
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222">` +
      `<p>${echapper(avant.trim().replace(/:$/, "").trim())} : <a href="${echapper(o.lien)}"><strong>${echapper(o.titre)}</strong></a></p>` +
      (o.poster ? `<p><a href="${echapper(o.lien)}"><img src="${echapper(o.poster)}" alt="Voir la vidéo" width="240" style="border-radius:12px;max-width:100%"/></a></p>` : "") +
      `<p><a href="${echapper(o.lien)}">Regarder la vidéo</a></p>` +
      (apres.trim() ? `<p>${echapper(apres.trim())}</p>` : "") +
      `</div>`;
    if (contientMontant(`${o.titre} ${sujet} ${corps}`)) throw new Error("Courriel refusé : il contient un montant (convention : jamais de prix dans un courriel).");
    return { sms, sujet, html };
  }
  const p = PHRASES[moment];
  const prenom = o.prenom.trim() || "bonjour";
  const salut = prenom === "bonjour" ? "Bonjour !" : `Bonjour ${prenom} !`;
  const sms = textoSansMontant(`${salut} ${p.intro} : ${o.lien} ${p.fin} ${identite.signature}`);
  const sujet = `${p.sujet} — ${identite.nom}`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222">` +
    `<p>${echapper(salut.replace(" !", ","))}</p>` +
    `<p>${echapper(p.intro)} : <strong>${echapper(o.titre)}</strong>.</p>` +
    (o.poster ? `<p><a href="${echapper(o.lien)}"><img src="${echapper(o.poster)}" alt="Voir la vidéo" width="240" style="border-radius:12px;max-width:100%"/></a></p>` : "") +
    `<p><a href="${echapper(o.lien)}">Regarder la vidéo</a></p>` +
    `<p>${echapper(p.fin)}<br/>${echapper(identite.signature)}</p></div>`;
  if (contientMontant(`${o.titre} ${sujet}`)) throw new Error("Courriel refusé : il contient un montant (convention : jamais de prix dans un courriel).");
  return { sms, sujet, html };
}
