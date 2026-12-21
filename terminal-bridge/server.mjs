/**
 * Pont terminal pour le CRM : expose une session tmux persistante (« claude-crm »,
 * démarrée dans le dossier du dépôt avec Claude Code) via HTTP (SSE + POST), consommée par
 * le proxy Next /api/terminal/* (auth SUPERADMIN côté app).
 *
 * La session tmux survit aux déconnexions : fermer le navigateur ne tue rien,
 * Claude continue de travailler. Chaque visiteur attache un client tmux jetable.
 *
 * Sécurité : jeton obligatoire (TERMINAL_TOKEN) sur toutes les routes.
 */
import http from "node:http";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "@lydell/node-pty";

const PORT = Number(process.env.TERMINAL_PORT ?? 7681);
const TOKEN = process.env.TERMINAL_TOKEN;
const SESSION = process.env.TERMINAL_TMUX_SESSION ?? "claude-crm";
const CWD = process.env.TERMINAL_CWD ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (!TOKEN || TOKEN.length < 16) {
  console.error("TERMINAL_TOKEN (≥ 16 caractères) est requis.");
  process.exit(1);
}

/** Crée la session tmux si absente, avec Claude lancé dedans (bash en filet). */
function ensureTmux() {
  try {
    execFileSync("tmux", ["has-session", "-t", SESSION], { stdio: "ignore" });
  } catch {
    execFileSync("tmux", [
      "new-session", "-d", "-s", SESSION, "-c", CWD,
      "claude; exec bash",
    ]);
    console.log(`[bridge] session tmux « ${SESSION} » créée dans ${CWD} (claude lancé)`);
  }
  // Défilement : fait PAR LE SERVEUR (route /defiler, appelée par la molette, le pavé tactile,
  // le doigt ou les boutons du terminal web). Le mode souris de tmux n'est donc PAS utilisé :
  // un glisser simple sélectionne le texte, et la molette n'envoie jamais de flèches à Claude
  // (le navigateur l'intercepte). Limité à CETTE session.
  execFileSync("tmux", ["set-option", "-t", SESSION, "mouse", "off"]);
}

/** Vrai si le volet de la session est en mode défilement (copy-mode). */
function enDefilement() {
  try { return execFileSync("tmux", ["display", "-p", "-t", SESSION, "#{pane_in_mode}"]).toString().trim() === "1"; } catch { return false; }
}
/** Position dans l'historique (lignes au-dessus de l'écran) et taille de l'historique. */
function etatDefilement() {
  try {
    const [mode, pos, taille] = execFileSync("tmux", ["display", "-p", "-t", SESSION, "#{pane_in_mode} #{scroll_position} #{history_size}"]).toString().trim().split(" ");
    return { enDefilement: mode === "1", position: Number(pos) || 0, historique: Number(taille) || 0 };
  } catch { return { enDefilement: false, position: 0, historique: 0 }; }
}
/**
 * Programme plein écran qui gère lui-même la souris (c'est le cas de Claude Code : écran
 * secondaire + souris SGR demandée). tmux n'a alors AUCUN historique : c'est le programme qui
 * fait défiler sa propre conversation, à condition de recevoir de vrais événements de molette.
 */
function programmeGereLaMolette() {
  try {
    const [alt, souris, sgr] = execFileSync("tmux", ["display", "-p", "-t", SESSION, "#{alternate_on} #{mouse_any_flag} #{mouse_sgr_flag}"]).toString().trim().split(" ");
    return alt === "1" && souris === "1" && sgr === "1";
  } catch { return false; }
}
/** Envoie au programme `nb` crans de molette (SGR : 64 = vers le haut, 65 = vers le bas), comme un vrai terminal. */
function molettePourProgramme(nb, haut) {
  const cran = `\x1b[<${haut ? 64 : 65};2;2M`;
  execFileSync("tmux", ["send-keys", "-t", SESSION, "-l", cran.repeat(nb)]);
}
/**
 * Molette vers Claude Code plein écran — MESURÉ le 2026-10-11 (tmux, Claude Code 2.1) :
 *   - 1 cran = 1 ligne ;
 *   - jusqu'à 4 crans d'un bloc c'est linéaire ; au-delà Claude ACCÉLÈRE (10 → 19 lignes,
 *     20 → 67, 30 → hors écran) dès que les crans sont à moins de ~60 ms ;
 *   - paquets de 4 crans espacés de 60 ms : parfaitement linéaire (40 demandées = 40 obtenues).
 * D'où une FILE unique : chaque ligne demandée = 1 cran, envoyés par paquets de 4 toutes les
 * 60 ms (≈ 65 lignes/s) ; les gestes s'additionnent (sens contraire = on soustrait). Plafond pour
 * qu'un grand coup de pavé tactile ne défile pas sans fin. Les sauts longs passent par les
 * touches natives : Page↑/Page↓ (demi-écran), Ctrl+Début, Ctrl+Fin (bas + suivi en direct).
 */
const CRANS_PAR_PAQUET = 4;
const ECART_PAQUETS_MS = 60;
const CRANS_EN_ATTENTE_MAX = 400;
let cransEnAttente = 0;
let minuterieCrans = null;
/** Heure du dernier paquet envoyé : l'écart de 60 ms vaut AUSSI entre deux gestes successifs. */
let dernierPaquetA = 0;
function viderFileCrans() {
  cransEnAttente = 0;
  if (minuterieCrans) { clearTimeout(minuterieCrans); minuterieCrans = null; }
}
function programmerCrans(n) {
  cransEnAttente = Math.max(-CRANS_EN_ATTENTE_MAX, Math.min(CRANS_EN_ATTENTE_MAX, cransEnAttente + n));
  if (minuterieCrans) return;
  const paquet = () => {
    minuterieCrans = null;
    if (!cransEnAttente) return;
    const k = Math.min(CRANS_PAR_PAQUET, Math.abs(cransEnAttente));
    const haut = cransEnAttente > 0;
    cransEnAttente -= haut ? k : -k;
    try { molettePourProgramme(k, haut); } catch { viderFileCrans(); return; }
    dernierPaquetA = Date.now();
    if (cransEnAttente) minuterieCrans = setTimeout(paquet, ECART_PAQUETS_MS);
  };
  // Geste qui arrive juste après un paquet : on attend la fin de l'écart (sinon Claude accélère).
  const reste = ECART_PAQUETS_MS - (Date.now() - dernierPaquetA);
  if (reste > 0) minuterieCrans = setTimeout(paquet, reste);
  else paquet();
}
/** Touche native envoyée au programme (PPage, NPage, C-Home, C-End). */
function touchePourProgramme(touche) {
  viderFileCrans();
  execFileSync("tmux", ["send-keys", "-t", SESSION, touche]);
}

/** Mémo : on a peut-être laissé la session en défilement → la prochaine frappe le quitte d'abord. */
let defilementPossible = false;
function quitterDefilement() {
  if (enDefilement()) execFileSync("tmux", ["send-keys", "-t", SESSION, "-X", "cancel"]);
  defilementPossible = false;
}

/** ptys vivants par id de connexion. */
const ptys = new Map();

function authorized(req, url) {
  const t = req.headers["x-terminal-token"] ?? url.searchParams.get("token");
  return typeof t === "string" && t.length === TOKEN.length &&
    crypto.timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN));
}

function readBody(req, max = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let trop = false;
    req.on("data", (c) => {
      size += c.length;
      // Trop gros : on refuse tout de suite mais on laisse finir l'envoi (sans le garder) pour
      // que la réponse 413 parvienne au client au lieu d'une connexion coupée.
      if (size > max) { if (!trop) { trop = true; reject(new Error("trop gros")); } return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, session: SESSION, connexions: ptys.size }));
    return;
  }

  if (!authorized(req, url)) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "jeton invalide" }));
    return;
  }

  // ── Flux SSE : attache un client tmux et diffuse la sortie ──────────────
  if (req.method === "GET" && url.pathname === "/stream") {
    try {
      ensureTmux();
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `tmux : ${e.message}` }));
      return;
    }
    const cols = Math.min(500, Math.max(20, Number(url.searchParams.get("cols")) || 120));
    const rows = Math.min(200, Math.max(5, Number(url.searchParams.get("rows")) || 32));
    const id = crypto.randomUUID();
    const pty = spawn("tmux", ["attach-session", "-t", SESSION], {
      name: "xterm-256color",
      cols,
      rows,
      cwd: CWD,
      env: { ...process.env, TERM: "xterm-256color", LANG: process.env.LANG ?? "C.UTF-8" },
    });
    ptys.set(id, pty);
    console.log(`[bridge] + connexion ${id} (${cols}×${rows}) — ${ptys.size} active(s)`);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: session\ndata: ${id}\n\n`);

    const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
    const cleanup = () => {
      clearInterval(heartbeat);
      ptys.delete(id);
      try { pty.kill(); } catch { /* déjà mort */ }
      console.log(`[bridge] - connexion ${id} — ${ptys.size} active(s)`);
    };
    pty.onData((d) => res.write(`data: ${Buffer.from(d, "utf8").toString("base64")}\n\n`));
    pty.onExit(() => { res.end(); cleanup(); });
    req.on("close", cleanup);
    return;
  }

  // ── Entrée clavier / redimensionnement ───────────────────────────────────
  if (req.method === "POST" && (url.pathname === "/input" || url.pathname === "/resize")) {
    const id = url.searchParams.get("id") ?? "";
    const pty = ptys.get(id);
    if (!pty) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "connexion inconnue" }));
      return;
    }
    try {
      const body = JSON.parse((await readBody(req)) || "{}");
      if (url.pathname === "/input" && typeof body.d === "string") {
        // Taper pendant qu'on relit l'historique : on revient d'abord en bas, sinon les touches
        // seraient lues comme des commandes de défilement au lieu d'aller à Claude.
        if (defilementPossible) quitterDefilement();
        pty.write(Buffer.from(body.d, "base64").toString("utf8"));
      } else if (url.pathname === "/resize") {
        const cols = Math.min(500, Math.max(20, Number(body.cols) || 120));
        const rows = Math.min(200, Math.max(5, Number(body.rows) || 32));
        pty.resize(cols, rows);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ok":true}');
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ── Défilement de l'historique (molette, pavé tactile, doigt, boutons) ──────
  // { lignes: n } : n > 0 remonte de n lignes, n < 0 redescend ; { fin: true } revient en bas.
  if (req.method === "POST" && url.pathname === "/defiler") {
    try {
      const body = JSON.parse((await readBody(req)) || "{}");
      if (programmeGereLaMolette()) {
        // Claude Code (plein écran) : il défile sa conversation lui-même (voir CRANS_PAR_PAQUET).
        if (body.fin === true) touchePourProgramme("C-End"); // bas exact + suivi en direct
        else if (body.debut === true) touchePourProgramme("C-Home");
        else if (body.page === 1 || body.page === -1) touchePourProgramme(body.page > 0 ? "PPage" : "NPage");
        else {
          const n = Math.max(-CRANS_EN_ATTENTE_MAX, Math.min(CRANS_EN_ATTENTE_MAX, Math.trunc(Number(body.lignes) || 0)));
          if (n) programmerCrans(n); // 1 ligne = 1 cran, en file linéaire
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ enDefilement: false, position: 0, historique: 0, programme: true }));
        return;
      }
      if (body.fin === true) {
        quitterDefilement();
      } else if (body.debut === true || body.page === 1 || body.page === -1) {
        // Shell (historique tmux) : début de l'historique, ou une page.
        if (body.debut === true || body.page === 1) {
          if (!enDefilement()) execFileSync("tmux", ["copy-mode", "-e", "-t", SESSION]);
          execFileSync("tmux", ["send-keys", "-t", SESSION, "-X", body.debut === true ? "history-top" : "page-up"]);
          defilementPossible = true;
        } else if (enDefilement()) {
          execFileSync("tmux", ["send-keys", "-t", SESSION, "-X", "page-down"]);
        }
      } else {
        const n = Math.max(-2000, Math.min(2000, Math.trunc(Number(body.lignes) || 0)));
        if (n > 0) {
          if (!enDefilement()) execFileSync("tmux", ["copy-mode", "-e", "-t", SESSION]);
          execFileSync("tmux", ["send-keys", "-t", SESSION, "-X", "-N", String(n), "scroll-up"]);
          defilementPossible = true;
        } else if (n < 0 && enDefilement()) {
          execFileSync("tmux", ["send-keys", "-t", SESSION, "-X", "-N", String(-n), "scroll-down"]);
        }
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(etatDefilement()));
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  res.writeHead(404);
  res.end();
});

ensureTmux();
// Écoute UNIQUEMENT en local + sur la passerelle Docker (jamais exposé à Internet ;
// l'accès web passe par le proxy Next authentifié SUPERADMIN).
const BINDS = (process.env.TERMINAL_BIND ?? "127.0.0.1,172.17.0.1").split(",").map((s) => s.trim()).filter(Boolean);
// Au démarrage (reboot), les interfaces Docker peuvent ne pas encore exister :
// on réessaie le bind toutes les 5 s au lieu d'abandonner (sinon crm-app reçoit
// « connection refused » sur host.docker.internal:7681).
const bindWithRetry = (s, host) => {
  const onErr = (e) => {
    console.warn(`[bridge] bind ${host} impossible : ${e.message} — nouvel essai dans 5 s`);
    setTimeout(() => bindWithRetry(s, host), 5000);
  };
  s.once("error", onErr);
  s.listen(PORT, host, () => {
    s.off("error", onErr);
    console.log(`[bridge] à l'écoute sur ${host}:${PORT} (session tmux « ${SESSION} »)`);
  });
};
for (const host of BINDS) {
  const s = host === BINDS[0] ? server : http.createServer(server.listeners("request")[0]);
  bindWithRetry(s, host);
}
