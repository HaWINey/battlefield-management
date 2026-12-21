/**
 * Plan 22 — rendu HTML du contrat rempli (code PUR) : aperçu de l'onglet Contrat, section repliable de la page de
 * signature, et copie figée à la signature (ContratSigne.htmlRendu). Tout le texte est échappé.
 */
import type { Bloc } from "./types";

export const echapper = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function blocHtml(b: Bloc): string {
  switch (b.type) {
    case "entete": return `<header class="ct-entete"><h1>${echapper(b.titre)}</h1>${b.lignes.map((l) => `<p>${echapper(l)}</p>`).join("")}</header>`;
    case "tableau": return `<table class="ct-tableau"><tbody>${b.lignes.map((l) => `<tr><th scope="row">${echapper(l.etiquette)}</th><td>${echapper(l.valeur)}</td></tr>`).join("")}</tbody></table>`;
    case "section": return `<h2>${echapper(b.titre)}</h2>`;
    case "sousTitre": return `<h3>${echapper(b.texte)}</h3>`;
    case "p": return `<p${b.numero ? ' class="ct-article"' : ""}>${b.numero ? `<span class="ct-numero">${b.numero}.</span> ` : ""}${echapper(b.texte)}</p>`;
    case "liste": return b.ordonnee
      ? `<ol start="${b.debut ?? 1}">${b.items.map((x) => `<li>${echapper(x)}</li>`).join("")}</ol>`
      : `<ul>${b.items.map((x) => `<li>${echapper(x)}</li>`).join("")}</ul>`;
    case "encadre": return `<p class="ct-encadre">${echapper(b.texte)}</p>`;
    case "versements": return `<table class="ct-versements"><tbody>${b.lignes.map((l) => `<tr><th scope="row">${echapper(l.libelle)}</th><td>${l.pct}&nbsp;%</td><td>${echapper(l.montant)}</td></tr>`).join("")}</tbody></table>`;
  }
}

/** Fragment HTML du contrat (à placer dans un conteneur `.contrat`). */
export const contratHtml = (blocs: Bloc[]): string => blocs.map(blocHtml).join("\n");

/** Styles du contrat : lisible sur téléphone, sobre, sans dépendre des styles de la page. */
export const STYLES_CONTRAT = `
.contrat{font-size:14px;line-height:1.55;color:#1f1c24;overflow-wrap:anywhere}
.contrat h1{font-size:17px;font-weight:700;margin:0 0 6px}
.contrat h2{font-size:14px;font-weight:700;letter-spacing:.03em;margin:22px 0 8px;padding-top:12px;border-top:1px solid #e3dee6}
.contrat h3{font-size:14px;font-weight:600;margin:14px 0 6px}
.contrat p{margin:0 0 9px}
.contrat .ct-entete p{margin:0;color:#5a5563;font-size:13px}
.contrat .ct-numero{font-weight:600}
.contrat ul,.contrat ol{margin:0 0 9px;padding-left:22px}
.contrat li{margin-bottom:3px}
.contrat table{width:100%;border-collapse:collapse;margin:10px 0 12px}
.contrat th,.contrat td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #e3dee6;font-weight:400}
.contrat th{color:#5a5563;width:38%}
.contrat .ct-versements td{white-space:nowrap}
.contrat .ct-encadre{border:1.5px solid #1f1c24;border-radius:6px;padding:10px 12px;font-weight:600}
@media (max-width:520px){.contrat .ct-tableau th,.contrat .ct-tableau td{display:block;width:100%;border-bottom:0;padding:2px 0}.contrat .ct-tableau tr{display:block;padding:6px 0;border-bottom:1px solid #e3dee6}}
`;

/** Document HTML autonome figé à la signature. */
export function documentHtmlFige(blocs: Bloc[], titre: string): string {
  return `<!doctype html><html lang="fr-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${echapper(titre)}</title><style>body{margin:0;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff}${STYLES_CONTRAT}</style></head><body><main class="contrat">${contratHtml(blocs)}</main></body></html>`;
}
