// Paquet de l'interface MCP Apps du configurateur 3D (moteur three.js compris), inséré en ligne dans la ressource
// ui://battlefield/configurateur-3d.html (lib/configurateur-3d/app-mcp/ressource.ts). Lancé par le Dockerfile avant
// next build ; sortie : public/configurateur/app-mcp.js (non versionnée).
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const r = await build({
  entryPoints: [path.join(app, "src/lib/configurateur-3d/app-mcp/entree.ts")],
  bundle: true, minify: true, format: "iife", platform: "browser", target: "es2020", legalComments: "none",
  outfile: path.join(app, "public/configurateur/app-mcp.js"), logLevel: "error", metafile: true,
});
const octets = Object.values(r.metafile.outputs).reduce((s, o) => s + o.bytes, 0);
console.log(`app MCP du configurateur : ${(octets / 1024).toFixed(0)} Ko`);
