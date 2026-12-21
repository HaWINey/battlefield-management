/**
 * Gabarit unique de confirmation de rendez-vous (lead). Personnalisé par la
 * salutation « Bonjour M./Mme Nom, ». Sans prix, signé `identite.signature`. Module neutre
 * (réutilisable par les server actions et par un script d'envoi de test) : l'identité vient de l'appelant.
 * Téléphone : celui des soumissions (`telephoneSoumissions`), comme avant.
 */
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";

export function courrielConfirmationRdv(identite: Identite, nom: string, date: Date, type: string | null, endroit: string): string {
  const dateLong = new Intl.DateTimeFormat("fr-CA", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Toronto",
  }).format(date);
  const heure = new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Toronto" })
    .format(date).replace(":", " h ");
  const tel = telephoneFormate(identite.telephoneSoumissions, "-");
  const salut = nom ? `Bonjour ${nom},` : "Bonjour,";
  const ligne = (label: string, val: string | null) =>
    val ? `<tr><td style="padding:2px 16px 2px 0;color:#6b7280">${label}</td><td><strong>${val}</strong></td></tr>` : "";
  return `
    <p>${salut}</p>
    <p>Merci d'avoir pris le temps de fixer un rendez-vous avec nous. C'est confirmé de notre côté.</p>
    <table style="font-size:15px;margin:12px 0;border-collapse:collapse">
      ${ligne("Type de rendez-vous", type)}
      ${ligne("Date et heure", `${dateLong}, à ${heure}`)}
      ${ligne("Endroit", endroit || null)}
    </table>
    <p>Prévoyez environ 30 à 45 minutes. On va prendre le temps de bien regarder votre projet, de répondre à vos questions et de vous expliquer clairement les options qui s'offrent à vous. Aucune pression, aucun engagement — l'idée, c'est surtout que vous ayez l'heure juste avant de prendre une décision.</p>
    <p>Si vous avez des photos d'inspiration, un modèle que vous avez vu quelque part ou même juste une idée de budget en tête, gardez ça sous la main. Ça nous aide beaucoup à viser juste du premier coup.</p>
    <p>Et si un imprévu arrive, un simple message au ${tel} et on replace ça ensemble. Ça arrive à tout le monde.</p>
    <p>Au plaisir de vous rencontrer,</p>
    <p>${identite.signature} — Rénovation cuisine et salle de bain<br/>${[tel, identite.site].filter(Boolean).join(" | ")}</p>
  `;
}

/** Sujet du courriel de confirmation, avec la date du rendez-vous. */
export function sujetConfirmationRdv(identite: Identite, date: Date): string {
  const dateCourt = new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" }).format(date);
  return `C'est confirmé — votre rendez-vous du ${dateCourt} avec ${identite.signature}`;
}
