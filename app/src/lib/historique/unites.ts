/**
 * Unités normalisées (plan §2.4.1) : table de correspondance EN CODE, l'unité brute est toujours gardée à côté.
 * Sert à la clé de poste (H4). Une unité inconnue reste null (jamais devinée). Module PUR.
 */

const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const TABLE: [RegExp, string][] = [
  [/^(pi2|pi\.?ca\.?|pi\.? ?car(re)?s?\.?|pieds? car(re)?s?|sq\.? ?ft\.?|sf|ft2|p2)$/, "pi2"],
  [/^(m2|metres? car(re)?s?|m\.? ?ca\.?)$/, "m2"],
  [/^(pi\.? ?lin\.?|pl|pi\.?l\.?|pieds? lin(eaires?)?|lin\.? ?ft\.?|lf|ft|pi|pieds?)$/, "pi_lin"],
  [/^(m\.? ?lin\.?|ml|metres? lin(eaires?)?|m)$/, "m_lin"],
  [/^(vg3|v3|vg\.? ?cu\.?|verges? cubes?|verges?|cu\.? ?yd\.?|yd3|vc)$/, "vg3"],
  [/^(m3|metres? cubes?)$/, "m3"],
  [/^(t|tm|tonnes?( metriques?)?|tons?)$/, "tonne"],
  [/^(h|hr|hrs|heures?|hours?|h\.-?p\.?|heures?-personnes?)$/, "heure"],
  [/^(jours?|j|days?)$/, "jour"],
  [/^(u|un|unite|unites|ch\.?|chacun|ea|each|pcs?|pieces?|mcx|morceaux?|qte)$/, "unite"],
  [/^(forfait|global|lot|ls|fft|forf\.?)$/, "forfait"],
  [/^(sacs?|bags?)$/, "sac"],
  [/^(gal\.?|gallons?)$/, "gallon"],
  [/^(l|litres?)$/, "litre"],
  [/^(feuilles?|sheets?)$/, "feuille"],
  [/^(rouleaux?|rlx?|rolls?)$/, "rouleau"],
  [/^(boites?|bte|bx|box(es)?)$/, "boite"],
];

export function normaliserUnite(brute: string | null | undefined): string | null {
  const u = sansAccents(String(brute ?? "")).replace(/[²]/g, "2").replace(/[³]/g, "3").replace(/\s+/g, " ").trim().replace(/\.$/, "");
  if (!u) return null;
  for (const [re, n] of TABLE) if (re.test(u) || re.test(u.replace(/\s/g, ""))) return n;
  return null;
}
