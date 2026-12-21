/** Affichage d'une valeur proposée (module neutre : page de l'estimateur proposé et écran « valeurs à revoir »). */
const UNITE: Record<string, string> = { pi2: "pi²", m2: "m²", pi_lin: "pi lin.", m_lin: "m lin.", vg3: "vg³", m3: "m³", tonne: "t", heure: "h", jour: "jour", unite: "unité", forfait: "forfait" };
export const u = (x: string | null) => (x ? UNITE[x] ?? x : "forfait");
export const $ = (x: number) => `${x.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
export const pct = (x: number) => `${x > 0 ? "+" : ""}${x.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} %`;

export function affichage(v: { cibleType: string; champ: string | null; valeurActuelle: unknown; valeurProposee: unknown }): { actuel: string | number | null; propose: string | number | null } {
  const p = (v.valeurProposee ?? {}) as Record<string, unknown>;
  const a = v.valeurActuelle as number | null;
  switch (v.cibleType) {
    case "PricingPolicy": {
      const f = (x: number | null) => (x === null || x === undefined ? null : v.champ === "markupMateriaux" ? `× ${x}` : v.champ === "acomptePct" ? `${x} %` : v.champ === "tauxHoraireVendu" ? `${$(Number(x))}/h` : $(Number(x)));
      return { actuel: f(a === null ? null : Number(a)), propose: f(Number(p.valeur)) };
    }
    case "Material": return { actuel: a === null ? "nouveau" : `${$(Number(a))}/${p.unite}`, propose: `${$(Number(p.prixUnitaire))}/${p.unite}` };
    case "WorkTask": return { actuel: a === null ? "nouvelle" : `${a} ${p.unite}/h`, propose: `${p.tauxProduction} ${p.unite}/h-personne` };
    case "Assembly": return { actuel: "nouveau", propose: `${$(Number(p.prixVenduUnitaire))}/${p.uniteMesure} (${$(Number(p.p25))} à ${$(Number(p.p75))})` };
    case "GabaritSoumission": {
      const n = (x: unknown) => (Array.isArray(x) ? `${x.length} ligne(s)` : x === true ? "oui" : x === false ? "non" : x === null || x === undefined ? "textes par défaut" : String(x));
      return { actuel: n(v.valeurActuelle), propose: Array.isArray(p.lignes) ? `${p.lignes.length} ligne(s)` : n(p.valeur) };
    }
    case "Ecart": return { actuel: `${$(Number(a))}/${p.unite} (estimateur)`, propose: `${$(Number(p.prixVenduMedian))}/${p.unite} (vendu, ${pct(Number(p.ecartPct))})` };
    default: return { actuel: null, propose: null };
  }
}


/** Valeur proposée en une ligne (« 78,00 $/h », « 30,00 $/tonne »…), pour l'écran « valeurs à revoir ». */
export function valeurTexteProposition(v: { cibleType: string; champ: string | null; valeurActuelle: unknown; valeurProposee: unknown }): string {
  const x = affichage(v).propose;
  return x === null || x === undefined ? "—" : String(x);
}
