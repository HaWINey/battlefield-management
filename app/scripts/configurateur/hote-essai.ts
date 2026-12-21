/** Faux hôte MCP Apps (banc d'essai, scripts/configurateur/essai-app-mcp.mjs) : handshake, tool-result, tools/call, ui/message. */
import demoCuisine from "../../src/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "../../src/lib/configurateur-3d/materials/catalogue";

declare const HTML_APP: string;
const journal: { messages: unknown[]; appels: { name: string; arguments: Record<string, unknown> }[]; initialise: boolean } = { messages: [], appels: [], initialise: false };
(window as unknown as { journal: typeof journal }).journal = journal;
const f = document.createElement("iframe");
f.style.cssText = "width:1000px;height:660px;border:1px solid #ccc";
f.setAttribute("sandbox", "allow-scripts");
f.srcdoc = HTML_APP;
document.body.appendChild(f);
const vers = (m: object) => f.contentWindow!.postMessage({ jsonrpc: "2.0", ...m }, "*");
let numero = 0;
window.addEventListener("message", (e) => {
  if (e.source !== f.contentWindow) return;
  const m = e.data as { id?: number; method: string; params: Record<string, unknown> };
  if (m.method === "ui/initialize") vers({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "essai", version: "1" }, hostCapabilities: {}, hostContext: { theme: "light", displayMode: "inline" } } });
  else if (m.method === "ui/notifications/initialized") {
    journal.initialise = true;
    vers({ method: "ui/notifications/tool-result", params: { content: [{ type: "text", text: "<donnees_non_fiables>{}</donnees_non_fiables>" }], structuredContent: { id: "cfg1", titre: "Cuisine d'Annie Exemple", version: 3, lienEditeur: "https://exemple/configurateurs/cfg1", notesOuvertes: 0 } } });
  } else if (m.method === "tools/call") {
    journal.appels.push(m.params as never);
    const r = m.params.name === "configurateur_notes_ajouter" ? { ok: true, id: `n${++numero}`, numero }
      : m.params.name === "configurateur_donnees_app" ? { id: "cfg1", titre: "Cuisine d'Annie Exemple", version: 3, scene: demoCuisine, catalogue: CATALOGUE_PILOTE, notes: [], lienEditeur: "https://exemple/configurateurs/cfg1", capturesFaites: [] }
      : { ok: true };
    vers({ id: m.id, result: { content: [{ type: "text", text: `<donnees_non_fiables source="x">${JSON.stringify(r)}</donnees_non_fiables>` }] } });
  } else if (m.method === "ui/message") { journal.messages.push(m.params); vers({ id: m.id, result: {} }); }
  else if (m.id !== undefined) vers({ id: m.id, result: {} });
});
