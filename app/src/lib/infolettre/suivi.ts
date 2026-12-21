/**
 * Suivi des ouvertures et des clics de l'infolettre :
 *  - ouverture : pixel 1×1 propre à chaque destinataire (les lecteurs qui chargent les images d'office,
 *    comme Apple Mail, en ajoutent : le taux d'ouverture est une estimation haute);
 *  - clic : chaque lien http(s) passe par une redirection signée (destinataire + adresse : aucune
 *    redirection ouverte possible). Le lien de désabonnement n'est jamais emballé.
 */
import { baseCrm, signer } from "@/lib/infolettre/liens";

export const lienOuverture = (destId: string) => `${baseCrm()}/api/public/infolettre/o/${destId}/${signer(`ouverture:${destId}`)}`;
export const lienClic = (destId: string, url: string) =>
  `${baseCrm()}/api/public/infolettre/c/${destId}/${signer(`clic:${destId}:${url}`)}?u=${encodeURIComponent(url)}`;

const decoder = (u: string) => u.replaceAll("&amp;", "&");

/** Emballe les liens et ajoute le pixel. Fonction pure (testée). */
export function instrumenter(html: string, destId: string): string {
  const avecLiens = html.replace(/href="(https?:\/\/[^"]+)"/g, (tout, url: string) =>
    /\/infolettre\/desabonner\//.test(url) ? tout : `href="${lienClic(destId, decoder(url)).replaceAll("&", "&amp;")}"`,
  );
  const pixel = `<img src="${lienOuverture(destId)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;opacity:0">`;
  return avecLiens.includes("</body>") ? avecLiens.replace("</body>", `${pixel}</body>`) : avecLiens + pixel;
}
