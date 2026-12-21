// Construit la démo de <CartePap> (plan 18, T1.5, chantier B). Hors application, jamais livrée.
// Usage : node build.mjs <dossier node_modules> <dossier de sortie>
// (node_modules = un dossier temporaire avec react, react-dom, maplibre-gl, pmtiles, @protomaps/basemaps, @turf/*, esbuild)
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const [nm, sortie] = process.argv.slice(2);
if (!nm || !sortie) throw new Error("usage : node build.mjs <node_modules> <sortie>");
const ici = path.dirname(fileURLToPath(import.meta.url));
const esbuild = createRequire(path.join(nm, "x.js"))("esbuild");
await esbuild.build({
  entryPoints: { demo: path.join(ici, "demo.tsx") },
  bundle: true,
  outdir: sortie,
  format: "iife",
  target: ["safari16"],
  jsx: "automatic",
  minify: true,
  sourcemap: false,
  nodePaths: [nm],
  alias: { "@": path.resolve(ici, "../../../src") },
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "css" },
  logLevel: "info",
});
