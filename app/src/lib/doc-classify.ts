import type { DocCategorie } from "@prisma/client";

/**
 * Classement automatique des fichiers de l'explorateur : la catégorie est
 * déduite du type MIME et du nom du fichier au moment du téléversement
 * (Factures, Soumissions, Rapports, Photos, Autres).
 */
export function classifyDocument(nom: string, mime: string | null): DocCategorie {
  if (mime?.startsWith("image/")) return "PHOTO";
  const n = nom
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, ""); // sans accents
  if (/(factur|invoice|\bfac[-_ ]|recu|receipt|releve)/.test(n)) return "FACTURE";
  if (/(soumission|devis|\bsou[-_ ]|quote|estimation)/.test(n)) return "SOUMISSION";
  if (/(rapport|report|bilan|resultats|paie|budget|analyse)/.test(n)) return "RAPPORT";
  return "AUTRE";
}
