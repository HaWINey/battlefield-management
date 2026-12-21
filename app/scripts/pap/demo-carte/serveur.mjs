// Petit serveur de la démo de <CartePap> (plan 18, T1.5, chantier B) : page, paquet, tuiles PMTiles (Range) et polices.
// Usage : node serveur.mjs <dossier du paquet> <dossier des tuiles> [port]
import { createReadStream, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const [dist, tuiles, port = "8790"] = process.argv.slice(2);
const ici = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".pmtiles": "application/vnd.pmtiles", ".pbf": "application/x-protobuf" };
function envoyer(req, res, fichier) {
  let st;
  try { st = statSync(fichier); } catch { res.writeHead(404); return res.end(); }
  const type = TYPES[path.extname(fichier)] ?? "application/octet-stream";
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  const tetes = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
  if (m) {
    const debut = m[1] === "" ? st.size - Number(m[2]) : Number(m[1]);
    const fin = m[1] !== "" && m[2] !== "" ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    res.writeHead(206, { ...tetes, "content-range": `bytes ${debut}-${fin}/${st.size}`, "content-length": fin - debut + 1 });
    return createReadStream(fichier, { start: debut, end: fin }).pipe(res);
  }
  res.writeHead(200, { ...tetes, "content-length": st.size });
  createReadStream(fichier).pipe(res);
}
http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/" ) return envoyer(req, res, path.join(ici, "index.html"));
  if (u === "/demo.js" || u === "/demo.css") return envoyer(req, res, path.join(dist, u));
  if (u === "/api/pap/tuiles/region.pmtiles") return envoyer(req, res, path.join(tuiles, "region.pmtiles"));
  const g = /^\/api\/pap\/tuiles\/polices\/(Noto Sans (?:Regular|Medium|Italic))\/(\d+-\d+\.pbf)$/.exec(u);
  if (g) return envoyer(req, res, path.join(tuiles, "polices", g[1], g[2]));
  res.writeHead(404); res.end();
}).listen(Number(port), "127.0.0.1", () => console.log(`Démo : http://127.0.0.1:${port}/`));
