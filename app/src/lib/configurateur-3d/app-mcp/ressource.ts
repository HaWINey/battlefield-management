/**
 * Ressource MCP Apps du configurateur 3D (spécification io.modelcontextprotocol/ui, version 2026-01-26) :
 * page HTML autonome (moteur three.js intégré en ligne). Le paquet JS est construit au build de l'image
 * (scripts/configurateur/construire-app-mcp.mjs → public/configurateur/app-mcp.js) et lu ici au premier appel.
 * CSP : le domaine du CRM est déclaré (`_meta.ui.csp`) pour les fichiers du rendu réaliste sous /3d (textures et
 * photo = images, HDRI et modèles GLB = fetch ; en-têtes CORS dans next.config.mjs). Un hôte qui refuse : repli
 * procédural (textures dessinées, blocs à la place des modèles).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { baseCrm } from "../serveur/service";

export const URI_CONFIGURATEUR = "ui://battlefield/configurateur-3d.html";
export const MIME_APP = "text/html;profile=mcp-app";

export const RESSOURCES_UI = [
  { uri: URI_CONFIGURATEUR, name: "Configurateur 3D", description: "Configurateur 3D interactif : tourner la pièce, poser des notes, essayer les options et les finis.", mimeType: MIME_APP },
];

let cache: string | null = null;

async function paquet(): Promise<string | null> {
  if (cache) return cache;
  for (const p of [path.join(process.cwd(), "public/configurateur/app-mcp.js"), path.join(process.cwd(), "app/public/configurateur/app-mcp.js")]) {
    try {
      cache = await readFile(p, "utf8");
      return cache;
    } catch { /* essai suivant */ }
  }
  return null;
}

/** HTML de la ressource (le `</script` du paquet est neutralisé pour l'insertion en ligne). */
export async function htmlConfigurateur(): Promise<string> {
  const js = await paquet();
  const corps = js
    ? `<div id="app"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script>`
    : `<p style="font:14px sans-serif;padding:16px">Configurateur indisponible : le paquet de l'interface n'a pas été construit. Ouvrez le lien de l'éditeur.</p>`;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Configurateur 3D</title></head><body style="margin:0">${corps}</body></html>`;
}

export async function lireRessourceUi(uri: string) {
  if (uri !== URI_CONFIGURATEUR) return null;
  const crm = baseCrm();
  return {
    uri, mimeType: MIME_APP, text: await htmlConfigurateur(),
    _meta: { ui: { prefersBorder: true, permissions: { clipboardWrite: {} }, csp: { resourceDomains: [crm], connectDomains: [crm] } } },
  };
}
