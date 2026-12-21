/**
 * Évaluateur de formules SÛR des assemblages (plan 12, R2) — jamais `eval` ni `Function`.
 * Grammaire minimale : nombres, chaînes ('…' ou "…"), true/false, variables (paramètres de la ligne +
 * constantes), + - * / %, comparaisons, && || !, ternaire « c ? a : b », parenthèses, et les fonctions
 * ceil floor round max min abs if(c, a, b). Aucun accès à une propriété (« . » refusé), aucun autre appel.
 * Les formules sont analysées une fois (AST) puis évaluées ; une erreur donne un message lisible.
 */

export type Valeur = number | string | boolean;
export type Variables = Record<string, Valeur | null | undefined>;

type Noeud =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "var"; nom: string }
  | { t: "un"; op: "-" | "!"; a: Noeud }
  | { t: "bin"; op: string; a: Noeud; b: Noeud }
  | { t: "tern"; c: Noeud; a: Noeud; b: Noeud }
  | { t: "app"; fn: string; args: Noeud[] };

export class ErreurFormule extends Error {}

const FONCTIONS: Record<string, { min: number; max: number }> = {
  ceil: { min: 1, max: 1 }, floor: { min: 1, max: 1 }, round: { min: 1, max: 2 }, abs: { min: 1, max: 1 },
  max: { min: 1, max: 20 }, min: { min: 1, max: 20 }, if: { min: 3, max: 3 },
};
const LONGUEUR_MAX = 500;
const PROFONDEUR_MAX = 40;

type Jeton = { k: "num" | "str" | "id" | "op"; v: string };

function decouper(src: string): Jeton[] {
  if (src.length > LONGUEUR_MAX) throw new ErreurFormule(`formule trop longue (${src.length} > ${LONGUEUR_MAX})`);
  const j: Jeton[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ErreurFormule(`nombre illisible à la position ${i + 1}`);
      j.push({ k: "num", v: m[0] }); i += m[0].length; continue;
    }
    if (c === "'" || c === '"') {
      const fin = src.indexOf(c, i + 1);
      if (fin < 0) throw new ErreurFormule("chaîne non fermée");
      j.push({ k: "str", v: src.slice(i + 1, fin) }); i = fin + 1; continue;
    }
    if (/[A-Za-z_À-ÿ]/.test(c)) {
      const m = /^[A-Za-z_À-ÿ][A-Za-z0-9_À-ÿ]*/.exec(src.slice(i))!;
      j.push({ k: "id", v: m[0] }); i += m[0].length; continue;
    }
    const deux = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(deux)) { j.push({ k: "op", v: deux }); i += 2; continue; }
    if ("+-*/%<>!?:(),".includes(c)) { j.push({ k: "op", v: c }); i++; continue; }
    throw new ErreurFormule(`caractère interdit « ${c} » à la position ${i + 1}`);
  }
  return j;
}

/** Analyse une formule → arbre (lève ErreurFormule). */
export function analyser(src: string): Noeud {
  const j = decouper(src);
  let p = 0;
  let prof = 0;
  const voir = () => j[p];
  const est = (v: string) => j[p]?.k === "op" && j[p].v === v;
  const attendre = (v: string) => { if (!est(v)) throw new ErreurFormule(`« ${v} » attendu${j[p] ? ` avant « ${j[p].v} »` : " en fin de formule"}`); p++; };
  const entrer = () => { if (++prof > PROFONDEUR_MAX) throw new ErreurFormule("formule trop imbriquée"); };

  const expr = (): Noeud => { entrer(); const n = ternaire(); prof--; return n; };
  const ternaire = (): Noeud => {
    const c = ou();
    if (est("?")) { p++; const a = expr(); attendre(":"); const b = expr(); return { t: "tern", c, a, b }; }
    return c;
  };
  const gauche = (suivant: () => Noeud, ops: string[]) => (): Noeud => {
    let a = suivant();
    while (j[p]?.k === "op" && ops.includes(j[p].v)) { const op = j[p++].v; a = { t: "bin", op, a, b: suivant() }; }
    return a;
  };
  const unaire = (): Noeud => {
    if (est("-") || est("!")) { const op = j[p++].v as "-" | "!"; entrer(); const a = unaire(); prof--; return { t: "un", op, a }; }
    return primaire();
  };
  const mul = gauche(unaire, ["*", "/", "%"]);
  const add = gauche(mul, ["+", "-"]);
  const cmp = gauche(add, ["==", "!=", "<", "<=", ">", ">="]);
  const et = gauche(cmp, ["&&"]);
  const ou = gauche(et, ["||"]);
  const primaire = (): Noeud => {
    const k = voir();
    if (!k) throw new ErreurFormule("formule incomplète");
    if (k.k === "num") { p++; return { t: "num", v: Number(k.v) }; }
    if (k.k === "str") { p++; return { t: "str", v: k.v }; }
    if (k.k === "op" && k.v === "(") { p++; const n = expr(); attendre(")"); return n; }
    if (k.k === "id") {
      p++;
      if (k.v === "true" || k.v === "false") return { t: "bool", v: k.v === "true" };
      if (est("(")) {
        const f = FONCTIONS[k.v];
        if (!f) throw new ErreurFormule(`fonction inconnue « ${k.v} » (permises : ${Object.keys(FONCTIONS).join(", ")})`);
        p++;
        const args: Noeud[] = [];
        if (!est(")")) { args.push(expr()); while (est(",")) { p++; args.push(expr()); } }
        attendre(")");
        if (args.length < f.min || args.length > f.max) throw new ErreurFormule(`${k.v}() : ${args.length} argument(s)`);
        return { t: "app", fn: k.v, args };
      }
      return { t: "var", nom: k.v };
    }
    throw new ErreurFormule(`« ${k.v} » inattendu`);
  };
  const n = expr();
  if (p < j.length) throw new ErreurFormule(`« ${j[p].v} » inattendu`);
  return n;
}

const nombre = (v: Valeur, ctx: string): number => {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  throw new ErreurFormule(`${ctx} : nombre attendu, reçu « ${v} »`);
};
const vrai = (v: Valeur) => (typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : v !== "");

export function evaluerArbre(n: Noeud, vars: Variables): Valeur {
  switch (n.t) {
    case "num": case "str": case "bool": return n.v;
    case "var": {
      if (!Object.prototype.hasOwnProperty.call(vars, n.nom)) throw new ErreurFormule(`variable inconnue « ${n.nom} »`);
      const v = vars[n.nom];
      if (v === null || v === undefined) throw new ErreurFormule(`variable « ${n.nom} » sans valeur`);
      return v;
    }
    case "un": { const a = evaluerArbre(n.a, vars); return n.op === "!" ? !vrai(a) : -nombre(a, "-"); }
    case "tern": return vrai(evaluerArbre(n.c, vars)) ? evaluerArbre(n.a, vars) : evaluerArbre(n.b, vars);
    case "bin": {
      if (n.op === "&&") return vrai(evaluerArbre(n.a, vars)) && vrai(evaluerArbre(n.b, vars));
      if (n.op === "||") return vrai(evaluerArbre(n.a, vars)) || vrai(evaluerArbre(n.b, vars));
      const a = evaluerArbre(n.a, vars);
      const b = evaluerArbre(n.b, vars);
      if (n.op === "==") return a === b;
      if (n.op === "!=") return a !== b;
      const x = nombre(a, n.op), y = nombre(b, n.op);
      switch (n.op) {
        case "+": return x + y;
        case "-": return x - y;
        case "*": return x * y;
        case "/": if (y === 0) throw new ErreurFormule("division par zéro"); return x / y;
        case "%": if (y === 0) throw new ErreurFormule("division par zéro"); return x % y;
        case "<": return x < y;
        case "<=": return x <= y;
        case ">": return x > y;
        case ">=": return x >= y;
      }
      throw new ErreurFormule(`opérateur ${n.op}`);
    }
    case "app": {
      if (n.fn === "if") return vrai(evaluerArbre(n.args[0], vars)) ? evaluerArbre(n.args[1], vars) : evaluerArbre(n.args[2], vars);
      const a = n.args.map((x) => nombre(evaluerArbre(x, vars), n.fn));
      switch (n.fn) {
        case "ceil": return Math.ceil(a[0] - 1e-9);
        case "floor": return Math.floor(a[0] + 1e-9);
        case "abs": return Math.abs(a[0]);
        case "round": { const f = 10 ** (a[1] ?? 0); return Math.round(a[0] * f) / f; }
        case "max": return Math.max(...a);
        case "min": return Math.min(...a);
      }
      throw new ErreurFormule(`fonction ${n.fn}`);
    }
  }
}

const cache = new Map<string, Noeud>();
/** Évalue une formule (arbre mis en cache). */
export function evaluer(src: string, vars: Variables): Valeur {
  let n = cache.get(src);
  if (!n) { n = analyser(src); if (cache.size < 5000) cache.set(src, n); }
  return evaluerArbre(n, vars);
}
export function evaluerNombre(src: string, vars: Variables): number {
  const v = evaluer(src, vars);
  const x = nombre(v, "résultat");
  if (!Number.isFinite(x)) throw new ErreurFormule("résultat non fini");
  return x;
}

/** Vérification à l'enregistrement d'un assemblage (R2) : null si la formule est valide avec les valeurs par défaut. */
export function verifierFormule(src: string, varsDefaut: Variables): string | null {
  try {
    evaluer(src, varsDefaut);
    return null;
  } catch (e) {
    return e instanceof ErreurFormule ? e.message : "formule invalide";
  }
}
