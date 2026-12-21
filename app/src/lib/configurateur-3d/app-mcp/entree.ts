/**
 * Interface MCP Apps du configurateur 3D (affichée par Claude dans la conversation). Sans dépendance : JSON-RPC 2.0
 * par postMessage avec l'hôte (ui/initialize → ui/notifications/initialized → tool-result), appels d'outils proxifiés
 * par l'hôte (tools/call), message dans la conversation (ui/message).
 * Construit par scripts/configurateur/construire-app-mcp.mjs (esbuild) → public/configurateur/app-mcp.js.
 */

import { MoteurConfigurateur, type Pioche } from "../rendu/moteur";
import { fondPastille, type FiniCatalogueEntree } from "../materials/catalogue";
import { mursClient, rolesClient, stylesClient, zonesClient } from "../scene/client";
import { piecesPlan, planSvg } from "../plan-svg";
import { choixParDefaut, type Choix, type ConfigScene, type ModeMurs } from "../scene/schema";
import {
  aimanter, apercuOperations, axeDuMur, resumerErreurs, cibleDePioche, contourCible, demandeClaude, descriptionCible, distancesSurMur, operationsDe, piPo, texteDistances,
  trouverModule, voisinsOuverture, voisinsSurMur, type Cible, type Cote, type Intervalle,
} from "../scene/mesures";
import type { Operation } from "../scene/operations";

interface NoteApp { id: string; numero: number; x: number; y: number; z: number; texte: string; statut: string; source?: string }
interface Donnees { id: string; titre: string; version: number; scene: ConfigScene; catalogue: FiniCatalogueEntree[]; notes: NoteApp[]; lienEditeur: string; capturesFaites?: string[] }

// ------------------------------------------------------------------ JSON-RPC avec l'hôte
let prochainId = 1;
const attentes = new Map<number, { ok: (v: unknown) => void; ko: (e: Error) => void }>();
function envoyer(msg: object) { window.parent.postMessage({ jsonrpc: "2.0", ...msg }, "*"); }
function requete<T = unknown>(method: string, params: object = {}): Promise<T> {
  const id = prochainId++;
  return new Promise<T>((ok, ko) => {
    attentes.set(id, { ok: ok as (v: unknown) => void, ko });
    envoyer({ id, method, params });
    setTimeout(() => { if (attentes.delete(id)) ko(new Error(`Délai dépassé : ${method}`)); }, 60_000);
  });
}
function notifier(method: string, params: object = {}) { envoyer({ method, params }); }

window.addEventListener("message", (e) => {
  if (e.source !== window.parent) return;
  const m = e.data as { jsonrpc?: string; id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message?: string } };
  if (!m || typeof m !== "object" || m.jsonrpc !== "2.0") return;
  if (m.id !== undefined && !m.method) {
    const a = attentes.get(m.id);
    if (!a) return;
    attentes.delete(m.id);
    if (m.error) a.ko(new Error(m.error.message ?? "Erreur")); else a.ok(m.result);
    return;
  }
  if (m.method === "ui/notifications/tool-result") void recevoirResultat(m.params as ResultatOutil);
  else if (m.method === "ui/resource-teardown" && m.id !== undefined) { moteur?.detruire(); envoyer({ id: m.id, result: {} }); }
  else if (m.method === "ui/notifications/host-context-changed") appliquerContexte(m.params ?? {});
});

interface ResultatOutil { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean }

async function appelOutil(name: string, args: Record<string, unknown>): Promise<ResultatOutil> {
  return requete<ResultatOutil>("tools/call", { name, arguments: args });
}

/** Données d'un résultat : structuredContent, sinon le JSON du texte (enveloppe « donnees_non_fiables » retirée). */
function donneesDe(r: ResultatOutil): Record<string, unknown> | null {
  if (r.structuredContent && typeof r.structuredContent === "object") return r.structuredContent as Record<string, unknown>;
  const t = r.content?.find((c) => c.type === "text")?.text ?? "";
  const json = t.replace(/^[\s\S]*?<donnees_non_fiables[^>]*>/, "").replace(/<\/donnees_non_fiables>[\s\S]*$/, "");
  try { return JSON.parse(json); } catch { return null; }
}

// ------------------------------------------------------------------ interface
let moteur: MoteurConfigurateur | null = null;
let donnees: Donnees | null = null;
let choix: Choix = { variantes: {}, finis: {} };
let modeNote = false;
let murs: ModeMurs = "auto";
let soir = false;
let planOuvert = false;
let sombre = false;
let panneau: "notes" | "options" | "element" = "notes";
/** Élément touché (« Demander à Claude ») et déplacement proposé par glisser (aperçu seulement). */
let choisi: Cible | null = null;
let proposition: { operations: Operation[]; resume: string[]; erreurs: string[] } | null = null;
let modeDeplacer = false;
let etiquette: Cote | null = null;

const racine = document.getElementById("app")!;
const css = document.createElement("style");
css.textContent = `
*{box-sizing:border-box}body{margin:0;font:13px -apple-system,Segoe UI,Roboto,sans-serif;color:var(--t,#1a1718);background:var(--f,#fff)}
.cfg{display:flex;flex-direction:column;height:620px}.barre{display:flex;flex-wrap:wrap;gap:4px;padding:6px;border-bottom:1px solid #0002;align-items:center}
.barre b{margin-right:6px}button{font:inherit;font-size:12px;border:1px solid #0003;background:#fff;color:#1a1718;border-radius:999px;padding:5px 10px;cursor:pointer}
button.on{background:#b23a58;border-color:#b23a58;color:#fff}.corps{flex:1;display:flex;min-height:0}.v3d{flex:1;position:relative;background:#ece8e3;min-height:0}
.cote{width:290px;overflow:auto;border-left:1px solid #0002;padding:8px}.pin{position:absolute;transform:translate(-50%,-50%);width:24px;height:24px;border-radius:50%;background:#e0245e;color:#fff;font-weight:700;font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;pointer-events:none;z-index:3}
.astuce{position:absolute;left:8px;bottom:8px;background:#fffe;border-radius:999px;padding:4px 10px;font-size:11px;color:#555;pointer-events:none;z-index:2}
.note{border:1px solid #0002;border-radius:8px;padding:6px;margin-bottom:6px}.note small{color:#666}textarea{width:100%;font:inherit;min-height:60px;border:1px solid #0003;border-radius:6px;padding:6px}
.sec{border:1px solid #0002;border-radius:8px;padding:6px;margin-bottom:6px}.opts{display:flex;flex-direction:column;gap:4px}.opts button{border-radius:6px;text-align:left}
.sw{display:flex;flex-wrap:wrap;gap:5px}.sw button{width:22px;height:22px;padding:0;border-radius:50%}.sw button.on{outline:2px solid #b23a58;outline-offset:2px;background-blend-mode:normal}
.msg{font-size:12px;padding:4px 8px;background:#f8e9ed}#calque{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;overflow:visible}@media(max-width:640px){.corps{flex-direction:column}.cote{width:auto;border-left:0;border-top:1px solid #0002}.v3d{flex:none;height:340px}}`;
document.head.appendChild(css);

racine.innerHTML = `<div class="cfg"><div class="barre" id="barre"><b id="titre">Configurateur 3D</b></div><div class="msg" id="msg" hidden></div>
<div class="corps"><div class="v3d" id="v3d"><div class="astuce" id="astuce">Chargement…</div><div id="pins"></div><svg id="calque"></svg></div><aside class="cote" id="cote"></aside></div></div>`;
const $ = (id: string) => document.getElementById(id)!;
function message(t: string | null) { const m = $("msg"); m.hidden = !t; m.textContent = t ?? ""; }
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function appliquerContexte(c: Record<string, unknown>) {
  if (c.theme === undefined) return;
  const theme = c.theme === "dark";
  sombre = theme;
  moteur?.setFond(theme ? "#1d1c1b" : "#ece8e3");
  document.body.style.setProperty("--t", theme ? "#f2f2f2" : "#1a1718");
  document.body.style.setProperty("--f", theme ? "#1f1f1f" : "#fff");
}

function dessinerBarre() {
  if (!donnees) return;
  const b = $("barre");
  b.innerHTML = `<b>${esc(donnees.titre)} · v${donnees.version}</b>`;
  for (const v of donnees.scene.vues) {
    const bt = document.createElement("button"); bt.textContent = v.titre;
    bt.onclick = () => { moteur?.setVue(v); if (v.murs) { murs = v.murs; dessinerBarre(); } };
    b.appendChild(bt);
  }
  const sep = document.createElement("span"); sep.style.flex = "1"; b.appendChild(sep);
  const bn = document.createElement("button"); bn.textContent = modeNote ? "Mode note (actif)" : "Poser une note"; bn.className = modeNote ? "on" : "";
  bn.onclick = () => { modeNote = !modeNote; if (modeNote && modeDeplacer) { modeDeplacer = false; moteur?.setGlisseur(null); } $("astuce").textContent = modeNote ? "Cliquez sur l'endroit à corriger" : "Glisser : tourner · molette : zoomer · clic : options"; dessinerBarre(); };
  b.appendChild(bn);
  const bd = document.createElement("button"); bd.textContent = modeDeplacer ? "Déplacer (actif)" : "Déplacer"; bd.className = modeDeplacer ? "on" : "";
  bd.title = "Glisser une armoire ou une ouverture le long de son mur, l'îlot sur le plancher : la demande part ensuite à Claude";
  bd.onclick = () => { modeDeplacer = !modeDeplacer; if (modeDeplacer) modeNote = false; moteur?.setGlisseur(modeDeplacer ? glisseur : null); $("astuce").textContent = modeDeplacer ? "Glissez un élément pour le déplacer (partez du plancher pour tourner)" : "Glisser : tourner · molette : zoomer · clic : choisir un élément"; dessinerBarre(); };
  b.appendChild(bd);
  const bs = document.createElement("button"); bs.textContent = soir ? "Soir" : "Jour"; bs.className = soir ? "on" : "";
  bs.onclick = () => { soir = !soir; moteur?.setAmbiance(soir ? "soir" : "jour"); dessinerBarre(); };
  b.appendChild(bs);
  const bp = document.createElement("button"); bp.textContent = "Plan 2D"; bp.className = planOuvert ? "on" : "";
  bp.onclick = () => { planOuvert = !planOuvert; dessinerPlan(); dessinerBarre(); };
  b.appendChild(bp);
  for (const [m, l] of [["auto", "Murs auto"], ["plein", "Murs"], ["coupes", "Coupés"], ["caches", "Cachés"]] as [ModeMurs, string][]) {
    const x = document.createElement("button"); x.textContent = l; x.className = murs === m ? "on" : "";
    x.onclick = () => { murs = m; moteur?.setMurs(m); dessinerBarre(); };
    b.appendChild(x);
  }
}

let planPiece: string | null = null;
function dessinerPlan() {
  let c = document.getElementById("plan2d");
  if (!planOuvert || !donnees) { c?.remove(); return; }
  if (!c) {
    c = document.createElement("div"); c.id = "plan2d";
    Object.assign(c.style, { position: "absolute", inset: "0", background: "#fff", zIndex: "4", display: "flex", alignItems: "center", justifyContent: "center", overflow: "auto" });
    $("v3d").appendChild(c);
  }
  // un plan par pièce (deux pièces ou plus) + vue d'ensemble
  const pieces = piecesPlan(donnees.scene);
  const boutons = pieces.length > 1
    ? `<div style="position:absolute;top:8px;left:0;right:0;display:flex;gap:6px;justify-content:center;flex-wrap:wrap">${[{ id: "", nom: "Vue d'ensemble" }, ...pieces].map((x) => `<button data-piece="${esc(x.id)}" style="font:inherit;font-size:12px;border:1px solid #ccc;border-radius:999px;padding:5px 12px;cursor:pointer;background:${(planPiece ?? "") === x.id ? "#222;color:#fff" : "#fff;color:#222"}">${esc(x.nom)}</button>`).join("")}</div>`
    : "";
  c.innerHTML = boutons + planSvg(donnees.scene, choix, { client: true, catalogue: donnees.catalogue, largeurPx: 900, piece: planPiece });
  c.querySelectorAll<HTMLButtonElement>("button[data-piece]").forEach((b) => b.addEventListener("click", () => { planPiece = b.dataset.piece || null; dessinerPlan(); }));
  const svg = c.querySelector("svg"); if (svg) { svg.setAttribute("width", "100%"); svg.setAttribute("height", "100%"); }
}

/** Applique un choix ; la caméra va vers ce qui a changé. */
function changer(p: Partial<Choix>) {
  if (!moteur) return;
  choix = { variantes: { ...choix.variantes, ...(p.variantes ?? {}) }, finis: { ...choix.finis, ...(p.finis ?? {}) }, murs: { ...(choix.murs ?? {}), ...(p.murs ?? {}) }, styles: { ...(choix.styles ?? {}), ...(p.styles ?? {}) } };
  const cible = moteur.setChoix(choix);
  if (cible) moteur.cadrerSur(cible);
  if (planOuvert) dessinerPlan();
  dessinerCote();
}

/** Contour de l'élément choisi et cote du glisser, projetés sur la 3D (calque SVG, jamais dans les captures). */
function dessinerCalque() {
  const svg = $("calque");
  if (!moteur || !donnees) { svg.innerHTML = ""; return; }
  const scene = sceneMontree();
  const cotes = [...contourCible(scene, choix, choisi), ...(etiquette ? [etiquette] : [])];
  let h = "";
  for (const c of cotes) {
    const a = moteur.projeter(c.a), b = moteur.projeter(c.b);
    if (!a.devant || !b.devant) continue;
    const coul = c.erreur ? "#dc2626" : c.genre === "glisse" ? "#2563eb" : "#e0245e";
    h += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${coul}" stroke-width="2"${c.genre === "contour" ? ' stroke-dasharray="5 3"' : ""}/>`;
    if (c.texte) {
      const w = c.texte.length * 6.4 + 10, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      h += `<rect x="${x - w / 2}" y="${y - 9}" width="${w}" height="18" rx="4" fill="${coul}"/><text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="#fff">${esc(c.texte)}</text>`;
    }
  }
  svg.innerHTML = h;
}

function dessinerPins() {
  dessinerCalque();
  const pins = $("pins");
  if (!moteur || !donnees) { pins.innerHTML = ""; return; }
  pins.innerHTML = donnees.notes.filter((n) => n.statut === "OUVERTE").map((n) => {
    const p = moteur!.projeter([n.x, n.y, n.z]);
    return p.visible ? `<div class="pin" style="left:${p.x}px;top:${p.y}px${n.source === "CLIENT" ? ";background:#2563eb" : ""}" title="${n.source === "CLIENT" ? "Client : " : ""}${esc(n.texte)}">${n.numero}</div>` : "";
  }).join("");
}

let brouillon: Pioche | null = null;
function dessinerCote() {
  if (!donnees) return;
  const c = $("cote");
  const onglets = `<div style="display:flex;gap:4px;margin-bottom:6px;flex-wrap:wrap"><button class="${panneau === "notes" ? "on" : ""}" data-o="notes">Notes</button><button class="${panneau === "options" ? "on" : ""}" data-o="options">Options et finis</button><button class="${panneau === "element" ? "on" : ""}" data-o="element">Élément</button></div>`;
  if (panneau === "element") {
    c.innerHTML = onglets + (!choisi
      ? `<p style="color:#666">Cliquez une armoire, un mur, une fenêtre ou l'îlot dans la 3D, puis dites à Claude quoi changer (« plus large de 6 po », « mets-le à gauche de l'évier »). « Déplacer » : glissez l'élément, la demande part avec la nouvelle position.</p>`
      : `<div class="note"><b>${esc(descriptionCible(donnees.scene, choix, choisi))}</b></div>`
        + (proposition ? `<div class="note" style="border-color:${proposition.erreurs.length ? "#dc2626" : "#2563eb"}"><small>Déplacement proposé (pas enregistré) :</small><br>${proposition.resume.map(esc).join("<br>")}${proposition.erreurs.map((e) => `<br><b style="color:#dc2626">${esc(e)}</b>`).join("")}<div style="margin-top:4px"><button id="annDepl">Annuler le déplacement</button></div></div>` : "")
        + `<textarea id="dem" placeholder="Ce que Claude doit changer (ex. plus large de 6 po)…"></textarea>`
        + `<button class="on" id="demander" style="width:100%;margin-top:6px">Demander à Claude</button>`);
    c.querySelector("#demander")?.addEventListener("click", demanderClaude);
    c.querySelector("#annDepl")?.addEventListener("click", () => { proposition = null; moteur?.setScene(donnees!.scene, choix); dessinerCote(); dessinerCalque(); });
  } else if (panneau === "notes") {
    const ouvertes = donnees.notes.filter((n) => n.statut === "OUVERTE");
    c.innerHTML = onglets
      + (brouillon ? `<div class="note"><small>Note à x ${brouillon.point[0]}, y ${brouillon.point[1]}, h ${brouillon.point[2]} po${brouillon.zone ? ` · ${esc(brouillon.zone)}` : ""}</small><textarea id="txt" placeholder="Ce qu'il faut corriger ici…"></textarea><div style="display:flex;gap:4px;margin-top:4px"><button class="on" id="enr">Enregistrer</button><button id="ann">Annuler</button></div></div>` : `<p style="color:#666">« Poser une note » puis cliquez dans la 3D.</p>`)
      + ouvertes.map((n) => `<div class="note"><b>${n.numero}.</b> ${n.source === "CLIENT" ? `<b style="color:#2563eb">Client</b> ` : ""}${esc(n.texte)}<br><small>x ${n.x}, y ${n.y}, h ${n.z} po</small></div>`).join("")
      + (ouvertes.length ? `<button class="on" id="envoyerNotes" style="width:100%;margin-top:6px">Envoyer mes notes à Claude</button>` : "")
      + `<p style="margin-top:10px"><button id="editeur">Ouvrir l'éditeur complet</button></p>`;
    (c.querySelector("#txt") as HTMLTextAreaElement | null)?.focus();
    c.querySelector("#enr")?.addEventListener("click", enregistrerNote);
    c.querySelector("#ann")?.addEventListener("click", () => { brouillon = null; dessinerCote(); });
    c.querySelector("#envoyerNotes")?.addEventListener("click", envoyerNotes);
    c.querySelector("#editeur")?.addEventListener("click", () => requete("ui/open-link", { url: donnees!.lienEditeur }).catch(() => message(donnees!.lienEditeur)));
  } else {
    const zones = zonesClient(donnees.scene), roles = rolesClient(donnees.scene, donnees.catalogue), mursC = mursClient(donnees.scene, donnees.catalogue);
    c.innerHTML = onglets
      + zones.map((z) => `<div class="sec"><b>${esc(z.titre)}</b><div class="opts">${(z.variantes ?? []).map((v) => `<button class="${choix.variantes[z.id] === v.id ? "on" : ""}" data-z="${esc(z.id)}" data-v="${esc(v.id)}">${esc(v.titre)}</button>`).join("")}</div></div>`).join("")
      + roles.map((r) => `<div class="sec"><b>${esc(r.titre)}</b> <small>${esc(r.finis.find((f) => f.cle === choix.finis[r.role])?.nom ?? "")}</small><div class="sw">${r.finis.map((f) => `<button title="${esc(f.nom)}" class="${choix.finis[r.role] === f.cle ? "on" : ""}" data-r="${r.role}" data-f="${esc(f.cle)}" style="background:${esc(fondPastille(f))}"></button>`).join("")}</div></div>`).join("")
      + mursC.map((m) => `<div class="sec"><b>${esc(m.nom)}</b> <small>${esc(m.finis.find((f) => f.cle === (choix.murs?.[m.id] ?? m.defaut))?.nom ?? "")}</small><div class="sw">${m.finis.map((f) => `<button title="${esc(f.nom)}" class="${(choix.murs?.[m.id] ?? m.defaut) === f.cle ? "on" : ""}" data-m="${esc(m.id)}" data-f="${esc(f.cle)}" style="background:${esc(fondPastille(f))}"></button>`).join("")}</div></div>`).join("")
      + stylesClient(donnees.scene).map((st) => `<div class="sec"><b>${esc(st.titre)}</b><div class="opts">${st.valeurs.map((x) => `<button class="${(choix.styles?.[st.cle] ?? st.defaut) === x.cle ? "on" : ""}" data-s="${st.cle}" data-x="${esc(x.cle)}">${esc(x.nom)}</button>`).join("")}</div></div>`).join("")
      + `<p style="color:#666">Aperçu seulement : rien n'est enregistré.</p>`;
    c.querySelectorAll<HTMLButtonElement>("[data-z]").forEach((b) => b.addEventListener("click", () => changer({ variantes: { [b.dataset.z!]: b.dataset.v! } })));
    c.querySelectorAll<HTMLButtonElement>("[data-r]").forEach((b) => b.addEventListener("click", () => changer({ finis: { [b.dataset.r!]: b.dataset.f! } })));
    c.querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) => b.addEventListener("click", () => changer({ styles: { [b.dataset.s!]: b.dataset.x! } })));
    c.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => b.addEventListener("click", () => changer({ murs: { [b.dataset.m!]: b.dataset.f! } })));
  }
  c.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => b.addEventListener("click", () => { panneau = b.dataset.o as typeof panneau; dessinerCote(); }));
}

async function enregistrerNote() {
  if (!donnees || !brouillon) return;
  const texte = ($("txt") as HTMLTextAreaElement).value.trim();
  if (!texte) return;
  const p = brouillon;
  try {
    const r = await appelOutil("configurateur_notes_ajouter", { id: donnees.id, x: p.point[0], y: p.point[1], z: p.point[2], texte, zoneId: p.zone ?? null, elementId: p.module ?? null });
    const d = donneesDe(r);
    if (r.isError || (d && d.ok === false)) throw new Error(String(d?.error ?? "Note refusée"));
    donnees.notes.push({ id: String(d?.id ?? Math.random()), numero: Number(d?.numero ?? donnees.notes.length + 1), x: p.point[0], y: p.point[1], z: p.point[2], texte, statut: "OUVERTE" });
    brouillon = null; message(null); dessinerCote(); dessinerPins();
  } catch (e) { message(`Note non enregistrée : ${(e as Error).message}`); }
}

async function envoyerNotes() {
  if (!donnees) return;
  const ouvertes = donnees.notes.filter((n) => n.statut === "OUVERTE");
  const texte = `Mes notes sur le configurateur « ${donnees.titre} » (id ${donnees.id}, version ${donnees.version}) :\n`
    + ouvertes.map((n) => `${n.numero}. ${n.texte} (x ${n.x}, y ${n.y}, hauteur ${n.z} po)`).join("\n")
    + "\nApplique-les (configurateur_notes_lire, configurateur_modifier, configurateur_notes_resoudre) puis remontre-moi le résultat.";
  try { await requete("ui/message", { role: "user", content: { type: "text", text: texte } }); message("Notes envoyées dans la conversation."); }
  catch { await navigator.clipboard?.writeText(texte).catch(() => undefined); message("L'hôte refuse l'envoi direct : notes copiées, collez-les dans la conversation."); }
}

/** Scène affichée : celle du configurateur, ou l'aperçu du déplacement proposé. */
function sceneMontree(): ConfigScene {
  if (!donnees) throw new Error("pas de scène");
  if (!proposition?.operations.length) return donnees.scene;
  return apercuOperations(donnees.scene, proposition.operations).scene ?? donnees.scene;
}

async function demanderClaude() {
  if (!donnees || !choisi) return;
  const texte = (document.getElementById("dem") as HTMLTextAreaElement | null)?.value ?? "";
  if (!texte.trim() && !proposition?.operations.length) { message("Écrivez ce que Claude doit changer (ou glissez l'élément)."); return; }
  const msg = demandeClaude({ id: donnees.id, titre: donnees.titre, version: donnees.version, scene: donnees.scene, choix, cible: choisi, texte, proposition });
  try { await requete("ui/message", { role: "user", content: { type: "text", text: msg } }); message("Demande envoyée dans la conversation : Claude va faire la modification."); }
  catch { await navigator.clipboard?.writeText(msg).catch(() => undefined); message("L'hôte refuse l'envoi direct : demande copiée, collez-la dans la conversation."); }
}

/** Glisser (bouton « Déplacer ») : aperçu local seulement, la demande part à Claude qui enregistre. */
let glisse: { cible: Cible; axe?: NonNullable<ReturnType<typeof axeDuMur>>; h: number; decalage?: number; largeur?: number; voisins?: Intervalle[]; depart?: { px: number; py: number; x: number; y: number }; cle?: string } | null = null;
const glisseur = {
  saisir(p: Pioche, e: PointerEvent): boolean {
    if (!donnees || !moteur) return false;
    const c = cibleDePioche(donnees.scene, p);
    if (!c || c.genre === "mur" || c.genre === "plafond") return false;
    if (proposition) moteur.setScene(donnees.scene, choix);
    choisi = c; proposition = null; panneau = "element";
    dessinerCote();
    if (c.genre === "ouverture") {
      const axe = axeDuMur(donnees.scene, c.mur);
      const o = donnees.scene.murs.find((m) => m.id === c.mur)?.ouvertures?.[c.index];
      const s = axe && moteur.abscisseSurAxe(e.clientX, e.clientY, axe.de, axe.u, p.point[2]);
      if (!axe || !o || s == null) return false;
      glisse = { cible: c, axe, h: p.point[2], decalage: s - o.debut, largeur: o.largeur, voisins: voisinsOuverture(donnees.scene, c.mur, c.index) };
      return true;
    }
    const r = trouverModule(donnees.scene, choix, c.id) as unknown as Record<string, unknown> | null;
    if (!r) return false;
    if (typeof r.mur === "string") {
      const axe = axeDuMur(donnees.scene, r.mur);
      const s = axe && moteur.abscisseSurAxe(e.clientX, e.clientY, axe.de, axe.u, p.point[2]);
      if (!axe || s == null) return false;
      glisse = { cible: c, axe, h: p.point[2], decalage: s - (r.de as number), largeur: (r.a as number) - (r.de as number), voisins: voisinsSurMur(donnees.scene, choix, r.mur, c.id) };
      return true;
    }
    if (typeof r.x === "number") {
      const pt = moteur.pointPlan(e.clientX, e.clientY, p.point[2]);
      if (!pt) return false;
      glisse = { cible: c, h: p.point[2], depart: { px: pt[0], py: pt[1], x: r.x, y: r.y as number } };
      return true;
    }
    return false;
  },
  bouger(e: PointerEvent) {
    if (!glisse || !moteur || !donnees) return;
    let saisies: Record<string, number>;
    if (glisse.axe && glisse.decalage !== undefined && glisse.largeur !== undefined) {
      const s = moteur.abscisseSurAxe(e.clientX, e.clientY, glisse.axe.de, glisse.axe.u, glisse.h);
      if (s == null) return;
      const { de } = aimanter(s - glisse.decalage, glisse.largeur, glisse.axe.L, glisse.voisins ?? []);
      const d = distancesSurMur(de, glisse.largeur, glisse.axe.L, glisse.voisins ?? []);
      const ax = glisse.axe;
      const pt = (v: number): [number, number, number] => [ax.de[0] + ax.u[0] * v + ax.n[0] * 2, ax.de[1] + ax.u[1] * v + ax.n[1] * 2, glisse!.h];
      etiquette = { a: pt(de), b: pt(de + glisse.largeur), texte: texteDistances(d), genre: "glisse", erreur: !!d.chevauche || d.coinGauche < -0.01 || d.coinDroit < -0.01 };
      saisies = { position: de };
    } else if (glisse.depart) {
      const pt = moteur.pointPlan(e.clientX, e.clientY, glisse.h);
      if (!pt) return;
      const x = Math.round(glisse.depart.x + pt[0] - glisse.depart.px), y = Math.round(glisse.depart.y + pt[1] - glisse.depart.py);
      etiquette = { a: [x, y, glisse.h + 4], b: [x, y, glisse.h + 4], texte: `x ${piPo(x)} · y ${piPo(y)}`, genre: "glisse" };
      saisies = { x, y };
    } else return;
    const cle = JSON.stringify(saisies);
    if (cle !== glisse.cle) {
      glisse.cle = cle;
      const r = operationsDe(donnees.scene, choix, glisse.cible, saisies);
      const a = apercuOperations(donnees.scene, r.operations);
      proposition = { ...r, erreurs: resumerErreurs(a.erreurs, 3) };
      if (a.scene) moteur.setScene(a.scene, choix);
    }
    dessinerCalque();
  },
  lacher() { glisse = null; etiquette = null; dessinerCote(); dessinerCalque(); },
};

async function capturesAuto() {
  if (!moteur || !donnees) return;
  const manquantes = donnees.scene.vues.filter((v) => !(donnees!.capturesFaites ?? []).includes(v.id));
  if (!manquantes.length) return;
  const avant = moteur.vueCourante();
  moteur.setChoix(choixParDefaut(donnees.scene), { fondu: false });
  for (const v of manquantes) {
    moteur.setVue(v, { anime: false });
    await moteur.pret(6000);
    const b = await moteur.capturer({ type: "image/jpeg", qualite: 0.85 });
    const base64 = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]+,/, "")); r.readAsDataURL(b); });
    await appelOutil("configurateur_capture", { id: donnees.id, version: donnees.version, vue: v.id, base64, type: "image/jpeg" }).catch(() => undefined);
  }
  moteur.setChoix(choix, { fondu: false });
  moteur.setVue({ id: "_", titre: "_", ...avant }, { anime: false });
}

/**
 * Racine des fichiers 3D (textures, HDRI, modèles) : la page de l'app est servie en ligne par l'hôte (autre origine),
 * donc URL absolue du CRM, prise du lien de l'éditeur (même origine). Domaine déclaré dans le CSP de la ressource
 * (app-mcp/ressource.ts) ; bloqué malgré tout : repli procédural et blocs.
 */
function base3dDe(lien: string | undefined): string | undefined {
  try { return lien ? `${new URL(lien).origin}/3d` : undefined; } catch { return undefined; }
}

async function recevoirResultat(r: ResultatOutil) {
  let d = donneesDe(r) as Partial<Donnees> | null;
  // configurateur_afficher ne renvoie que l'id (réponse courte pour le modèle) : la scène se charge ici.
  if (d?.id && !d.scene) {
    try { d = donneesDe(await appelOutil("configurateur_donnees_app", { id: d.id })) as Partial<Donnees> | null; }
    catch (e) { $("astuce").textContent = `Chargement impossible : ${(e as Error).message}`; return; }
  }
  if (!d || !d.scene || !d.id) { $("astuce").textContent = r.isError ? "Erreur de l'outil." : "Aucune scène à afficher."; return; }
  donnees = { capturesFaites: [], notes: [], catalogue: [], ...d } as Donnees;
  choix = choixParDefaut(donnees.scene);
  if (!moteur) {
    moteur = new MoteurConfigurateur($("v3d"), { catalogue: donnees.catalogue, pixelRatioMax: 2, fond: sombre ? "#1d1c1b" : "#ece8e3", base3d: base3dDe(donnees.lienEditeur) });
    moteur.onCamera(dessinerPins);
    moteur.onClic((p) => {
      if (modeNote && p) { brouillon = p; panneau = "notes"; dessinerCote(); return; }
      const c = donnees ? cibleDePioche(donnees.scene, p) : null;
      if (c && c.genre !== "plafond") {
        if (!choisi || JSON.stringify(c) !== JSON.stringify(choisi)) { proposition = null; if (donnees) moteur?.setScene(donnees.scene, choix); }
        choisi = c; panneau = "element"; dessinerCote(); dessinerCalque();
      } else if (p?.zone || p?.role) { panneau = "options"; dessinerCote(); }
    });
  } else moteur.setCatalogue(donnees.catalogue);
  moteur.setScene(donnees.scene, choix);
  moteur.setMurs(murs);
  $("astuce").textContent = "Glisser : tourner · molette : zoomer · clic : choisir un élément";
  choisi = null; proposition = null;
  dessinerBarre(); dessinerCote(); dessinerPins();
  setTimeout(() => { capturesAuto().catch(() => undefined); }, 2000);
}

// ------------------------------------------------------------------ démarrage
(async () => {
  try {
    const r = await requete<{ hostContext?: Record<string, unknown> }>("ui/initialize", { appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] }, appInfo: { name: "Configurateur 3D", version: "1.0.0" }, protocolVersion: "2026-01-26" });
    if (r?.hostContext) appliquerContexte(r.hostContext);
  } catch { /* hôte sans handshake : on écoute quand même */ }
  notifier("ui/notifications/initialized");
  notifier("ui/notifications/size-changed", { width: document.body.scrollWidth, height: 640 });
})();
