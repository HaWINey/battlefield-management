/**
 * Widgets (vague 18) — iPhone : script pour l'app gratuite « Scriptable » (App Store). Le script lit le lien de widgets
 * (JSON de /api/widgets/ecran/<jeton>) et dessine les widgets en petit / moyen / grand, clair ou sombre selon le
 * téléphone ; toucher le widget ouvre le CRM à la page du widget. Seul secret dans le script : le jeton du lien
 * (lecture seule, révocable). Paramètre du widget (appui long → Modifier le widget → Parameter) : « 2 » ou « 1,3 » =
 * numéros des widgets à montrer.
 */

export interface EntreeScriptable {
  /** URL complète du lien de widgets (https://…/api/widgets/ecran/<jeton>). */
  urlDonnees: string;
  /** Origine du CRM (https://…), pour ouvrir les pages au toucher. */
  origine: string;
  /** Nom du lien (affiché en commentaire). */
  nom: string;
}

/** Corps du script (JavaScript de Scriptable). Les valeurs venues de l'utilisateur passent par JSON.stringify. */
const CORPS = String.raw`
const PARAM = String(args.widgetParameter || "").trim();
const FAMILLE = config.widgetFamily || "large";
const C = {
  fond: Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e")),
  texte: Color.dynamic(new Color("#111827"), new Color("#f3f4f6")),
  doux: Color.dynamic(new Color("#6b7280"), new Color("#9ca3af")),
  piste: Color.dynamic(new Color("#e5e7eb"), new Color("#3a3a3c")),
  neutre: Color.dynamic(new Color("#374151"), new Color("#d1d5db")),
  bon: Color.dynamic(new Color("#15803d"), new Color("#4ade80")),
  attention: Color.dynamic(new Color("#b45309"), new Color("#fbbf24")),
  alerte: Color.dynamic(new Color("#b91c1c"), new Color("#f87171")),
};
const ton = (t) => C[t] || C.texte;
const lienCrm = (l) => (typeof l === "string" && l.startsWith("/") && !l.startsWith("//") ? ORIGINE + l : ORIGINE + "/m/widgets");

async function lire() {
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.documentsDirectory(), "crm-widgets-" + NOM_CACHE + ".json");
  try {
    const r = new Request(URL_DONNEES);
    r.timeoutInterval = 20;
    const d = await r.loadJSON();
    if (!d || !Array.isArray(d.widgets)) throw new Error((d && d.error) || "réponse illisible");
    fm.writeString(cache, JSON.stringify(d));
    return { d, horsLigne: false };
  } catch (e) {
    if (fm.fileExists(cache)) return { d: JSON.parse(fm.readString(cache)), horsLigne: true };
    return { d: { widgets: [{ titre: "Widgets du CRM", donnees: { genre: "vide", message: "Lien invalide ou réseau absent." } }] }, horsLigne: true };
  }
}

function choisir(widgets) {
  const max = FAMILLE === "small" ? 1 : FAMILLE === "medium" ? 2 : FAMILLE === "large" ? 4 : 1;
  const nums = PARAM.split(/[ ,;]+/).map((x) => parseInt(x, 10)).filter((n) => n >= 1 && n <= widgets.length);
  const choisis = nums.length ? nums.map((n) => widgets[n - 1]) : widgets;
  return choisis.slice(0, max);
}

function barre(valeur, cible, couleur, largeur) {
  const ctx = new DrawContext();
  ctx.size = new Size(largeur, 6);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  ctx.setFillColor(C.piste);
  const fond = new Path();
  fond.addRoundedRect(new Rect(0, 0, largeur, 6), 3, 3);
  ctx.addPath(fond);
  ctx.fillPath();
  const part = cible > 0 ? Math.max(0, Math.min(1, valeur / cible)) : 0;
  if (part > 0) {
    ctx.setFillColor(couleur);
    const p = new Path();
    p.addRoundedRect(new Rect(0, 0, Math.max(6, largeur * part), 6), 3, 3);
    ctx.addPath(p);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function texte(pile, t, taille, couleur, gras, lignes) {
  const e = pile.addText(String(t == null ? "" : t));
  e.font = gras ? Font.boldSystemFont(taille) : Font.systemFont(taille);
  e.textColor = couleur;
  e.lineLimit = lignes || 1;
  e.minimumScaleFactor = 0.6;
  return e;
}

function bloc(pile, w, place) {
  const d = w.donnees || { genre: "vide", message: "" };
  const b = pile.addStack();
  b.layoutVertically();
  b.url = lienCrm(d.lien || (d.boutons && d.boutons[0] && d.boutons[0].lien));
  texte(b, w.titre, 11, C.doux, true);
  b.addSpacer(2);
  const nLignes = FAMILLE === "large" ? 4 : 3;
  if (d.genre === "chiffre") {
    texte(b, d.valeur, place === 1 ? 30 : 22, ton(d.ton), true);
    texte(b, d.libelle, 11, C.texte);
    if (d.tendance) texte(b, d.tendance.texte, 10, C.doux);
    else if (d.sous) texte(b, d.sous, 10, C.doux);
  } else if (d.genre === "liste") {
    if (!d.lignes.length) texte(b, "Rien pour l'instant", 12, C.doux);
    for (const l of d.lignes.slice(0, nLignes)) {
      const r = b.addStack();
      r.centerAlignContent();
      texte(r, l.titre, 12, ton(l.ton));
      if (l.valeur) { r.addSpacer(); texte(r, l.valeur, 12, C.doux); }
    }
    if (d.plus) texte(b, "+" + d.plus + " autres", 10, C.doux);
  } else if (d.genre === "progression") {
    texte(b, d.texte || d.valeur + " / " + d.cible, 18, ton(d.ton), true);
    b.addSpacer(4);
    b.addImage(barre(d.valeur, d.cible, ton(d.ton || "bon"), FAMILLE === "small" ? 120 : 260));
    b.addSpacer(2);
    texte(b, d.libelle, 10, C.doux);
  } else if (d.genre === "serie") {
    const pts = d.points || [];
    texte(b, d.total || (pts.length ? pts[pts.length - 1].valeur : 0), 20, C.texte, true);
    const max = Math.max(1, ...pts.map((p) => p.valeur));
    for (const p of pts.slice(-nLignes)) {
      const r = b.addStack();
      r.centerAlignContent();
      texte(r, p.etiquette, 10, C.doux);
      r.addSpacer(4);
      r.addImage(barre(p.valeur, max, C.neutre, 80));
    }
    texte(b, d.libelle, 10, C.doux);
  } else if (d.genre === "repartition") {
    for (const p of (d.parts || []).slice(0, nLignes)) {
      const r = b.addStack();
      texte(r, p.etiquette, 12, ton(p.ton));
      r.addSpacer();
      texte(r, p.valeur, 12, C.texte, true);
    }
    texte(b, d.libelle, 10, C.doux);
  } else if (d.genre === "actions") {
    for (const a of (d.boutons || []).slice(0, nLignes)) {
      const r = b.addStack();
      r.url = lienCrm(a.lien);
      texte(r, "› " + a.libelle, 13, C.texte, true);
    }
  } else if (d.genre === "texte") {
    texte(b, d.texte, 13, C.texte, false, 4);
    if (d.sous) texte(b, d.sous, 10, C.doux);
  } else {
    texte(b, d.message || "Rien à montrer", 12, C.doux, false, 3);
  }
}

const { d, horsLigne } = await lire();
const w = new ListWidget();
w.backgroundColor = C.fond;
w.setPadding(12, 12, 12, 12);
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
const choisis = choisir(d.widgets || []);
w.url = lienCrm(choisis[0] && choisis[0].donnees && choisis[0].donnees.lien);
const pile = w.addStack();
if (FAMILLE === "medium" && choisis.length > 1) pile.layoutHorizontally();
else pile.layoutVertically();
choisis.forEach((x, i) => {
  if (i > 0) pile.addSpacer(10);
  bloc(pile, x, choisis.length);
});
w.addSpacer();
if (horsLigne) texte(w, "Hors ligne : dernière copie", 9, C.attention);
if (config.runsInWidget) Script.setWidget(w);
else await w.presentLarge();
Script.complete();
`;

/** Script complet à coller dans Scriptable. Lève si l'URL n'est pas un lien de widgets du CRM en https. */
export function genererScriptScriptable(e: EntreeScriptable): string {
  const origine = e.origine.replace(/\/+$/, "");
  if (!/^https:\/\/[^/\s"'`]+$/.test(origine)) throw new Error("Origine du CRM invalide (https exigé).");
  if (!e.urlDonnees.startsWith(`${origine}/api/widgets/ecran/`) || /[\s"'`\\]/.test(e.urlDonnees)) throw new Error("Lien de widgets invalide.");
  const nom = (e.nom || "Mon téléphone").replace(/[\r\n*/]/g, " ").slice(0, 60);
  const nomCache = nom.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "widgets";
  return [
    `// Widgets du CRM — « ${nom} ». À coller dans l'app Scriptable (iPhone), puis ajouter un widget Scriptable à l'écran d'accueil.`,
    `// Ce lien donne la LECTURE de vos widgets seulement. Révocable dans le CRM : Mes widgets → Sur mon téléphone.`,
    `const URL_DONNEES = ${JSON.stringify(e.urlDonnees)};`,
    `const ORIGINE = ${JSON.stringify(origine)};`,
    `const NOM_CACHE = ${JSON.stringify(nomCache)};`,
    CORPS.trim(),
    "",
  ].join("\n");
}
